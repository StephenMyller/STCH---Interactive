#!/usr/bin/env python3
"""Install the exact pinned Playwright dependencies, avoiding redundant APT refreshes."""
import argparse
import re
import shlex
import subprocess
import sys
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
        fast = subprocess.run(["sudo", "-n", "apt-get", "install", "-y",
                               "--no-install-recommends", *packages]).returncode == 0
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
