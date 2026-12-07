/* Standalone Proof Explorer entry points.
   If a full explorerderivation has no corresponding sidebar formalderivation,
   put a microscope link in the associated statement heading or prose rail,
   using the same placement helpers as contextual derivation buttons.
   No new LaTeX commands or extra proof trees.
   The link uses the same full-window viewer as sidebar-launched proofs. */
(() => {
  'use strict';
  // A shared, accessible microscope for direct Explorer links.
  function microscopeLink(url) {
    const link=document.createElement('a');
    link.className='proof-explorer-launch gentzen-microscope-link';
    link.setAttribute('aria-label','Open in Proof Explorer');
    link.title='Open in Proof Explorer';
    link.href=url.href;
    link.target='_blank';link.rel='noopener';
    const ns='http://www.w3.org/2000/svg';
    const svg=document.createElementNS(ns,'svg');
    svg.setAttribute('viewBox','0 0 24 24');
    svg.setAttribute('aria-hidden','true');
    svg.setAttribute('focusable','false');
    const path=document.createElementNS(ns,'path');
    path.setAttribute('d','M6 18h8 M3 22h18 M14 22a7 7 0 1 0 0-14h-1 M9 14h2 M9 12a2 2 0 0 1-2-2V6h6v4a2 2 0 0 1-2 2z M12 6V3a1 1 0 0 0-1-1H9a1 1 0 0 0-1 1v3');
    path.setAttribute('fill','none');
    path.setAttribute('stroke','currentColor');
    path.setAttribute('stroke-width','1.5');
    path.setAttribute('stroke-linecap','round');
    path.setAttribute('stroke-linejoin','round');
    svg.append(path);link.append(svg);
    return link;
  }
  function installStandaloneExplorerLinks() {
    if (new URLSearchParams(location.search).has('proof-explorer')) return;
    const main = document.querySelector('main.bodycontainer');
    if (!main) return;

    const homeHeading=main.querySelector('.book-landing-explorer-heading > p');
    if(homeHeading&&!homeHeading.querySelector('.gentzen-microscope-link')){
      const url=new URL('Axiom-Extensionality.html',location.href);
      url.searchParams.set('proof-explorer','mutual-inclusion');
      url.searchParams.set('proof-guide','1');
      const group=document.createElement('span');
      group.className='book-landing-heading-control';
      group.append(microscopeLink(url));homeHeading.append(group);
    }

    const idOf = element =>
      element.style.getPropertyValue('--explorer-id').trim();
    const sidebarIds = new Set(
      [...document.querySelectorAll('.formalderivation')]
        .map(idOf).filter(Boolean)
    );
    const fullProofs = [...main.querySelectorAll('.explorerderivation')];
    const counts = new Map();
    for (const proof of fullProofs) {
      const id = idOf(proof);
      if (id) counts.set(id, (counts.get(id) || 0) + 1);
    }

    // Resolve every standalone proof's context before inserting controls.
    // Explicit result IDs are authoritative; legacy short IDs (e.g. MI)
    // can name a rule or proposition. Only use structural adjacency when
    // the ID has no matching result, and never cross a section boundary.
    const theoremSelector='[class*="amsthmbody"]';
    const resultLabel=/^(?:prop|thm|theorem|th|lem|lemma|cor|corollary|meta|ax|axiom|rule):/;
    const previousContent=node=>{
      let p=node.previousElementSibling;
      while(p&&!p.textContent.trim()&&!p.querySelector('img,svg,mjx-container,button,a[href]')&&
        !p.matches(theoremSelector+',.amsthmproof,h1,h2,h3,h4,h5,h6,.formalderivation,.explorerderivation'))
        p=p.previousElementSibling;
      return p;
    };
    function contextFor(proof,id){
      const exact=[id,'rule:'+id,'prop:'+id,'meta:'+id]
        .map(key=>document.getElementById(key))
        .find(node=>node&&main.contains(node)&&node.closest(theoremSelector)&&
          (node.compareDocumentPosition(proof)&Node.DOCUMENT_POSITION_FOLLOWING));
      if(exact)return {theorem:exact.closest(theoremSelector),label:exact.id};
      const preceding=previousContent(proof);
      const prose=preceding?.matches('.amsthmproof')?preceding:null;
      const candidate=proof.closest(theoremSelector)||
        (prose?previousContent(prose):preceding);
      const theorem=candidate?.matches(theoremSelector)?candidate:null;
      const label=theorem&&[...theorem.querySelectorAll('[id]')].find(n=>resultLabel.test(n.id))?.id;
      return {theorem,label,host:prose?.querySelector('p')||(preceding?.matches('p')?preceding:null)};
    }
    const contexts=new Map(fullProofs.map(proof=>[proof,contextFor(proof,idOf(proof))]));

    for (const proof of fullProofs) {
      const id = idOf(proof);
      // A sidebar proof already has its own Explorer entry point.
      // Unidentified or ambiguously identified proofs cannot be linked safely.
      if (!id || sidebarIds.has(id) || counts.get(id) !== 1 ||
          proof.dataset.directExplorerLauncher === 'true') continue;

      const url = new URL(location.href);
      url.searchParams.set('proof-explorer', id);
      // Return to the same statement the reader launched from.
      const context=contexts.get(proof)||{};
      url.hash=context.label||(document.getElementById(id)?id:'');
      if(context.label)proof.dataset.peContextId=context.label;
      const link=microscopeLink(url);
      if(!gentzenControlPlacement.addTheoremSymbol(context.theorem,link)&&
         !gentzenControlPlacement.addProseSymbol(context.host,link)){
        // Unknown/unsupported manuscript structure: retain a reachable link.
        const trigger=document.createElement('div');
        trigger.className='derivation-trigger gentzen-symbol-fallback';
        trigger.append(link);
        proof.before(trigger);
      }
      proof.dataset.directExplorerLauncher = 'true';
    }
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', installStandaloneExplorerLinks,
      {once: true});
  } else {
    installStandaloneExplorerLinks();
  }
})();
