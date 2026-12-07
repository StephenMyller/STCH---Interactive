/* Home-page layout. Move the actual Lwarp TOC into the standard navigation
   container before the existing theme and collapsible-TOC handlers run. */
(() => {
  const scriptURL = document.currentScript?.src;
  function setupLandingPage() {
    const main = document.querySelector('main.bodycontainer');
    const shell = main?.parentElement;
    if (!shell || !main.querySelector('.book-landing-intro')) return;
    const source = main.querySelector('nav.toc');
    if (!source || !source.querySelector('a[href]')) return;
    // Do not change the manuscript if the expected Lwarp layout is absent.
    if (shell.querySelector(':scope > .sidetoccontainer')) return;

    const sidebar = document.createElement('div');
    sidebar.className = 'sidetoccontainer';
    const heading = document.createElement('div');
    heading.className = 'sidetoctitle';
    const label = document.createElement('span');
    label.textContent = 'Contents';
    heading.append(label);
    const contents = document.createElement('div');
    contents.className = 'sidetoccontents';
    contents.id = 'book-landing-contents';
    const mobile = document.createElement('button');
    mobile.type = 'button';
    mobile.className = 'book-landing-mobile-toggle';
    mobile.setAttribute('aria-controls', contents.id);
    heading.append(mobile);

    // Lwarp puts an anchor between its Contents heading and the actual nav.
    let previous = source.previousElementSibling;
    while (previous?.matches('a:not([href])')) {
      previous = previous.previousElementSibling;
    }
    if (previous?.matches('h1,h2,h3,h4,h5,h6') &&
        previous.textContent.trim() === 'Contents') {
      if (previous.id) heading.id = previous.id;
      previous.remove();
    }
    // Move rather than reconstruct the TOC, preserving every generated link,
    // number, hierarchy class and destination.
    contents.append(...source.childNodes);
    source.classList.remove('toc');
    source.classList.add('sidetoc');
    source.setAttribute('aria-label', 'Table of contents');
    source.append(heading, contents);
    sidebar.append(source);
    main.before(sidebar);
    shell.classList.remove('bodywithoutsidetoc');
    shell.classList.add('bodyandsidetoc', 'book-landing-layout');
    document.documentElement.classList.add('book-landing');

    // Use the publisher's existing version query on the new stylesheet too.
    const base = new URL(scriptURL || 'assets/gentzen.js', document.baseURI);
    const cssURL = new URL('landing.css', base);
    cssURL.search = base.search;
    const css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = cssURL.href;
    css.addEventListener('load',()=>{
      document.dispatchEvent(new Event('book-landing-layout-ready'));
    },{once:true});
    document.head.append(css);

    const narrow = window.matchMedia('(max-width: 800px)');
    let mobileOpen = false;
    function updateDisclosure() {
      const expanded = !narrow.matches || mobileOpen;
      shell.classList.toggle('book-landing-mobile-closed', !expanded);
      mobile.textContent = expanded ? '▾' : '▸';
      mobile.setAttribute('aria-expanded', String(expanded));
      mobile.setAttribute('aria-label', expanded ? 'Hide contents' : 'Show contents');
    }
    mobile.addEventListener('click', () => {
      mobileOpen = !mobileOpen;
      updateDisclosure();
    });
    narrow.addEventListener('change', updateDisclosure);
    updateDisclosure();
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', setupLandingPage, {once: true});
  } else {
    setupLandingPage();
  }
})();

/* Place the existing theme toggle INSIDE the actual Contents header.
   Lwarp can wrap the heading in intermediate divs, so do not require it
   to be a direct child of the sidebar container. This code does not
   recreate the button; its original theme handler and persistence remain. */
(() => {
  function placeThemeToggle() {
    const heading = document.querySelector('.sidetoccontainer .sidetoctitle')
      || document.querySelector('.sidetoctitle');
    const button = document.querySelector('.book-theme-toggle');
    if (!heading || !button) return false;
    if (button.parentElement !== heading) heading.appendChild(button);
    // Register the accessibility updater once, regardless of how often
    // other site scripts reconstruct their DOM.
    if (!button.dataset.contentsThemeReady) {
      button.dataset.contentsThemeReady = 'true';
      const update = () => {
        const dark = document.documentElement.dataset.bookTheme === 'dark';
        const label = dark ? 'Switch to light mode' : 'Switch to dark mode';
        button.setAttribute('aria-label', label);
        button.setAttribute('title', label);
        button.setAttribute('aria-pressed', String(dark));
      };
      update();
      const themeObserver = new MutationObserver(update);
      themeObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-book-theme']
      });
    }
    return true;
  }
  function initialize() {
    if (placeThemeToggle()) return;
    // The separate theme script may create the button only after our own
    // DOMContentLoaded listener. Observe until the required elements exist;
    // don't give up after an arbitrary timeout.
    const observer = new MutationObserver(() => {
      if (placeThemeToggle()) observer.disconnect();
    });
    observer.observe(document.documentElement, {childList: true, subtree: true});
    window.addEventListener('load', placeThemeToggle, {once: true});
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initialize, {once: true});
  } else {
    initialize();
  }
})();

