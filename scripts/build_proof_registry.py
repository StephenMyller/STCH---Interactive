#!/usr/bin/env python3
r"""Build Proof Explorer v1.1 registry from explicitly annotated LaTeX rules.

Supports unary, binary, locally discharged assumptions, and subderivation rules, with arbitrary branching in
justifications provided each schematic premise appears once as either a direct
AxiomC leaf or a numbered assumption line (AxiomC/RightLabel/UnaryInfC).
Other leaves (e.g. locally discharged assumptions) are preserved.

For a discharge rule, use:
% proof-explorer-expansion: rule:subset-i; vars=A,B,a; fresh=x; kind=subproof; discharge=n; eigen=a
The defining tree must contain a single conventional dotted schematic subproof:
  AxiomC{} / RightLabel{n} / UnaryInfC{assumption} / noLine /
  UnaryInfC{vdots} / noLine / UnaryInfC{premise}.
The engine checks the selected discharge assumption and conservatively rejects
applications if the eigenvariable occurs in other assumption leaves.

Annotation immediately before a formalderivation:
% proof-explorer-expansion: rule:set-I; vars=a,A; fresh=B

Assumption labels and discharge tags may appear in plain text, \( ... \), or
$...$. These forms are compared semantically, without requiring edits to the
LaTeX source; the original typesetting is preserved when labels are renamed.

This is a proof-exploration tool, NOT a general proof checker.
Direction-sensitive proposition extraction is opt-in and structurally conservative.
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "assets" / "proof-rules.json"

DERIVED = re.compile(
    r"\\begin\s*\{derivedrule\}(?:\[([^\]]+)\])?(.*?)\\end\s*\{derivedrule\}", re.S
)
ANNOTATION = re.compile(r"^[ \t]*%[ \t]*proof-explorer-expansion:[ \t]*([^\n\r]+)$", re.M)
ALIAS_ANNOTATION = re.compile(
    r"^[ \t]*%[ \t]*proof-explorer-alias:[ \t]*(rule:[\w:.-]+);[ \t]*proposition=(prop:[\w:.-]+)[ \t]*$", re.M
)
PROP_ANNOTATION = re.compile(r"^[ \t]*%[ \t]*proof-explorer-proposition:[ \t]*([^\n\r]+)$", re.M)
PROPOSITION = re.compile(r"\\begin\s*\{proposition\}(?:\[[^\]]*\])?(.*?)\\end\s*\{proposition\}", re.S)
TREE = re.compile(r"\\begin\s*\{prooftree\}(.*?)\\end\s*\{prooftree\}", re.S)
COMMAND = re.compile(
    r"\\(AxiomC|UnaryInfC|BinaryInfC|TrinaryInfC|QuaternaryInfC|QuinaryInfC|"
    r"RightLabel|RL|LeftLabel|LL|dashedLine|solidLine|noLine|insertBetweenHyps)\b"
)
ARITIES = {"UnaryInfC": 1, "BinaryInfC": 2, "TrinaryInfC": 3,
           "QuaternaryInfC": 4, "QuinaryInfC": 5}
NUMBER_INDEX = re.compile(
    r'<script\s+id="gentzen-reference-index"\s+type="application/json">(.*?)</script>', re.S
)
REF = re.compile(r"\\ref\s*\{\s*([^{}\s]+)\s*\}")
HYPERREF = re.compile(r"\\hyperref\s*\[\s*([^\[\]\s]+)\s*\]\s*\{([^{}]*)\}")
VARNAME = re.compile(r"[A-Za-z](?:_\{?[0-9]+\}?)?\Z")


def error(message: str) -> None:
    raise ValueError(message)


def braced(text: str, offset: int) -> tuple[str, int]:
    i = offset
    while i < len(text) and text[i].isspace():
        i += 1
    if i >= len(text) or text[i] != "{":
        error(f"Expected braced argument near: {text[offset:offset + 70]!r}")
    start = i + 1
    depth = 1
    i += 1
    while i < len(text):
        if text[i] == "\\" and i + 1 < len(text) and text[i + 1] in "{}":
            i += 2
            continue
        if text[i] == "{":
            depth += 1
        elif text[i] == "}":
            depth -= 1
            if depth == 0:
                return text[start:i], i + 1
        i += 1
    error("Unclosed braced argument in prooftree")


def commands(tree: str):
    """Read bussproofs commands in order, retaining source offsets."""
    pos = 0
    result = []
    while match := COMMAND.search(tree, pos):
        op = match.group(1)
        if op in ("dashedLine", "solidLine", "noLine"):
            result.append({"op": op, "arg": None, "start": match.start(), "end": match.end()})
            pos = match.end()
        else:
            arg, pos = braced(tree, match.end())
            result.append({"op": op, "arg": arg, "start": match.start(), "end": pos})
    return result


# The preamble defines \Unique as \mathop{\exists^{\leq 1}}.
# Only normalize this specific operator: other \mathop forms keep their meaning.
_WEAK_UNIQUENESS = re.compile(
    r'\\exists\s*\^\s*(?:\{\s*\\(?:leqslant|leq|le)\s*1\s*\}|\\(?:leqslant|leq|le)\s*1)'
)
_MATHOP_UNIQUENESS = re.compile(r'\\mathop\s*\{\s*\\Unique\s*\}')


def canonical_uniqueness(tex: str) -> str:
    return _MATHOP_UNIQUENESS.sub(
        lambda _match: r'\Unique',
        _WEAK_UNIQUENESS.sub(lambda _match: r'\Unique', tex),
    )


def canon(tex: str) -> str:
    tex = tex.strip()
    if tex.startswith(r"\(") and tex.endswith(r"\)"):
        tex = tex[2:-2]
    return re.sub(r"\s+", "", canonical_uniqueness(tex))


# A label is metadata, not a formula. Its comparison must be independent of
# whether an author types a component as plain text, $...$, or \(...\).
# Keep the source offsets so number substitutions preserve the authored TeX.
_LABEL_MARKUP = re.compile(r'\\\(|\\\)|\\\[|\\\]|\$|\s+')


def label_projection(label: str):
    """Return (semantic label, raw offset of each retained character)."""
    chars, offsets = [], []
    pos = 0
    for match in _LABEL_MARKUP.finditer(label):
        for i in range(pos, match.start()):
            chars.append(label[i])
            offsets.append(i)
        pos = match.end()
    for i in range(pos, len(label)):
        chars.append(label[i])
        offsets.append(i)
    return ''.join(chars), offsets


# These two propositional rules use Greek formula metavariables in the
# textbook, while the browser rule matcher expects single-letter formula
# metavariables. Convert only their registry entries, never the printed TeX.
_GREEK_FORMULA_RULES = {'rule:nc', 'rule:iff-sym'}

def rule_formula_metavariables(tex: str) -> str:
    return tex.replace(r'\varphi', ' P').replace(r'\psi', ' Q')


def label_key(label: str | None) -> str:
    """Compare labels independent of math-mode and uniqueness typography."""
    key = canonical_uniqueness(label_projection(label or '')[0])
    cb = re.sub(r'\\(?:mathrm|text)\{([^{}]*)\}', r'\1', key)
    cb = re.sub(r'\{(\\in|=)\}', r'\1', cb)
    cb = re.sub(r'_\{([12])\}', r'_\1', cb)
    return cb if re.fullmatch(r'B?CB(?:\\in|=)-(?:I|E)(?:_[12])?', cb) else key


def rewrite_label_tokens(label: str, mapping: dict[str, str]) -> str:
    """Rewrite only assumption tokens, preserving the rest of the label verbatim.

    This handles a stand-alone assumption number and any numeric discharge
    suffix, even with separate math wrappers around each number or around
    the complete label.
    """
    normalized, offsets = label_projection(label)
    if re.fullmatch(r'[1-9]\d*', normalized):
        selected = [(0, len(normalized))]
    else:
        suffix = re.search(r',([1-9]\d*(?:,[1-9]\d*)*)$', normalized)
        selected = [(suffix.start(1) + m.start(), suffix.start(1) + m.end())
                    for m in re.finditer(r'[1-9]\d*', suffix.group(1))] if suffix else []
    edits = []
    for start, end in selected:
        old = normalized[start:end]
        if old in mapping and mapping[old] != old:
            edits.append((offsets[start], offsets[end - 1] + 1, mapping[old]))
    for start, end, text in reversed(edits):
        label = label[:start] + text + label[end:]
    return label


def rewrite_schematic_discharge(label: str, tag: str, replacement: str):
    """Replace a final schematic discharge tag without disturbing math mode."""
    normalized, offsets = label_projection(label)
    suffix = ',' + tag
    if not normalized.endswith(suffix):
        return label, False
    start = len(normalized) - len(tag)
    return (label[:offsets[start]] + replacement + label[offsets[-1] + 1:], True)


def parse_tree(tree: str, location: str):
    """Parse stack layout and retain all AxiomC leaves (including assumptions)."""
    stack = []
    pending_label = None
    leaves = []
    for cmd in commands(tree):
        op, arg = cmd["op"], cmd["arg"]
        if op in ("RightLabel", "RL"):
            pending_label = arg.strip()
        elif op == "AxiomC":
            leaf = {"formula": arg, "children": [], "label": None}
            leaves.append((leaf, cmd))
            stack.append(leaf)
            pending_label = None
        elif op in ARITIES:
            arity = ARITIES[op]
            if len(stack) < arity:
                error(f"{location}: malformed prooftree (not enough premises for {op})")
            children = stack[-arity:]
            del stack[-arity:]
            stack.append({"formula": arg, "children": children, "label": pending_label})
            pending_label = None
    if len(stack) != 1:
        error(f"{location}: prooftree does not form exactly one tree")
    return stack[0], leaves


def schema_from(tree: str, location: str):
    root, _ = parse_tree(tree, location)
    premises = root["children"]
    if len(premises) not in (1, 2, 3) or any(node["children"] for node in premises):
        error(f"{location}: supports only one-step unary/binary/ternary rule schemata")
    return [node["formula"] for node in premises], root["formula"], root["label"]


def stub_in(tree: str, location: str):
    """Recognize the user's standard dotted subderivation as a single unit.

    This is an intentionally explicit, narrow source convention. A structural
    schema cannot be recovered from an arbitrary prooftree with ellipses.
    """
    cmds = commands(tree)
    names = [cmd["op"] for cmd in cmds]
    pattern = ["AxiomC", "RightLabel", "UnaryInfC", "noLine",
               "UnaryInfC", "noLine", "UnaryInfC"]
    matches = []
    for i in range(len(cmds) - len(pattern) + 1):
        block = cmds[i:i + len(pattern)]
        if ([cmd["op"] for cmd in block] == pattern
                and canon(block[0]["arg"]) == ""
                and canon(block[4]["arg"]) in (r"\vdots", r"\cdots")):
            matches.append({
                "start": block[0]["start"], "end": block[-1]["end"],
                "assumption": block[2]["arg"],
                "premise": block[6]["arg"],
                "tag": label_key(block[1]["arg"]),
            })
    if len(matches) != 1:
        error(f"{location}: subproof rule needs exactly one dotted schematic "
              "subderivation with a numbered assumption")
    return matches[0]


def schema_from_subproof(tree: str, tag: str, location: str):
    stub = stub_in(tree, location)
    if stub["tag"] != tag:
        error(f"{location}: schematic assumption tag must be {tag!r}")
    root, _ = parse_tree(tree, location)
    if len(root["children"]) != 1 or canon(root["children"][0]["formula"]) != canon(stub["premise"]):
        error(f"{location}: subproof schema must be one introduction step "
              "from the dotted subderivation")
    if not label_key(root["label"]).endswith("," + tag):
        error(f"{location}: final rule label must end with ', {tag}'")
    return [stub["premise"]], root["formula"], root["label"], stub["assumption"]


def proof_template_subproof(tree: str, premise: str, assumption: str,
                            conclusion: str, tag: str, location: str):
    root, _ = parse_tree(tree, location)
    if canon(root["formula"]) != canon(conclusion):
        error(f"{location}: justification does not end in rule conclusion")
    stub = stub_in(tree, location)
    if (canon(stub["premise"]) != canon(premise)
            or canon(stub["assumption"]) != canon(assumption)
            or stub["tag"] != tag):
        error(f"{location}: justification dotted subproof differs "
              "from the derived-rule schema")

    # Replace the whole schematic dotted branch, not merely its last formula.
    # The actual application supplies the complete proof, including assumptions.
    edits = [(stub["start"], stub["end"], "@@PE_PREMISE_0@@")]
    discharge_count = 0
    for cmd in commands(tree):
        if cmd["op"] not in ("RightLabel", "RL") or cmd["start"] < stub["end"]:
            continue
        new_label, replaced = rewrite_schematic_discharge(
            cmd["arg"], tag, "@@PE_DISCHARGE@@")
        if replaced:
            old = tree[cmd["start"]:cmd["end"]]
            edits.append((cmd["start"], cmd["end"],
                          old.replace("{" + cmd["arg"] + "}", "{" + new_label + "}", 1)))
            discharge_count += 1
    if discharge_count != 1:
        error(f"{location}: expected exactly one inference label discharging "
              f"assumption {tag!r}; found {discharge_count}")
    result = tree
    for start, end, replacement in sorted(edits, reverse=True):
        result = result[:start] + replacement + result[end:]
    return result


def scoped_stub(tree: str, tags: list[str], location: str):
    """Recognize the explicit one/two-assumption dotted-branch convention."""
    cmds = commands(tree)
    count = len(tags)
    if len(cmds) < 3 * count + 5:
        error(f"{location}: incomplete scoped schematic branch")
    assumptions = []
    for i, tag in enumerate(tags):
        block = cmds[3*i:3*i+3]
        if ([cmd["op"] for cmd in block] != ["AxiomC", "RightLabel", "UnaryInfC"]
                or canon(block[0]["arg"]) or label_key(block[1]["arg"]) != tag):
            error(f"{location}: expected schematic assumption {tag}")
        assumptions.append(block[2]["arg"])
    stub = cmds[3*count:3*count+4]
    expected = ["noLine", "UnaryInfC" if count == 1 else "BinaryInfC",
                "noLine", "UnaryInfC"]
    if ([cmd["op"] for cmd in stub] != expected
            or canon(stub[1]["arg"]) not in (r"\vdots", r"\cdots")):
        error(f"{location}: expected a single dotted scoped subderivation")
    return dict(start=cmds[0]["start"], end=stub[-1]["end"],
                assumptions=assumptions, premise=stub[-1]["arg"])


def scoped_schema(tree: str, tags: list[str], location: str):
    stub = scoped_stub(tree, tags, location)
    root, _ = parse_tree(tree, location)
    if (len(root["children"]) != 1
            or canon(root["children"][0]["formula"]) != canon(stub["premise"])
            or not label_key(root["label"]).endswith("," + ",".join(tags))):
        error(f"{location}: scoped schema does not close its declared branch")
    return [stub["premise"]], root["formula"], root["label"], stub["assumptions"]


def scoped_template(tree: str, schema: dict, tags: list[str], location: str):
    stub = scoped_stub(tree, tags, location)
    root, _ = parse_tree(tree, location)
    if (canon(root["formula"]) != canon(schema["conclusion"])
            or canon(stub["premise"]) != canon(schema["premises"][0])
            or [canon(x) for x in stub["assumptions"]] !=
                [canon(x) for x in schema["assumptions"]]):
        error(f"{location}: scoped justification does not agree with schema")
    edits = [(stub["start"], stub["end"], "@@PE_PREMISE_0@@")]
    counts = dict.fromkeys(tags, 0)
    for cmd in commands(tree):
        if cmd["op"] not in ("RightLabel", "RL") or cmd["start"] < stub["end"]:
            continue
        label = cmd["arg"]
        for tag in tags:
            updated, replaced = rewrite_schematic_discharge(
                label, tag, "@@PE_DISCHARGE_" + tag + "@@")
            if replaced:
                label = updated
                counts[tag] += 1
        if label != cmd["arg"]:
            edits.append((cmd["start"], cmd["end"],
                          tree[cmd["start"]:cmd["end"]].replace(
                              "{" + cmd["arg"] + "}", "{" + label + "}", 1)))
    if any(value != 1 for value in counts.values()):
        error(f"{location}: each scoped assumption must be discharged exactly once")
    result = tree
    for start, end, replacement in sorted(edits, reverse=True):
        result = result[:start] + replacement + result[end:]
    if r"\vdots" in result or r"\cdots" in result:
        error(f"{location}: unresolved schematic subderivation")
    return result


def annotation(raw: str, location: str):
    chunks = [part.strip() for part in raw.split(";")]
    key = chunks[0]
    if not re.fullmatch(r"rule:[\w:.-]+", key):
        error(f"{location}: invalid rule identifier {key!r}")
    options = {}
    for chunk in chunks[1:]:
        if "=" not in chunk:
            error(f"{location}: expected key=value metadata after ';'")
        option, value = [part.strip() for part in chunk.split("=", 1)]
        if option in options:
            error(f"{location}: duplicate metadata {option}")
        options[option] = value
    kind = options.get("kind", "ordinary")
    mode = options.get("mode")
    if kind not in ("restricted", "unique", "builder") and not options.get("vars"):
        error(f"{location}: specify schematic vars (e.g. vars=A,B,C)")
    if any(k not in ("vars", "fresh", "kind", "discharge", "eigen", "locals", "mode") for k in options):
        error(f"{location}: unknown annotation field")
    vars_ = [part.strip() for part in options.get("vars", "").split(",") if part.strip()]
    fresh = [part.strip() for part in options.get("fresh", "").split(",") if part.strip()]
    names = vars_ + fresh
    if len(names) != len(set(names)) or any(not VARNAME.fullmatch(name) for name in names):
        error(f"{location}: variables must be distinct single symbols, optionally subscripted")
    if kind not in ("ordinary", "subproof", "scoped", "restricted", "unique", "builder"):
        error(f"{location}: unsupported expansion kind {kind!r}")
    tag = options.get("discharge")
    eigen = options.get("eigen")
    if kind == "subproof" and (not tag or not re.fullmatch(r"[A-Za-z0-9]+", tag)):
        error(f"{location}: kind=subproof requires a single discharge marker, e.g. discharge=n")
    if kind == "subproof" and eigen not in vars_:
        error(f"{location}: kind=subproof requires eigen= naming a schematic variable")
    if kind == "scoped":
        tags = (tag or "").split(",")
        eigens = (eigen or "").split(",")
        if (len(tags) not in (1, 2) or len(set(tags)) != len(tags)
                or any(not re.fullmatch(r"[A-Za-z0-9]+", item) for item in tags)):
            error(f"{location}: scoped rule requires one or two distinct discharge markers")
        if (not eigens or len(eigens) != len(set(eigens))
                or any(item not in vars_ for item in eigens)):
            error(f"{location}: scoped rule requires distinct schematic eigenvariables")
    if kind == "restricted":
        if mode not in ("forall-i", "forall-e", "exists-i", "exists-e"):
            error(f"{location}: restricted rule needs mode=forall-i/forall-e/exists-i/exists-e")
        if tag or eigen or vars_ or fresh or options.get("locals"):
            error(f"{location}: restricted annotations require only kind=restricted and mode=...")
    elif kind == "builder":
        if mode not in ("membership-i", "membership-e", "identity-i", "identity-e",
                        "bounded-i", "bounded-e1", "bounded-e2"):
            error(f"{location}: class-builder rule needs mode=membership-i/membership-e/identity-i/identity-e")
        if tag or eigen or vars_ or fresh or options.get("locals"):
            error(f"{location}: builder annotations require only kind=builder and mode=...")
    elif kind == "unique":
        if mode not in ("intro", "elim", "atmost-intro"):
            error(f"{location}: unique-quantifier rule requires mode=intro/elim/atmost-intro")
        if tag or eigen or vars_ or fresh or options.get("locals"):
            error(f"{location}: unique-quantifier annotations require only kind=unique and mode=...")
    elif mode:
        error(f"{location}: mode=... is reserved for special quantifier rules")
    if kind not in ("subproof", "scoped") and (tag or eigen):
        error(f"{location}: discharge=/eigen= require a subproof or scoped rule")
    locals_ = [item.strip() for item in options.get("locals", "").split(",") if item.strip()]
    if any(not re.fullmatch(r"[1-9][0-9]*", n) for n in locals_) or len(set(locals_)) != len(locals_):
        error(f"{location}: locals must be distinct positive assumption numbers")
    return key, vars_, fresh, kind, tag, eigen, locals_, mode


def reference_index():
    for page in sorted(ROOT.glob("*.html")):
        if page.name == "main_html.html":
            continue
        match = NUMBER_INDEX.search(page.read_text(encoding="utf-8"))
        if match:
            return json.loads(match.group(1))
    error("No gentzen-reference-index found in generated HTML. Run reference resolution first.")


def appendix_section_reference(label: str, title: str, targets: dict):
    """Resolve an appendix heading, which is not indexed as a theorem.

    The published reference index records numbered mathematical results, not
    necessarily section headings. Obtain the link from the actual Lwarp anchor
    and the letter from the generated table of contents. Never guess a page.
    """
    from html.parser import HTMLParser
    from html import unescape
    from urllib.parse import urlsplit

    if label in targets:
        return targets[label]

    pages = sorted(p for p in ROOT.glob('*.html') if p.name != 'main_html.html')
    anchor = re.compile(r'<a\b[^>]*\bid\s*=\s*["\']' + re.escape(label) +
                        r'["\'][^>]*>', re.I | re.S)
    matches = [p.name for p in pages if anchor.search(p.read_text(encoding='utf-8'))]
    if len(matches) != 1:
        error('Appendix section anchor ' + label + ' found on ' + str(len(matches)) +
              ' generated HTML pages; check whether the LaTeX label was ' +
              'compiled into the skeleton and appears exactly once.')
    filename = matches[0]

    class TocLinkReader(HTMLParser):
        def __init__(self):
            super().__init__(convert_charrefs=True)
            self.inside_link = False
            self.parts = []
            self.found = []
        def handle_starttag(self, tag, attrs):
            if tag == 'a':
                href = dict(attrs).get('href', '')
                self.inside_link = (urlsplit(href).path.split('/')[-1] == filename)
                self.parts = []
        def handle_endtag(self, tag):
            if tag == 'a' and self.inside_link:
                self.found.append(''.join(self.parts))
                self.inside_link = False
        def handle_data(self, data):
            if self.inside_link:
                self.parts.append(data)

    # The table of contents is Lwarp's authoritative displayed numbering.
    for toc in [ROOT / 'index.html', *pages]:
        if not toc.exists():
            continue
        links = TocLinkReader()
        links.feed(toc.read_text(encoding='utf-8'))
        for raw in links.found:
            visible = re.sub(r'\s+', ' ', unescape(raw)).strip()
            if title.lower() not in visible.lower():
                continue
            number = re.match(r'^([A-Z])(?:\s|$)', visible)
            if number:
                return number.group(1), filename

    error('Found the appendix anchor ' + label + ' in ' + filename +
          ', but could not read its letter from the generated contents.')


def resolve_label(tex: str, targets, location: str):
    def ref(match):
        label = match.group(1)
        if label not in targets:
            error(f"{location}: unresolved reference {label}")
        number, filename = targets[label]
        return rf"\href{{{filename}#{label}}}{{{number}}}"
    def hyperref(match):
        label, caption = match.groups()
        if label not in targets:
            error(f"{location}: unresolved numbered reference {label}")
        _, filename = targets[label]
        return rf"\href{{{filename}#{label}}}{{{caption}}}"
    return HYPERREF.sub(hyperref, REF.sub(ref, tex))


def proof_template(tree: str, premises: list[str], conclusion: str, location: str):
    r"""Identify premise attachment points without changing the authored proof.

    Each schematic premise must appear exactly once in either form:
      (1) a direct \AxiomC{formula} leaf, or
      (2) a numbered assumption line
          \AxiomC{} \RightLabel{number} \UnaryInfC{formula}.

    Local temporary assumptions (such as a\in A in subset introduction)
    are preserved and are not treated as schematic premise slots.
    """
    root, _ = parse_tree(tree, location)
    if canon(root["formula"]) != canon(conclusion):
        error(f"{location}: justification must end in the schematic rule conclusion")
    if len({canon(p) for p in premises}) != len(premises):
        error(f"{location}: identical premise formulas are ambiguous in v0.6")

    cmds = commands(tree)
    replacements = []
    for i, premise in enumerate(premises):
        direct, numbered = [], []
        for j, cmd in enumerate(cmds):
            if cmd["op"] != "AxiomC":
                continue
            if canon(cmd["arg"]) == canon(premise):
                direct.append((cmd["start"], cmd["end"]))
            if (canon(cmd["arg"]) == "" and j + 2 < len(cmds)
                    and cmds[j + 1]["op"] in ("RightLabel", "RL", "LeftLabel", "LL")
                    and cmds[j + 2]["op"] == "UnaryInfC"
                    and canon(cmds[j + 2]["arg"]) == canon(premise)):
                numbered.append((cmd["start"], cmds[j + 2]["end"]))
        # Only the two formula-level congruence registrations deliberately
        # distinguish a direct external premise from numbered local assumptions
        # of the same formula. Keep all other rule registrations unchanged.
        matches = (direct if location in _GREEK_FORMULA_RULES and direct
                   else direct + numbered)
        if len(matches) != 1:
            error(f"{location}: premise {i+1} has {len(matches)} attachment points; "
                  "requires exactly one direct premise leaf or numbered assumption line")
        start, end = matches[0]
        replacements.append((start, end, f"@@PE_PREMISE_{i}@@"))

    template = tree
    for start, end, marker in sorted(replacements, reverse=True):
        template = template[:start] + marker + template[end:]
    return template


def freshen_local_template_labels(template: str, labels: list[str], location: str):
    """Freshen numbered local assumptions and discharge sites in any math style."""
    if not labels:
        return template
    local = set(labels)
    assumptions = {tag: 0 for tag in local}
    discharges = {tag: 0 for tag in local}
    edits = []
    for cmd in commands(template):
        if cmd["op"] not in ("RightLabel", "RL", "LeftLabel", "LL"):
            continue
        arg = cmd["arg"]
        key = label_key(arg)
        if key in local:
            assumptions[key] += 1
        else:
            for tag in discharge_numbers(arg):
                if tag in local:
                    discharges[tag] += 1
        updated = rewrite_label_tokens(
            arg, {tag: f"@@PE_LOCAL_{tag}@@" for tag in local})
        if updated != arg:
            old = template[cmd["start"]:cmd["end"]]
            edits.append((cmd["start"], cmd["end"],
                          old.replace("{" + arg + "}", "{" + updated + "}", 1)))
    for tag in local:
        if assumptions[tag] < 1 or discharges[tag] != 1:
            error(f"{location}: local assumption {tag} must appear at least once "
                  f"as an assumption and once as a discharge "
                  f"(found {assumptions[tag]} and {discharges[tag]})")
    for start, end, replacement in sorted(edits, reverse=True):
        template = template[:start] + replacement + template[end:]
    return template


def proposition_annotation(raw: str, location: str):
    """Opt-in registration, one line before the canonical formalderivation."""
    parts = [part.strip() for part in raw.split(';')]
    key = parts[0]
    if not re.fullmatch(r"prop:[\w:.-]+", key):
        error(f"{location}: invalid proposition identifier {key!r}")
    options = {}
    for part in parts[1:]:
        if '=' not in part:
            error(f"{location}: expected key=value after ';'")
        name, value = [field.strip() for field in part.split('=', 1)]
        if name in options or name not in ('vars', 'fresh'):
            error(f"{location}: unknown or duplicate proposition field {name!r}")
        options[name] = value
    if not options.get('vars'):
        error(f"{location}: proposition needs vars=A,B (schematic variables)")
    vars_ = [part.strip() for part in options['vars'].split(',') if part.strip()]
    fresh = [part.strip() for part in options.get('fresh', '').split(',') if part.strip()]
    if (any(not VARNAME.fullmatch(name) for name in vars_ + fresh)
            or len(vars_ + fresh) != len(set(vars_ + fresh))):
        error(f"{location}: invalid or repeated proposition variables")
    return key, vars_, fresh


def nodes_with_spans(tree: str, location: str):
    """Parse the existing proof stack and preserve source spans for grafting."""
    stack = []
    pending = None
    for cmd in commands(tree):
        op, arg = cmd['op'], cmd['arg']
        if op in ('RightLabel', 'RL'):
            pending = arg.strip()
        elif op == 'AxiomC':
            stack.append(dict(op=op, formula=arg, label=None,
                              start=cmd['start'], end=cmd['end'], children=[]))
            pending = None
        elif op in ARITIES:
            arity = ARITIES[op]
            if len(stack) < arity:
                error(f"{location}: malformed canonical prooftree")
            children = stack[-arity:]
            del stack[-arity:]
            stack.append(dict(op=op, formula=arg, label=pending,
                              start=children[0]['start'], end=cmd['end'], children=children))
            pending = None
    if len(stack) != 1:
        error(f"{location}: canonical prooftree is not a single tree")
    return stack[0]


def all_nodes(node):
    yield node
    for child in node['children']:
        yield from all_nodes(child)


def discharge_numbers(label: str | None) -> list[str]:
    """Read numeric discharge labels regardless of source math delimiters."""
    match = re.search(r",([1-9]\d*(?:,[1-9]\d*)*)$", label_key(label))
    return match.group(1).split(',') if match else []


def number_of_discharge(label: str | None):
    """Return a tag only for the single-discharge variant."""
    tags = discharge_numbers(label)
    return tags[0] if len(tags) == 1 else None


def assumption_tag(node):
    r"""Numbered assumption in RightLabel{3} or RightLabel{\(3\)}."""
    if (node['op'] != 'UnaryInfC' or len(node['children']) != 1
            or canon(node['children'][0]['formula']) != ''):
        return None
    match = re.fullmatch(r"([1-9][0-9]*)", label_key(node['label']))
    return match.group(1) if match else None


def local_discharge_numbers(template: str):
    """Find local assumption/discharge pairs in a canonical proof."""
    cmds = commands(template)
    uses = {}
    for i, cmd in enumerate(cmds):
        if cmd['op'] != 'AxiomC' or canon(cmd['arg']) != '':
            continue
        if (i + 2 < len(cmds) and cmds[i + 1]['op'] in ('RightLabel', 'RL')
                and cmds[i + 2]['op'] == 'UnaryInfC'):
            match = re.fullmatch(r"([1-9][0-9]*)", label_key(cmds[i + 1]['arg']))
            if match:
                tag = match.group(1)
                uses[tag] = uses.get(tag, 0) + 1
    discharges = {}
    for cmd in cmds:
        if cmd['op'] in ('RightLabel', 'RL'):
            for tag in discharge_numbers(cmd['arg']):
                discharges[tag] = discharges.get(tag, 0) + 1
    return sorted([tag for tag, count in uses.items()
                   if count >= 1 and discharges.get(tag) == 1], key=int)


def edit_segments(text: str, changes: list[tuple[int, int, str]]):
    """Apply source-coordinate edits in descending order."""
    for start, end, value in sorted(changes, reverse=True):
        text = text[:start] + value + text[end:]
    return text



def unwrapped_formula(tex: str):
    r"""Remove \( ... \) and complete outer grouping parentheses only."""
    s = tex.strip()
    if s.startswith(r'\(') and s.endswith(r'\)'):
        s = s[2:-2].strip()
    while s.startswith('(') and s.endswith(')'):
        nesting = 0
        complete = False
        for i, char in enumerate(s):
            if char == '(': nesting += 1
            elif char == ')':
                nesting -= 1
                if nesting == 0:
                    complete = i == len(s) - 1
                    break
        if not complete: break
        s = s[1:-1].strip()
    return s


def split_top_connective(tex: str, name: str):
    """Only recognize an explicitly top-level connective in ordinary TeX."""
    s = unwrapped_formula(tex)
    depth = 0
    i = 0
    op = '\\' + name
    while i < len(s):
        if s[i] == '\\':
            if depth == 0 and s.startswith(op, i) and (
                i + len(op) == len(s) or not s[i + len(op)].isalpha()
            ):
                return unwrapped_formula(s[:i]), unwrapped_formula(s[i + len(op):])
            # A TeX macro is an indivisible token; skip through its letters.
            i += 1
            if i < len(s) and s[i].isalpha():
                while i < len(s) and s[i].isalpha(): i += 1
            else:
                i += 1
            continue
        if s[i] in '({[': depth += 1
        elif s[i] in ')}]': depth -= 1
        i += 1
    return None


def verify_numbered_assumptions_are_local(template: str, locals_: list[str], location: str):
    cmds = commands(template)
    for i, cmd in enumerate(cmds):
        if (cmd['op'] != 'AxiomC' or canon(cmd['arg']) != ''
                or i + 2 >= len(cmds)
                or cmds[i + 1]['op'] not in ('RightLabel', 'RL')
                or cmds[i + 2]['op'] != 'UnaryInfC'):
            continue
        match = re.fullmatch(r"([1-9][0-9]*)", label_key(cmds[i + 1]['arg']))
        if match and match.group(1) not in locals_:
            error(f"{location}: unaccounted open assumption {match.group(1)} in canonical proof")

def proof_prop_variants(tree: str, location: str):
    """Compile a proof into applications without constructing a theorem-statement detour.

    Supported: (1) final biconditional introduction with two discharged
    implication-introduction branches; (2) a direct derivation from one
    repeated premise or two distinct premises (joined by conjunction).
    """
    root = nodes_with_spans(tree, location)
    if (root['label'] and label_key(root['label']) == r'\leftrightarrow-I'
            and len(root['children']) == 2):
        theorem_halves = split_top_connective(root['formula'], 'leftrightarrow')
        if theorem_halves is None:
            error(f"{location}: final biconditional proof has no biconditional conclusion")
        results = []
        for branch in root['children']:
            tag = number_of_discharge(branch['label'])
            if (branch['op'] != 'UnaryInfC' or not tag or
                not label_key(branch['label']).startswith(r'\to-I,')):
                error(f"{location}: biconditional branch must end with a numbered \\to-I")
            body = branch['children'][0]
            selected = [n for n in all_nodes(body) if assumption_tag(n) == tag]
            if not selected:
                error(f"{location}: no assumptions to discharge for direction {tag}")
            assumption = selected[0]['formula']
            if any(canon(n['formula']) != canon(assumption) for n in selected):
                error(f"{location}: discharge {tag} changes assumption formulas")
            implication = split_top_connective(branch['formula'], 'to')
            if (implication is None or canon(implication[0]) != canon(unwrapped_formula(assumption))
                    or canon(implication[1]) != canon(unwrapped_formula(body['formula']))):
                error(f"{location}: implication branch does not prove its labeled direction")
            halves = [canon(part) for part in theorem_halves]
            endpoints = [canon(unwrapped_formula(assumption)), canon(unwrapped_formula(body['formula']))]
            if endpoints not in (halves, halves[::-1]):
                error(f"{location}: implication branch does not match the biconditional")
            # The user's branch must be a subproof of this implication; any
            # other undischarged direct premises would be unsafe to graft.
            if any(n['op'] == 'AxiomC' and canon(n['formula'])
                   for n in all_nodes(body)):
                error(f"{location}: direction {tag} depends on another open premise")
            part = tree[body['start']:body['end']]
            rel = [(n['start'] - body['start'], n['end'] - body['start'],
                    '@@PE_PREMISE_0@@') for n in selected]
            part = edit_segments(part, rel)
            locals_ = local_discharge_numbers(part)
            verify_numbered_assumptions_are_local(part, locals_, location)
            part = freshen_local_template_labels(part, locals_, location)
            results.append(dict(premises=[assumption], conclusion=body['formula'],
                                template=part, locals=locals_, kind='direction'))
        if len({(canon(v['premises'][0]), canon(v['conclusion'])) for v in results}) != 2:
            error(f"{location}: duplicate directional patterns")
        if any(r'\vdots' in (node['formula'] or '') for node in all_nodes(root)):
            error(f"{location}: complete biconditional proof contains an omitted subderivation")
        results.append(dict(premises=[''], conclusion=root['formula'],
                            template=tree, locals=[], kind='theorem'))
        return results

    # A direct proof with one or two open premise formula types.
    leaves = [n for n in all_nodes(root)
              if n['op'] == 'AxiomC' and canon(n['formula'])]
    formulas = list(dict.fromkeys(canon(n['formula']) for n in leaves))
    if not formulas:
        # A theorem may have no open premises. Its proof can contain
        # numbered temporary assumptions, provided each is discharged.
        if any(r'\vdots' in (node['formula'] or '')
               for node in all_nodes(root)):
            error(f"{location}: theorem expansion contains an omitted subderivation")

        assumption_formulas = {}
        discharge_sites = {}

        def remaining_dependencies(node):
            label = assumption_tag(node)
            if label is not None:
                formula = canon(node['formula'])
                if label in assumption_formulas and assumption_formulas[label] != formula:
                    error(f"{location}: assumption class {label} has different formulas")
                assumption_formulas[label] = formula
                return {label}

            remaining = set().union(*(remaining_dependencies(child)
                                       for child in node['children']))
            if node['label'] and node['op'] in ('UnaryInfC', 'BinaryInfC'):
                raw = label_key(node['label'])
                match = re.search(r',([1-9]\d*(?:,[1-9]\d*)*)$', raw)
                if match and (any(rule in raw for rule in
                                  (r'\to-I', r'\neg-I', r'\Unique-I',
                                   r'\subseteq-I', r'\exists-E', 'CR,'))):
                    for tag in match.group(1).split(','):
                        discharge_sites[tag] = discharge_sites.get(tag, 0) + 1
                        remaining.discard(tag)
            return remaining

        open_assumptions = remaining_dependencies(root)
        if open_assumptions:
            error(f"{location}: theorem proof has undischarged assumptions "
                  f"{sorted(open_assumptions, key=int)}")
        if any(discharge_sites.get(tag) != 1 for tag in assumption_formulas):
            error(f"{location}: every theorem assumption class must be discharged exactly once")

        return [dict(premises=[''], conclusion=root['formula'],
                     template=tree, locals=[], kind='theorem')]
    if len(formulas) not in (1, 2):
        error(f"{location}: direct proposition needs one or two distinct premises")
    original = {canon(n['formula']): n['formula'] for n in leaves}
    if len(formulas) == 1:
        premise = original[formulas[0]]
        replacement = lambda _: '@@PE_PREMISE_0@@'
    else:
        # The application supplies a conjunction. Derive each of its
        # conjuncts by ordinary conjunction elimination.
        one, two = [original[f] for f in formulas]
        premise = r'\(' + one.strip()[2:-2].strip() + r'\land ' + two.strip()[2:-2].strip() + r'\)'
        replacement = lambda leaf: (
            '@@PE_PREMISE_0@@\n'
            r'\RightLabel{\(\land\)-E}' + '\n'
            r'\UnaryInfC{' + leaf + '}'
        )
    part = edit_segments(tree, [(n['start'], n['end'], replacement(n['formula']))
                                for n in leaves])
    locals_ = local_discharge_numbers(part)
    verify_numbered_assumptions_are_local(part, locals_, location)
    part = freshen_local_template_labels(part, locals_, location)
    variants = [dict(premises=[premise], conclusion=root['formula'],
                     template=part, locals=locals_, kind='direct')]
    # A fully explicit two-premise application can also be invoked directly.
    # Preserve the existing unary/conjunctive variant for all current uses.
    # Restrict the additional variant to a single leaf of each premise type,
    # so grafting preserves each incoming subproof exactly once.
    if len(formulas) == 2 and len(leaves) == 2:
        slots = {formula: i for i, formula in enumerate(formulas)}
        binary = edit_segments(tree, [
            (n['start'], n['end'], f"@@PE_PREMISE_{slots[canon(n['formula'])]}@@")
            for n in leaves
        ])
        binary_locals = local_discharge_numbers(binary)
        verify_numbered_assumptions_are_local(binary, binary_locals, location)
        binary = freshen_local_template_labels(binary, binary_locals, location)
        variants.append(dict(premises=[original[f] for f in formulas],
                             conclusion=root['formula'], template=binary,
                             locals=binary_locals, kind='direct'))
    return variants


def builder_schema(tree: str, mode: str, location: str):
    """Class-builder rule schemata with variable arguments.

    Membership has a formula-valued defining condition, so the client must
    instantiate it. Identity uses the already defined Real_T(A) predicate
    and may have an entire admitted builder expression as the T argument.
    """
    root, _ = parse_tree(tree, location)
    if mode.startswith('bounded-'):
        expected = 2 if mode == 'bounded-i' else 1
        if len(root['children']) != expected or any(n['children'] for n in root['children']):
            error(f'{location}: bounded-builder rule must have {expected} premise(s)')
        label = label_key(root['label'])
        expected_label = r'BCB\in-' + {'bounded-i': 'I', 'bounded-e1': 'E_1', 'bounded-e2': 'E_2'}[mode]
        if label != expected_label:
            error(f'{location}: unexpected bounded builder label {root["label"]!r}')
        conclusion = canon(root['formula'])
        premises = [canon(n['formula']) for n in root['children']]
        if mode == 'bounded-i':
            if not (r'\in\{' in conclusion and r'\mid' in conclusion and
                    r'\inA' in premises[0] and r'\varphi[' in premises[1]):
                error(f'{location}: unexpected bounded-builder introduction schema')
        elif not (r'\in\{' in premises[0] and r'\mid' in premises[0]):
            error(f'{location}: bounded-builder elimination needs a bounded class premise')
        return [n['formula'] for n in root['children']], root['formula'], root['label']
    is_membership = mode.startswith("membership-")
    arity = 2 if mode == "membership-i" else 1
    if len(root["children"]) != arity or any(node["children"] for node in root["children"]):
        error(f"{location}: builder {mode} must have {arity} direct premise(s)")
    label = label_key(root["label"])
    expected = 'I' if mode.endswith('-i') else 'E'
    operator = r'\in' if is_membership else '='
    if label != 'CB' + operator + '-' + expected:
        error(f"{location}: incorrect CB label {root['label']!r}")
    all_formulas = [root['formula']] + [node['formula'] for node in root['children']]
    if is_membership:
        if not any(r'\{' in formula and r'\mid' in formula for formula in all_formulas):
            error(f"{location}: class-builder membership schema must contain a general class term")
        if mode == 'membership-i' and not any(r'\Set' in formula for formula in all_formulas):
            error(f"{location}: membership-I must require a sethood premise")
    else:
        # The author may write the rule either with the metatheoretical
        # realization predicate or with its articulated object-language
        # membership specification.  Exact binder/condition matching belongs
        # to the client-side application parser, not a string-equality check.
        identity = root['formula'] if mode == 'identity-i' else root['children'][0]['formula']
        specification = root['children'][0]['formula'] if mode == 'identity-i' else root['formula']
        lhs, rhs = canon(identity), canon(specification)
        if not (re.fullmatch(r'A=T', lhs) or
                re.fullmatch(r'A=\\\{.+?\\mid.+\\\}', lhs)):
            error(f"{location}: identity rule must contain A=T or A=\\{{xi\\mid phi}}")
        if not (re.match(r'^\\Real_', rhs) and rhs.endswith('(A)') or
                re.match(r'^\\forall_S', rhs) and r'\leftrightarrow' in rhs
                and r'\inA' in rhs):
            error(f"{location}: identity rule needs Real_T(A) or an articulated "
                  "restricted membership specification")
        if lhs == 'A=T' and rhs.startswith(r'\forall_S') and r'\Cond_T(' not in rhs:
            error(f"{location}: an articulated defining condition requires "
                  "A=\\{{xi\\mid phi}} in the rule schema; schematic T only "
                  "supports Real_T(A) or Cond_T")
    return [node['formula'] for node in root['children']], root['formula'], root['label']


def builder_justification(tree: str, mode: str, location: str):
    """Extract exact numbered citations from the authored justification.

    Membership needs the membership law and definition of Cond_T.
    Identity introduction and elimination cite the separate defining
    Identification and Specification Principles. Membership justifications
    still cite the biconditional Membership Law.
    """
    root, _ = parse_tree(tree, location)
    labels = [cmd['arg'] for cmd in commands(tree) if cmd['op'] in ('RightLabel', 'RL')]
    if mode.startswith('bounded-'):
        if not any(r'\ref{def:bounded-class-builder-notation}' in (label or '') for label in labels):
            error(f'{location}: bounded rule must unfold bounded notation')
        if not any(label_key(label) in (r'CB\in-I', r'CB\in-E') for label in labels):
            error(f'{location}: bounded rule must invoke a general CB rule')
        return None, None
    # Identity introduction and elimination now follow defining implications.
    # Membership introduction/elimination still follow a biconditional law.
    if mode.startswith('identity-'):
        if not any(r'\to' in label_key(label) and '-E' in label_key(label)
                   for label in labels):
            error(f"{location}: builder identity justification must use implication elimination")
    elif not any(r'\leftrightarrow' in label_key(label) and '-E' in label_key(label)
                 for label in labels):
        error(f"{location}: builder membership justification must use biconditional elimination")

    def citation(prefix):
        matches = [label for label in labels if re.search(
            rf'^\s*{prefix}\s*\\ref\s*\{{[^{{}}]+\}}', label or '')]
        if len(matches) != 1:
            error(f"{location}: builder proof requires exactly one {prefix}\\ref citation")
        return matches[0].strip()

    if mode.startswith('identity-'):
        conclusion = canon(root['formula'])
        if mode == 'identity-i' and not conclusion.startswith('A='):
            error(f"{location}: identity introduction justification has wrong conclusion")
        if mode == 'identity-e' and not (conclusion.startswith(r'\Real_') or
                                       conclusion.startswith(r'\forall_S')):
            error(f"{location}: identity elimination justification has wrong conclusion")
        principle = citation('D')
        required = {
            'identity-i': 'def:class-builder-identification-principle',
            'identity-e': 'def:class-builder-specification-principle',
        }[mode]
        if r'\ref{' + required + '}' not in principle:
            error(f"{location}: identity rule must cite {required}")
        return None, principle

    if mode == 'membership-i' and not (r'\in T' in root['formula'] or r'\in\{' in root['formula']):
        error(f"{location}: membership-I justification must conclude membership in T")
    if mode == 'membership-e' and not any(
        (r'\in T' in cmd['arg'] or r'\in\{' in canon(cmd['arg']))
        for cmd in commands(tree)
        if cmd['op'] in ('AxiomC', 'UnaryInfC', 'BinaryInfC') and cmd['arg']
    ):
        error(f"{location}: membership-E justification must use membership in a class term")
    if not any(r'\land' in (label or '') for label in labels):
        error(f"{location}: membership justification needs conjunction inference")
    # The canonical membership condition is written directly in the main
    # chapter. In that case the rule cites only the Membership Law; no
    # fictitious definition step may be required. Older chapters that use
    # Cond_T still have their genuine D\ref citation and remain supported.
    definitions = [label for label in labels if re.search(
        r'^\s*D\s*\\ref\s*\{[^{}]+\}', label or '')]
    if len(definitions) > 1:
        error(f"{location}: builder membership proof has multiple D\\ref citations")
    if not definitions and not any(
        r'\in\{' in canon(cmd['arg']) and r'\Set' in canon(cmd['arg'])
        for cmd in commands(tree)
        if cmd['op'] in ('UnaryInfC', 'BinaryInfC') and cmd['arg']
    ):
        # Direct notation has the sethood conjunct in the explicit law.
        if not any(r'\in\{' in canon(cmd['arg']) for cmd in commands(tree)
                   if cmd['op'] in ('UnaryInfC', 'BinaryInfC') and cmd['arg']):
            error(f"{location}: direct builder justification needs an explicit class term")
    return definitions[0].strip() if definitions else None, citation('P')


def restricted_schema(tree: str, mode: str, location: str):
    """Check the schematic inference shape. A restricted-E minor premise can
    itself have two discharged assumptions, so it is not a plain AxiomC leaf.
    """
    root, _ = parse_tree(tree, location)
    arity = 1 if mode == "forall-i" else 2
    if len(root['children']) != arity:
        error(f"{location}: restricted {mode} must have {arity} premise(s)")
    label = label_key(root['label'])
    prefix = {'forall-i': r'\forall_S', 'forall-e': r'\forall_S',
              'exists-i': r'\exists_S', 'exists-e': r'\exists_S'}[mode]
    expected = f'{prefix}-' + ('I' if mode.endswith('-i') else 'E')
    if expected not in label:
        error(f"{location}: expected label for {expected}, found {root['label']!r}")
    if mode == 'forall-i':
        stub = stub_in(tree, location)
        if canon(root['children'][0]['formula']) != canon(stub['premise']):
            error(f"{location}: restricted universal introduction needs a dotted subproof")
    if mode == 'exists-e':
        # Verify two separate numbered assumptions and a schematic minor subproof.
        cmds = commands(tree)
        tags = []
        for i in range(len(cmds)-2):
            if (cmds[i]['op'] == 'AxiomC' and canon(cmds[i]['arg']) == ''
                and cmds[i+1]['op'] in ('RightLabel', 'RL')
                and cmds[i+2]['op'] == 'UnaryInfC'):
                tag = label_key(cmds[i+1]['arg'])
                if tag in ('n', 'm'):
                    tags.append((tag, canon(cmds[i+2]['arg'])))
        if len(tags) != 2 or {tag for tag, _ in tags} != {'n','m'}:
            error(f"{location}: exists-e schema requires assumptions n and m")
        if canon(root['children'][1]['formula']) != canon(root['formula']):
            error(f"{location}: exists-e minor subderivation must conclude psi")
        if not all(t in label for t in ('n', 'm')):
            error(f"{location}: exists-e label must discharge n,m")
    return [child['formula'] for child in root['children']], root['formula'], root['label']


def restricted_justification(tree: str, schema: dict, mode: str, location: str):
    root, _ = parse_tree(tree, location)
    if canon(root['formula']) != canon(schema['conclusion']):
        error(f"{location}: restricted derivation has wrong conclusion")
    cmds = commands(tree)
    labels = [label_key(c['arg']) for c in cmds if c['op'] in ('RightLabel','RL')]
    required = {'forall-i': ('to','forall'), 'forall-e': ('forall','to'),
                'exists-i': ('land','exists'), 'exists-e': ('land','exists')}[mode]
    # Check the defining proof actually contains the expected primitive rules.
    if not all(('\\' + op) in ''.join(labels) for op in required):
        error(f"{location}: restricted {mode} justification misses expected steps")
    if not any(
        'Def.' in (c['arg'] or '')
        or re.search(r'D\s*\\(?:ref|href)\s*\{', c['arg'] or '')
        for c in cmds if c['op'] in ('RightLabel', 'RL')
    ):
        error(f"{location}: restricted justification must contain a definition step")
    # Retain the authored source as registry provenance. At runtime we graft
    # the actual quantified formulas and full subproof trees, not schematic vdots.
    return tree



def unique_schema(trees: list[str], mode: str, location: str):
    """Validate uniqueness introduction and the unique-existence rules."""
    count = 2 if mode == 'elim' else 1
    if len(trees) != count:
        error(f"{location}: uniqueness-related {mode} needs {count} schematic tree(s)")
    if mode == 'atmost-intro':
        root, _ = parse_tree(trees[0], location)
        if len(root['children']) != 1 or canon(root['children'][0]['formula']) != canon(r'\(a=b\)'):
            error(f"{location}: at-most-one introduction needs a subderivation ending in a=b")
        normalized = label_key(root['label'])
        if normalized != r'\Unique-I,n,m':
            error(f"{location}: at-most-one introduction needs label \\Unique-I, n,m")
        if canon(root['formula']) != canon(r'\(\Unique x\,\varphi(x)\)'):
            error(f"{location}: unexpected at-most-one schematic conclusion")
        return [dict(premises=[root['children'][0]['formula']],
                     conclusion=root['formula'], inferenceLabel=root['label'],
                     variant='atmost-intro')]
    entries = []
    for index, tree in enumerate(trees):
        premises, conclusion, label = schema_from(tree, location)
        expected_arity = 2 if mode == 'intro' else 1
        if len(premises) != expected_arity:
            error(f"{location}: unique-existence {mode} requires {expected_arity} premises")
        normalized = label_key(label)
        if r'\exists!' + ('-I' if mode == 'intro' else '-E') not in normalized:
            error(f"{location}: wrong inference label for unique-existence {mode}: {label!r}")
        entries.append(dict(premises=premises, conclusion=conclusion, inferenceLabel=label,
                            variant=('intro' if mode == 'intro' else
                                     ('existence' if index == 0 else 'atmostone'))))
    return entries


def unique_justification(trees: list[str], schemata: list[dict], location: str):
    if len(trees) != len(schemata):
        error(f"{location}: unique-existence justification count mismatch")
    output = []
    for tree, schema in zip(trees, schemata):
        if schema['variant'] == 'atmost-intro':
            root, _ = parse_tree(tree, location)
            labels = [c['arg'] for c in commands(tree) if c['op'] in ('RightLabel', 'RL')]
            if (canon(root['formula']) != canon(schema['conclusion'])
                or not any(r'D\ref{def:uniqueness}' in label for label in labels)
                or sum(r'\to' in label and '-I' in label for label in labels) != 2
                or sum(r'\forall' in label and '-I' in label for label in labels) != 2):
                error(f"{location}: at-most-one justification must show definition, "
                      "two implication introductions and two universal introductions")
            output.append(tree)  # Runtime substitutes the complete actual subderivation.
            continue
        template = proof_template(tree, schema['premises'], schema['conclusion'], location)
        labels = [c['arg'] for c in commands(tree) if c['op'] in ('RightLabel', 'RL')]
        if not any(r'D\ref{def:unique-existence}' in lab for lab in labels):
            error(f"{location}: unique-existence justification must cite its definition")
        needed = ('-I' if schema['variant'] == 'intro' else '-E')
        if not any(r'\land' in lab and needed in lab for lab in labels):
            error(f"{location}: justification must contain {needed}")
        output.append(template)
    return output

def get_proposition_proofs(path: Path, content: str, targets):
    """Register the authored complete theorem AND any full premise-to-result
    application proof displayed in its sidebar.

    The first is the proof of the proposition's quantified statement; the
    second justifies the way a later tree may invoke that same result as an
    inference, e.g. P1.3.9 from A=B to mutual subclasshood. They are two
    presentations of one mathematical result, not independent results.
    """
    entries = {}
    props = list(PROPOSITION.finditer(content))
    for match in PROP_ANNOTATION.finditer(content):
        loc = f"{path.relative_to(ROOT)}:{content.count(chr(10), 0, match.start()) + 1}"
        key, vars_, fresh = proposition_annotation(match.group(1), loc)
        prior = next((m for m in reversed(props) if m.end() < match.start()), None)
        if not prior:
            error(f"{loc}: no preceding proposition")
        lbl = re.search(r"\\label\s*\{(prop:[^{}\s]+)\}", prior.group(1))
        if not lbl or lbl.group(1) != key:
            error(f"{loc}: proposition annotation is not following {key}")

        after = content[match.end():]
        immediate = re.match(r"\s*\\begin\s*\{(formalderivation|explorerderivation)\}", after)
        if not immediate:
            error(f"{loc}: proposition annotation must immediately precede "
                  "formalderivation or explorerderivation")

        # Associate only derivations belonging to THIS proposition. The
        # narrative for the next numbered paragraph/result must not enter.
        # It is common to author a sidebar formalderivation before placing
        # the registration annotation on the complete explorerderivation.
        before = content[prior.end():match.start()]
        earlier_formals = list(_FORMAL_ENV.finditer(before))
        formal = earlier_formals[-1] if earlier_formals else None
        following = after
        boundary = _STRUCTURE_BREAK.search(following)
        if boundary:
            following = following[:boundary.start()]
        next_result = _RESULT_ENV.search(following)
        if next_result:
            following = following[:next_result.start()]
        next_rule = _PROOF_RULE_HEADERS.search(following)
        if next_rule:
            following = following[:next_rule.start()]
        formals_after = list(_FORMAL_ENV.finditer(following))
        if formals_after:
            formal = formals_after[0]  # annotation immediately before sidebar

        aliases = {key, key.partition(':')[2]}
        explorer = next((item for item in _EXPLORER_ENV.finditer(following)
                         if item.group(1) in aliases), None)
        if explorer:
            complete_trees = TREE.findall(explorer.group(2))
            if len(complete_trees) != 1:
                error(f"{loc}: complete proposition proof must contain one prooftree")
            variants = proof_prop_variants(complete_trees[0], loc)
        elif immediate.group(1) == 'explorerderivation':
            error(f"{loc}: explorerderivation does not match proposition {key}")
        else:
            if not formals_after:
                error(f"{loc}: missing annotated formalderivation")
            trees = TREE.findall(formals_after[0].group(1))
            if len(trees) != 1:
                error(f"{loc}: proposition proof must contain one prooftree")
            variants = proof_prop_variants(trees[0], loc)

        # A theorem with a complete \\forall-quantified conclusion is
        # frequently invoked directly as an inference with a premise. An
        # existing sidebar proof of that *inference* supplies its exact,
        # readable and already authored Gentzen justification. Register it
        # alongside the theorem, provided it is itself fully explicit.
        # Never import a dotted/abbreviated sidebar proof into the Explorer.
        if explorer and formal:
            sidebar = TREE.findall(formal.group(1))
            if len(sidebar) == 1 and not re.search(r'\\(?:vdots|cdots|ldots)\b', sidebar[0]):
                try:
                    supplemental = proof_prop_variants(sidebar[0], loc + ' (sidebar application)')
                except ValueError:
                    supplemental = []  # Sidebar may intentionally abbreviate reasoning.
                patterns = {(tuple(canon(p) for p in entry['premises']),
                             canon(entry['conclusion'])) for entry in variants}
                for candidate in supplemental:
                    if candidate['kind'] not in ('direct', 'direction'):
                        continue
                    pattern = (tuple(canon(p) for p in candidate['premises']),
                               canon(candidate['conclusion']))
                    if pattern not in patterns:
                        variants.append(candidate)
                        patterns.add(pattern)

        for variant in variants:
            variant['template'] = resolve_label(variant['template'], targets, loc)
        if key in entries:
            error(f"Duplicate proposition registration {key}")
        number, url = targets[key]
        entries[key] = dict(id=key, vars=vars_, fresh=fresh,
                            number=number, url=f"{url}#{key}",
                            variants=variants)
    return entries


# Proof-dependency indexing is about the provenance of the AUTHOR'S proof,
# not the logical indispensability of an axiom. No proof checking is performed.
# Nodes in the public graph include axioms and results, PLUS explicit defining
# principles of admitted language extensions. Ordinary definitions remain
# transparent; derived rules are transparent edges.
# The CB extension's *admissibility* is justified in the appendix. Its terminal
# node here records only uses of its defining principle in the extended theory.
CB_EXTENSION_ID = 'extension:class-builder'
CB_SPECIFICATION_PRINCIPLE = 'def:class-builder-specification-principle'
CB_IDENTIFICATION_PRINCIPLE = 'def:class-builder-identification-principle'


def _reference_dependency(label: str, *, inference: bool):
    """Map cited results to dependencies; ordinary definitions stay transparent.

    The Identity Law is a derived proposition, not a defining principle.
    Citations to the two defining principles count as extension dependencies
    only when used as inferences.
    """
    if inference and label in (CB_SPECIFICATION_PRINCIPLE,
                              CB_IDENTIFICATION_PRINCIPLE):
        return CB_EXTENSION_ID
    if label.startswith(('ax:', 'axiom:', 'prop:', 'th:', 'thm:', 'lem:',
                         'lemma:', 'cor:', 'meta:')):
        return label
    return None
_RESULT_ENV = re.compile(
    r'\\begin\s*\{(axiom|proposition|theorem|lemma|corollary|metatheorem)\}'
    r'(?:\[([^\]]*)\])?(.*?)\\end\s*\{\1\}', re.S)
_RESULT_LABEL = re.compile(r'\\label\s*\{([^{}]+)\}')
# Explicit author declaration for a result proved metatheoretically, not by a
# single finite object-language Gentzen tree. This never auto-marks all
# metatheorems: unannotated prose-only results remain unresolved.
_METATHEORY_ANNOTATION = re.compile(
    r'^[ \t]*%[ \t]*proof-explorer-justification:[ \t]*'
    r'(meta:[A-Za-z0-9_:.\-]+)[ \t]*;[ \t]*kind[ \t]*=[ \t]*metatheoretical[ \t]*\r?$', re.M)
# Catch likely authoring mistakes instead of silently publishing an unindexed
# result. The ordinary result-label and proof-existence checks still apply.
_METATHEORY_LINE = re.compile(
    r'^[ \t]*%[ \t]*proof-explorer-justification:[^\r\n]*(?:\r)?$', re.M)

_PROOF_ENV = re.compile(r'\\begin\s*\{proof\}(?:\[[^\]]*\])?(.*?)\\end\s*\{proof\}', re.S)
_FORMAL_ENV = re.compile(r'\\begin\s*\{formalderivation\}(?:\[[^\]]*\]){0,4}(.*?)\\end\s*\{formalderivation\}', re.S)
_EXPLORER_ENV = re.compile(r'\\begin\s*\{explorerderivation\}\s*\{([^{}]+)\}(.*?)\\end\s*\{explorerderivation\}', re.S)
_STRUCTURE_BREAK = re.compile(r'\\(?:section|subsection|subsubsection|nbgpara|nbgparar)\b')
_AXIOM_LABEL = re.compile(r'^A_?\{?(\d+)\}?$')
_RULE_REF = re.compile(r'\\href\s*\{[^{}#]*#([^{}#]+)\}\s*\{[^{}]*\}')
_PROOF_RULE_HEADERS = re.compile(r'\\begin\s*\{derivedrule\}')

# The Ext rule is defined in the technical reference as a direct instance of
# Axiom A1, rather than as a separately registered derivedrule. Recognize it
# as an axiom invocation; do not create a separate Ext node.
# Add future unregistered axiom-rule spellings here, only when justified.
# Centralized axiom display metadata. An axiom can be invoked via a concise
# Gentzen rule (Ext, CF), via its numbered label (A_1, A_2), or via a
# proposition-style reference. These are the same mathematical dependency.
# Other axiom names are extracted from authored axiom headings when present.
_AXIOM_CATALOG = {
    '1': {'title': 'Extensionality', 'shortName': 'Ext'},
    '2': {'title': 'Class Formation', 'shortName': 'CF'},
}
_AXIOM_RULE_ALIASES = {data['shortName']: number
                       for number, data in _AXIOM_CATALOG.items()}
_PURE_INFERENCE = re.compile(
    r'^(?:\\(?:forall|exists|land|lor|leftrightarrow|to|neg|bot|top|equiv|'
    r'forall_S|exists_S|forall\\_S|exists\\_S)(?:-I|-[IE]|-I\\*|-[IE]\\*)?'
    r'|=-(?:I|E)|CR|RAA|Eqv-Rep|\\mathrm\{CR\}|\\mathrm\{RAA\})$')


def _base_inference_label(label: str) -> str:
    """Omit discharge tags; leave the mathematical rule name intact."""
    text = label_key(label)
    text = re.sub(r'\\(?:mathrm|text|operatorname)\{([^{}]*)\}', r'\1', text)
    text = re.sub(r'\\mathrm([A-Za-z]+)', r'\1', text)
    # Lwarp sometimes emits \\forall \\_S in place of \\forall_S.
    text = re.sub(r'\\(forall|exists)\\_S', r'\\\1_S', text)
    return text.split(',', 1)[0]


def _axiom_number(value: str):
    compact = _base_inference_label(value)
    result = _AXIOM_LABEL.fullmatch(compact)
    return result.group(1) if result else None


def _collect_proof_dependencies(text: str, rule_labels: dict):
    """Return (immediate references, explicit missing paths).

    We inspect inference labels, not arbitrary formulas. A secondary pass over
    proof prose gathers references not repeated in a formal proof tree.
    """
    deps, issues = set(), set()
    trees = TREE.findall(text)
    if trees:
        for tree in trees:
            for cmd in commands(tree):
                if cmd['op'] not in ('RightLabel', 'RL'):
                    continue
                label = cmd['arg'] or ''
                for target in (REF.findall(label) + _RULE_REF.findall(label) +
                               [anchor for anchor, _ in HYPERREF.findall(label)]):
                    dependency = _reference_dependency(target, inference=True)
                    if dependency:
                        deps.add(dependency)
                if REF.search(label) or _RULE_REF.search(label) or HYPERREF.search(label):
                    continue
                number = _axiom_number(label)
                if number:
                    deps.add('axiom:number:' + number)
                    continue
                base = _base_inference_label(label)
                if not base or re.fullmatch(r'[1-9]\d*|[A-Za-z]', base):
                    continue
                if base in _AXIOM_RULE_ALIASES:
                    deps.add('axiom:number:' + _AXIOM_RULE_ALIASES[base])
                    continue
                if base in rule_labels:
                    deps.update(rule_labels[base])
                    continue
                if base.startswith('D') or base in ('Def.', 'Def', 'Definition'):
                    continue
                if _PURE_INFERENCE.fullmatch(base):
                    continue
                # Repeated ordinary quantifier introduction is just a finite
                # abbreviation for logical inference, not a new theorem/rule.
                if re.fullmatch(r'\\(?:forall|exists)-(?:I|E)\*', base):
                    continue
                # Some abbreviated first-order rules are pure logical steps.
                if re.fullmatch(r'\\(?:forall|exists|land|lor|leftrightarrow|to|neg)(?:-[IE]\\*?)?', base):
                    continue
                issues.add('Unindexed inference rule: ' + base)
    # References in the ordinary prose proof provide a fallback for proofs
    # that use prose instead of displaying every cited result as a step.
    without_trees = TREE.sub('', text)
    for target in REF.findall(without_trees) + [anchor for anchor, _ in HYPERREF.findall(without_trees)]:
        dependency = _reference_dependency(target, inference=False)
        if dependency:
            deps.add(dependency)
    return sorted(deps), sorted(issues)


def _number_for_axiom(number: str, title: str):
    # Prefer the actual reference-index number. An axiom might be displayed
    # as A_1, A1, or simply 1 depending on the user's numbering macros.
    number = str(number).strip()
    hit = re.fullmatch(r'(?:A[_ ]?)?\{?(\d+)\}?', number)
    if hit:
        return hit.group(1)
    # The two existing NBG axioms have known explicit names; do not infer
    # numbers for later axioms from file order or an unrelated section number.
    if re.search(r'\bExtensionality\b', title, re.I):
        return '1'
    if re.search(r'\bClass Formation\b', title, re.I):
        return '2'
    return None


def _display_heading(kind: str, heading: str):
    text = re.sub(r'\\(?:textbf|emph|textit)\s*\{([^{}]*)\}', r'\1', heading or '')
    text = re.sub(r'\\[A-Za-z]+|[{}$]', '', text).strip()
    return text or kind.title()


def _result_reference(kind: str, number: str) -> str:
    """Stable, concise visible reference, not a mathematical dependency ID."""
    value = str(number or '').strip()
    if not value:
        return ''
    if kind == 'axiom':
        found = re.fullmatch(r'A_?\{?(\d+)\}?', value)
        return 'A' + found.group(1) if found else value
    prefix = {'proposition': 'P', 'theorem': 'T', 'lemma': 'L',
              'corollary': 'C', 'metatheorem': 'M'}.get(kind, '')
    if not prefix or value.startswith(prefix):
        return value
    if re.match(r'^\d', value):
        return prefix + value
    return value


def _authored_proof(source: str, after: int, bound: int, result_id: str):
    """Return (authored proof source, coverage category).

    A standalone explorerderivation commonly follows the proof environment.
    For other results, formalderivations may likewise be outside the proof.
    Never regard a prose-only or abbreviated proof as fully indexed.
    """
    trailing = source[after:bound]
    barrier = _STRUCTURE_BREAK.search(trailing)
    if barrier:
        trailing = trailing[:barrier.start()]
    other_rule = _PROOF_RULE_HEADERS.search(trailing)
    if other_rule:
        trailing = trailing[:other_rule.start()]
    explorers = list(_EXPLORER_ENV.finditer(trailing))
    expected = result_id.partition(':')[2]
    for match in explorers:
        if match.group(1) == expected:
            return match.group(2), 'complete'
    if explorers:
        return explorers[0].group(2), 'complete'
    proof = _PROOF_ENV.search(trailing)
    prose = proof.group(1) if proof else ''
    # Include standalone displays as well as displays inside proof. The
    # prose remains useful when it cites an earlier result explicitly.
    forms = list(_FORMAL_ENV.finditer(trailing))
    if forms:
        content = prose + '\n' + '\n'.join(form.group(1) for form in forms)
        return content, 'abbreviated' if r'\vdots' in content else 'complete'
    if proof:
        return prose, 'prose'
    return '', 'missing'


def dependency_index(tex_paths: list[Path], targets: dict, registered_rules: dict):
    """Build the authored result/axiom DAG and transparent rule edges.

    The graph stores uncertainty instead of mistaking an unindexed proof for
    a proof with no axiomatic premises. No dependence on live expansion state.
    """
    results, axioms, rule_nodes, rule_labels = {}, {}, {}, {}
    documents = [(path, path.read_text(encoding='utf-8')) for path in tex_paths]
    # The extension has precisely two defining implications. No legacy
    # biconditional definition or compatibility alias is registered.
    principle_ids = (CB_SPECIFICATION_PRINCIPLE, CB_IDENTIFICATION_PRINCIPLE)
    principle_declarations = {
        label: [(path, source) for path, source in documents
                if re.search(r'\\label\s*\{' + re.escape(label) + r'\}', source)]
        for label in principle_ids
    }
    for label, occurrences in principle_declarations.items():
        if len(occurrences) > 1:
            error('Multiple declarations of ' + label)
    if any(principle_declarations.values()):
        if not all(principle_declarations.values()):
            error('Both CB Specification and Identification Principles must be declared')
        for label, title in ((CB_SPECIFICATION_PRINCIPLE, 'Class-Builder Specification Principle'),
                             (CB_IDENTIFICATION_PRINCIPLE, 'Class-Builder Identification Principle')):
            path, source = principle_declarations[label][0]
            if not re.search(r'\\begin\s*\{definition\}\[' + re.escape(title) + r'\]', source):
                error(label + ': must be a named defining principle')
            if label not in targets:
                error(label + ': missing reference-index entry')
        anchor = CB_SPECIFICATION_PRINCIPLE
    else:
        anchor = None
    if anchor:
        _number, filename = targets[anchor]
        appendix_label = 'sec:class-term-extension'
        appendix_number, appendix_filename = appendix_section_reference(
            appendix_label, 'Class Term Extension', targets)
        results[CB_EXTENSION_ID] = {
            'id': CB_EXTENSION_ID, 'kind': 'extension',
            'title': 'Class-Builder Extension', 'reference': '',
            'url': f'{filename}#{anchor}',
            'appendixUrl': f'{appendix_filename}#{appendix_label}',
            'appendixLabel': f'Appendix {appendix_number}',
            'requires': [], 'issues': [],
            'description': ('Defining principles of NBG_CB. Their legitimacy and '
                            'conservativity are proved in the technical appendix.'),
        }
    # A metatheoretical justification is an explicit authoring choice tied to
    # one concrete result ID. Validate the annotation before using it: it may
    # not suppress the missing-proof warning or mark an arbitrary result as
    # an unproved axiom. Any cited earlier results remain graph edges.
    metatheoretical = {}
    for path, source in documents:
        recognized = {m.start(): m for m in _METATHEORY_ANNOTATION.finditer(source)}
        for line in _METATHEORY_LINE.finditer(source):
            if line.start() not in recognized:
                error(f'{path}: malformed proof-explorer-justification annotation: '
                      f'{line.group(0)!r}; expected '
                      '% proof-explorer-justification: meta:your-result-id; kind=metatheoretical')
        for marker in recognized.values():
            result_id = marker.group(1)
            if result_id in metatheoretical:
                error(f'Duplicate metatheoretical justification: {result_id}')
            metatheoretical[result_id] = path
    seen_metatheoretical = set()
    # Map registered rule labels (including variant labels) to their source ID.
    for key, entry in registered_rules.items():
        base = _base_inference_label(entry.get('label', ''))
        if base:
            rule_labels.setdefault(base, set()).add(key.partition(':')[0] + ':' +
                key.split(':')[1] if key.count(':') > 1 else key)
    # Also discover authored derived rules not yet expandable in the Explorer.
    for path, source in documents:
        for match in DERIVED.finditer(source):
            label = re.search(r'\\label\s*\{(rule:[^{}\s]+)\}', match.group(2))
            if not label:
                continue
            key = label.group(1)
            if key in rule_nodes:
                continue
            body = match.group(2)
            trees = TREE.findall(body)
            for tree in trees:
                try:
                    root, _ = parse_tree(tree, str(path))
                except ValueError:
                    # Indexing must not newly reject older, unregistered
                    # pedagogical rule displays. Report missing provenance
                    # rather than breaking a previously valid site build.
                    continue
                base = _base_inference_label(root.get('label') or '')
                if base:
                    rule_labels.setdefault(base, set()).add(key)
            rule_nodes[key] = {'id': key, 'requires': [], 'issues': ['Rule justification not indexed']}
    # LaTeX grouping braces do not change a rule label's meaning, but
    # Lwarp/browser normalization may omit them. For example, the authored
    # CB rule label CB{\in}-I is encountered as CB\in-I by the Explorer.
    # Index both spellings rather than changing the author's TeX or the
    # matching/expansion logic. Identity labels CB{=}-I need this too.
    for base, ids in list(rule_labels.items()):
        ungrouped = re.sub(r'\{(\\[A-Za-z]+|=)\}', r'\1', base)
        if ungrouped != base:
            rule_labels.setdefault(ungrouped, set()).update(ids)
    if 'rule:nc' in registered_rules:
        rule_labels.setdefault('NC', set()).add('rule:nc')
    label_lookup = {key: sorted(ids) for key, ids in rule_labels.items()}
    # For each rule, use the justification immediately following its schema.
    for path, source in documents:
        rules = list(DERIVED.finditer(source))
        for i, match in enumerate(rules):
            label = re.search(r'\\label\s*\{(rule:[^{}\s]+)\}', match.group(2))
            if not label:
                continue
            key = label.group(1)
            next_rule = rules[i+1].start() if i+1 < len(rules) else len(source)
            next_result = _RESULT_ENV.search(source, match.end())
            stop = min(next_rule, next_result.start() if next_result else len(source))
            segment = source[match.end():stop]
            barrier = _STRUCTURE_BREAK.search(segment)
            if barrier:
                segment = segment[:barrier.start()]
            alias = registered_rules.get(key, {}).get('aliasOf')
            if alias:
                rule_nodes[key] = {'id': key, 'requires': [alias], 'issues': []}
                continue
            justification = _FORMAL_ENV.search(segment)
            if justification:
                deps, issues = _collect_proof_dependencies(justification.group(1), label_lookup)
                # No self-reference to a rule as its own justification.
                deps = [dep for dep in deps if dep != key]
                rule_nodes[key] = {'id': key, 'requires': deps, 'issues': issues}
            else:
                # Definition/rule may be justified in prose with an explicit
                # proposition citation, but missing details remain flagged.
                refs, _ = _collect_proof_dependencies(segment, label_lookup)
                rule_nodes[key] = {'id': key, 'requires': [x for x in refs if x != key],
                                   'issues': ['Rule justification not indexed']}
    # Registered rules might lack a labeled \begin{derivedrule} in a partial
    # snapshot; preserve the gap rather than quietly deeming them primitive.
    for key in registered_rules:
        parent = ':'.join(key.split(':')[:2])
        rule_nodes.setdefault(parent, {'id': parent, 'requires': [],
                                       'issues': ['Rule justification not indexed']})
    for path, source in documents:
        matches = list(_RESULT_ENV.finditer(source))
        for i, match in enumerate(matches):
            kind, heading, statement = match.groups()
            label = _RESULT_LABEL.search(statement)
            if not label:
                continue
            key = label.group(1)
            if key not in targets:
                continue
            number, filename = targets[key]
            title = _display_heading(kind, heading)
            entry = {'id': key, 'kind': kind, 'title': title, 'number': number,
                     'url': f'{filename}#{key}', 'reference': _result_reference(kind, number),
                     'requires': [], 'issues': []}
            if kind == 'axiom':
                results[key] = entry
                n = _number_for_axiom(number, title)
                if n:
                    axioms[n] = entry
                continue
            next_match = matches[i+1].start() if i+1 < len(matches) else len(source)
            content, coverage = _authored_proof(source, match.end(), next_match, key)
            explicitly_metatheoretical = key in metatheoretical
            if explicitly_metatheoretical:
                seen_metatheoretical.add(key)
                if kind != 'metatheorem' or metatheoretical[key] != path:
                    error(f'{key}: metatheoretical justification must annotate a metatheorem in the same file')
                if coverage != 'prose':
                    error(f'{key}: metatheoretical justification requires a prose proof '
                          f'(found {coverage}); use the ordinary Gentzen index for a formal proof')
            if coverage != 'missing':
                deps, issues = _collect_proof_dependencies(content, label_lookup)
                entry['requires'] = [dep for dep in deps if dep != key]
                entry['issues'] = issues
                if explicitly_metatheoretical:
                    entry['justification'] = 'metatheoretical'
                elif coverage == 'prose':
                    entry['issues'].append('No formal derivation indexed')
                elif coverage == 'abbreviated':
                    entry['issues'].append('Abbreviated derivation may hide dependencies')
            else:
                entry['issues'] = ['No authored proof indexed']
            if key in results:
                error(f'Duplicate mathematical result in dependency index: {key}')
            results[key] = entry
    unknown_annotations = set(metatheoretical) - seen_metatheoretical
    if unknown_annotations:
        error('Metatheoretical justification has no indexed result: ' +
              ', '.join(sorted(unknown_annotations)))
    # All numbered axiom invocations are terminal dependency paths. The
    # absence of an authored axiom environment is NOT an unresolved proof:
    # it only means that the entry's source location is unavailable.
    # Give A1/A2 their established names even if defined by macros or in
    # source files not recognized by _RESULT_ENV.
    for number, axiom in list(axioms.items()):
        catalog = _AXIOM_CATALOG.get(number)
        axiom['reference'] = 'A' + number
        if catalog:
            axiom['title'] = catalog['title']
            axiom['shortName'] = catalog['shortName']
        if axiom['id'] in results:
            results[axiom['id']].update(axiom)
    # In some LaTeX projects axioms are declared by commands rather than
    # environments. The resolved HTML reference index still identifies their
    # stable labels, axiom numbers and actual pages. Use those references,
    # without assuming the underlying axiom source environment or guessing
    # URLs. A referenced axiom is a terminal node even without a parsed proof.
    for label, (display_number, filename) in targets.items():
        if not label.startswith(('ax:', 'axiom:')):
            continue
        number = _number_for_axiom(display_number, '')
        if not number:
            continue
        catalog = _AXIOM_CATALOG.get(number, {})
        existing = results.get(label, {})
        entry = {'id': label, 'kind': 'axiom', 'number': 'A' + number,
                 'reference': 'A' + number,
                 'title': catalog.get('title', existing.get('title', '')),
                 'shortName': catalog.get('shortName', existing.get('shortName', '')),
                 'url': f'{filename}#{label}', 'requires': [], 'issues': []}
        results[label] = entry
        axioms.setdefault(number, entry)
    for number, catalog in _AXIOM_CATALOG.items():
        if number not in axioms:
            axioms[number] = {'id': 'axiom:number:' + number, 'kind': 'axiom',
                              'number': 'A' + number, 'reference': 'A' + number,
                              'shortName': catalog['shortName'],
                              'title': catalog['title'], 'url': None,
                              'requires': [], 'issues': []}
    # Map only the two actual defining principles to the extension node.
    # The Identity Law remains an ordinary derived proposition.
    extension_references = (
        {CB_SPECIFICATION_PRINCIPLE: CB_EXTENSION_ID,
         CB_IDENTIFICATION_PRINCIPLE: CB_EXTENSION_ID}
        if anchor else {}
    )
    return {'results': results, 'axioms': axioms, 'rules': rule_nodes,
            'ruleLabels': {key: sorted(ids) for key, ids in rule_labels.items()},
            'extensionReferences': extension_references,
            'schema': 5}


def main():
    schemata = {}
    expansions = {}
    tex_paths = [
        path for path in sorted(ROOT.rglob("*.tex"))
        if "site" not in path.parts and path.name != "main_html.tex"
    ]
    annotated_options = {}
    aliases = {}
    for path in tex_paths:
        content = path.read_text(encoding="utf-8")
        for match in ALIAS_ANNOTATION.finditer(content):
            key, prop = match.groups()
            location = f"{path.relative_to(ROOT)}:{content.count(chr(10), 0, match.start()) + 1}"
            if key in annotated_options:
                error(f"{location}: duplicate rule registration {key}")
            aliases[key] = (prop, location)
            annotated_options[key] = {"kind": "ordinary", "mode": None}
        for match in ANNOTATION.finditer(content):
            location = f"{path.relative_to(ROOT)}:{content.count(chr(10), 0, match.start()) + 1}"
            key, vars_, fresh, kind, tag, eigen, locals_, mode = annotation(match.group(1), location)
            if key in annotated_options:
                error(f"Duplicate expansion annotation for {key}")
            annotated_options[key] = {"vars": vars_, "fresh": fresh,
                                      "kind": kind, "discharge": tag, "eigen": eigen, "locals": locals_, "mode": mode}

    for path in tex_paths:
        content = path.read_text(encoding="utf-8")
        for match in DERIVED.finditer(content):
            label_match = re.search(r"\\label\s*\{(rule:[^{}\s]+)\}", match.group(2))
            if not label_match:
                continue
            key = label_match.group(1)
            if key not in annotated_options:
                continue
            rule_trees = TREE.findall(match.group(2))
            if len(rule_trees) != (2 if annotated_options[key]["kind"] == "unique" and annotated_options[key]["mode"] == "elim" else 1):
                error(f"{path}:{content.count(chr(10), 0, match.start())+1}: rule {key} has unexpected schematic tree count")
            kind = annotated_options[key]["kind"]
            assumption = None
            assumptions = None
            if kind == "unique":
                if key in schemata:
                    error(f"Duplicate rule identifier {key}")
                schemata[key] = unique_schema(rule_trees, annotated_options[key]["mode"], key)
                continue
            if kind == "builder":
                mode = annotated_options[key]["mode"]
                premises, conclusion, inf_label = builder_schema(rule_trees[0], mode, key)
            elif kind == "restricted":
                mode = annotated_options[key]["mode"]
                premises, conclusion, inf_label = restricted_schema(rule_trees[0], mode, key)
            elif kind == "scoped":
                premises, conclusion, inf_label, assumptions = scoped_schema(
                    rule_trees[0], annotated_options[key]["discharge"].split(","), key)
            elif kind == "subproof":
                premises, conclusion, inf_label, assumption = schema_from_subproof(
                    rule_trees[0], annotated_options[key]["discharge"], key
                )
            else:
                premises, conclusion, inf_label = schema_from(rule_trees[0], key)
            if key in _GREEK_FORMULA_RULES:
                premises = [rule_formula_metavariables(p) for p in premises]
                conclusion = rule_formula_metavariables(conclusion)
            if key in schemata:
                error(f"Duplicate rule identifier {key}")
            schemata[key] = {"display": match.group(1) or inf_label or key,
                             "premises": premises, "conclusion": conclusion,
                             "inferenceLabel": inf_label, "assumption": assumption,
                              "assumptions": assumptions}
        for match in ANNOTATION.finditer(content):
            location = f"{path.relative_to(ROOT)}:{content.count(chr(10), 0, match.start()) + 1}"
            key, vars_, fresh, kind, tag, eigen, locals_, mode = annotation(match.group(1), location)
            after = content[match.end():]
            env = re.match(r"\s*\\begin\s*\{formalderivation\}(?:\[[^\]]*\]){0,4}", after)
            if not env:
                error(f"{location}: annotation must be immediately before a formalderivation")
            form = after[env.end():]
            end = re.search(r"\\end\s*\{formalderivation\}", form)
            if not end:
                error(f"{location}: cannot find closing formalderivation")
            trees = TREE.findall(form[:end.start()])
            if len(trees) != (2 if kind == "unique" and mode == "elim" else 1):
                error(f"{location}: justification has unexpected prooftree count")
            if key in expansions:
                error(f"Duplicate expansion annotation for {key}")
            expansions[key] = {"vars": vars_, "fresh": fresh, "kind": kind,
                               "discharge": tag, "eigen": eigen, "locals": locals_, "tree": trees[0],
                               "location": location, "mode": mode,
                               "trees": trees}

    if not expansions:
        error("No proof-explorer-expansion annotations found in *.tex")
    targets = reference_index()
    registry = {}
    propositions = {}
    for path in tex_paths:
        for key, entry in get_proposition_proofs(path, path.read_text(encoding="utf-8"), targets).items():
            if key in propositions:
                error(f"Duplicate proposition registration {key}")
            propositions[key] = entry
    for key, expansion in expansions.items():
        if key not in schemata:
            error(f"{expansion['location']}: no derivedrule with \\label{{{key}}}")
        schema = schemata[key]
        if expansion["kind"] == "builder":
            definition, law = builder_justification(
                expansion["tree"], expansion["mode"], expansion["location"]
            )
            registry[key] = dict(
                id=key, label=schema['inferenceLabel'], vars=[], fresh=[],
                premises=schema['premises'], conclusion=schema['conclusion'],
                template=resolve_label(expansion['tree'], targets, expansion['location']),
                kind='builder', mode=expansion['mode'], locals=[],
                definitionLabel=(resolve_label(
                    r'D\ref{def:bounded-class-builder-notation}',targets,expansion['location'])
                    if expansion['mode'].startswith('bounded-') else
                    (resolve_label(definition, targets, expansion['location']) if definition else None)),
                # Identity rules cite their actual directional defining
                # principle, not the obsolete combined Identity Law label.
                lawLabel=(resolve_label(law, targets, expansion['location'])
                          if law else None),
                principleLabel=(resolve_label(law, targets, expansion['location'])
                                if expansion['mode'].startswith('identity-') else None),
                realizationDefinitionLabel=resolve_label(
                    r'D\ref{def:realization-of-class-term}', targets, expansion['location']),
                conditionDefinitionLabel=resolve_label(
                    r'D\ref{def:canonical-membership-condition}', targets, expansion['location']),
                # Only a genuinely direct defining Identity Principle licenses
                # one-step expansion to its articulated specification. Older
                # sections defining A=T via Real_T(A) retain their conversion.
                directIdentityPrinciple=(
                    expansion['mode'].startswith('identity-') and
                    (lambda source: bool(
                        re.search(r'\\begin\s*\{definition\}\[Class-Builder Specification Principle\]', source)
                        and re.search(r'\\begin\s*\{definition\}\[Class-Builder Identification Principle\]', source)
                        or (lambda m: bool(m and r'\Real_T' not in m.group(1)))(re.search(
                            r'\\begin\s*\{definition\}\[Class-Builder Identity Principle\]'
                            r'(.*?)\\end\s*\{definition\}', source, re.S))
                    ))((ROOT / expansion['location'].split(':', 1)[0]).read_text(encoding='utf-8'))
                )
            )
            continue
        if expansion["kind"] == "unique":
            templates = unique_justification(expansion["trees"], schema, expansion["location"])
            for variant, template in zip(schema, templates):
                suffix = '' if variant['variant'] == 'intro' else ':' + variant['variant']
                entry_key = key + suffix
                registry[entry_key] = dict(
                    id=entry_key, label=variant['inferenceLabel'], vars=[], fresh=[],
                    premises=variant['premises'], conclusion=variant['conclusion'],
                    template=resolve_label(template, targets, expansion['location']),
                    kind='unique', mode=expansion['mode'],
                    variant=variant['variant'], locals=[],
                    definitionLabel=resolve_label(
                        r'D\ref{def:uniqueness}' if variant['variant'] == 'atmost-intro'
                        else r'D\ref{def:unique-existence}',
                        targets, expansion['location']
                    )
                )
            continue
        # The theorem heading may use different typography from the inference label.
        # Match applications using the actual RightLabel, not the heading text.
        if expansion["kind"] == "restricted":
            template = restricted_justification(expansion["tree"], schema,
                                                expansion["mode"], expansion["location"])
        elif expansion["kind"] == "scoped":
            template = scoped_template(expansion["tree"], schema,
                                       expansion["discharge"].split(","), key)
        elif expansion["kind"] == "subproof":
            template = proof_template_subproof(
                expansion["tree"], schema["premises"][0], schema["assumption"],
                schema["conclusion"], expansion["discharge"], key
            )
        else:
            source_tree = (rule_formula_metavariables(expansion["tree"])
                           if key in _GREEK_FORMULA_RULES else expansion["tree"])
            template = proof_template(
                source_tree, schema["premises"], schema["conclusion"], key
            )
        template = resolve_label(template, targets, expansion["location"])
        template = freshen_local_template_labels(
            template, expansion["locals"], expansion["location"]
        )
        entry = {
            "id": key, "label": schema["inferenceLabel"], "vars": expansion["vars"],
            "fresh": expansion["fresh"], "premises": schema["premises"],
            "conclusion": schema["conclusion"], "template": template,
            "kind": expansion["kind"], "locals": expansion["locals"]
        }
        if expansion["kind"] == "restricted":
            entry["mode"] = expansion["mode"]
        if expansion["kind"] == "subproof":
            entry["assumption"] = schema["assumption"]
            entry["discharge"] = expansion["discharge"]
            entry["eigen"] = expansion["eigen"]
        if expansion["kind"] == "scoped":
            entry["assumptions"] = schema["assumptions"]
            entry["discharges"] = expansion["discharge"].split(",")
            entry["eigens"] = expansion["eigen"].split(",")
        registry[key] = entry

    # Alias rules name an existing proposition application. Match its exact
    # premise order and conclusion at build time; keep only a reference
    # to the registered variant, never a second authored proof template.
    for key, (prop_id, location) in aliases.items():
        schema = schemata.get(key)
        prop = propositions.get(prop_id)
        if not schema or not prop:
            error(f"{location}: alias requires a declared rule and registered proposition")
        candidates = [
            i for i, variant in enumerate(prop['variants'])
            if variant['kind'] in ('direct', 'direction')
            and [canon(p) for p in variant['premises']] == [canon(p) for p in schema['premises']]
            and canon(variant['conclusion']) == canon(schema['conclusion'])
        ]
        if len(candidates) != 1:
            error(f"{location}: alias must match exactly one proposition application")
        index = candidates[0]
        variant = prop['variants'][index]
        if any(variant['template'].count(f'@@PE_PREMISE_{i}@@') != 1
               for i in range(len(variant['premises']))):
            error(f"{location}: alias requires a single use of each premise")
        registry[key] = dict(
            id=key, label=schema['inferenceLabel'], vars=prop['vars'],
            fresh=prop['fresh'], premises=schema['premises'],
            conclusion=schema['conclusion'], kind='ordinary',
            locals=variant['locals'], aliasOf=prop_id, aliasVariant=index)

    # Register Conjunction Congruence from its existing §17 Gentzen proof.
    # The source tree proves the corresponding implication; one final
    # application of ->E turns that theorem into the unary derived rule.
    con_source = ROOT / "Chapters" / "00-Technical-Reference" / "rules.tex"
    if con_source.exists():
        source = con_source.read_text(encoding="utf-8")
        heading = re.search(r"\\nbgparar\{Conjunction Congruence\}", source)
        if heading:
            tail = source[heading.end():]
            next_heading = re.search(r"\\nbgparar\{", tail)
            con_section = tail[:next_heading.start()] if next_heading else tail
            con_trees = TREE.findall(con_section)
            if len(con_trees) != 2:
                error("Conjunction Congruence: expected schematic rule and theorem proof")
            theorem_tree = con_trees[1].strip()
            theorem_root, _ = parse_tree(theorem_tree, "Conjunction Congruence")
            expected = (r"\((\varphi\leftrightarrow\psi)\to"
                        r"((\chi\land\varphi)\leftrightarrow(\chi\land\psi))\)")
            if canon(theorem_root["formula"]) != canon(expected):
                error("Conjunction Congruence: theorem proof has unexpected conclusion")
            # Verify the two conjunction-introduction applications have
            # premises in the primitive rule's required order.
            def check_conjunction_intro(node):
                count = 0
                if label_key(node.get("label")) == r"\land-I":
                    if len(node["children"]) != 2:
                        error("Conjunction Congruence: invalid conjunction introduction")
                    lhs, rhs = node["children"]
                    target = canon(node["formula"])
                    valid = (
                        target == canon(r"\(\chi\land\psi\)") and
                        canon(lhs["formula"]) == canon(r"\(\chi\)") and
                        canon(rhs["formula"]) == canon(r"\(\psi\)")
                    ) or (
                        target == canon(r"\(\chi\land\varphi\)") and
                        canon(lhs["formula"]) == canon(r"\(\chi\)") and
                        canon(rhs["formula"]) == canon(r"\(\varphi\)")
                    )
                    if not valid:
                        error("Conjunction Congruence: misplaced premises in conjunction introduction; use the corrected §17 proof")
                    count = 1
                return count + sum(check_conjunction_intro(child) for child in node["children"])
            if check_conjunction_intro(theorem_root) != 2:
                error("Conjunction Congruence: expected two conjunction introductions")

            # Mirror the same verified proof to handle the additional conjunct
            # on the right. Reorder both conjunctions and their introduction branches.
            def right_conjunct_formula(formula):
                return (formula.replace(r"\chi\land\varphi", r"\varphi\land\chi")
                               .replace(r"\chi\land\psi", r"\psi\land\chi"))

            def right_conjunct_proof(node):
                children = list(node["children"])
                if label_key(node.get("label")) == r"\land-I":
                    children.reverse()
                if not children:
                    return r"\AxiomC{" + right_conjunct_formula(node["formula"]) + "}"
                tree = "\n".join(right_conjunct_proof(child) for child in children)
                if node.get("label"):
                    tree += "\n" + r"\RightLabel{" + node["label"] + "}"
                rule = {1: "UnaryInfC", 2: "BinaryInfC"}.get(len(children))
                if not rule:
                    error("Conjunction Congruence: unsupported branch count")
                return tree + "\n" + "\\" + rule + "{" + right_conjunct_formula(node["formula"]) + "}"
            application = (theorem_tree + "\n" +
                r"\AxiomC{\(P\leftrightarrow Q\)}" + "\n" +
                r"\RightLabel{\(\to\)-E}" + "\n" +
                r"\BinaryInfC{\((S\land P)\leftrightarrow(S\land Q)\)}")
            con_premise = r"\(P\leftrightarrow Q\)"
            con_conclusion = r"\((S\land P)\leftrightarrow(S\land Q)\)"
            con_template = proof_template(application, [con_premise],
                                          con_conclusion, "Conjunction Congruence")
            # Rename only the schematic metavariables in the theorem proof.
            for old, new in ((r"\varphi", " P"), (r"\psi", " Q"), (r"\chi", " S")):
                con_template = con_template.replace(old, new)
            con_template = freshen_local_template_labels(
                con_template, ["1", "2", "3"], "Conjunction Congruence")
            con_conclusion_right = r"\((P\land S)\leftrightarrow(Q\land S)\)"
            application_right = (right_conjunct_proof(theorem_root) + "\n" +
                r"\AxiomC{\(P\leftrightarrow Q\)}" + "\n" +
                r"\RightLabel{\(\to\)-E}" + "\n" +
                r"\BinaryInfC{" + con_conclusion_right + "}")
            con_template_right = proof_template(application_right, [con_premise],
                con_conclusion_right, "Conjunction Congruence (right conjunct)")
            for old, new in ((r"\varphi", " P"), (r"\psi", " Q"), (r"\chi", " S")):
                con_template_right = con_template_right.replace(old, new)
            con_template_right = freshen_local_template_labels(
                con_template_right, ["1", "2", "3"], "Conjunction Congruence (right conjunct)")
            registry["rule:and-con"] = dict(
                id="rule:and-con", label=r"\(\land\)-Con",
                vars=["P", "Q", "S"], fresh=[],
                premises=[con_premise], conclusion=con_conclusion,
                template=con_template, templateRight=con_template_right,
                kind="and-con", locals=["1", "2", "3"])

    for i, entry in enumerate(registry.values()):
        for other in list(registry.values())[:i]:
            if label_key(entry['label']) == label_key(other['label']) and not (
                entry['kind'] == other['kind'] == 'unique' and
                entry['mode'] == other['mode'] == 'elim'):
                error("Multiple unrelated registered rules have the same inference label")
    OUT.parent.mkdir(parents=True, exist_ok=True)
    dependencies = dependency_index(tex_paths, targets, registry)
    if "rule:and-con" in registry:
        dependencies["rules"]["rule:and-con"] = {
            "id": "rule:and-con", "requires": [], "issues": []}
    OUT.write_text(
        json.dumps({"version": 7, "rules": registry, "propositions": propositions,
                    "dependencies": dependencies}, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )
    print(f"Proof registry: generated {len(registry)} rule(s) "
          f"({sum(len(e['premises']) == 1 and e['kind'] == 'ordinary' for e in registry.values())} unary, "
          f"{sum(len(e['premises']) == 2 for e in registry.values())} binary, "
          f"{sum(e['kind'] == 'subproof' for e in registry.values())} subproof) "
          f"and {len(propositions)} proposition(s) in {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    try:
        main()
    except ValueError as exc:
        print(f"Proof registry error: {exc}", file=sys.stderr)
        sys.exit(1)