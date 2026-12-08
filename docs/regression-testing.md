# Regression testing and expansion safety

## What runs on a feature-branch build

Every preview still compiles or restores the textbook skeleton, verifies
authored proof placement, resolves references, regenerates the registry,
assembles JavaScript (including its syntax check) and verifies essential
website outputs. These publication integrity checks are never skipped.

The regression planner compares the revision being built with the last
successful preview workflow on the same branch, using the cumulative Git
diff. It logs the basis, paths and chosen scope to the Actions summary.
A failed or cancelled intermediate build cannot silently clear an earlier
untested change. A missing baseline, non-ancestor baseline, unavailable API,
manual dispatch or rerun requests the full suite.

| Change | Node expansion checks | Browser checks |
| --- | --- | --- |
| Documentation or isolated plain prose paragraphs | No | None |
| Homepage/About source with markup or other structural changes | Yes | Chromium, homepage/About/contents only |
| Homepage stylesheet only | No | Chromium, homepage/About/contents only |
| Modified mathematical source with structural changes | Yes | Firefox guide, homepage and every authored proof |
| Shared textbook/Explorer CSS only | No | Full Chromium and Firefox coverage |
| JavaScript, registry builder, new/deleted chapter, workflow, tests or unknown input | Yes | Full Chromium and Firefox coverage |

Mixed changes take the broadest browser scope and the union of Node
requirements. The plain-prose exception is intentionally narrow:
standalone ordinary-text paragraphs outside TeX environments and display
math, without TeX syntax, must be the only differences. Changes involving
inline TeX, labels, macros, theorem environments, or structural formatting
fall back to the mathematical or technical category. This is a conservative
heuristic, not a general semantic LaTeX analysis.

When required, the Node suite checks every registered rule variant and
exercises all advertised expansions in bounded recursive corpus paths.
Structural checks reject disconnected or malformed rewrites, changed
conclusions, unresolved template placeholders and edits outside the selected
inference. This is not a logical proof checker.

Full browser coverage retains the existing complete guide, Back, expansion,
dependencies, contract, bulk expansion and undo at two desktop viewport
sizes, plus the narrow-screen fallback. Firefox also checks every authored
complete proof. Homepage-only mode exercises the existing landing-page,
navigation and separate essay tests at both desktop sizes, without running
the proof engine guide or corpus.

Publication requires a successful build and successful required browser
jobs, or an explicitly planned no-browser run with the browser job skipped.
Failed or cancelled required checks never authorize hosting. Browser jobs
have no publishing token. Screenshots remain available for browser failures.
Production publishing is unchanged. Before merging major feature work,
manually dispatch a full preview against the exact revision to be reviewed.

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
Its setup script reads the pinned CLI's exact dependency list and attempts
to install it with the existing APT indexes; if that fails or the output
format changes, the standard installer refreshes indexes and installs the
complete dependency set. Chromium downloads only the headless shell used
by the tests. The Firefox corpus runs in up to two independent browser
workers after the serial guide, with the same per-proof coverage and failure
checks. Use `--corpus-workers 1` for a serial diagnostic run. Setup and corpus
durations are logged. The compilation workflow continues to use its original
runner and conservative Lwarp reference validation.

## Rule contracts and proof-state safety

The registry audit now tests every registered rule variant, and fails if an
authored derived rule in the dependency index has no matching registration.
Concrete fixtures exercise binder-sensitive rules, while ordinary rules
exercise their authored schemas. Run `node scripts/test_expansion_rules.js`
after generating the registry. The 32-entry baseline includes CB identity
intro/elimination, subclass transitivity, and scoped transitivity/downward
closure introduction. The scoped registration convention accepts one or two
schematic discharge classes and explicitly lists every eigenvariable.

Matching uses a family-specific dispatch table and a shared premise graft.
Reversed displayed premises do not change the order of the underlying
primitive inference. Whole class-term substitutions conservatively reject
possible capture; duplicated premise branches preserve open assumption tags
and freshen locally discharged tags. The original source and dependency
trace are not replaced until a candidate has passed structural checks.
A pure history transition manages snapshots; a failed redraw restores the
previous source, provenance, camera and existing proof DOM where possible.

