/* Contextual side panel: formal derivations, figures, and supplementary notes.
   Figures and notes can be opened from inline LaTeX hyperlinks.
   Derivations retain their original button controls. */

function setupGentzenPanels() {
  const main = document.querySelector('main.bodycontainer');
  const shell = main?.parentElement;
  if (!shell || !main) return;
  shell.classList.add('bodyandsidetoc');

  const items = [...main.querySelectorAll(
    '.formalderivation, .sideillustration, .sidecommentary'
  )];
  if (items.length === 0) return;

  // Home demonstrates the actual panel with one opt-in authored derivation.
  // Capture its identity before it is moved out of the manuscript.
  const landingSlot = main.querySelector('.book-landing-demo');
  const landingDemo = landingSlot?.querySelector('.formalderivation');
  const landingExplanation = main.querySelector('.book-landing-panel-explanation');
  if (landingDemo) landingDemo.dataset.landingDemo = 'true';

  // Save the original mathematical context BEFORE moving derivations into the
  // contextual side panel.  Later, the full-window Explorer can retrieve the
  // result's numbered reference and title from proof-rules.json, even when the
  // formalderivation does not carry an explicit --explorer-id.
  const contextIds = /^(?:prop|thm|theorem|th|lem|lemma|cor|corollary|meta|ax|axiom|rule):/;
  const contextAnchors = [...main.querySelectorAll('[id]')]
    .filter(node => contextIds.test(node.id));
  for (const item of items) {
    if (!item.classList.contains('formalderivation')) continue;
    for (let i = contextAnchors.length - 1; i >= 0; i--) {
      const anchor = contextAnchors[i];
      // A label can be on an ancestor, not just on a preceding sibling.
      if (anchor.contains(item) ||
          (anchor.compareDocumentPosition(item) & Node.DOCUMENT_POSITION_FOLLOWING)) {
        item.dataset.peContextId = anchor.id;
        break;
      }
    }
  }

  const panel = document.createElement('aside');
  panel.className = 'gentzen-panel';
  panel.id = 'gentzen-panel';
  panel.setAttribute('aria-label', 'Contextual derivations, illustrations, and notes');
  panel.setAttribute('aria-hidden', 'true');

  const card = document.createElement('div');
  card.className = 'gentzen-panel-card';
  const header = document.createElement('div');
  header.className = 'gentzen-panel-header';
  const title = document.createElement('strong');
  const close = document.createElement('button');
  close.className = 'gentzen-close';
  close.type = 'button';
  close.textContent = 'Close';
  header.append(title, close);

  const content = document.createElement('div');
  content.className = 'gentzen-panel-content';
  card.append(header, content);
  panel.append(card);
  shell.append(panel);

  const buttons = new Map();
  const anchors = new Map();
  const links = new Map(items.map(item => [item, []]));
  let active = null;

  const isFigure = item => item.classList.contains('sideillustration');
  const isNote = item => item.classList.contains('sidecommentary');
  const label = item => isFigure(item)
    ? 'illustration'
    : isNote(item) ? 'supplementary note' : 'formal derivation';

  // Lwarp's \hyperlink{side:ID}{...} creates a real HTML anchor.
  // Find its target rather than guessing the exact URL or Lwarp ID prefix.
  for (const link of main.querySelectorAll('a[href*="#"]')) {
    let id;
    try {
      id = decodeURIComponent(new URL(link.getAttribute('href'), document.baseURI).hash.slice(1));
    } catch {
      continue;
    }
    const target = document.getElementById(id);
    const item = target?.closest('.sideillustration, .sidecommentary');
    if (item && links.has(item)) links.get(item).push(link);
  }

  // MathJax bussproofs can reserve asymmetric space inside its SVG.
  // Center the visible ink, including inference labels, not the SVG box.
  // Limit this normalization to the homepage demonstration.
  function centerLandingProof() {
    if (active !== landingDemo || !landingDemo) return;
    const math = landingDemo.querySelector('p > mjx-container');
    const svg = math?.querySelector(':scope > svg');
    if (!math || !svg || !svg.clientWidth) return;
    // Freeze the intrinsic width before altering the outer box. Clear the
    // old offset before measuring; repeated calls are idempotent.
    const originalWidth = svg.getBoundingClientRect().width;
    if (!(originalWidth > 0)) return;
    math.style.setProperty('--landing-proof-svg-width', originalWidth + 'px');
    math.style.setProperty('--landing-proof-ink-offset', '0px');
    const svgRect = svg.getBoundingClientRect();
    const parts = [...svg.querySelectorAll('path, use, rect, line, polyline, polygon, circle, ellipse, text')]
      .filter(el => !el.closest('defs, clipPath, mask, symbol') &&
        getComputedStyle(el).visibility !== 'hidden')
      .map(el => el.getBoundingClientRect())
      .filter(r => r.width > 0 || r.height > 0);
    if (!parts.length) return;
    const left = Math.min(...parts.map(r => r.left));
    const right = Math.max(...parts.map(r => r.right));
    const pad = 5;
    if (!Number.isFinite(left + right) || right <= left) return;
    math.style.setProperty('--landing-proof-ink-width', (right - left + 2 * pad) + 'px');
    math.style.setProperty('--landing-proof-ink-offset', (svgRect.left - left + pad) + 'px');
  }

  function alignWithContext() {
    centerLandingProof();
    if (!active || window.innerWidth < 1360) return;

    const anchor = anchors.get(active);
    if (!anchor) return;

    const visual = isFigure(active)
      ? (active.querySelector('img, svg') || active)
      : isNote(active)
        ? (active.querySelector('blockquote, p') || active)
        : (active.querySelector('p mjx-container') || active);

    // Reset before measuring to avoid inheriting the previous item's position.
    panel.style.setProperty('--gentzen-anchor', '0px');
    const inset = visual.getBoundingClientRect().top - card.getBoundingClientRect().top;
    const panelY = panel.getBoundingClientRect().top + window.scrollY;
    const anchorY = anchor.getBoundingClientRect().top + window.scrollY;
    const padding = parseFloat(getComputedStyle(panel).paddingTop) || 0;
    const offset = Math.max(0, anchorY - panelY - padding - inset);
    panel.style.setProperty('--gentzen-anchor', `${Math.round(offset)}px`);
  }

  function hidePanel() {
    if (active) {
      active.hidden = true;
      const button = buttons.get(active);
      if (button) {
        button.textContent = `Show ${label(active)}`;
        button.setAttribute('aria-expanded', 'false');
      }
      for (const link of links.get(active)) {
        link.classList.remove('side-panel-link-active');
        link.setAttribute('aria-expanded', 'false');
      }
      anchors.get(active)?.classList.remove('gentzen-linked-proof');
    }
    active = null;
    panel.classList.remove('is-open');
    panel.setAttribute('aria-hidden', 'true');
    panel.style.removeProperty('--gentzen-anchor');
  }

  function toggleItem(item, anchor) {
    const wasOpen = active === item;
    hidePanel();
    if (wasOpen) return;

    active = item;
    item.hidden = false;
    if (anchor) anchors.set(item, anchor);
    if (item.classList.contains('formalderivation') && item !== landingDemo) {
      anchors.get(item)?.classList.add('gentzen-linked-proof');
    }

    const button = buttons.get(item);
    if (button) {
      button.textContent = `Hide ${label(item)}`;
      button.setAttribute('aria-expanded', 'true');
    }
    for (const link of links.get(item)) {
      link.classList.add('side-panel-link-active');
      link.setAttribute('aria-expanded', 'true');
    }

    title.textContent = label(item).replace(/^./, letter => letter.toUpperCase());
    panel.classList.add('is-open');
    panel.setAttribute('aria-hidden', 'false');
    content.scrollTop = 0;
    requestAnimationFrame(alignWithContext);
  }

  for (const item of items) {
    const derivation = item.classList.contains('formalderivation');
    let anchor = null;
    let proof = null;

       if (derivation) {
      // Associate a derivation with a preceding proof only
      // when no substantive content separates the two.
      proof = item.previousElementSibling;
      let checked = 0;
      while (proof && !proof.matches('.amsthmproof') && checked++ < 6) {
        if (
          proof.matches('h1, h2, h3, h4, h5, h6') ||
          proof.textContent.trim() !== '' ||
          proof.querySelector('img, svg, mjx-container, button')
        ) break;
        proof = proof.previousElementSibling;
      }
      if (!proof?.matches('.amsthmproof')) proof = null;
    } else {
      const previous = item.previousElementSibling;
      if (previous?.matches('p')) anchor = previous;
    }

    const itemLinks = links.get(item);
    if (!derivation && itemLinks.length) {
      // Inline references take the place of the illustration/note button.
      anchor = itemLinks[0];
      for (const link of itemLinks) {
        link.classList.add('side-panel-link');
        link.setAttribute('aria-controls', panel.id);
        link.setAttribute('aria-expanded', 'false');
        link.addEventListener('click', event => {
          if (event.defaultPrevented || event.button !== 0 ||
              event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          toggleItem(item, link);
        });
      }
    } else {
      // Derivations always have buttons; figures/notes without inline links do too.
      const trigger = document.createElement('div');
      trigger.className = 'derivation-trigger';
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = `Show ${label(item)}`;
      button.setAttribute('aria-controls', panel.id);
      button.setAttribute('aria-expanded', 'false');
      trigger.append(button);
      (derivation ? (proof || item) : item).before(trigger);
      anchor ||= proof || trigger;
      buttons.set(item, button);
      button.addEventListener('click', () => toggleItem(item, anchor));
    }

    if (item === landingDemo && landingExplanation) anchor = landingExplanation;
    anchors.set(item, anchor || item);
    content.append(item);
    item.hidden = true;

    if (isFigure(item)) {
      for (const img of item.querySelectorAll('img')) {
        img.addEventListener('load', alignWithContext);
      }
    }
  }

  if (landingDemo) {
    // At desktop widths retain the regular third-column panel. On narrow
    // screens move the same live panel into the demonstration, so opening
    // it by default never obscures the introduction. Preserve open state.
    const wide = window.matchMedia('(min-width: 1360px)');
    const placeLandingPanel = () => {
      const host = wide.matches ? shell : landingSlot;
      if (panel.parentElement !== host) host.append(panel);
      requestAnimationFrame(alignWithContext);
    };
    placeLandingPanel();
    wide.addEventListener('change', placeLandingPanel);
    toggleItem(landingDemo, anchors.get(landingDemo));
  }

  close.addEventListener('click', hidePanel);
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') hidePanel();
  });
  window.addEventListener('resize', alignWithContext);
  if ('ResizeObserver' in window) {
    const observer = new ResizeObserver(alignWithContext);
    observer.observe(main);
    if (landingDemo) observer.observe(content);
  }
}

document.addEventListener('DOMContentLoaded', () => {
  const promise = window.MathJax?.startup?.promise;
  if (promise && typeof promise.then === 'function') {
    promise.then(setupGentzenPanels, setupGentzenPanels);
  } else {
    setupGentzenPanels();
  }
});