/* Collapsible Lwarp table of contents. Home expands the mathematical outline. */
document.addEventListener('DOMContentLoaded', () => {
  const nav = document.querySelector('nav.sidetoc');
  if (!nav) return;

  // Front matter is navigation, not part of the mathematical hierarchy.
  // Keep the original About destination and place it after the outline.
  const contents=nav.querySelector('.sidetoccontents') || nav;
  const about=[...contents.querySelectorAll('a[href]')].find(link =>
    link.textContent.trim()==='About' && /\/About\.html$/i.test(new URL(link.href).pathname));
  if(about){
    const row=about.closest('p');
    if(row){
      row.classList.add('gentzen-toc-about');
      contents.append(row);
      if(new URL(about.href).pathname===location.pathname)
        about.setAttribute('aria-current','page');
    }
  }
  // Lwarp's homepage TOC omits its own Home link. Use the same
  // navigation structure on every page, without duplicating existing links.
  if(!contents.querySelector('a.linkhome')){
    const row=document.createElement('p');
    const home=document.createElement('a');
    home.className='linkhome';
    home.href='index.html';
    home.textContent='Home';
    if(document.documentElement.classList.contains('book-landing'))
      home.setAttribute('aria-current','page');
    row.append(home);
    contents.prepend(row);
  }

  const levels = [
    'tocpart', 'tocchapter', 'tocsection',
    'tocsubsection', 'tocsubsubsection',
    'tocparagraph', 'tocsubparagraph'
  ];
  const entries = [...nav.querySelectorAll('a')]
    .map(link => ({
      link,
      row: link.closest('p'),
      level: levels.findIndex(name =>
        link.classList.contains(name))
    }))
    .filter(entry => entry.row && entry.level >= 0);

  const stack = [];

  for (const entry of entries) {
    while (
      stack.length &&
      stack[stack.length - 1].level >= entry.level
    ) {
      stack.pop();
    }
    entry.parents = [...stack];
    stack.push(entry);
  }
  const onThisPage = entry =>
    new URL(entry.link.href).pathname === location.pathname;

  function refresh() {
    for (const entry of entries) {
      entry.row.hidden =
        entry.parents.some(parent => !parent.expanded);

      if (entry.toggle) {
        entry.toggle.textContent =
          entry.expanded ? '▾' : '▸';
        entry.toggle.setAttribute(
          'aria-expanded', String(entry.expanded));
      }
    }
  }
  for (const entry of entries) {
    const children = entries.filter(other =>
      other.parents.includes(entry));

    entry.row.classList.add('gentzen-toc-entry');
    entry.row.style.setProperty(
      '--toc-level', Math.max(0, entry.level - 2));

    // On Home, expand the mathematical outline, but keep the Technical
    // Appendix and its descendants collapsed. Reading pages retain their
    // current-branch behaviour.
    const isAppendix = item => /\/Technical-Appendix\.html$/i.test(
      new URL(item.link.href).pathname);
    const onHome = document.documentElement.classList.contains('book-landing');
    entry.expanded = onHome
      ? ![...entry.parents, entry].some(isAppendix)
      : (onThisPage(entry) || children.some(onThisPage));

    const control = document.createElement(
      children.length ? 'button' : 'span'
    );
    control.className = children.length
      ? 'gentzen-toc-toggle'
      : 'gentzen-toc-placeholder';

    if (children.length) {
      control.type = 'button';
      control.setAttribute(
        'aria-label',
        `Toggle ${entry.link.textContent.trim()}`
      );
      control.addEventListener('click', () => {
        entry.expanded = !entry.expanded;
        refresh();
      });
      entry.toggle = control;
    } else {
      control.setAttribute('aria-hidden', 'true');
    }
    entry.link.before(control);
  }

  refresh();
});