Corpus runs now write `expansion-benchmark.json` and a workflow-summary
table containing sample counts, median/p95/maximum times, source size and
registry size. This is a comparable diagnostic across revisions, not a
hard timing gate on variable hosted hardware. Browser rendering performance
is not measured by this benchmark. The artifact is retained for 30 days.

Remaining limitations: the matcher is not a full binder-aware parser, not
a logical proof checker, and the corpus explores bounded paths rather than
all expansion orders. In particular, a new valid formula syntax can require
a new matcher/fixture. Retain the fail-closed approach rather than accepting
unsupported instances by guessing.

## Recursive expansion coverage

Every checked candidate's **output** is now audited for all registered
inference occurrences, not just the original authored source. An available
expansion must not silently introduce an unexpandable registered rule or
proposition. The audit still follows bounded paths rather than exhaustively
enumerating the exponential set of possible expansion orders. The explicit
CB membership introduction → Membership Law → Restricted Membership
Specification chain is a separate required regression, and preserves the
actual authored proposition templates and their defining-principle citations.

## Contextual sidebar workspace

At desktop widths, open cards have document-relative vertical positions.
Opening prioritizes the natural text anchor, then minimizes existing card
displacement. Dragging preserves vertical order and propagates collisions,
stopping at workspace bounds. If the total card heights cannot fit, the
workspace extends the document. Closing leaves remaining cards in place.
Drag a header or grip; arrow keys, Page Up/Down, Home (return to context)
and End (lower boundary) also work on the grip. Narrow screens stack cards
in the existing drawer (the homepage uses inline cards). Proof launcher
ordinals remain tied to authored DOM order.

`node scripts/test_context_panel_layout.js` exercises the pure solver.
Browser coverage checks multiple authored derivations, real controls,
independent launchers, bounded movement, dragging and closing.


### Authoring Default Vertical Placement

The first two optional arguments of the existing sidebar environment are
unchanged (horizontal shift and full Explorer ID). Two further optional
arguments control the initial vertical alignment:

```latex
\begin{formalderivation}[0rem][my-proof-id][center][-1rem]
    % existing derivation
\end{formalderivation}
```

- auto (default): align the panel's header separator with the top of
  the associated theorem or derived rule; if only a prose proof is
  immediately associated, align to its top. Otherwise use the existing
  visual alignment against the contextual anchor.
- top: align the header separator with the theorem/rule top, falling
  back to the proof or contextual anchor.
- proof: prefer the prose proof's top rather than the theorem statement.
- center: center the entire panel against the associated prose proof
  (or theorem/rule when there is no prose proof). On Home, center against
  the full explanatory paragraph block.
- visual: align the derivation's visible math with the contextual anchor
  as before.

For a partial proof placed immediately after its corresponding paragraph
inside a prose proof, use `\begin{formalderivation}[0rem][sidebar-only]`.
Each excerpt receives an independent contextual symbol; it has no
individual Explorer launcher. Supply the complete connected proof in the
usual `explorerderivation` with the result's label as its ID. Its microscope
then appears in the statement heading. The reserved value `sidebar-only`
is not an Explorer proof ID.

The last optional argument is a signed CSS length, e.g. 1rem or -12px.
Positive values move the panel down. The collision solver and workspace
bounds still apply; manual placement takes precedence after opening.
These settings affect the web presentation, not the mathematics.

Illustrations start closed on every screen width. Readers open them using
the picture symbol in the associated paragraph; resizing never opens a
closed illustration. The homepage proof demonstration is unaffected.
Derived-rule placement also recognizes ordinary explanatory paragraphs
between the rule and its formal justification, stopping at section boundaries
or earlier sidebar derivations. Automatic placements are recomputed from
absolute anchors when the page reflows, including after Home's CSS loads.

### Minimal derivation controls

