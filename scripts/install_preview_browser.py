#!/usr/bin/env python3
"""Install the exact pinned Playwright dependencies, avoiding redundant APT refreshes."""
import argparse
import os
from pathlib import Path
import re
import shlex
import shutil
import subprocess
import sys
import tempfile
import time

PIN = "1.57.0"


def dependency_packages(output):
    """Recognize only the known pinned CLI dry-run format; never execute its text."""
    lines = output.strip().splitlines()
    if len(lines) != 1:
        return None
    try:
        parts = shlex.split(lines[0])
    except ValueError:
        return None
    if len(parts) == 3 and parts[:2] == ["sh", "-c"]:
        command = parts[2]
    elif len(parts) == 5 and parts[:4] == ["sudo", "--", "sh", "-c"]:
        command = parts[4]
    else:
        return None
    match = re.fullmatch(
        r"apt-get update&& apt-get install -y --no-install-recommends "
        r"([a-z0-9][a-z0-9+.-]*(?: [a-z0-9][a-z0-9+.-]*)*)", command
    )
    return match.group(1).split() if match else None


def self_test():
    sample = 'sh -c "apt-get update&& apt-get install -y --no-install-recommends libgtk-3-0t64 fonts-unifont"'
    expected = ["libgtk-3-0t64", "fonts-unifont"]
    assert dependency_packages(sample) == expected
    assert dependency_packages("sudo -- " + sample) == expected
    for bad in (sample + "\nextra", sample.replace("fonts-unifont", "--force-yes"),
                sample.replace("fonts-unifont", "fonts-unifont; id"),
                "sudo rm -rf /", "", "sh -c 'unmatched"):
        assert dependency_packages(bad) is None, bad
    print("PASS pinned browser dependency parser fixtures", flush=True)


def install_cached_dependencies(packages):
    """Reuse exact APT archives, not installed system libraries.

    APT still selects versions from signed indexes and resolves dependencies.
    Keep a separate copy before installation, since APT cleanup hooks may
    remove archives. An incomplete cache is just a normal cache miss.
    """
    cache_name = os.environ.get("STCH_BROWSER_DEB_CACHE")
    if not cache_name:
        return subprocess.run(["sudo", "-n", "apt-get", "install", "-y",
                               "--no-install-recommends", *packages]).returncode == 0
    cache = Path(cache_name)
    cache.mkdir(parents=True, exist_ok=True)
    # APT may create a root-owned partial/ directory in its archive area.
    # This is an ephemeral runner; cleanup failure must not undo success.
    with tempfile.TemporaryDirectory(prefix="stch-apt-", ignore_cleanup_errors=True) as temp:
        staging = Path(temp)
        staging.chmod(0o755)
        for package in cache.glob("*.deb"):
            if package.is_file() and not package.is_symlink():
                shutil.copyfile(package, staging / package.name)
        print(f"BROWSER SETUP: restored {len(list(staging.glob('*.deb')))} cached APT archives", flush=True)
        cmd = ["sudo", "-n", "apt-get", "-o", "Dir::Cache::archives=" + str(staging),
               "-o", "Acquire::Retries=1", "-o", "Acquire::http::Timeout=20",
               "-o", "Acquire::https::Timeout=20", "install", "-y",
               "--no-install-recommends"]
        # Download-only lets us retain the exact signed-repository packages
        # before installing them. The second APT call uses those same files.
        if subprocess.run(cmd + ["--download-only", *packages]).returncode:
            return False
        for package in staging.glob("*.deb"):
            if package.is_file() and not package.is_symlink():
                shutil.copyfile(package, cache / package.name)
        print(f"BROWSER SETUP: retained {len(list(cache.glob('*.deb')))} APT archives", flush=True)
        return subprocess.run(cmd + packages).returncode == 0


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("browser", nargs="?", choices=("chromium", "firefox"))
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()
    if args.self_test:
        self_test()
        return
    if not args.browser:
        parser.error("browser is required")
    start = time.monotonic()
    pw = [sys.executable, "-m", "playwright"]
    version = subprocess.check_output(pw + ["--version"], text=True).strip()
    if version != "Version " + PIN:
        raise SystemExit("Unexpected Playwright version: " + version)
    # The exact dependency set (including fonts) is unchanged. Reuse the
    # runner's existing APT indexes when possible. Stale or missing indexes,
    # an unexpected CLI format, or an installation failure take the original
    # supported path, which refreshes indexes and installs all dependencies.
    try:
        result = subprocess.run(pw + ["install-deps", "--dry-run", args.browser],
                                text=True, capture_output=True, check=True)
        packages = dependency_packages(result.stdout)
    except (OSError, subprocess.SubprocessError):
        packages = None
    fast = False
    if packages:
        print("BROWSER SETUP: attempting exact dependency install without APT refresh", flush=True)
        try:
            fast = install_cached_dependencies(packages)
        except (OSError, subprocess.SubprocessError) as error:
            print(f"BROWSER SETUP: cache path unavailable: {error}", flush=True)
    if fast:
        print("BROWSER SETUP: existing APT indexes usable", flush=True)
    else:
        print("BROWSER SETUP: standard dependency installer (safe fallback)", flush=True)
        subprocess.run(pw + ["install-deps", args.browser], check=True)
    print(f"BROWSER SETUP: dependency installation {time.monotonic()-start:.1f}s", flush=True)
    # All regression contexts are headless. Chromium's full headed browser is
    # unused; the same pinned headless-shell binary is used as before.
    install = pw + ["install"]
    if args.browser == "chromium":
        install.append("--only-shell")
    subprocess.run(install + [args.browser], check=True)
    print(f"BROWSER SETUP: dependencies and browser {time.monotonic()-start:.1f}s", flush=True)


if __name__ == "__main__":
    main()