/* Move Lwarp's page navigation beneath the manuscript. */
document.addEventListener('DOMContentLoaded', () => {
  const main = document.querySelector('main.bodycontainer');

  const pager = document.querySelector(
    'footer .book-pagination, footer .book-page-navigation'
  );

  if (!main || !pager) return;

  // Use the class expected by our existing CSS.
  pager.classList.add('book-pagination');
  // Remember the original footer before moving the navigation.
  const footer = pager.closest('footer');

  // Move the links into the middle reading column.
  main.appendChild(pager);

  // Identify the Next button for right alignment.
  for (const link of pager.querySelectorAll('a')) {
    if (link.textContent.trim().toLowerCase().startsWith('next')) {
      link.classList.add('book-pagination-next');
      // About is supplementary front matter, not the beginning of the
      // mathematical exposition. Only the homepage gets this label.
      if(main.querySelector('.book-landing-intro')){
        const start=document.querySelector('nav.sidetoc a.tocsection[href^="Foundations-NBG.html"]');
        if(start){
          link.href=new URL(start.href).pathname;
          link.textContent='Begin Reading';
        }
      }
    }
  }
  // Remove Lwarp's now-empty full-width footer.
  if (footer && !footer.textContent.trim()) {
    footer.remove();
  }
});



/* Inline mathematics is an atomic SVG box. Browsers may break at its
   edges, even between a formula and immediately adjoining punctuation.
   Group only the attached characters, not the surrounding prose. */
(() => {
  const selector='mjx-container:not([display="true"])';
  const unitClass='book-inline-math-unit';
  const prose='main.bodycontainer,#gentzen-panel,.gentzen-panel,.pe-commentary-body,.pe-dependency-panel,nav.sidetoc';
  const excluded='.pe-tree,.proof-explorer-stage,.explorerderivation,pre,code,script,style';
  // In addition to brackets/quotes, preserve lexical prefixes/suffixes
  // such as CB in CB∈-I, -E, -I*, and ordinal endings. Never eat spaces.
  const before=/(?:[\p{L}\p{N}]+[-‐‑]?)?[\p{Ps}\p{Pi}"']*$/u;
  const after=/^(?:[\p{L}\p{N}]+|[-‐‑][\p{L}\p{N}]+(?:[-‐‑][\p{L}\p{N}]+)*\*?)?[\p{Pe}\p{Pf}.,;:!?…"'’]*/u;
  function textSibling(node,direction){
    let sibling=node[direction];
    while(sibling?.nodeType===Node.TEXT_NODE&&!sibling.data.length)
      sibling=sibling[direction];
    return sibling?.nodeType===Node.TEXT_NODE?sibling:null;
  }
  function glueInlineMath(root=document){
    const maths=[...root.querySelectorAll(selector)];
    for(const math of maths){
      if(!math.closest(prose)||math.closest(excluded)||math.closest('.'+unitClass)||
         (math.closest('.formalderivation')&&!math.closest('.derivationnote')))continue;
      let atom=math;
      // Preserve whole inline links/emphasis spans when they contain only
      // the formula. Do not split formatting, links or MathJax internals.
      while(atom.parentElement?.matches('a,span,em,strong,i,b,small')&&
        [...atom.parentElement.childNodes].every(n=>n===atom||
          (n.nodeType===Node.TEXT_NODE&&!n.data.length))&&
        getComputedStyle(atom.parentElement).display==='inline'){
        atom=atom.parentElement;
      }
      const left=textSibling(atom,'previousSibling');
      const right=textSibling(atom,'nextSibling');
      const prefix=left?.data.match(before)?.[0]||'';
      const suffix=right?.data.match(after)?.[0]||'';
      if(!prefix&&!suffix)continue;
      const unit=document.createElement('span');
      unit.className=unitClass;
      atom.before(unit);
      if(prefix){
        const attached=left.splitText(left.length-prefix.length);
        unit.append(attached);
      }
      unit.append(atom);
      if(suffix){
        right.splitText(suffix.length);
        unit.append(right);
      }
    }
  }
  // Existing manuscript and authored commentary are processed once after
  // MathJax startup. Runtime-generated dependency prose explicitly requests
  // the same pass when ready; no document-wide mutation observer is needed.
  document.addEventListener('stch:inline-math-ready',event=>{
    if(event.target instanceof Element)glueInlineMath(event.target);
  });

  function reveal() {
    try{glueInlineMath();}
    catch(error){console.warn('Inline math typography:',error);}
    document.documentElement.classList.add('book-math-ready');
  }

  function waitForMathJax() {
    const promise = window.MathJax?.startup?.promise;

    if (promise && typeof promise.then === 'function') {
      promise.then(reveal, reveal);
    } else {
      reveal();
    }
  }
  if (document.readyState === 'loading') {
    document.addEventListener(
      'DOMContentLoaded',
      waitForMathJax,
      { once: true }
    );
  } else {
    waitForMathJax();
  }
})();

