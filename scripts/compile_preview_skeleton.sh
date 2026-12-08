#!/usr/bin/env bash
# Shared preview compiler: same warm-reference and image-integrity gates.
set -eo pipefail
timing_start=$SECONDS
timing_previous=$SECONDS
mark() {
  echo "TIMING $1: $((SECONDS - timing_previous))s (shell total: $((SECONDS - timing_start))s)"
  timing_previous=$SECONDS
}
echo "TIMING: compiler environment ${STCH_TEX_CONTAINER:-native}"

if [ "${STCH_TEX_CONTAINER:-0}" = 1 ]; then
  apk add --no-cache poppler-utils ghostscript
  mark 'apk package installation'
else
  # The hosted Ubuntu image normally has these tools already. Do not silently
  # substitute a partial build: a missing executable triggers container fallback.
  for executable in pdflatex lwarpmk pdftotext pdfinfo pdftocairo gs python3; do
    command -v "$executable" >/dev/null || { echo "Missing native compiler tool: $executable"; exit 1; }
  done
  pdflatex --version | head -1
  mark 'Native TeX tool preflight'
fi
# This preflight must run before restoring old auxiliaries, as in
# the successful three-way warm-start comparison experiment.
pdflatex -interaction=nonstopmode -halt-on-error main.tex > skeleton-pdf.log 2>&1 || { tail -100 skeleton-pdf.log; exit 1; }
mark 'pdflatex'

warm_archive='.stch-warm-aux-cache/state.tar.gz'
warm_used=false
if [ -s "$warm_archive" ] && tar -tzf "$warm_archive" > /dev/null 2>&1; then
  echo 'WARM AUX: previous reference snapshot found; restoring after pdflatex.'
  # The archive was created by this workflow from generated files.
  # Extracting into the working tree reproduces the tested warm start.
  tar -xzf "$warm_archive" -C .
  warm_used=true
  mark 'Restore previous references'
else
  echo 'WARM AUX: no usable previous reference snapshot; use normal two-pass build.'
fi

lwarpmk html1 > skeleton-first.log 2>&1 || { tail -100 skeleton-first.log; exit 1; }
mark 'Lwarp html1 first pass'

needs_second=true
if [ "$warm_used" = true ]; then
  # Conservative check: after one HTML pass, verify that all
  # cached reference auxiliaries agree with the prior converged
  # state. If any changed, a second pass is required.
  if python3 - <<'PYREF'
from pathlib import Path
import sys, tarfile

archive = Path('.stch-warm-aux-cache/state.tar.gz')
suffixes = {'.aux', '.toc', '.lof', '.lot', '.out', '.bbl', '.blg',
            '.idx', '.ind', '.ilg', '.glo', '.gls', '.acn', '.acr',
            '.alg', '.lol', '.nav', '.snm', '.sidetoc', '.bcf'}
# Match the snapshot creator's exclusions. Git pack .idx files
# are not TeX indices, and full-history checkout creates them.
excluded = {'.git', '.github', '.stch-warm-aux-cache', 'site',
            'staging', 'staging-proofs', 'proof-isolate',
            'proof-package', '__pycache__'}
def is_auxiliary(p):
    return (not any(part in excluded for part in p.parts)
            and (p.suffix.lower() in suffixes
                 or p.name.endswith('.run.xml')))

expected = {}
with tarfile.open(archive, 'r:gz') as tar:
    for member in tar.getmembers():
        if member.isfile() and is_auxiliary(Path(member.name)):
            data = tar.extractfile(member)
            if data is not None:
                expected[Path(member.name).as_posix().removeprefix('./')] = data.read()
if not any(name.endswith('_html.aux') for name in expected):
    print('WARM AUX CHECK: missing baseline HTML .aux; second pass required.')
    sys.exit(1)

changed = []
for name, old_bytes in sorted(expected.items()):
    p = Path(name)
    if not p.is_file() or p.read_bytes() != old_bytes:
        changed.append(name)
# Also catch newly created auxiliary files (e.g. new sections).
for p in Path('.').rglob('*'):
    if not p.is_file() or '.stch-warm-aux-cache' in p.parts:
        continue
    if is_auxiliary(p) and p.as_posix() not in expected:
        changed.append(p.as_posix())
if changed:
    print('WARM AUX CHECK: auxiliary files changed after first pass:')
    for name in sorted(set(changed))[:20]:
        print('  ', name)
    sys.exit(1)
print('WARM AUX CHECK: cached reference auxiliaries stable after first pass.')
PYREF
  then
    needs_second=false
  else
    echo 'WARM AUX: reference state changed; taking the normal second pass.'
  fi
fi

if [ "$needs_second" = false ]; then
  # Lwarp's own limages check is an additional correctness gate.
  # A failed check is not ignored: retry via the normal second pass.
  if lwarpmk limages > skeleton-images.log 2>&1; then
    mark 'Lwarp limages (warm single-pass)'
  else
    echo 'WARM AUX: limages requested another pass (or failed); retrying once via normal two-pass sequence.'
    tail -45 skeleton-images.log || true
    needs_second=true
  fi
fi

if [ "$needs_second" = true ]; then
  lwarpmk html1 > skeleton-second.log 2>&1 || { tail -100 skeleton-second.log; exit 1; }
  mark 'Lwarp html1 second pass'
  lwarpmk limages > skeleton-images.log 2>&1 || { tail -100 skeleton-images.log; exit 1; }
  mark 'Lwarp limages (two-pass)'
  echo 'LWARP PATH: two HTML passes (cold start or conservative fallback)'
else
  echo 'LWARP PATH: one HTML pass (warm references verified)'
fi

for attempt in $(seq 1 60); do
  ready=true
  for svg in main-images/*.svg; do
    if [ ! -s "$svg" ] || ! grep -q '</svg>' "$svg"; then ready=false; break; fi
  done
  [ "$ready" = true ] && break
  sleep 1
done
mark 'SVG readiness wait'
for svg in main-images/*.svg; do
  if [ ! -s "$svg" ] || ! grep -q '</svg>' "$svg"; then
    echo "Incomplete SVG: $svg"; exit 1
  fi
done
mark 'SVG integrity check'
lwarpmk html > skeleton-final.log 2>&1 || { tail -100 skeleton-final.log; exit 1; }
mark 'Lwarp final html'
test -s index.html || { echo 'Missing skeleton index.html'; exit 1; }
mark 'Final index.html check'
echo "TIMING SHELL TOTAL: $((SECONDS - timing_start))s"
