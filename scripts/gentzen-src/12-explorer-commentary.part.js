/* Optional, author-supplied commentary. The controller observes successful
   redraws and uses the existing controls; it never edits a proof or registry. */
(() => {
  'use strict';
  if (!new URLSearchParams(location.search).has('proof-explorer')) return;

  const style = document.createElement('style');
  style.textContent = [
    '.pe-commentary-panel { flex: 0 0 auto; max-height: 36vh; overflow-y: auto;',
    '  border-top: 1px solid #8886; padding: .8rem 1.25rem;',
    '  background: inherit; box-sizing: border-box; }',
    '.pe-commentary-panel[hidden], .pe-commentary-step[hidden] { display: none !important; }',
    '.pe-commentary-inner { max-width: 62rem; margin: 0 auto; }',
    '.pe-commentary-head, .pe-commentary-controls { display: flex; flex-wrap: wrap;',
    '  align-items: center; gap: .55rem; }',
    '.pe-commentary-head { justify-content: space-between; margin-bottom: .45rem; }',
    '.pe-commentary-head h2 { font-size: .95rem; margin: 0; font-weight: 600; }',
    '.pe-commentary-title { font-weight: 600; font-size: 1.02rem; }',
    '.pe-commentary-title p { margin: .25rem 0; }',
    '.pe-commentary-body { line-height: 1.5; font-size: .96rem; }',
    '.pe-commentary-body p { margin: .35rem 0; max-width: none; }',
    '.pe-commentary-controls { margin-top: .65rem; }',
    '.pe-commentary-panel button, .pe-commentary-panel select { font: inherit;',
    '  font-size: .83rem; color: inherit; background: transparent;',
    '  border: 1px solid #8888; border-radius: .25rem; padding: .3rem .6rem; }',
    '.pe-commentary-panel button { cursor: pointer; }',
    '.pe-commentary-panel button:disabled { opacity: .4; cursor: default; }',
    '.pe-commentary-panel select { max-width: 100%; }',
    'html[data-book-theme="dark"] .pe-commentary-panel select option { background: #282d35; color: #e8e9ed; }',
    '.pe-commentary-status { font-size: .82rem; opacity: .75; margin: .35rem 0 0; }',
    '.pe-commentary-status:empty { display: none; }',
    '.pe-node.pe-commentary-focus > .pe-step > .pe-conclusion,',
    '.pe-node.pe-commentary-focus > .pe-step > .pe-rule-row > .pe-right-label,',
    '.pe-node.pe-commentary-focus.pe-leaf > .pe-conclusion {',
    '  background: #8ca5c833; outline: 1px solid #7d96b3; border-radius: .15rem; }',
    '@media(max-width: 760px) { .pe-commentary-panel { max-height: 38vh; padding: .65rem .8rem; } }'
  ].join('\n');
  document.head.append(style);

  const read = (el, property) => el.style.getPropertyValue(property).trim();
  const button = (text, handler) => {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = text; b.addEventListener('click', handler);
    return b;
  };
  const controllers = new WeakMap();

  function mount(stage) {
    const proof = stage.querySelector(':scope > .explorerderivation, :scope > .formalderivation');
    const id = proof && read(proof, '--explorer-id');
    if (!id) return null;
    const sources = [...document.querySelectorAll('.pe-commentary-source')]
      .filter(el => read(el, '--pe-commentary-id') === id);
    if (sources.length !== 1) return null; // absent or ambiguous: leave viewer alone
    const notes = [...sources[0].querySelectorAll('.pe-commentary-step')];
    if (!notes.length) return null;
    const overlay = stage.closest('.proof-explorer-overlay');
    const toolbar = overlay?.querySelector('.proof-explorer-toolbar');
    const viewport = overlay?.querySelector('.proof-explorer-viewport');
    if (!overlay || !toolbar || !viewport) return null;

    const panel = document.createElement('aside');
    panel.className = 'pe-commentary-panel';
    panel.setAttribute('aria-label', 'Proof commentary');
    panel.hidden = true;
    const inner = document.createElement('div'); inner.className = 'pe-commentary-inner';
    const head = document.createElement('div'); head.className = 'pe-commentary-head';
    const title = document.createElement('h2'); title.textContent = 'Commentary';
    const select = document.createElement('select');
    select.setAttribute('aria-label', 'Choose commentary note');
    const content = document.createElement('div');
    const controls = document.createElement('div'); controls.className = 'pe-commentary-controls';
    const status = document.createElement('p'); status.className = 'pe-commentary-status';
    status.setAttribute('role', 'status');
    let index = 0, priorTarget = false;

    const meta = notes.map((note, i) => {
      const anchor = read(note, '--pe-note-anchor');
      const action = read(note, '--pe-note-action');
      const opt = document.createElement('option');
      opt.value = String(i);
      opt.textContent = (i+1) + '. ' + (note.querySelector('.pe-commentary-title')?.textContent.trim() || 'Note');
      select.append(opt);
      return {anchor, action};
    });
    function targets(anchor) {
      if (!anchor || anchor === '-') return [];
      return [...stage.querySelectorAll('.pe-node[data-pe-anchor]')]
        .filter(node => node.dataset.peAnchor === anchor);
    }
    function expansionLink(node) {
      return node?.querySelector(':scope > .pe-step > .pe-rule-row > .pe-right-label a[href^="#proof-expand-"]');
    }
    const deps = () => toolbar.querySelector('button[aria-label="Toggle theorem dependencies"]');
    function clearHighlights() {
      stage.querySelectorAll('.pe-commentary-focus').forEach(node => node.classList.remove('pe-commentary-focus'));
    }
    function resize() {
      requestAnimationFrame(() => {
        stage.proofExplorerCenterIfFits?.();
        stage.proofExplorerSyncLines?.();
      });
    }
    function setOpen(open) {
      panel.hidden = !open;
      toggle.setAttribute('aria-expanded', String(open));
      if (!open) clearHighlights();
      else refresh(false);
      resize();
    }
    function choose(i) {
      index = Math.max(0, Math.min(notes.length - 1, i));
      priorTarget = false;
      refresh(false);
    }
    const previous = button('Previous', () => choose(index-1));
    const next = button('Next', () => {
      if (index === notes.length-1) setOpen(false);
      else choose(index+1);
    });
    const locate = button('Locate', () => {
      const nodes = targets(meta[index].anchor);
      if (nodes.length !== 1) return;
      const n = nodes[0].querySelector(':scope > .pe-step, :scope > .pe-conclusion') || nodes[0];
      const b = n.getBoundingClientRect(), v = viewport.getBoundingClientRect();
      stage.proofExplorerPanBy?.(v.left+v.width/2-(b.left+b.width/2), v.top+v.height/2-(b.top+b.height/2));
    });
    const action = button('Expand highlighted inference', () => {
      const m = meta[index], found = targets(m.anchor);
      if (m.action === 'expand' && found.length === 1) expansionLink(found[0])?.click();
      if (m.action === 'dependencies') {
        const control = deps();
        if (control?.getAttribute('aria-expanded') === 'false') control.click();
      }
    });
    const close = button('Close', () => setOpen(false));
    const toggle = button('Commentary', () => setOpen(panel.hidden));
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-label', 'Toggle proof commentary');

    function refresh(redrawn) {
      clearHighlights();
      if (panel.hidden) return;
      let m = meta[index], found = targets(m.anchor);
      // Advance only after the highlighted expandable inference disappears
      // and the next authored anchor actually becomes visible. Undo,
      // contraction, failed expansion and unrelated clicks do not force a step.
      if (redrawn && priorTarget && m.action === 'expand' && !found.length &&
          index+1 < notes.length && targets(meta[index+1].anchor).length) {
        index++; m = meta[index]; found = targets(m.anchor);
      }
      found.forEach(node => node.classList.add('pe-commentary-focus'));
      notes.forEach((note,i) => {note.hidden = i !== index;});
      select.value = String(index);
      previous.disabled = index === 0;
      next.textContent = index === notes.length-1 ? 'Finish' : 'Next';
      locate.disabled = found.length !== 1;
      const link = found.length === 1 && expansionLink(found[0]);
      action.hidden = !['expand','dependencies'].includes(m.action);
      action.textContent = m.action === 'dependencies' ? 'Show dependencies' : 'Expand highlighted inference';
      action.disabled = m.action === 'expand' ? !link : !deps();
      priorTarget = Boolean(link);
      status.textContent = !m.anchor || m.anchor === '-' ? '' :
        found.length === 0 ? 'This part of the proof is not currently visible. Expand the relevant inference, or return to an earlier note.' :
        found.length > 1 ? 'This anchor occurs more than once in the current tree. Each occurrence is highlighted; choose an occurrence directly.' :
        m.action === 'expand' && !link ? 'No registered expansion is currently available at this inference.' : '';
    }
    select.addEventListener('change', () => choose(Number(select.value)));
    head.append(title, select, close);
    // Move the existing Lwarp HTML, rather than copying MathJax SVGs and IDs.
    notes.forEach(note => {note.hidden=true; content.append(note);});
    controls.append(previous, next, locate, action);
    inner.append(head, content, status, controls); panel.append(inner);
    overlay.append(panel);
    (toolbar.querySelector('.pe-toolbar-actions .pe-toolbar-action-group:last-child') || toolbar).append(toggle);
    if (new URLSearchParams(location.search).get('proof-guide') === '1') {
      setOpen(true);
      requestAnimationFrame(() => toolbar.querySelector('button[aria-label="Fit proof to window"]')?.click());
    }
    return {refresh};
  }

  document.addEventListener('stch:proof-rendered', event => {
    const stage = event.target;
    if (!stage.classList?.contains('proof-explorer-stage')) return;
    try {
      if (!controllers.has(stage)) controllers.set(stage, mount(stage));
      controllers.get(stage)?.refresh(true);
    } catch (error) {
      // An optional explanation must never prevent mathematical exploration.
      console.warn('Proof Explorer commentary unavailable:', error);
    }
  });
})();
