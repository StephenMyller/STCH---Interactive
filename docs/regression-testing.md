# Regression testing and expansion safety

## What runs on a feature-branch build

1. Existing compiler verification checks that every authored complete proof
   is present and the registry has been generated from restored source.
2. Node fixtures exercise actual expansion code, including MI, both subclass
   branches, binary proposition invocation, anchor state, and placement.
3. A corpus test automatically discovers every authored full proof in the
   assembled HTML, tests every advertised expansion in each visited state,
   and follows a bounded recursive path (eight states per proof). The corpus
   grows with the generated coverage manifest. It is not exhaustive over all
   possible expansion orders.
4. Structural checks reject disconnected or malformed rewrites, changed
   conclusions, unresolved template placeholders and edits outside the
   selected inference. These are structural checks, **not logical proof
   verification** or a proof of capture-avoiding substitution.
5. The generated static artifact is served on loopback and opened by
   Playwright in Chromium and Firefox. Both exercise the complete MI guide,
   Back, actual expansion links, dependencies, contract, bulk expansion and
   undo at two desktop viewport sizes, plus a narrow-screen fallback.
   Firefox also visits every authored complete proof from the generated
   coverage manifest and exercises a first expandable inference when present.
6. The online preview publishing job requires both the build and browser
   regression matrix to succeed. A failure leaves the prior hosted preview
   intact. Screenshots of the guide and failures are downloadable from the
   workflow run, including failed runs. No publishing token is passed to the
   browser jobs. The production workflow has not been changed.

## Running locally

From the repository root, with the assembled site and staging-coverage.json:

    node scripts/test_explorer_commentary.js --registry
    python -m pip install playwright==1.57.0
    python -m playwright install chromium firefox
    python scripts/test_explorer_browser.py --site site --manifest staging-coverage.json --browser firefox --all-proofs

The browser tests use the exact built HTML, stylesheet, generated registry,
and JavaScript, and require MathJax to load as it does for readers. An
unavailable external MathJax resource can cause a legitimate test failure;
inspect the screenshot/log, rather than automatically weakening assertions.

## Expansion architecture

The discovery layer scans the TeX proof once, producing inference records
with original source spans, formula arguments, and premise branches. Both
ordinary rule matching and proposition matching consume those records.
The transformation layer instantiates the chosen template or special rule
handler, then a common validation boundary checks its replacement.
The UI retains its existing history and rendering responsibilities.

This is an incremental refactor, not a rewrite into a proof assistant.
The next steps are broader explicit fixtures for special rules, capture
and discharge hygiene tests, and stronger registry coverage checks.
Browser tests check observable behaviour and basic geometry, not aesthetic
approval or every possible expansion path. Add cases as new proofs/rules
are introduced. No production merge is implied by a green preview.

The browser job is pinned to Ubuntu 24.04, supported by Playwright 1.57.0.
The compilation workflow continues to use its original runner.
