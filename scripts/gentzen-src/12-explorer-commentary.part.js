/* Optional, author-supplied commentary. The controller observes successful
   redraws and uses the existing controls; it never edits a proof or registry. */
(() => {
  'use strict';
  if (!new URLSearchParams(location.search).has('proof-explorer')) return;

  const style = document.createElement('style');
  style.textContent = `
    .pe-commentary-panel {
      --pe-note-bg: #fdfcf8;
      --pe-note-border: #bdb8ae;
      --pe-note-accent: #305b83;
      --pe-note-action-bg: #dceaf7;
      position: absolute; z-index: 4; width: min(340px, calc(100% - 24px));
      max-height: min(42vh, 360px); overflow: auto; box-sizing: border-box;
      background: var(--pe-note-bg); color: inherit;
      border: 1px solid var(--pe-note-border); border-radius: .55rem;
      padding: .8rem 1rem .7rem;
      box-shadow: 0 5px 20px #0002;
      touch-action: auto;
    }
    html[data-book-theme="dark"] .pe-commentary-panel {
      --pe-note-bg: #282e36;
      --pe-note-border: #515c69;
      --pe-note-accent: #b4d7fa;
      --pe-note-action-bg: #354e67;
      box-shadow: 0 5px 20px #0004;
    }
    .pe-commentary-panel.pe-commentary-docked {
      position: relative; inset: auto !important; flex: 0 0 auto;
      width: min(680px, calc(100% - 24px)); max-height: 34vh;
      align-self: center; margin: .45rem auto .65rem;
      box-shadow: none;
    }
    .pe-commentary-panel[hidden], .pe-commentary-step[hidden],
    .pe-commentary-controls[hidden], .pe-commentary-status[hidden] { display: none !important; }
    .pe-commentary-guide {
      width: min(440px, calc(100% - 24px));
      max-height: min(54vh, 480px);
      padding: 2.45rem 1.5rem 1rem;
    }
    .pe-commentary-guide.pe-commentary-docked { width: min(560px, calc(100% - 24px)); max-height: 36vh; }
    .pe-dependency-panel > .pe-commentary-completion {
      position: relative; inset: auto !important;
      width: 100%; max-height: none; overflow: visible;
      margin: .85rem 0 0; box-shadow: none;
    }
    .pe-commentary-guide .pe-commentary-finish {
      border: 1px solid #8887;
      border-radius: .3rem;
      padding: .3rem .6rem;
    }
    /* Equal text insets, a hanging-free block of justified prose, and
       separate space above the text for the grip and close control. */
    .pe-commentary-guide .pe-commentary-body {
      padding: 0;
      font-size: .98rem;
      line-height: 1.65;
    }
    .pe-commentary-guide .pe-commentary-body p {
      text-align: justify !important;
      text-indent: 0;
      hyphens: auto;
      line-height: 1.65;
      margin: 0 0 .7em;
    }
    .pe-commentary-guide .pe-commentary-body p:last-child { margin-bottom: .15rem; }
    /* The reader's one next action is distinguished typographically,
       not by adding a second competing button. */
    .pe-commentary-guide .pe-commentary-instruction {
      border-top: 1px solid var(--pe-note-border);
      margin-top: .75rem; padding-top: .65rem;
      font-size: .89rem; line-height: 1.5;
      color: var(--pe-note-accent);
    }
    .pe-commentary-guide .pe-commentary-body .pe-commentary-instruction p {
      text-align: left !important;
      font-size: inherit; line-height: inherit;
      margin: 0;
    }
    .proof-explorer-toolbar button.pe-commentary-deps {
      color: #825709 !important; border-color: #ad873f;
      text-shadow: 0 0 6px #b58b2830;
    }
    html[data-book-theme="dark"] .proof-explorer-toolbar button.pe-commentary-deps {
      color: #f3d37e !important; border-color: #a68d50;
      text-shadow: 0 0 8px #f4cb6250;
    }
    .pe-commentary-guide .pe-commentary-controls {
      justify-content: space-between; gap: .45rem;
      border-top: 0; padding-top: 0; margin-top: .9rem;
    }
    .pe-commentary-guide .pe-commentary-controls button {
      border: 0; padding: .2rem .25rem;
    }
    .pe-commentary-guide .pe-commentary-controls button:focus-visible {
      outline: 1px solid currentColor;
    }
    .pe-commentary-progress { font-size: .75rem; opacity: .6; }
    .pe-commentary-guide .pe-commentary-controls > .pe-commentary-progress { margin-inline-start: auto; }
    .pe-commentary-inner { position: relative; }
    .pe-commentary-head { position: absolute; top: -.35rem; right: -.5rem; }
    /* A small dedicated grip keeps prose selectable and never steals
       dragging gestures from the proof canvas. */
    .pe-commentary-panel .pe-commentary-grip {
      position: absolute; top: -.78rem; left: 50%; transform: translateX(-50%);
      width: 2.7rem; height: .85rem; padding: 0; border: 0;
      background: transparent; cursor: grab; touch-action: none;
      user-select: none; z-index: 1;
    }
    .pe-commentary-grip::before {
      content: ''; display: block; width: 1.65rem; height: 3px;
      border-radius: 2px; margin: auto; background: currentColor; opacity: .3;
    }
    .pe-commentary-grip:hover::before, .pe-commentary-grip:focus-visible::before { opacity: .8; }
    .pe-commentary-panel.pe-commentary-dragging .pe-commentary-grip { cursor: grabbing; }
    .pe-commentary-panel.pe-commentary-docked .pe-commentary-grip,
    .pe-commentary-panel.pe-commentary-completion .pe-commentary-grip { display: none; }
    .pe-commentary-title { display: none; }
    .pe-commentary-body { line-height: 1.5; font-size: .94rem; padding-right: .9rem; }
    .pe-commentary-body p { margin: .15rem 0 .45rem; max-width: none; }
    .pe-commentary-controls {
      display: flex; flex-wrap: wrap; align-items: center; gap: .3rem;
      margin-top: .55rem; padding-top: .5rem; border-top: 1px solid #8883;
    }
    .pe-commentary-panel button, .pe-commentary-panel select {
      font: inherit; font-size: .78rem; color: inherit; background: transparent;
      border: 1px solid #8885; border-radius: .25rem; padding: .25rem .4rem;
      line-height: 1.25;
    }
    .pe-commentary-panel button { cursor: pointer; }
    .pe-commentary-panel button:hover:not(:disabled) { background: #8882; }
    .pe-commentary-panel button:disabled { opacity: .35; cursor: default; }
    .pe-commentary-panel button[hidden] { display: none !important; }
    .pe-commentary-panel .pe-commentary-close {
      border: 0; font-size: 1.15rem; line-height: 1; padding: .2rem .35rem; opacity: .75;
    }
    /* Keep the grip and close control in their own quiet upper band.
       These declarations follow the shared button rules intentionally. */
    .pe-commentary-panel.pe-commentary-guide .pe-commentary-head {
      top: -1.95rem; right: -.9rem;
    }
    .pe-commentary-panel.pe-commentary-guide .pe-commentary-grip {
      top: -1.95rem; width: 3rem; height: .85rem;
      border: 0; padding: 0; background: transparent;
    }
    .pe-commentary-panel select { max-width: 100%; min-width: 0; flex: 1 1 8rem; }
    html[data-book-theme="dark"] .pe-commentary-panel select option { background: #282d35; color: #e8e9ed; }
    .pe-commentary-panel .pe-commentary-action {
      color: var(--pe-note-accent); background: var(--pe-note-action-bg);
      border-color: var(--pe-note-accent); font-weight: 600;
    }
    .pe-commentary-status { font-size: .78rem; opacity: .75; margin: .3rem 0 0; }
    .pe-commentary-status:empty { display: none; }
    /* Formula highlights are reserved for ordinary commentary notes.
       An expansion instruction highlights only the actual clickable link. */
    .pe-node.pe-commentary-focus:not(.pe-commentary-expand) > .pe-step > .pe-conclusion,
    .pe-node.pe-commentary-focus.pe-leaf:not(.pe-commentary-expand) > .pe-conclusion {
      background: #8ca5c821; outline: 1px solid #8195ac88; border-radius: .15rem;
    }
    .pe-node.pe-commentary-focus > .pe-step > .pe-rule-row > .pe-right-label {
      color: inherit;
    }
    /* Color the mathematical glyph itself. No box, no layout change. */
    .proof-explorer-stage .pe-node.pe-commentary-expand
      > .pe-step > .pe-rule-row > .pe-right-label a[href^="#proof-expand-"] {
      color: #9a6207 !important; background: transparent;
      filter: drop-shadow(0 0 2px #c79a4655);
      cursor: zoom-in; opacity: 1;
    }
    html[data-book-theme="dark"] .proof-explorer-stage .pe-node.pe-commentary-expand
      > .pe-step > .pe-rule-row > .pe-right-label a[href^="#proof-expand-"] {
      color: #f5d477 !important;
      filter: drop-shadow(0 0 3px #f2c65b9c);
    }
    .proof-explorer-stage .pe-node.pe-commentary-expand
      > .pe-step > .pe-rule-row > .pe-right-label a[href^="#proof-expand-"] mjx-container,
    .proof-explorer-stage .pe-node.pe-commentary-expand
      > .pe-step > .pe-rule-row > .pe-right-label a[href^="#proof-expand-"] svg {
      color: inherit !important;
    }
    .proof-explorer-stage .pe-node.pe-commentary-expand
      > .pe-step > .pe-rule-row > .pe-right-label a[href^="#proof-expand-"]:hover,
    .proof-explorer-stage .pe-node.pe-commentary-expand
      > .pe-step > .pe-rule-row > .pe-right-label a[href^="#proof-expand-"]:focus-visible {
      filter: drop-shadow(0 0 4px #dca642cc); opacity: 1;
    }
    @media(max-width: 760px) {
      .pe-commentary-panel.pe-commentary-docked { max-height: 36vh; padding: 1.3rem 1rem .75rem; }
      .pe-commentary-guide.pe-commentary-docked { padding: 2.15rem 1.1rem .85rem; }
      .pe-commentary-panel.pe-commentary-guide.pe-commentary-docked .pe-commentary-head { top: -1.65rem; right: -.55rem; }
    }
  `;
  document.head.append(style);

  const read = (el, property) => el.style.getPropertyValue(property).trim();
  const button = (text, handler) => {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = text; b.addEventListener('click', handler);
    return b;
  };
  const controllers = new WeakMap();

  // Lay out a proof and commentary as a single composition, in viewport
  // coordinates. This is pure geometry: it does not touch the DOM or
  // change the proof's scale. An impossible preference returns null.
  function composeCommentary(view, tree, target, card, preference) {
    const margin=20, gap=28;
    const L=view.left+margin,R=view.right-margin,T=view.top+margin,B=view.bottom-margin;
    const w=tree.right-tree.left,h=tree.bottom-tree.top,cw=card.width,ch=card.height;
    const clamp=(n,lo,hi)=>Math.max(lo,Math.min(n,hi));
    if (![L,R,T,B,w,h,cw,ch].every(Number.isFinite) || Math.min(w,h,cw,ch)<=0) return null;
    const ax=(target.left+target.right)/2-tree.left;
    const ay=(target.top+target.bottom)/2-tree.top;
    let tx,ty,x,y;
    if (['left-of-anchor','right-of-anchor','left-of-tree','right-of-tree'].includes(preference)) {
      const total=w+gap+cw;
      if(total>R-L || Math.max(h,ch)>B-T) return null;
      const left=L+(R-L-total)/2;
      const onLeft=preference.startsWith('left-');
      tx=left+(onLeft?cw+gap:0);
      x=onLeft?left:tx+w+gap;
      if(preference.endsWith('-of-tree')){
        // Both boxes share the canvas's vertical centerline, instead
        // of inheriting the height of the previously expanded tree.
        ty=(T+B-h)/2;
        y=(T+B-ch)/2;
      }else{
        ty=clamp(tree.top,T,B-h);
        y=clamp(ty+ay-ch/2,T,B-ch);
      }
    } else if (preference==='below-tree' || preference==='above-tree') {
      const total=h+gap+ch;
      if(total>B-T || Math.max(w,cw)>R-L) return null;
      const top=T+(B-T-total)/2;
      ty=top+(preference==='above-tree'?ch+gap:0);
      y=preference==='above-tree'?top:ty+h+gap;
      // Center the two horizontal extents together, even if the anchor
      // is eccentric. Preserve an anchor-relative offset where it fits.
      const offset=clamp(ax-cw/2,-cw/2,w-cw/2);
      const min=Math.min(0,offset),max=Math.max(w,offset+cw);
      if(max-min>R-L) return null;
      tx=L+(R-L-(max-min))/2-min;
      x=tx+offset;
    } else return null;
    return {x,y,dx:tx-tree.left,dy:ty-tree.top};
  }

  // The opening is intentionally symmetrical rather than anchored to the
  // eccentric MI expansion glyph. Raise the tree slightly and leave a
  // more generous gap above the note; center the pair on shorter screens.
  const openingGap=44;
  function composeOpeningCommentary(view, tree, card) {
    const margin=20, gap=openingGap;
    const w=tree.right-tree.left,h=tree.bottom-tree.top,cw=card.width,ch=card.height;
    const vw=view.right-view.left,vh=view.bottom-view.top;
    if(![w,h,cw,ch,vw,vh].every(Number.isFinite) ||
        Math.min(w,h,cw,ch)<=0 || Math.max(w,cw)>vw-2*margin ||
        h+gap+ch>vh-2*margin) return null;
    const cx=(view.left+view.right)/2;
    const centeredTop=Math.max(view.top+margin,(view.top+view.bottom-h)/2-16);
    const ty=centeredTop+h+gap+ch<=view.bottom-margin
      ? centeredTop : (view.top+view.bottom-h-gap-ch)/2;
    return {x:cx-cw/2,y:ty+h+gap,dx:cx-w/2-tree.left,dy:ty-tree.top};
  }

  // The dependency instruction belongs near its toolbar control. Fit the
  // proof around the note, prioritizing zoom and full-canvas centering.
  function composeDependencyCommentary(view, tree, card, button) {
    const margin=20, gap=28;
    const w=tree.right-tree.left,h=tree.bottom-tree.top;
    const cw=card.width,ch=card.height;
    const L=view.left+margin,R=view.right-margin,T=view.top+margin,B=view.bottom-margin;
    if(![L,R,T,B,w,h,cw,ch,button.right,button.bottom].every(Number.isFinite) ||
      Math.min(w,h,cw,ch)<=0 || cw>R-L || ch>B-T) return null;
    const x=Math.max(L,Math.min(R-cw,button.right-cw));
    const y=Math.max(T,button.bottom+8);
    if(y+ch>B) return null;
    // Exclude the card's rectangle, not its entire column. Prefer the
    // horizontal center of the whole canvas, with at most a modest
    // reduction from the largest non-overlapping scale.
    const cx=(L+R)/2,cy=(T+B)/2;
    const regions=[
      {l:L,r:x-gap,t:T,b:B},
      {l:L,r:R,t:y+ch+gap,b:B},
      {l:L,r:R,t:T,b:y-gap},
      {l:x+cw+gap,r:R,t:T,b:B}
    ];
    const clamp=(n,lo,hi)=>Math.max(lo,Math.min(n,hi));
    const candidates=regions.map(a=>({...a,ratio:Math.min(1,(a.r-a.l)/w,(a.b-a.t)/h)}))
      .filter(a=>a.r-a.l>=240&&a.b-a.t>=120&&Number.isFinite(a.ratio)&&a.ratio>0);
    if(!candidates.length) return null;
    const largest=Math.max(...candidates.map(a=>a.ratio));
    const minimum=largest*.85;
    let best=null;
    const eps=1e-8;
    for(const a of candidates){
      if(a.ratio<minimum-eps) continue;
      // Try the largest fit and the largest horizontally centered fit.
      // Also consider the minimum permitted scale: when exact centering
      // is impossible, it may bring the tree closer to the center.
      const centered=2*Math.min(cx-a.l,a.r-cx)/w;
      for(const ratio of new Set([a.ratio,Math.min(a.ratio,centered),minimum])){
        if(ratio<minimum-eps||ratio>a.ratio+eps) continue;
        const pw=w*ratio,ph=h*ratio;
        const treeX=clamp(cx-pw/2,a.l,a.r-pw);
        const treeY=clamp(cy-ph/2,a.t,a.b-ph);
        const dx=Math.abs(treeX+pw/2-cx),dy=Math.abs(treeY+ph/2-cy);
        if(!best||dx<best.dx-eps||
            (Math.abs(dx-best.dx)<=eps&&
              (ratio>best.ratio+eps||(Math.abs(ratio-best.ratio)<=eps&&dy<best.dy-eps))))
          best={x,y,ratio,treeX,treeY,dx,dy};
      }
    }
    return best;
  }

  // Guided steps describe visible proof states, not a history of button clicks.
  // Choose the latest authored state whose witness is present in the tree.
  // Undo, contraction, expansion of either symmetric branch, and Expand All
  // therefore all use the same transition rule.
  function guideIndex(meta, count, previous, dependenciesOpen = false) {
    for (let i = meta.length - 1; i >= 0; i--) {
      const m = meta[i];
      if (m.action === 'finish' && !dependenciesOpen) continue;
      if (m.anchor !== '-' && count(m.anchor) >= m.minimum) return i;
    }
    // A renderer fallback may expose no anchors at all.
    return previous;
  }

  function mount(stage) {
    const proof = stage.querySelector(':scope > .explorerderivation, :scope > .formalderivation');
    const id = proof && read(proof, '--explorer-id');
    if (!id) return null;
    const sources = [...document.querySelectorAll('.pe-commentary-source')]
      .filter(el => read(el, '--pe-commentary-id') === id);
    if (sources.length !== 1) return null; // absent or ambiguous: leave viewer alone
    const notes = [...sources[0].querySelectorAll('.pe-commentary-step')];
    if (!notes.length) return null;
    const guided = read(sources[0], '--pe-commentary-mode') === 'guide';
    const overlay = stage.closest('.proof-explorer-overlay');
    const toolbar = overlay?.querySelector('.proof-explorer-toolbar');
    const viewport = overlay?.querySelector('.proof-explorer-viewport');
    if (!overlay || !toolbar || !viewport) return null;

    const panel = document.createElement('aside');
    panel.className = 'pe-commentary-panel' + (guided ? ' pe-commentary-guide' : '');
    panel.setAttribute('aria-label', 'Proof commentary');
    panel.hidden = true;
    const inner = document.createElement('div'); inner.className = 'pe-commentary-inner';
    const head = document.createElement('div'); head.className = 'pe-commentary-head';
    const select = document.createElement('select');
    select.setAttribute('aria-label', 'Choose commentary note');
    const content = document.createElement('div');
    const controls = document.createElement('div'); controls.className = 'pe-commentary-controls';
    const status = document.createElement('p'); status.className = 'pe-commentary-status';
    status.setAttribute('role', 'status');
    let index = 0;
    const visited = new Map(), placements = new Map(), manualPositions = new Map();
    let drag = null;
    let positionFrame = 0, allowUndock = false, recomposeOpening = false;
    let displayedIndex = -1, pendingReveal = false, fade = null, navigation = 0;
    let suppressDependencyRefresh = false;
    let openingZoomPending = guided && new URLSearchParams(location.search).get('proof-guide')==='1';
    let openingCameraSettled = false;
    // Keep an entry-scale reference for the dependency note so repeated
    // font/card/viewport measurements cannot progressively reduce zoom.
    let dependencyCamera = null;
    const motion = () => !window.matchMedia('(prefers-reduced-motion: reduce)').matches && typeof panel.animate === 'function';

    const meta = notes.map((note, i) => {
      const [anchor, minimumText] = read(note, '--pe-note-anchor').split(':');
      const minimum = Number(minimumText || 1);
      const action = read(note, '--pe-note-action');
      const placement = read(note, '--pe-note-placement') || 'auto';
      const opt = document.createElement('option');
      opt.value = String(i);
      opt.textContent = (i+1) + '/' + notes.length + ' · ' + (note.querySelector('.pe-commentary-title')?.textContent.trim() || 'Note');
      select.append(opt);
      return {anchor, action, placement, minimum: Number.isSafeInteger(minimum) && minimum > 0 ? minimum : 1};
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
    const dependenciesOpen = () => deps()?.getAttribute('aria-expanded') === 'true';
    function highlightTargets(m) {
      if (m.action === 'remaining') {
        return [...stage.querySelectorAll('.pe-node')].filter(node=>expansionLink(node));
      }
      return targets(m.anchor);
    }
    function clearHighlights() {
      stage.querySelectorAll('.pe-commentary-focus, .pe-commentary-expand').forEach(node => node.classList.remove('pe-commentary-focus','pe-commentary-expand'));
      deps()?.classList.remove('pe-commentary-deps');
    }
    function resize() {
      requestAnimationFrame(() => {
        stage.proofExplorerSyncLines?.();
      });
    }
    // Retain a stable position whenever it remains within the viewport and
    // clear of the proof. Only relocate when necessary. In particular an
    // overview note is not a request to dock or recenter the proof.
    function position(reconsiderDock, makeRoom = false) {
      if (panel.hidden || drag) return;
      const docked=panel.classList.contains('pe-commentary-docked');
      if (docked && !reconsiderDock) return;
      const m=meta[index], nodes=highlightTargets(m);
      const sidebar=overlay.querySelector('.pe-dependency-panel');
      // Keep the conclusion alongside the dependency hierarchy, rather
      // than sending it to the opposite end of the proof canvas.
      if (guided && m.action==='finish' && dependenciesOpen() && sidebar && !sidebar.hidden) {
        panel.classList.remove('pe-commentary-docked');
        panel.classList.add('pe-commentary-completion');
        if(panel.parentElement!==sidebar) sidebar.append(panel);
        return;
      }
      if(panel.parentElement!==overlay) overlay.append(panel);
      panel.classList.remove('pe-commentary-completion');
      const tree=stage.querySelector('.pe-tree');
      const target=nodes.length===1
        ? (['expand','remaining'].includes(m.action)? expansionLink(nodes[0]):
            nodes[0].querySelector(':scope > .pe-step, :scope > .pe-conclusion')||nodes[0])
        : null;
      const old=panel.getBoundingClientRect();
      const dock=()=>{
        if (!panel.classList.contains('pe-commentary-docked')) {
          panel.classList.add('pe-commentary-docked');
          resize();
        }
      };
      panel.classList.remove('pe-commentary-docked');
      const o=overlay.getBoundingClientRect();
      let b=panel.getBoundingClientRect(), v=viewport.getBoundingClientRect();
      let p=tree?.getBoundingClientRect();
      const gap=14, margin=12;
      const clamp=(n,lo,hi)=>Math.max(lo,Math.min(n,hi));
      const place=c=>{
        panel.style.left=(c.x-o.left)+'px';
        panel.style.top=(c.y-o.top)+'px';
        placements.set(index,{x:c.x-o.left,y:c.y-o.top});
        if(docked) stage.proofExplorerSyncLines?.();
      };
      // A deliberately moved card is independent of proof pan/zoom.
      // Keep it in the available canvas, even when it overlaps the proof.
      // Per-note overrides preserve the author's default guide compositions.
      const manual=manualPositions.get(index);
      if(manual && v.width>=b.width+2*margin && v.height>=b.height+2*margin){
        place({x:clamp(o.left+manual.x,v.left+margin,v.right-margin-b.width),
               y:clamp(o.top+manual.y,v.top+margin,v.bottom-margin-b.height)});
        return;
      }
      if (m.action==='dependencies' && deps() && !dependenciesOpen()) {
        const t=deps().getBoundingClientRect(), bar=toolbar.getBoundingClientRect();
        if(guided && p){
          const saved=makeRoom ? stage.proofExplorerGetView?.() : null;
          if(makeRoom && (!saved || !stage.proofExplorerSetView || !stage.proofExplorerPanBy)){
            dock();return;
          }
          if(saved && (!dependencyCamera ||
              Math.abs(saved.scale-dependencyCamera.applied)>1e-5)){
            dependencyCamera={base:saved.scale,applied:saved.scale};
          }
          const base=saved ? dependencyCamera.base : 1;
          const factor=saved ? base/saved.scale : 1;
          const reference={left:p.left,top:p.top,
            right:p.left+p.width*factor,bottom:p.top+p.height*factor};
          const plan=composeDependencyCommentary(v,reference,b,t);
          if(!plan){dock();return;}
          if(saved){
            const scale=base*plan.ratio;
            if(scale<.5){dock();return;}
            if(Math.abs(scale-saved.scale)>1e-5)
              stage.proofExplorerSetView({...saved,scale});
            dependencyCamera.applied=scale;
            p=tree.getBoundingClientRect();
            // Re-measure after scaling; proof coordinates are in screen pixels.
            stage.proofExplorerPanBy(plan.treeX-p.left,plan.treeY-p.top);
          }
          // Subsequent deliberate camera movement is not overridden.
          place(plan);return;
        }
        const c={x:clamp(t.right-b.width,o.left+margin,o.right-margin-b.width),
                 y:Math.max(t.bottom,bar.bottom)+8};
        if(c.y+b.height<=o.bottom-margin){place(c);return;}
        dock();return;
      }
      if (!p || b.width>v.width-2*margin || b.height>v.height-2*margin ||
          viewport.clientWidth<620) {dock();return;}
      // Raise the initial guide zoom only once, after the actual proof and
      // note have been rendered. Fit the pair when space is constrained.
      if(openingZoomPending && index===0 && makeRoom){
        const saved=stage.proofExplorerGetView?.();
        if(saved && typeof stage.proofExplorerSetView==='function'){
          const ratio=Math.min(1.45/saved.scale,(v.width-40)/p.width,
            (v.height-40-openingGap-b.height)/p.height);
          if(Number.isFinite(ratio)&&ratio>0){
            if(Math.abs(ratio-1)>.0001){
              stage.proofExplorerSetView({...saved,scale:saved.scale*ratio});
              p=tree.getBoundingClientRect();
              b=panel.getBoundingClientRect();
              v=viewport.getBoundingClientRect();
            }
            // Keep the opening request until the post-mount layout pass.
            // A premature fit or measurement must not consume it.
            if(openingCameraSettled) openingZoomPending=false;
          }
        }
      }
      let t=target?.getBoundingClientRect() || p;
      const inside=c=>c.x>=v.left+margin && c.y>=v.top+margin &&
        c.x+b.width<=v.right-margin && c.y+b.height<=v.bottom-margin;
      const clear=c=>c.x+b.width<=p.left-gap || c.x>=p.right+gap ||
        c.y+b.height<=p.top-gap || c.y>=p.bottom+gap;
      const valid=c=>inside(c)&&clear(c);
      // Authored placement is a preference, not absolute screen
      // coordinates. On a step change a guide can translate its proof
      // to center the composition; passive updates never translate it.
      const preference=m.placement;
      const previous={x:old.left,y:old.top};
      if (preference==='previous' && !docked && valid(previous)) {
        place(previous);return;
      }
      const preferred=preference==='previous'?'left-of-anchor':preference;
      if (preferred!=='auto') {
        const adjacent = side => {
          const horizontal=guided&&index===0&&(side==='below-tree'||side==='above-tree')?p:t;
          const cx=clamp((horizontal.left+horizontal.right-b.width)/2,v.left+margin,v.right-margin-b.width);
          const vertical=side.endsWith('-of-tree')?p:t;
          const cy=clamp((vertical.top+vertical.bottom-b.height)/2,v.top+margin,v.bottom-margin-b.height);
          if(side==='left-of-anchor'||side==='left-of-tree') return {x:p.left-28-b.width,y:cy};
          if(side==='right-of-anchor'||side==='right-of-tree') return {x:p.right+28,y:cy};
          if(side==='below-tree') return {x:cx,y:p.bottom+(guided&&index===0?openingGap:28)};
          if(side==='above-tree') return {x:cx,y:p.top-28-b.height};
          return null;
        };
        if (guided && makeRoom && typeof stage.proofExplorerPanBy==='function') {
          const plan=guided&&index===0&&preferred==='below-tree'
            ? composeOpeningCommentary(v,p,b)
            : composeCommentary(v,p,t,b,preferred);
          if(plan) {
            stage.proofExplorerPanBy(plan.dx,plan.dy);
            p=tree.getBoundingClientRect();
            t=target?.getBoundingClientRect()||p;
            if(valid(plan)){place(plan);return;}
          }
        }
        // Keep a valid location during user movement; otherwise follow the
        // authored side relative to the tree without moving the proof.
        if(!makeRoom && !docked && valid(previous)){place(previous);return;}
        const c=adjacent(preferred);
        if(c && valid(c)){place(c);return;}
      }
      const saved=placements.get(index);
      if (saved) {
        const c={x:saved.x+o.left,y:saved.y+o.top};
        if(valid(c)){place(c);return;}
      }
      // Prefer keeping the previous note in place, especially for general
      // comments without a particular inference to point to.
      const current={x:old.left,y:old.top};
      if(!docked && valid(current)){place(current);return;}
      const centerX=clamp((t.left+t.right-b.width)/2,v.left+margin,v.right-margin-b.width);
      const centerY=clamp((t.top+t.bottom-b.height)/2,v.top+margin,v.bottom-margin-b.height);
      const candidates=[
        {x:p.right+gap,y:centerY},{x:p.left-gap-b.width,y:centerY},
        {x:centerX,y:p.bottom+gap},{x:centerX,y:p.top-gap-b.height}
      ].filter(valid);
      if(!candidates.length){dock();return;}
      const distance=c=>{
        const tx=(t.left+t.right)/2,ty=(t.top+t.bottom)/2;
        return (clamp(tx,c.x,c.x+b.width)-tx)**2+(clamp(ty,c.y,c.y+b.height)-ty)**2;
      };
      candidates.sort((a,b)=>distance(a)-distance(b));
      place(candidates[0]);
    }
    function setManualPosition(x,y){
      const o=overlay.getBoundingClientRect(),v=viewport.getBoundingClientRect();
      const b=panel.getBoundingClientRect(),margin=12;
      if(v.width<b.width+2*margin||v.height<b.height+2*margin)return false;
      x=Math.max(v.left+margin,Math.min(x,v.right-margin-b.width));
      y=Math.max(v.top+margin,Math.min(y,v.bottom-margin-b.height));
      const position={x:x-o.left,y:y-o.top};
      manualPositions.set(index,position);
      panel.style.left=position.x+'px';panel.style.top=position.y+'px';
      return true;
    }
    function stopDrag(){
      if(!drag)return;
      const pointerId=drag.pointerId;drag=null;
      panel.classList.remove('pe-commentary-dragging');
      if(grip.hasPointerCapture(pointerId))grip.releasePointerCapture(pointerId);
    }
    function restoreAutomaticPlacement(){
      stopDrag();manualPositions.delete(index);placements.delete(index);
      position(true,true);
    }
    function cancelFade() {
      if (fade) { fade.cancel(); fade = null; }
    }
    function conceal() {
      cancelFade();
      if (motion()) {
        // Keep a small amount of visual continuity through relocation.
        panel.style.opacity = '.4';
        pendingReveal = true;
      }
    }
    function reveal() {
      if (!pendingReveal || panel.hidden) return;
      pendingReveal = false;
      panel.style.opacity = '';
      if (motion()) fade = panel.animate(
        [{opacity:.4},{opacity:1}], {duration:250,easing:'ease-in-out'});
    }
    function schedulePosition(reconsiderDock = false, openingLayoutChanged = false) {
      allowUndock ||= reconsiderDock;
      recomposeOpening ||= openingLayoutChanged;
      if (positionFrame) return;
      positionFrame = requestAnimationFrame(() => {
        positionFrame = 0;
        const reconsider = allowUndock;
        const recompose = recomposeOpening && guided &&
          ((index===0 && meta[index].placement==='below-tree') ||
           (meta[index].action==='dependencies' && !dependenciesOpen())) &&
          !manualPositions.has(index) &&
          !panel.classList.contains('pe-commentary-docked');
        allowUndock = false;
        recomposeOpening = false;
        if(recompose && openingZoomPending) openingCameraSettled=true;
        position(reconsider,recompose);
        // Keep Back's snapshot consistent with the final opening camera.
        if(recompose && visited.has(index)){
          const saved=stage.proofExplorerCaptureGuideState?.();
          if(saved) visited.set(index,saved);
        }
        reveal();
      });
    }
    // Camera movements must not push an already positioned note around.
    // Note transitions and viewport resize still run authored placement.
    // The old note disappears with the old proof. The new note is revealed
    // only after it has been positioned, avoiding a visible spatial jump.
    stage.addEventListener('stch:proof-will-render', () => {
      if (panel.hidden || !motion()) return;
      navigation++;
      const opacity=Number(getComputedStyle(panel).opacity);
      cancelFade();
      fade = panel.animate([{opacity:Number.isFinite(opacity)?opacity:1},{opacity:.4}], {
        duration:150,easing:'ease-in-out',fill:'forwards'});
    });
    window.addEventListener('resize', () => schedulePosition(true,true));
    // Toolbar wrapping, inline math and font metrics can change the initial
    // composition after mount. Observe the actual card as well as the canvas.
    // ResizeObserver does not observe transforms, so pan/zoom and moving the
    // card itself do not invoke this first-step re-composition.
    if (typeof ResizeObserver === 'function') {
      const observer = new ResizeObserver(() => schedulePosition(false,true));
      observer.observe(viewport);
      observer.observe(panel);
    }
    function setOpen(open) {
      stopDrag();
      navigation++;
      cancelFade();
      pendingReveal = false;
      panel.style.opacity = '';
      panel.hidden = !open;
      toggle.setAttribute('aria-expanded', String(open));
      if (!open) {
        clearHighlights();
        if(panel.parentElement!==overlay) overlay.append(panel);
        panel.classList.remove('pe-commentary-completion');
        resize();
      } else { displayedIndex = -1; refresh(true); }
    }
    async function choose(i) {
      const nextIndex = Math.max(0, Math.min(notes.length - 1, i));
      if (nextIndex === index) return;
      const ticket = ++navigation;
      // Back from completion must restore the unopened dependency step,
      // including its highlighted control, even though its proof is the same.
      if(guided && dependenciesOpen() && meta[nextIndex].action!=='finish') {
        suppressDependencyRefresh=true;
        try { deps()?.click(); } finally { suppressDependencyRefresh=false; }
      }
      const saved=guided && visited.get(nextIndex);
      if(saved && stage.proofExplorerRestoreGuideState) {
        const live=stage.proofExplorerCaptureGuideState?.();
        if(live?.source!==saved.source) {
          // A real redraw already performs the outgoing transition. Do not
          // fade the card separately and then restart the same fade.
          const restored=await stage.proofExplorerRestoreGuideState(saved);
          if(restored || ticket!==navigation) return;
        }
      }
      if(ticket!==navigation || panel.hidden) return;
      if (motion()) {
        const opacity=Number(getComputedStyle(panel).opacity);
        cancelFade();
        fade=panel.animate([{opacity:Number.isFinite(opacity)?opacity:1},{opacity:.4}], {
          duration:150,easing:'ease-in-out',fill:'forwards'});
        try { await fade.finished; } catch (_) { /* superseded */ }
      }
      if(ticket!==navigation || panel.hidden) return;
      if(saved) stage.proofExplorerSetView?.(saved.view);
      index=nextIndex;
      refresh(false);
    }
    function backIndex() {
      if(!guided) return index-1;
      for(let i=index-1;i>=0;i--) if(visited.has(i)) return i;
      return -1;
    }
    const previous = button(guided ? '← Back' : '←', () => {
      const earlier=backIndex();
      if(earlier>=0) choose(earlier);
    });
    previous.setAttribute('aria-label','Previous note');
    const progress = document.createElement('span');
    progress.className = 'pe-commentary-progress';
    progress.setAttribute('aria-live','polite');
    const next = button('Next →', () => {
      if (index === notes.length-1) {
        setOpen(false);
        if(guided){
          // Completing the guide reveals the mathematical object itself,
          // without a separate congratulatory screen or another action.
          if(dependenciesOpen()) deps()?.click();
          stage.proofExplorerCenterComplete?.();
        }
      } else if(!guided) choose(index+1);
    });
    if(guided) next.classList.add('pe-commentary-finish');
    const locate = button('Locate', () => {
      const nodes = targets(meta[index].anchor);
      if (nodes.length !== 1) return;
      const n = nodes[0].querySelector(':scope > .pe-step, :scope > .pe-conclusion') || nodes[0];
      const b = n.getBoundingClientRect(), v = viewport.getBoundingClientRect();
      stage.proofExplorerPanBy?.(v.left+v.width/2-(b.left+b.width/2), v.top+v.height/2-(b.top+b.height/2));
    });
    const grip=button('',()=>{});
    grip.className='pe-commentary-grip';
    grip.setAttribute('aria-label','Move commentary');
    grip.title='Drag commentary. Double-click or press Home to restore automatic placement.';
    grip.addEventListener('pointerdown',event=>{
      if(event.button!==0||drag)return;
      if(panel.classList.contains('pe-commentary-docked')||panel.classList.contains('pe-commentary-completion'))return;
      event.preventDefault();event.stopPropagation();
      const rect=panel.getBoundingClientRect();
      drag={pointerId:event.pointerId,x:event.clientX,y:event.clientY,left:rect.left,top:rect.top};
      grip.setPointerCapture(event.pointerId);
      panel.classList.add('pe-commentary-dragging');
    });
    grip.addEventListener('pointermove',event=>{
      if(!drag||event.pointerId!==drag.pointerId)return;
      event.preventDefault();event.stopPropagation();
      setManualPosition(drag.left+event.clientX-drag.x,drag.top+event.clientY-drag.y);
    });
    for(const name of ['pointerup','pointercancel','lostpointercapture']){
      grip.addEventListener(name,event=>{
        if(!drag||event.pointerId!==drag.pointerId)return;
        event.stopPropagation();stopDrag();
      });
    }
    grip.addEventListener('dblclick',event=>{
      event.preventDefault();event.stopPropagation();restoreAutomaticPlacement();
    });
    grip.addEventListener('keydown',event=>{
      const offsets={ArrowLeft:[-16,0],ArrowRight:[16,0],ArrowUp:[0,-16],ArrowDown:[0,16]};
      if(event.key==='Home'){
        event.preventDefault();event.stopPropagation();restoreAutomaticPlacement();
      }else if(offsets[event.key]){
        event.preventDefault();event.stopPropagation();
        const b=panel.getBoundingClientRect(),[dx,dy]=offsets[event.key];
        setManualPosition(b.left+dx,b.top+dy);
      }
    });
    const close = button('×', () => setOpen(false));
    close.className = 'pe-commentary-close';
    close.setAttribute('aria-label','Close commentary');
    const toggle = button('Commentary', () => setOpen(panel.hidden));
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-label', 'Toggle proof commentary');

    function refresh(redrawn) {
      stopDrag();
      clearHighlights();
      if (panel.hidden) return;
      // Explicit Back restores a visited state; the next real redraw
      // (including Undo or Contract all) returns to proof-driven selection.
      if (redrawn) {
        navigation++;
        if (guided) {
          index = guideIndex(meta, anchor => targets(anchor).length, index, dependenciesOpen());
          if(targets(meta[index].anchor).length>=meta[index].minimum) {
            const saved=stage.proofExplorerCaptureGuideState?.();
            if(saved) visited.set(index,saved);
          }
        }
      }
      if (redrawn || displayedIndex !== index) {
        if(displayedIndex!==index || redrawn) dependencyCamera=null;
        conceal();
        displayedIndex = index;
      }
      const m = meta[index], found = highlightTargets(m);
      if (m.action === 'dependencies') {
        if (deps()?.getAttribute('aria-expanded') !== 'true') deps()?.classList.add('pe-commentary-deps');
      } else if (['expand','remaining'].includes(m.action)) {
        found.forEach(node => {
          if (expansionLink(node)) node.classList.add('pe-commentary-expand');
        });
      } else if (!['overview','finish'].includes(m.action) && !guided) {
        found.forEach(node => node.classList.add('pe-commentary-focus'));
      }
      notes.forEach((note,i) => {note.hidden = i !== index;});
      select.value = String(index);
      previous.disabled = backIndex()<0;
      previous.hidden = guided && previous.disabled;
      next.hidden = guided && m.action!=='finish';
      next.textContent = guided ? 'Finish introduction' :
        index===notes.length-1 ? 'Finish' : 'Next →';
      locate.disabled = found.length !== 1 || ['overview','dependencies'].includes(m.action);
      const link = found.length === 1 && expansionLink(found[0]);
      controls.hidden = false;
      progress.textContent = (index+1) + ' / ' + notes.length;
      status.hidden = guided || ['overview','dependencies'].includes(m.action);
      status.textContent = status.hidden || !m.anchor || m.anchor === '-' ? '' :
        found.length === 0 ? 'This part of the proof is not currently visible. Expand the relevant inference, or return to an earlier note.' :
        found.length > 1 ? 'This anchor occurs more than once in the current tree. Each occurrence is highlighted; choose an occurrence directly.' :
        m.action === 'expand' && !link ? 'No registered expansion is currently available at this inference.' : '';
      // Position before revealing the new card: no visible intermediate jump.
      position(true,true);
      if(guided && redrawn && visited.has(index)) {
        const saved=stage.proofExplorerCaptureGuideState?.();
        if(saved) visited.set(index,saved);
      }
      reveal();
    }
    select.addEventListener('change', () => choose(Number(select.value)));
    head.append(close);
    // Move the existing Lwarp HTML, rather than copying MathJax SVGs and IDs.
    notes.forEach(note => {note.hidden=true; content.append(note);});
    if (guided) controls.append(previous, progress, next);
    else controls.append(previous, select, next, locate);
    inner.append(grip, head, content, status, controls); panel.append(inner);
    overlay.append(panel);
    (toolbar.querySelector('.pe-toolbar-dependency-group') || toolbar).append(toggle);
    // The actual dependency panel is the last action in the guide.
    // Present the authored concluding note rather than abruptly dismissing it.
    deps()?.addEventListener('click', () => {
      if (guided && !panel.hidden && !suppressDependencyRefresh) refresh(true);
    });
    if (new URLSearchParams(location.search).get('proof-guide') === '1') {
      // The enhanced renderer has already positioned the tree. Do not
      // simulate a user Fit click here: the opening guide owns this camera.
      setOpen(true);
      // Re-evaluate the opening after the first browser layout, before
      // relying on its measured note and canvas dimensions.
      schedulePosition(false,true);
    }
    // A real user camera interaction always takes precedence over a
    // pending automatic opening zoom, including during startup.
    const relinquishOpeningZoom=()=>{ openingZoomPending=false; };
    viewport.addEventListener('wheel',relinquishOpeningZoom,{capture:true,passive:true});
    viewport.addEventListener('pointerdown',relinquishOpeningZoom,{capture:true});
    for(const name of ['Zoom in','Zoom out','Fit proof to window']){
      toolbar.querySelector('button[aria-label="'+name+'"]')?.addEventListener('click',relinquishOpeningZoom,true);
    }
    return {refresh};
  }

  document.addEventListener('stch:proof-rendered', event => {
    const stage = event.target;
    if (!stage.classList?.contains('proof-explorer-stage')) return;
    try {
      if (!controllers.has(stage)) controllers.set(stage, mount(stage));
      else controllers.get(stage)?.refresh(true);
    } catch (error) {
      // An optional explanation must never prevent mathematical exploration.
      console.warn('Proof Explorer commentary unavailable:', error);
    }
  });
})();
