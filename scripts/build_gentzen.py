#!/usr/bin/env python3
"""Assemble the authored Gentzen JavaScript parts without changing their order.

The .part.js files deliberately share one JavaScript scope. They are SOURCE
sections, not independent browser ES modules. The published gentzen.js is the
unchanged concatenation, so there is no asynchronous loading or import order.
"""

import argparse
import hashlib
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parent.parent
PARTS = ROOT / "scripts" / "gentzen-src"
TARGET = ROOT / "assets" / "gentzen.js"


def digest(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def assemble() -> tuple[bytes, list[str]]:
    manifest = PARTS / "manifest.txt"
    if not manifest.is_file():
        raise ValueError(f"Missing module list: {manifest}")
    names = [name.strip() for name in manifest.read_text(encoding="utf-8").splitlines()
             if name.strip() and not name.lstrip().startswith("#")]
    if len(names) < 2 or len(set(names)) != len(names):
        raise ValueError("Invalid, incomplete, or repeated Gentzen module names")
    expected = set(names)
    actual = {path.name for path in PARTS.glob("*.part.js")}
    if expected != actual:
        raise ValueError(f"Gentzen module mismatch: missing {sorted(expected - actual)}, "
                         f"unlisted {sorted(actual - expected)}")
    fragments = []
    for name in names:
        if Path(name).name != name or not name.endswith(".part.js"):
            raise ValueError(f"Unsafe module filename: {name}")
        contents = (PARTS / name).read_bytes()
        if not contents:
            raise ValueError(f"Empty module: {name}")
        fragments.append(contents)
    return b"".join(fragments), names


def syntax_check(source: bytes) -> None:
    # Node checks the BUNDLED file: individual sections can begin/end within
    # the long-lived expansion IIFE and need not parse as standalone scripts.
    with tempfile.TemporaryDirectory(prefix="stch-gentzen-") as temp:
        temp_file = Path(temp) / "gentzen.js"
        temp_file.write_bytes(source)
        result = subprocess.run(["node", "--check", str(temp_file)],
                                capture_output=True, text=True, check=False)
        if result.returncode:
            raise ValueError("Bundled Gentzen JavaScript is invalid:\n" + result.stderr)


def validate_commentary() -> None:
    """Report authoring issues without blocking a mathematical publication."""
    from collections import Counter
    import re

    anchors, proofs, guides = [], [], []
    for path in sorted((ROOT / "Chapters").rglob("*.tex")):
        source = path.read_text(encoding="utf-8")
        source = re.sub(r"(?<!\\)%[^\n]*", "", source)
        anchors.extend(re.findall(r"\\exploreranchor\s*\{([^{}]*)\}", source))
        proofs.extend(re.findall(r"\\begin\{explorerderivation\}\s*\{([^{}]*)\}", source))
        for mode, key, body in re.findall(
            r"\\begin\{explorercommentary\}\s*(?:\[([^\]]*)\])?\s*\{([^{}]*)\}(.*?)\\end\{explorercommentary\}",
            source, re.S,
        ):
            steps = re.findall(
                r"\\begin\{explorerstep\}\s*(?:\[([^\]]*)\])?\s*\{([^{}]*)\}\s*\{[^{}]*\}(?:[ \t]*\[([^\]]*)\])?", body
            )
            guides.append((mode or "notes", key, steps))
    warnings = []
    for key, count in Counter(anchors).items():
        if not re.fullmatch(r"[a-zA-Z][a-zA-Z0-9_-]*", key) or count != 1:
            warnings.append(f"invalid or repeated authored anchor {key!r}")
    for key, count in Counter(key for _, key, _ in guides).items():
        if count != 1 or proofs.count(key) != 1:
            warnings.append(f"ambiguous or missing full proof for commentary {key!r}")
    for mode, key, steps in guides:
        if mode not in ("notes", "guide"):
            warnings.append(f"unknown commentary mode {mode!r} in {key!r}")
        if not steps:
            warnings.append(f"no commentary steps found for {key!r}")
        for action, anchor, placement in steps:
            if placement not in ("", "auto", "left-of-anchor", "right-of-anchor", "below-tree", "above-tree", "previous"):
                warnings.append(f"unknown commentary placement {placement!r} in {key!r}")
            if action not in ("", "none", "expand", "overview", "remaining", "dependencies", "finish"):
                warnings.append(f"unknown commentary action {action!r} in {key!r}")
            match = re.fullmatch(r"([a-zA-Z][a-zA-Z0-9_-]*)(?::([1-9][0-9]*))?", anchor)
            if anchor != "-" and (not match or match.group(1) not in anchors):
                warnings.append(f"unknown commentary anchor {anchor!r} in {key!r}")
            if mode == "guide" and anchor == "-":
                warnings.append(f"guided step requires a visible-state anchor in {key!r}")
            if mode != "guide" and match and match.group(2):
                warnings.append(f"occurrence count is only used in guide mode in {key!r}")
    for warning in warnings:
        print("COMMENTARY WARNING: " + warning, file=sys.stderr)
    print(f"Commentary: {len(guides)} guide(s), {len(anchors)} authored anchor(s), "
          f"{len(warnings)} warning(s)")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--verify", action="store_true",
                       help="Check the modules reproduce the existing gentzen.js byte for byte")
    group.add_argument("--write", action="store_true",
                       help="Build assets/gentzen.js from the modules for publication")
    args = parser.parse_args()

    try:
        validate_commentary()
    except (OSError, ValueError) as error:
        print(f"COMMENTARY WARNING: {error}", file=sys.stderr)
    content, names = assemble()
    syntax_check(content)
    print(f"Gentzen: {len(names)} modules, {len(content):,} bytes; "
          f"SHA256 {digest(content)}")

    if args.verify:
        if not TARGET.exists():
            raise ValueError(f"Cannot compare: missing original {TARGET}")
        old = TARGET.read_bytes()
        if content != old:
            raise ValueError(
                "SAFETY CHECK FAILED: modules do not reproduce the currently "
                "committed assets/gentzen.js. No files have been changed.\n"
                f"Current file: {digest(old)} ({len(old):,} bytes)\n"
                f"Modules:      {digest(content)} ({len(content):,} bytes)\n"
                "The monolithic file may have changed since the modules were "
                "prepared. Do not overwrite it; regenerate modules from the "
                "latest source first."
            )
        print("PASS: byte-for-byte identical to committed assets/gentzen.js")
    else:
        TARGET.parent.mkdir(parents=True, exist_ok=True)
        TARGET.write_bytes(content)
        print(f"BUILT: {TARGET.relative_to(ROOT)}")


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError) as error:
        print(f"GENTZEN ERROR: {error}", file=sys.stderr)
        sys.exit(1)