Formal derivations use a small, unboxed inference-tree symbol instead of a
separate text-button row. When a theorem or rule is associated with a
sidebar derivation, the symbol is placed at the right of that statement's
existing heading. Otherwise it is placed in the associated proof/prose
paragraph (with a standalone fallback only if no suitable host exists).
The symbol retains a Show/Hide accessible name, a tooltip and aria-expanded;
its active state replaces the old grey proof highlight. Homepage placement
is deliberately centered on the explanatory passage. The established
vertical alignment modes and offsets remain available. Standalone full
Explorer links and illustration/note controls are unchanged.

Illustrations use the same contextual-control rail as unnumbered formal
derivations, with a picture symbol instead of an inference tree. Existing
LaTeX illustration references remain the source of the association, but
are rendered as ordinary text with one symbol per referring paragraph.
Repeated references share open/closed state. On wide screens the initial
upper delimiter aligns with the associated paragraph rather than centering
an illustration that may be taller than that paragraph. Collisions still
apply. The homepage demonstration retains its centered placement.

## Inline mathematics typography

After MathJax's startup, the shared manuscript typesetting pass wraps an
inline formula together with directly adjacent punctuation, brackets and
lexical affixes (such as the suffix in `\\(\\subseteq\\)-E`). The original
MathJax element and text are moved, not regenerated, and all whitespace
outside the unit is retained. The wrapper is an inline, nonbreaking box;
normal paragraph justification and hyphenation remain available. Existing
whole-formula inline links and emphasis are preserved. Display equations
and proof trees are excluded, except for prose in authored derivation
notes. Dynamically rendered dependency prose invokes the same pass via
the inline-math-ready event.

Browser regression fixtures verify the generated manuscript, opening
and closing punctuation, inference-label suffixes, ordinary spaces,
preserved links and display math, repeated application and actual line
wrapping. Long SVG formulas remain intrinsically unbreakable; this pass
does not attempt to redesign MathJax's mathematical line breaking.

Standalone Explorer microscope links and contextual derivation buttons
share the same heading and prose-control placement helpers. The browser
suite checks the actual result headings for all eight current standalone
proofs, verifies return anchors and alignment, and rejects stray
standalone launcher rows on those pages. Sidebar-linked proofs continue
to use their existing sidebar launcher; homepage launchers retain their
dedicated heading placement.

### Reducing setup and prose-edit costs

Preview keeps the exact reference-stability check, image-integrity check,
proof-placement checks, and the same browser and Node test assertions.
A cache miss first tries a smaller, separately cached native TeX Live 2026
installation. Its package list is in `.github/texlive-preview-packages.txt`;
the installer is pinned to a commit. Exact native cache hits do not contact
CTAN. The native compiler operates in a temporary manuscript copy, so failure
falls back to the known full TeX Live container without partial files.
If a first-use native probe fails and the full fallback succeeds, cache a
small failure marker to avoid reinstalling TeX on every later edit.
The workflow's manual `compiler` choice can explicitly retry native or
force the verified container; either choice rebuilds the skeleton.
The preview skeleton cache has a new namespace including the compiler script
and package list; the rolling reference snapshot is still validated against
the first HTML pass. Production's existing compiler is unchanged.

Browser jobs retain the pinned Playwright release and exact system dependency
list. Cache only downloaded APT archives (not installed system libraries),
keyed by browser, OS, runner image and installer script; reuse compatible
archives across runner-image versions. APT still resolves and installs the
packages normally. The standard Playwright dependency installer remains the
fallback. The browser binary itself was fast to download and is not cached.

Ordinary prose outside proof/result environments may contain unchanged inline
math and simple cross-references without triggering the browser corpus.
The inline formulas and structure must be unchanged; Node expansion checks
still run for these reference-aware edits. Reader-facing dependency help
string changes also run Node checks without browsers. Unknown changes,
changes inside proof environments, modified math, labels, or structural
commands retain the existing conservative test modes. A manual preview
dispatch or rerun still exercises the entire suite.
