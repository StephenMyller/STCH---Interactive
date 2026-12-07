/* Pure, document-relative one-dimensional sidebar layout. */
const gentzenSidebarLayout = (() => {
  const clamp = (x,lo,hi) => Math.max(lo,Math.min(hi,x));
  const required = (rows,gap) => rows.reduce((s,r)=>s+r.h,0)+Math.max(0,rows.length-1)*gap;
  // Preserve order; clamp the selected card before propagating collisions.
  function move(rows,index,target,height,gap) {
    if(!rows.length) return [];
    height=Math.max(height,required(rows,gap));
    const result=rows.map(r=>({...r}));
    const before=required(rows.slice(0,index),gap)+(index?gap:0);
    const after=required(rows.slice(index+1),gap)+(index+1<rows.length?gap:0);
    result[index].y=clamp(target,before,height-after-rows[index].h);
    for(let i=index-1;i>=0;i--)
      result[i].y=Math.min(rows[i].y,result[i+1].y-gap-result[i].h);
    for(let i=index+1;i<rows.length;i++)
      result[i].y=Math.max(rows[i].y,result[i-1].y+result[i-1].h+gap);
    // Repair boundaries when heights or available space change.
    let cursor=0;
    for(const r of result){r.y=Math.max(cursor,r.y);cursor=r.y+r.h+gap;}
    cursor=height;
    for(let i=result.length-1;i>=0;i--){const r=result[i];r.y=Math.min(r.y,cursor-r.h);cursor=r.y-gap;}
    return result;
  }
  // Prefer the new card's anchor; among equally good placements, minimize
  // total displacement of existing cards. Existing relative order survives.
  function insert(rows,row,target,height,gap) {
    let best=null,bestCost=null;
    for(let i=0;i<=rows.length;i++){
      const candidate=move([...rows.slice(0,i),{...row,y:target},...rows.slice(i)],i,target,height,gap);
      const distance=Math.abs(candidate[i].y-target);
      const displacement=candidate.reduce((s,r,j)=>s+(j===i?0:Math.abs(r.y-rows[j<i?j:j-1].y)),0);
      if(!best || distance<bestCost[0]-0.001 ||
          (Math.abs(distance-bestCost[0])<0.001 && displacement<bestCost[1]-0.001)){
        best=candidate;bestCost=[distance,displacement];
      }
    }
    return best;
  }
  const pack=(rows,height,gap)=>rows.length?move(rows,0,rows[0].y,height,gap):[];
  return {move,insert,pack,required};
})();

/* Shared placement for contextual buttons and direct Explorer links.
   Both use the same mathematical heading or paragraph control rail. */
