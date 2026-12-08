'use strict';
// Choose a safe preview regression scope from the last successful revision.

// Layout and proof coverage are independent. If both are required, run full.
const rank = {none:0, landing:1, layout:2, proofs:2, full:3};
function combineModes(a,b) {
  if ((a === 'layout' && b === 'proofs') || (a === 'proofs' && b === 'layout')) return 'full';
  return rank[a] >= rank[b] ? a : b;
}

// Cosmetic assertion updates often accompany CSS changes. Only allow edits
// inside these existing, directly exercised layout helpers; signatures,
// imports, entry point, guide, corpus, and all other code remain literal.
const layoutHelpers = new Set([
  'check_contents_order','check_reading_title','exercise_landing',
  'exercise_inline_math_typography','exercise_standalone_launchers',
  'exercise_context_placement','exercise_subclass_placement'
]);
function layoutTestProjection(source) {
  let mask = false;
  const out = [];
  for (const line of source.replace(/\r\n/g,'\n').split('\n')) {
    if (/^\S/.test(line)) {
      const match = /^def ([a-z_]+)\([^\n]*\):$/.exec(line);
      mask = !!match && layoutHelpers.has(match[1]);
      out.push(line);
    } else if (!mask || !line.trim()) {
      // Ignore blank lines inside masked bodies as well.
      if (!mask) out.push(line);
    } else if (!/^    \S|^     /.test(line)) {
      // Unexpected indentation is not safe to mask.
      out.push(line);
    }
  }
  return out.join('\n');
}
function layoutTestOnly(before,after) {
  return typeof before === 'string' && typeof after === 'string' &&
    before !== after && layoutTestProjection(before) === layoutTestProjection(after);
}