const gentzenControlPlacement=(()=>{
  function addProseSymbol(host,button){
    if(!host || host.closest('.formalderivation,.explorerderivation,.sideillustration,.sidecommentary')) return false;
    let group=host.querySelector(':scope > .gentzen-derivation-prose-controls');
    if(!group){
      group=document.createElement('span');
      group.className='gentzen-derivation-controls gentzen-derivation-prose-controls';
      host.classList.add('gentzen-prose-control-host');
      host.prepend(group);
    }
    group.append(button);
    // Reserve room for multiple contextual controls on the same paragraph.
    host.style.setProperty('--gentzen-prose-controls-width',
      (group.children.length*1.65+Math.max(0,group.children.length-1)*.15+.45)+'rem');
    return true;
  }
  function addTheoremSymbol(theorem,button){
    const marker=theorem?.querySelector(':scope > ul.list > li > p:first-child > .listmarker');
    if(!marker)return null;
    let group=marker.querySelector(':scope > .gentzen-derivation-controls');
    if(!group){
      const text=document.createElement('span');
      text.className='gentzen-derivation-heading-text';
      text.append(...marker.childNodes);
      group=document.createElement('span');
      group.className='gentzen-derivation-controls';
      marker.classList.add('gentzen-derivation-heading');
      marker.append(text,group);
    }
    group.append(button);
    return marker.parentElement;
  }
  return {addProseSymbol,addTheoremSymbol};
})();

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

  const panel=document.createElement('aside');
  panel.className='gentzen-panel gentzen-multi-panel';
  panel.id='gentzen-panel';
  panel.setAttribute('aria-label','Contextual derivations, illustrations, and notes');
  panel.setAttribute('aria-hidden','true');
  const workspace=document.createElement('div');
  workspace.className='gentzen-panel-workspace';
  panel.append(workspace);shell.append(panel);

  const buttons=new Map(),anchors=new Map(),records=new Map();
  const controlHosts=new Map();
  const extraButtons=new Map();
  const placementContexts=new Map();
  const links=new Map(items.map(item=>[item,[]]));
  const wide=window.matchMedia('(min-width: 1360px)');
  const gap=16;
  let order=[],latest=[],drag=null,frame=0,height=0;
  let observer=null;
  const isFigure=item=>item.classList.contains('sideillustration');
  const isNote=item=>item.classList.contains('sidecommentary');
  const label=item=>isFigure(item)?'illustration':isNote(item)?'supplementary note':'formal derivation';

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
    if (!landingDemo || !records.get(landingDemo)?.open) return;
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

  function updatePanel(){
    const any=order.length>0;
    panel.classList.toggle('is-open',any);
    panel.setAttribute('aria-hidden',String(!any));
  }
  // Resolve a signed CSS length in the card's font context. Use the browser
  // rather than duplicating rem/em/pt/cm conversion in JavaScript.
  function verticalOffset(r){
    const value=r.item.style.getPropertyValue('--gentzen-vertical-offset').trim();
    if(!value || /^[-+]?0(?:[a-z]+)?$/i.test(value)) return 0;
    if(!/^[-+]?(?:\d+(?:\.\d+)?|\.\d+)(?:px|rem|em|pt|cm|mm|in)$/i.test(value)) return 0;
    const probe=document.createElement('span');
    probe.style.cssText='position:absolute;visibility:hidden;pointer-events:none;top:'+value;
    r.item.append(probe);
    const px=parseFloat(getComputedStyle(probe).top);
    probe.remove();
    return Number.isFinite(px)?px:0;
  }
  function naturalPosition(r){
    const anchor=anchors.get(r.item);
    if(!anchor) return 0;
    const context=placementContexts.get(r.item)||{};
    const authored=r.item.style.getPropertyValue('--gentzen-placement').trim()||'auto';
    const mode=['auto','top','proof','center','visual'].includes(authored)?authored:'auto';
    const origin=workspace.getBoundingClientRect().top;
    const cardRect=r.card.getBoundingClientRect();
    const headerInset=r.header.getBoundingClientRect().bottom-cardRect.top;
    const visual=isFigure(r.item)?r.item.querySelector('img, svg'):
      isNote(r.item)?r.item.querySelector('blockquote, p'):r.item.querySelector('p mjx-container');
    const visualInset=(visual||r.header).getBoundingClientRect().top-cardRect.top;
    let y;
    if(mode==='center' || (r.item===landingDemo&&mode==='auto')){
      const target=r.item===landingDemo?anchor:isFigure(r.item)?
        (anchor.closest('p')||anchor):(context.proof||context.theorem||anchor);
      const b=target.getBoundingClientRect();
      y=(b.top+b.bottom)/2-origin-cardRect.height/2;
    }else if(mode==='proof'){
      y=(context.proof||context.theorem||anchor).getBoundingClientRect().top-origin-headerInset;
    }else if(mode==='top'||(mode==='auto'&&r.item.classList.contains('formalderivation')&&(context.theorem||context.proof))){
      y=(context.theorem||context.proof||anchor).getBoundingClientRect().top-origin-headerInset;
    }else if(mode==='auto'&&(r.item.classList.contains('formalderivation')||isFigure(r.item))&&controlHosts.has(r.item)){
      // For ordinary prose align the card's upper delimiter with the
      // paragraph carrying its control. Tall figures should not extend
      // upwards over the preceding discussion merely to center them.
      const host=isFigure(r.item)?anchor:controlHosts.get(r.item);
      y=host.getBoundingClientRect().top-origin-headerInset;
    }else{
      y=anchor.getBoundingClientRect().top-origin-visualInset;
    }
    return Math.max(0,y+verticalOffset(r));
  }
  function measure(){
    return order.map(r=>{
      r.h=Math.max(1,r.card.offsetHeight);
      return {id:r.id,h:r.h,y:r.y};
    });
  }
  function workspaceHeight(rows){
    // If even tightly packed cards cannot fit, extend the document; do not
    // silently close or overlap them. Dragging then respects this boundary.
    height=Math.ceil(Math.max(window.innerHeight-24,main.offsetHeight-18,
      gentzenSidebarLayout.required(rows,gap)));
    workspace.style.height=height+'px';
    return height;
  }
  function apply(rows,markMoved=false,selected=null){
    const byId=new Map(order.map(r=>[r.id,r]));
    order=rows.map(p=>{
      const r=byId.get(p.id);
      if(markMoved && (r===selected||Math.abs(r.y-p.y)>0.1)) r.manual=true;
      r.y=p.y;r.h=p.h;
      r.card.style.setProperty('--gentzen-card-y',p.y+'px');
      return r;
    });
  }
  function layout(){
    frame=0;
    if(document.documentElement.classList.contains('proof-explorer-mode')) return;
    centerLandingProof();
    if(!wide.matches){workspace.style.removeProperty('height');return;}
    if(drag) return;
    // Untouched cards follow their text on reflow, displaced and manually
    // moved cards retain their document-relative positions.
    for(const r of order){
      const natural=naturalPosition(r);
      // Recompute the absolute target, not a delta from a previously
      // clamped position. The latter can leave Home stuck at the page top
      // when its stylesheet or fonts have not finished loading.
      if(!r.manual) r.y=natural;
      r.natural=natural;
    }
    const rows=measure();
    const packed=gentzenSidebarLayout.pack(rows,workspaceHeight(rows),gap);
    // Keep the order and settled collision placements, but don't mark
    // boundary-clamped automatic cards as manually positioned.
    apply(packed);
  }
  function scheduleLayout(){if(!frame) frame=requestAnimationFrame(layout);}
  function setButtonState(button,item,open){
    const name=(open?'Hide ':'Show ')+label(item);
    if(button.matches('.gentzen-derivation-toggle,.gentzen-illustration-toggle')){
      // Keep the visual symbol constant; its accessible name and tooltip
      // communicate the current action.
      button.setAttribute('aria-label',name);
      button.title=isFigure(item)?(open?'Hide Illustration':'Show Illustration'):
        (open?'Hide Formal Derivation':'Show Formal Derivation');
    }else button.textContent=name;
    button.setAttribute('aria-expanded',String(open));
  }
  function updateControls(r,open){
    const item=r.item,button=buttons.get(item);
    if(button) setButtonState(button,item,open);
    for(const extra of extraButtons.get(item)||[]) setButtonState(extra,item,open);
    for(const link of links.get(item)){
      link.classList.toggle('side-panel-link-active',open);
      link.setAttribute('aria-expanded',String(open));
    }
  }
  function closeRecord(r){
    if(!r.open) return;
    if(drag?.record===r) finishDrag();
    r.open=false;r.card.hidden=true;r.item.hidden=true;
    order=order.filter(x=>x!==r);latest=latest.filter(x=>x!==r);
    updateControls(r,false);updatePanel();
    // Closing leaves the remaining positions alone.
    scheduleLayout();
  }
  function openRecord(r,anchor){
    if(anchor) anchors.set(r.item,anchor);
    r.open=true;r.manual=false;
    r.card.hidden=false;r.item.hidden=false;
    if(wide.matches) r.card.classList.add('gentzen-card-entering','gentzen-card-instant');
    order.push(r);latest.push(r);updatePanel();
    centerLandingProof();
    if(wide.matches){
      r.h=Math.max(1,r.card.offsetHeight);r.natural=naturalPosition(r);r.y=r.natural;
      const rows=measure(),existing=rows.filter(x=>x.id!==r.id);
      const result=gentzenSidebarLayout.insert(existing,{id:r.id,h:r.h,y:r.y},r.y,workspaceHeight(rows),gap);
      apply(result,true);r.manual=false;
      // Commit the starting position before revealing the new card.
      void r.card.offsetWidth;
      requestAnimationFrame(()=>requestAnimationFrame(()=>{
        r.card.classList.remove('gentzen-card-instant','gentzen-card-entering');
      }));
    }else{r.natural=0;r.y=0;}
    updateControls(r,true);scheduleLayout();
  }
  function toggleItem(item,anchor){
    const r=records.get(item);
    if(r){if(r.open) closeRecord(r);else openRecord(r,anchor);}
  }
  function moveRecord(r,target){
    if(!r.open||!wide.matches) return;
    const rows=measure();
    apply(gentzenSidebarLayout.move(rows,order.indexOf(r),target,workspaceHeight(rows),gap),true,r);
  }
  function finishDrag(){
    if(!drag) return;
    const {record,pointerId,header}=drag;drag=null;
    if(header.hasPointerCapture(pointerId)) header.releasePointerCapture(pointerId);
    panel.classList.remove('gentzen-is-dragging');
    record.card.classList.remove('gentzen-card-dragged');scheduleLayout();
  }
  function dragTo(clientY){
    if(!drag) return;
    drag.clientY=clientY;
    moveRecord(drag.record,clientY-workspace.getBoundingClientRect().top-drag.grab);
  }
  function createRecord(item){
    const card=document.createElement('div');
    card.className='gentzen-panel-card gentzen-context-card';card.hidden=true;
    const id=items.indexOf(item)+1;card.id='gentzen-context-'+id;
    const header=document.createElement('div');header.className='gentzen-panel-header';
    const title=document.createElement('strong');
    title.textContent=label(item).replace(/^./,letter=>letter.toUpperCase());
    const grip=document.createElement('button');grip.type='button';grip.className='gentzen-card-grip';
    grip.setAttribute('aria-label','Move '+label(item));
    grip.title='Drag vertically; arrow keys to move; Home to reset';
    grip.textContent='⋮⋮';title.prepend(grip);
    const close=document.createElement('button');close.type='button';close.className='gentzen-close';close.textContent='Close';
    header.append(title,close);
    const content=document.createElement('div');content.className='gentzen-panel-content';
    content.append(item);card.append(header,content);workspace.append(card);item.hidden=true;
    const r={id,item,card,header,content,grip,open:false,y:0,h:0,natural:NaN,manual:false};
    records.set(item,r);
    buttons.get(item)?.setAttribute('aria-controls',card.id);
    for(const extra of extraButtons.get(item)||[]) extra.setAttribute('aria-controls',card.id);
    for(const link of links.get(item)) link.setAttribute('aria-controls',card.id);
    close.addEventListener('click',()=>closeRecord(r));
    header.addEventListener('pointerdown',e=>{
      if(!wide.matches||!r.open||e.button!==0||!e.isPrimary||
          (e.target.closest('a,button')&&!e.target.closest('.gentzen-card-grip'))) return;
      e.preventDefault();if(drag) finishDrag();
      // Freeze any in-flight positions before taking over the pointer.
      const base=workspace.getBoundingClientRect().top;
      const positions=order.map(row=>row.card.getBoundingClientRect().top-base);
      panel.classList.add('gentzen-is-dragging');
      for(let i=0;i<order.length;i++){
        order[i].y=positions[i];
        order[i].card.style.setProperty('--gentzen-card-y',positions[i]+'px');
      }
      r.card.classList.add('gentzen-card-dragged');
      const grab=e.clientY-r.card.getBoundingClientRect().top;
      drag={record:r,header,pointerId:e.pointerId,grab,clientY:e.clientY};
      header.setPointerCapture(e.pointerId);
    });
    header.addEventListener('pointermove',e=>{if(drag?.pointerId===e.pointerId) dragTo(e.clientY);});
    for(const type of ['pointerup','pointercancel','lostpointercapture']){
      header.addEventListener(type,e=>{if(drag?.pointerId===e.pointerId) finishDrag();});
    }
    grip.addEventListener('keydown',e=>{
      if(!wide.matches||!r.open) return;
      const step=e.shiftKey?96:24;
      const target={ArrowUp:r.y-step,ArrowDown:r.y+step,PageUp:r.y-window.innerHeight,
        PageDown:r.y+window.innerHeight,Home:naturalPosition(r),End:height}[e.key];
      if(target===undefined) return;
      e.preventDefault();moveRecord(r,target);
      if(e.key==='Home') r.manual=false;
    });
  }

  // Capture contexts from the original manuscript before any derivation
  // is moved. In particular a rule may be followed by explanatory prose
  // before its sidebar justification.
  const theoremSelector='[class*="amsthmbody"]';
  const skipEmpty=node=>!node.textContent.trim() &&
    !node.querySelector('img, svg, mjx-container, button') &&
    !node.matches('h1,h2,h3,h4,h5,h6, .amsthmproof, '+theoremSelector);
  function precedingTheorem(node){
    let previous=node.previousElementSibling;
    while(previous && skipEmpty(previous)) previous=previous.previousElementSibling;
    return previous?.matches(theoremSelector)?previous:null;
  }
  // Scan backwards through ordinary prose within the same paragraph
  // section. A heading, numbered paragraph boundary, previous sidebar
  // derivation or other substantive block ends this association.
  // Compute this map before relocating any of the authored elements.
  const ruleAfterProse=new Map();
  for(const item of items){
    if(!item.classList.contains('formalderivation')) continue;
    let previous=item.previousElementSibling;
    while(previous){
      if(previous.matches(theoremSelector)){
        const id=previous.querySelector('[id^="rule:"]');
        if(id && id.id===item.dataset.peContextId) ruleAfterProse.set(item,previous);
        break;
      }
      if(previous.matches('.formalderivation,.explorerderivation,.amsthmproof,h1,h2,h3,h4,h5,h6') ||
        previous.querySelector('.nbg-section-start,.formalderivation,.explorerderivation')) break;
      if(!previous.matches('p') && !skipEmpty(previous)) break;
      previous=previous.previousElementSibling;
    }
  }
  // Capture prose fallback locations before moving the original blocks.
  const proseBefore=new Map();
  for(const item of items){
    let previous=item.previousElementSibling;
    while(previous && skipEmpty(previous)) previous=previous.previousElementSibling;
    if(previous?.matches('p')) proseBefore.set(item,previous);
  }

  function addDerivationSymbol(item,button,proof){
    const context=placementContexts.get(item)||{};
    const theorem=context.theorem;
    // On Home attach the control to the title, not to running prose.
    if(item===landingDemo){
      const heading=main.querySelector('.book-landing-heading > p');
      if(heading){
        const group=document.createElement('span');
        group.className='gentzen-derivation-controls book-landing-heading-control';
        group.append(button);heading.append(group);
        controlHosts.set(item,heading);
        return heading;
      }
    }
    const markerHost=gentzenControlPlacement.addTheoremSymbol(theorem,button);
    const host=markerHost || proof?.querySelector('p') || proseBefore.get(item);
    if(!markerHost&&!gentzenControlPlacement.addProseSymbol(host,button)) return null;
    controlHosts.set(item,theorem||host);
    return theorem||host;
  }

  function makeContextSymbol(button,figure=false){
    button.classList.add(figure?'gentzen-illustration-toggle':'gentzen-derivation-toggle');
    const ns='http://www.w3.org/2000/svg';
    const svg=document.createElementNS(ns,'svg');
    svg.setAttribute('viewBox','0 0 24 20');
    svg.setAttribute('aria-hidden','true');
    svg.setAttribute('focusable','false');
    const strokes=document.createElementNS(ns,'path');
    // Two premises, an inference bar, then the conclusion.
    // The picture outline uses the same stroke weight and optical size.
    strokes.setAttribute('d',figure
      ? 'M3 3H21V17H3Z M4 14L9 9L13 13L16 10L20 14 M15 6H17'
      : 'M3 5H9 M15 5H21 M2 10H22 M8 15H16');
    strokes.setAttribute('fill','none');
    strokes.setAttribute('stroke','currentColor');
    strokes.setAttribute('stroke-width','1.45');
    strokes.setAttribute('stroke-linecap','round');
    svg.append(strokes);button.append(svg);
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
      const theorem=item.closest(theoremSelector) ||
        (proof?precedingTheorem(proof):precedingTheorem(item)) || ruleAfterProse.get(item);
      placementContexts.set(item,{theorem,proof});
    } else {
      const previous = item.previousElementSibling;
      if (previous?.matches('p')) anchor = previous;
    }

    const itemLinks = links.get(item);
    if(isFigure(item)){
      // The authored links identify the image and its prose anchors. On
      // the web, render their words normally and put one image control in
      // each referring paragraph (including genuine figure references).
      const hosts=[];
      for(const link of itemLinks){
        const host=link.closest('p')||proseBefore.get(item);
        if(host&&!hosts.includes(host)) hosts.push(host);
        const plain=document.createElement('span');
        plain.className='gentzen-illustration-reference';
        plain.append(...link.childNodes);
        link.replaceWith(plain);
      }
      links.set(item,[]);
      if(!hosts.length&&proseBefore.has(item)) hosts.push(proseBefore.get(item));
      const controls=[];
      for(const host of hosts){
        const button=document.createElement('button');
        button.type='button';
        makeContextSymbol(button,true);
        setButtonState(button,item,false);
        if(!gentzenControlPlacement.addProseSymbol(host,button)) continue;
        controls.push({button,host});
      }
      if(!controls.length){
        const trigger=document.createElement('div');
        trigger.className='derivation-trigger gentzen-symbol-fallback';
        const button=document.createElement('button');
        button.type='button';
        makeContextSymbol(button,true);
        setButtonState(button,item,false);
        trigger.append(button);item.before(trigger);
        controls.push({button,host:trigger});
      }
      anchor=controls[0].host;
      controlHosts.set(item,anchor);
      buttons.set(item,controls[0].button);
      extraButtons.set(item,controls.slice(1).map(c=>c.button));
      for(const {button,host} of controls)
        button.addEventListener('click',()=>toggleItem(item,host));
    }else if (!derivation && itemLinks.length) {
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
      // Derivations use a small symbol in the associated heading or prose.
      // Other contextual content retains its existing button/link treatment.
      const button=document.createElement('button');
      button.type='button';
      button.setAttribute('aria-controls',panel.id);
      if(derivation) makeContextSymbol(button);
      setButtonState(button,item,false);
      const host=derivation?addDerivationSymbol(item,button,proof):null;
      if(!host){
        // Rare fallback when there is no suitable paragraph or heading.
        const trigger=document.createElement('div');
        trigger.className='derivation-trigger';
        if(derivation) trigger.classList.add('gentzen-symbol-fallback');
        trigger.append(button);
        (derivation?(proof||item):item).before(trigger);
        if(derivation) controlHosts.set(item,trigger);
        anchor ||= proof||placementContexts.get(item)?.theorem||trigger;
      }else anchor ||= proof||placementContexts.get(item)?.theorem||host;
      buttons.set(item,button);
      button.addEventListener('click',()=>toggleItem(item,anchors.get(item)));
    }

    if (item === landingDemo && landingExplanation) anchor = landingExplanation;
    anchors.set(item, anchor || item);
    createRecord(item);

    if (isFigure(item)) {
      for (const img of item.querySelectorAll('img')) {
        img.addEventListener('load', scheduleLayout);
      }
    }
  }

  // Automatically open illustrations only where a real side column
  // exists. On smaller screens the drawer would obscure the manuscript.
  // Remember initial openings so resizing cannot reopen a dismissed card.
  let figuresInitialized=false;
  function openDefaultFigures(){
    if(!wide.matches||figuresInitialized||
      new URLSearchParams(location.search).has('proof-explorer')) return;
    figuresInitialized=true;
    for(const item of items){
      if(isFigure(item)&&!records.get(item).open) openRecord(records.get(item),anchors.get(item));
    }
  }
  function placePanel(){
    if(drag) finishDrag();
    if(landingDemo){
      const host=wide.matches?shell:landingSlot;
      if(panel.parentElement!==host) host.append(panel);
    }
    if(wide.matches){
      for(const r of order){
        if(!r.manual){r.natural=naturalPosition(r);r.y=r.natural;}
      }
      order.sort((a,b)=>a.y-b.y||a.id-b.id);
    }
    openDefaultFigures();
    scheduleLayout();
  }
  wide.addEventListener('change',placePanel);
  placePanel();
  if(landingDemo) toggleItem(landingDemo,anchors.get(landingDemo));
  document.addEventListener('keydown',event=>{
    if(event.key!=='Escape'||document.documentElement.classList.contains('proof-explorer-mode')) return;
    if(drag){finishDrag();return;}
    const r=latest[latest.length-1];if(r) closeRecord(r);
  });
  window.addEventListener('scroll',()=>{if(drag) dragTo(drag.clientY);},{passive:true});
  window.addEventListener('resize',scheduleLayout);
  window.addEventListener('load',scheduleLayout,{once:true});
  // Home's CSS is loaded dynamically by the navigation module; its
  // arrival can change the origin even if the main box size is unchanged.
  document.addEventListener('book-landing-layout-ready',scheduleLayout);
  document.fonts?.ready.then(scheduleLayout);
  if('ResizeObserver' in window){
    observer=new ResizeObserver(scheduleLayout);observer.observe(main);
    for(const r of records.values()) observer.observe(r.card);
  }
}
document.addEventListener('DOMContentLoaded',()=>{
  const promise=window.MathJax?.startup?.promise;
  if(promise&&typeof promise.then==='function') promise.then(setupGentzenPanels,setupGentzenPanels);
  else setupGentzenPanels();
});