// Only mask standalone, plain-text paragraphs outside TeX environments and
// display mathematics. Unknown syntax, inline TeX and structural edits keep
// their literal content. This intentionally favours false positives.
function proseProjection(source) {
  const blocks = source.replace(/\r\n/g, '\n').split(/(\n[ \t]*\n)/);
  const stack = [];
  let display = false, invalid = false;
  const output = [];
  for (const block of blocks) {
    const plain = block.trim() && !/[\\{}$%&#_^~]/.test(block) &&
      /[\p{L}]/u.test(block);
    output.push(!invalid && !display && stack.length === 0 && plain
      ? '<plain-prose-paragraph>' : block);
    const tokens = block.matchAll(/\\(begin|end)\{([^{}]+)\}|\\(\[|\])|\$\$/g);
    for (const m of tokens) {
      if (m[1] === 'begin') stack.push(m[2]);
      else if (m[1] === 'end') {
        if (stack.pop() !== m[2]) invalid = true;
      } else if (m[3] === '[') {
        if (display) invalid = true;
        display = true;
      } else if (m[3] === ']') {
        if (!display) invalid = true;
        display = false;
      } else display = !display;
    }
  }
  return !invalid && !display && !stack.length ? output.join('') : source;
}

function plainProseOnly(before, after) {
  return typeof before === 'string' && typeof after === 'string' &&
    before !== after && proseProjection(before) === proseProjection(after);
}

// An ordinary paragraph may contain unchanged inline mathematics, escaped
// punctuation and simple cross-references. Preserve the exact inline formulas
// and every structural command. Never classify edits inside proof/result
// environments or display mathematics as prose-only.
function proseWithReferencesProjection(source) {
  const blocks = source.replace(/\r\n/g, '\n').split(/(\n[ \t]*\n)/);
  const stack = [];
  let display = false, invalid = false;
  const output = [];
  for (const block of blocks) {
    const formulas = [];
    let prose = block.replace(/\\\([\s\S]*?\\\)|(?<!\\)\$(?!\$)(?:\\.|[^\\$\n])*\$/g,
      formula => { formulas.push(formula); return ' MATH '; });
    // Simple references and explicit escapes only; unknown macros, braces,
    // comments, labels, environment boundaries and displays remain literal.
    prose = prose.replace(/\\(?:ref|pageref|autoref)\*?\{[A-Za-z0-9_:.\-]+\}/g, ' ')
      .replace(/\\[#%&_{}$]/g, ' ').replace(/~/g, ' ');
    const ordinary = prose.trim() && !/[\\{}$%&#_^]/.test(prose) && /[\p{L}]/u.test(prose);
    output.push(!invalid && !display && stack.length === 0 && ordinary
      ? '<prose-with-references>' + JSON.stringify(formulas) : block);
    const tokens = block.matchAll(/\\(begin|end)\{([^{}]+)\}|\\(\[|\])|\$\$/g);
    for (const m of tokens) {
      if (m[1] === 'begin') stack.push(m[2]);
      else if (m[1] === 'end') {
        if (stack.pop() !== m[2]) invalid = true;
      } else if (m[3] === '[') {
        if (display) invalid = true;
        display = true;
      } else if (m[3] === ']') {
        if (!display) invalid = true;
        display = false;
      } else display = !display;
    }
  }
  return !invalid && !display && !stack.length ? output.join('') : source;
}

function proseReferencesOnly(before, after) {
  return typeof before === 'string' && typeof after === 'string' &&
    before !== after && proseWithReferencesProjection(before) === proseWithReferencesProjection(after);
}

// Copy edits in the dependency help are not changes to the dependency
// algorithm. Match only a concatenation of single-quoted string literals in
// this exact assignment (plus the empty-state sentence). Everything else is
// compared literally. A change to control flow never matches.
function dependencyHelpOnly(before, after) {
  if (typeof before !== 'string' || typeof after !== 'string' || before === after) return false;
  const quoted = "'(?:[^'\\\\\\r\\n]|\\\\.)*'";
  const help = new RegExp("(^[ \\t]*explanation\\.textContent = )"+quoted+
    "(?:\\s*\\+\\s*"+quoted+")*;", "gm");
  const empty = new RegExp("(^[ \\t]*empty\\.textContent = )"+quoted+";", "gm");
  const mask = s => s.replace(help, "$1<reader-help>;").replace(empty, "$1<empty-help>;");
  return mask(before) === mask(after);
}

function classify(changes) {
  let mode = 'none', node = false;
  const reasons = [];
  for (const {path, status, before, after} of changes) {
    let next = 'full', needsNode = true, reason = 'technical or unclassified input';
    if (path === 'README.md' || path === 'DEVELOPMENT.md' ||
        /^docs\/[^/].*\.md$/i.test(path)) {
      next = 'none'; needsNode = false; reason = 'documentation only';
    } else if (path === 'assets/landing.css') {
      next = 'landing'; needsNode = false; reason = 'homepage styling';
    } else if (path === 'assets/textbook.css' && status === 'M') {
      next = 'layout'; needsNode = false; reason = 'shared reading-page layout';
    } else if (path === 'assets/gentzen-panel.css') {
      next = 'full'; needsNode = false; reason = 'interactive proof and panel layout';
    } else if (path === 'scripts/test_explorer_browser.py' && status === 'M' && layoutTestOnly(before, after)) {
      next = 'layout'; needsNode = false; reason = 'existing layout test helper changes';
    } else if (path === 'scripts/gentzen-src/10-explorer-expansion-interface.part.js' &&
        status === 'M' && dependencyHelpOnly(before, after)) {
      next = 'none'; needsNode = true; reason = 'dependency help copy only';
    } else if (path === 'landing.tex' || path === 'about.tex') {
      if (status === 'M' && plainProseOnly(before, after)) {
        next = 'none'; needsNode = false; reason = 'isolated plain prose';
      } else {
        next = 'landing'; needsNode = true; reason = 'homepage or essay source';
      }
    } else if (/^Chapters\/.+\.tex$/.test(path) && status === 'M') {
      if (plainProseOnly(before, after)) {
        next = 'none'; needsNode = false; reason = 'isolated plain prose';
      } else if (proseReferencesOnly(before, after)) {
        next = 'none'; needsNode = true; reason = 'prose or cross-reference edit; unchanged mathematical and structural content';
      } else {
        next = 'proofs'; needsNode = true; reason = 'mathematical or structural source';
      }
    }
    // A deleted/added chapter can change navigation and the full registry;
    // unrecognized files and changes to the test policy are full-suite cases.
    mode = combineModes(mode, next);
    node ||= needsNode;
    reasons.push({path, mode:next, node:needsNode, reason});
  }
  return {mode, node, reasons};
}

function selfTest() {
  const assert = require('node:assert/strict');
  const change = (path, before, after, status='M') => ({path,before,after,status});
  const expect = (changes, mode, node) => {
    const got = classify(changes);
    assert.deepEqual([got.mode,got.node],[mode,node],JSON.stringify(changes));
  };
  expect([], 'none', false);
  expect([change('docs/guide.md')], 'none', false);
  expect([change('assets/landing.css')], 'landing', false);
  expect([change('landing.tex')], 'landing', true);
  expect([change('about.tex','Old paragraph.\n\nSecond paragraph.','New paragraph.\n\nSecond paragraph.')], 'none', false);
  expect([change('Chapters/a.tex','\\section{Title}\n\nOld paragraph.\n\n\\begin{proof}\nSome proof.\n\\end{proof}', '\\section{Title}\n\nNew paragraph.\n\n\\begin{proof}\nSome proof.\n\\end{proof}')], 'none', false);
  expect([change('Chapters/a.tex','\\begin{proof}\n\nOld sentence.\n\n\\end{proof}','\\begin{proof}\n\nNew sentence.\n\n\\end{proof}')], 'proofs', true);
  expect([change('Chapters/a.tex','\\[\n\nold\n\n\\]','\\[\n\nnew\n\n\\]')], 'proofs', true);
  expect([change('Chapters/a.tex','Text \\(a=b\\).','Text \\(a=c\\).')], 'proofs', true);
  expect([change('Chapters/a.tex','\\section{A}','\\section{B}')], 'proofs', true);
  expect([change('Chapters/a.tex',null,'New text.','A')], 'full', true);
  expect([change('assets/gentzen-panel.css')], 'full', false);
  expect([change('scripts/gentzen-src/06-class-builder-and-restricted-rules.part.js')], 'full', true);
  expect([change('.github/workflows/preview.yml'),change('docs/a.md')], 'full', true);
  expect([change('landing.tex'),change('Chapters/a.tex','\\label{a}','\\label{b}')], 'proofs', true);
  expect([change('assets/textbook.css'),change('Chapters/a.tex','\\label{a}','\\label{b}')], 'full', true);
  expect([change('assets/textbook.css')], 'layout', false);
  expect([change('assets/textbook.css',null,null,'D')], 'full', true);
  expect([change('landing.tex'),change('assets/textbook.css')], 'layout', true);
  expect([change('Chapters/a.tex','\\label{a}','\\label{b}'),change('assets/textbook.css')], 'full', true);
  const oldLayout = 'def check_reading_title(page):\n    assert True\n\ndef exercise_guide(page):\n    assert True\n';
  const newLayout = oldLayout.replace('    assert True','    assert 1 == 1');
  expect([change('scripts/test_explorer_browser.py',oldLayout,newLayout)], 'layout', false);
  expect([change('assets/textbook.css'),change('scripts/test_explorer_browser.py',oldLayout,newLayout)], 'layout', false);
  expect([change('scripts/test_explorer_browser.py',oldLayout,oldLayout.replace('def exercise_guide(page):\n    assert True','def exercise_guide(page):\n    assert False'))], 'full', true);
  expect([change('scripts/test_explorer_browser.py',oldLayout,oldLayout.replace('check_reading_title(page)','check_reading_title(page, extra)'))], 'full', true);
  expect([change('scripts/test_explorer_browser.py',oldLayout,'import sys\n'+newLayout)], 'full', true);
  const beforeRef = 'When using \\(A\\), mark D\\# in the display. See Metatheorem~\\ref{meta:obsolete}.';
  const afterRef = 'When using \\(A\\), mark D\\# in the display.';
  expect([change('Chapters/a.tex',beforeRef,afterRef)], 'none', true);
  expect([change('Chapters/a.tex',beforeRef,afterRef.replace('\\(A\\)','\\(B\\)'))], 'proofs', true);
  expect([change('Chapters/a.tex','\\begin{proof}\n'+beforeRef+'\n\\end{proof}','\\begin{proof}\n'+afterRef+'\n\\end{proof}')], 'proofs', true);
  expect([change('Chapters/a.tex',beforeRef,afterRef+'\\label{new}')], 'proofs', true);
  expect([change('Chapters/a.tex','Text \\(a=b\\).','Text \\(a=c\\).')], 'proofs', true);
  expect([change('Chapters/a.tex','Text \\(a=b\\).','Other text \\(a=b\\).')], 'none', true);
  const helpPath = 'scripts/gentzen-src/10-explorer-expansion-interface.part.js';
  const oldHelp = "    explanation.textContent = 'Old ' +\n      'help.';\n    empty.textContent = 'None.';\n    help.append(toggle,explanation);";
  const newHelp = "    explanation.textContent = 'New help.';\n    empty.textContent = 'Nothing.';\n    help.append(toggle,explanation);";
  expect([change(helpPath,oldHelp,newHelp)], 'none', true);
  expect([change(helpPath,oldHelp,newHelp.replace('help.append','other.append'))], 'full', true);
  expect([change(helpPath,oldHelp,newHelp.replace("'New help.'","someFunction()"))], 'full', true);
  expect([change('unknown.txt')], 'full', true);
  console.log('PASS regression-plan classification fixtures');
}

const fs = require('node:fs');
const {execFileSync} = require('node:child_process');
function run(command, args) {
  return execFileSync(command,args,{encoding:'utf8',maxBuffer:32*1024*1024,
    timeout:30000,stdio:['ignore','pipe','pipe']});
}
const git = (...args) => run('git',args);

function full(reason) { return {mode:'full',node:true,reasons:[],reason}; }

function plan() {
  if (process.env.GITHUB_EVENT_NAME !== 'push' || process.env.GITHUB_RUN_ATTEMPT !== '1')
    return full('manual dispatch or rerun: comprehensive validation');
  const head = git('rev-parse','HEAD').trim();
  const repo = process.env.GITHUB_REPOSITORY;
  const branch = process.env.GITHUB_REF_NAME;
  const id = process.env.GITHUB_RUN_ID;
  if (!repo || !branch || !id || !/^[a-f0-9]{40}$/.test(head)) return full('missing workflow metadata');
  const response = JSON.parse(run('gh',['api','--method','GET',
    'repos/'+repo+'/actions/workflows/preview.yml/runs',
    '-f','branch='+branch,'-f','status=success','-f','per_page=30']));
  const prior = response.workflow_runs?.find(r =>
    String(r.id) !== id && BigInt(r.id) < BigInt(id) &&
    r.head_branch === branch && r.conclusion === 'success');
  if (!prior || !/^[a-f0-9]{40}$/.test(prior.head_sha)) return full('no earlier successful preview on this branch');
  const base = prior.head_sha;
  try { git('merge-base','--is-ancestor',base,head); }
  catch { return full('last successful preview is not an ancestor of this revision'); }
  const fields = git('diff','--name-status','--no-renames','-z',base,head).split('\0');
  if (fields.pop() !== '' || fields.length % 2 !== 0) return full('unexpected git diff format');
  const changes = [];
  for (let i=0;i<fields.length;i+=2) {
    const [status,path] = fields.slice(i,i+2);
    if (!/^[AMD]$/.test(status) || !path) return full('unsupported change status');
    let before, after;
    if (status === 'M' && (path === 'about.tex' || path === 'landing.tex' || path === 'scripts/test_explorer_browser.py' ||
        path === 'scripts/gentzen-src/10-explorer-expansion-interface.part.js' || /^Chapters\/.+\.tex$/.test(path))) {
      before = git('show',base+':'+path);
      after = git('show',head+':'+path);
    }
    changes.push({status,path,before,after});
  }
  return {...classify(changes),base,reason:'cumulative changes since successful preview '+base.slice(0,12)};
}

if (process.argv.includes('--self-test')) { selfTest(); }
else {
  let result;
  try { result=plan(); }
  catch (err) {
    // An API outage, missing history or malformed input must never skip tests.
    result=full('comparison unavailable; safe fallback ('+err.name+')');
  }
  const browsers = ['full','layout'].includes(result.mode) ? ['chromium','firefox']
    : result.mode === 'proofs' ? ['firefox'] : ['chromium'];
  const output = [
    'browser_mode='+result.mode,
    'browsers='+JSON.stringify(browsers),
    'node_tests='+String(result.node)
  ].join('\n')+'\n';
  fs.appendFileSync(process.env.GITHUB_OUTPUT,output);
  const details = ['## Regression plan','',
    '- Browser mode: **'+result.mode+'**',
    '- Node expansion tests: **'+(result.node?'required':'not required')+'**',
    '- Basis: '+result.reason,'',
    ...result.reasons.map(r=>'- '+JSON.stringify(r.path)+': '+r.reason),''].join('\n');
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,details+'\n');
  console.log(details);
}
