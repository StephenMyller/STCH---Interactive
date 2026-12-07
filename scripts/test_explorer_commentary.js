/* Regression test for authored commentary anchors through actual expansion code.
   Run: node scripts/test_explorer_commentary.js
   Optionally, after building the registry:
        node scripts/test_explorer_commentary.js --registry
   No browser or third-party test package is required. */
'use strict';
const assert = require('node:assert/strict');
const {loadEngine,read}=require('./explorer-test-engine');
const out=loadEngine();

const ext = read('Chapters/01-NBG/03-extensionality.tex');
const sub = read('Chapters/01-NBG/02-subclasses.tex');
function sourceAfter(text,marker) {
  const from = text.indexOf(marker);
  assert(from >= 0,'Source missing '+marker);
  const a = text.indexOf('\\begin{prooftree}',from);
  const b = text.indexOf('\\end{prooftree}',a)+'\\end{prooftree}'.length;
  assert(a >= 0 && b > a,'Missing tree');
  return text.slice(a,b);
}
function template(s,formulas) {
  let t = s.replace(/\\begin\{prooftree\}|\\end\{prooftree\}/g,'');
  for (let i=0;i<formulas.length;i++) {
    const needle = '\\AxiomC{'+formulas[i]+'}';
    assert.equal(t.split(needle).length,2,'Unique premise required: '+needle);
    t = t.replace(needle,'@@PE_PREMISE_'+i+'@@');
  }
  return t;
}
const initial = sourceAfter(ext,'\\begin{explorerderivation}{mutual-inclusion}');
const miPremises = ['\\(A\\subseteq B\\)','\\(B\\subseteq A\\)'];
const subPremises = ['\\(A\\subseteq B\\)','\\(a\\in A\\)'];
const propId='prop:subclasshood-antisymmetric';
const propLabel='P\\href{Axiom-Extensionality.html#'+propId+'}{1.4.1}';
// Mirror the registry's direct application variant using the actual
// authored Antisymmetry sidebar proof, including its commentary anchors.
const binaryTemplate=template(sourceAfter(ext,'% proof-explorer-proposition: '+propId+';'),miPremises)
  .replace(/\\RightLabel\{([^{}]*)\}/g,
    (_,label) => '\\RightLabel{'+label.replace(/\b([12])\b/g,'@@PE_LOCAL_$1@@')+'}');
const conjunction='\\(A\\subseteq B\\land B\\subseteq A\\)';
const unaryTemplate=binaryTemplate.replace(/@@PE_PREMISE_([01])@@/g,(_,i)=>
  '@@PE_PREMISE_0@@\n\\RightLabel{\\(\\land\\)-E}\n\\UnaryInfC{'+miPremises[Number(i)]+'}');
const antisymmetry={id:propId,vars:['A','B'],fresh:['a'],number:'1.4.1',
  url:'Axiom-Extensionality.html#'+propId,variants:[
    {premises:[conjunction],conclusion:'\\(A=B\\)',template:unaryTemplate,locals:['1','2'],kind:'direct'},
    {premises:miPremises,conclusion:'\\(A=B\\)',template:binaryTemplate,locals:['1','2'],kind:'direct'}
  ]};
const aliasMarker='% proof-explorer-alias: rule:mutual-inclusion; proposition='+propId;
assert(ext.includes(aliasMarker),'MI must be declared as an alias in the manuscript');
assert(!ext.includes('% proof-explorer-expansion: rule:mutual-inclusion;'),
  'MI must not have a separate proof template');
const mi={id:'rule:mutual-inclusion',label:'\\(\\mathrm{MI}\\)',kind:'ordinary',
  vars:antisymmetry.vars,fresh:antisymmetry.fresh,premises:miPremises,
  conclusion:'\\(A=B\\)',locals:['1','2'],aliasOf:propId,aliasVariant:1};
const subset = {id:'rule:subset-e',label:'\\(\\subseteq\\)-E',kind:'ordinary',
  vars:['A','B','a'],fresh:['x'],locals:[],premises:subPremises,
  conclusion:'\\(a\\in B\\)',template:template(sourceAfter(sub,'% proof-explorer-expansion: rule:subset-e;'),subPremises)
    .replace('D\\ref{def:subclass}','D\\href{Subclasses.html#def:subclass}{1.3.1}')};
let rules = [mi,subset], props = {[propId]:antisymmetry};
if (process.argv.includes('--registry')) {
  const data = JSON.parse(read('assets/proof-rules.json'));
  rules = Object.values(data.rules);
  props = data.propositions;
}
const anchors = node => [...(node.anchor?[node.anchor]:[]),...node.children.flatMap(anchors)];
const check = (cond,name) => {assert(cond,name);console.log('PASS: '+name)};
const a = out.parseLayoutTree(initial);
check(a.anchor==='mi-root'&&a.children.length===2,'MI root anchor and two premises');
const first = out.allApplications(initial,rules,props);
check(first.length===1&&first[0].rule.id==='rule:mutual-inclusion','MI is expandable');
const result=out.expandWithForwarding(initial,first[0].id,rules,props);
const antisymProof=result.source;
const reveal=out.planProofReveal(initial,antisymProof,first[0]);
check(reveal&&reveal.matches.length===3&&reveal.oldCount===3&&reveal.introduced.length===reveal.newCount-3,'MI reveal retains exactly the original conclusion and two premises');
check(reveal.matches.some(([a,b])=>a===0&&b===reveal.root),'Selected conclusion remains the same visual object');
check(new Set(reveal.matches.map(p=>p[1])).size===reveal.matches.length,'No duplicate visual correspondence');
check(out.planProofReveal(initial,antisymProof,{start:-1,end:-1})===null,'Unknown selection declines the continuous transition');
const ambiguousOld='\\AxiomC{\\(A=A\\)}\\AxiomC{\\(A=A\\)}\\RightLabel{R}\\BinaryInfC{\\(B=B\\)}';
const ambiguousNew='\\AxiomC{\\(A=A\\)}\\AxiomC{\\(A=A\\)}\\RightLabel{S}\\BinaryInfC{\\(B=B\\)}';
const ambiguousRoot=out.parseLayoutTree(ambiguousOld);
const ambiguous=out.planProofReveal(ambiguousOld,ambiguousNew,ambiguousRoot);
check(ambiguous&&ambiguous.matches.length===1&&ambiguous.introduced.length===2,'Indistinguishable repeated premises are not falsely identified');
check(result.origins.length===1&&result.origins[0].id===propId,
  'MI expansion retains Antisymmetry provenance');
check(!/\\land/.test(antisymProof)&&!antisymProof.includes(propLabel),
  'No conjunction detour or relabeling step');
for(const premise of miPremises){
  check(antisymProof.split('\\AxiomC{'+premise+'}').length===2,
    'Each original inclusion occurs exactly once after MI expansion');
}
const invocation=initial.replace('\\(\\mathrm{MI}\\)',propLabel);
const directHit=out.allApplications(invocation,rules,props);
check(directHit.length===1&&directHit[0].type==='proposition',
  'Binary proposition application remains independently available');
check(out.expandWithForwarding(invocation,directHit[0].id,rules,props).source===antisymProof,
  'MI and the binary proposition application unfold the same shared proof');
check(out.allApplications(initial,rules,{}).length===0,
  'An unresolved alias is not offered for expansion');
const a2=anchors(out.parseLayoutTree(out.markExpandableRules(antisymProof,rules,props).tex));
check(a2.includes('mi-subclass-left')&&a2.includes('mi-subclass-right')&&
      a2.includes('mi-extensionality')&&!a2.includes('mi-root'),
  'The first expansion reveals the authored Antisymmetry anchors');
const hits = out.allApplications(antisymProof,rules,props);
check(hits.length===2&&hits.every(x=>x.rule.id==='rule:subset-e'),'Both subclass inferences expand independently');
const expLeft = out.expandWithForwarding(antisymProof,hits[0].id,rules,props).source;
const nestedReveal=out.planProofReveal(antisymProof,expLeft,hits[0]);
check(nestedReveal&&nestedReveal.matches.length===nestedReveal.oldCount,'Nested subclass expansion retains unaffected branches and both original premises');
check(nestedReveal.introduced.length===nestedReveal.newCount-nestedReveal.oldCount,'Nested reveal marks only the introduced reasoning');
const a3 = anchors(out.parseLayoutTree(out.markExpandableRules(expLeft,rules,props).tex));
check(a3.includes('subset-e-definition')&&a3.includes('mi-subclass-right')&&
      a3.includes('mi-extensionality')&&!a3.includes('mi-subclass-left'),'Nested expansion preserves other branch');
const expBoth = out.expandWithForwarding(expLeft,out.allApplications(expLeft,rules,props)[0].id,rules,props).source;
const a4 = anchors(out.parseLayoutTree(expBoth));
check(a4.filter(x=>x==='subset-e-definition').length===2&&a4.includes('mi-extensionality'),
  'Repeated rule copies preserve shared anchor');
check(anchors(out.parseLayoutTree(initial.replace(/\\exploreranchor\{[^{}]*\}/g,''))).length===0,
  'Unannotated trees remain unannotated');
// The guide follows the rendered proof state in either direction.
const commentary = read('scripts/gentzen-src/12-explorer-commentary.part.js');
const guideStart = commentary.indexOf('  function guideIndex(');
const guideEnd = commentary.indexOf('\n  function mount(',guideStart);
assert(guideStart >= 0 && guideEnd > guideStart,'Cannot locate guide state function');
const guideIndex = new Function(commentary.slice(guideStart,guideEnd)+'\nreturn guideIndex;')();
check((ext.match(/\\begin\{explorerstep\}/g)||[]).length===5,'Five authored commentary steps');
check(!ext.includes('pe-commentary-instruction'),'Commentary instructions remain in the ordinary prose');
const guideText=ext.split('\\begin{explorercommentary}')[1].split('\\end{explorercommentary}')[0];
check((guideText.match(/\bClick\b/g)||[]).length===4,'Four explicit instructions and a concluding Finish action');
const steps = [
  {anchor:'mi-root',minimum:1},
  {anchor:'mi-subclass-left',minimum:1},
  {anchor:'subset-e-definition',minimum:1},
  {anchor:'subset-e-definition',minimum:2}
];
const guideAt = (list,prev) => guideIndex(steps,anchor => list.filter(x=>x===anchor).length,prev);
check(guideAt(anchors(a),3)===0,'Contract all resets guide from final stage');
check(guideAt(a2,3)===1,'MI expands directly to the second note');
check(guideAt(a3,1)===2,'Either nested expansion reaches overview');
const expRight=out.expandWithForwarding(antisymProof,hits[1].id,rules,props).source;
check(guideAt(anchors(out.parseLayoutTree(expRight)),1)===2,'Right branch first also reaches overview');
check(guideAt(a4,2)===3,'Both expansions reach Dependencies note');
check(guideAt(a3,3)===2,'Undo from Dependencies restores overview');
const completionSteps=[...steps,{anchor:'subset-e-definition',minimum:2,action:'finish'}];
check(guideIndex(completionSteps,anchor=>a4.filter(x=>x===anchor).length,3,false)===3,
  'Dependencies note remains until panel opens');
check(guideIndex(completionSteps,anchor=>a4.filter(x=>x===anchor).length,3,true)===4,
  'Opening Dependencies reveals the concluding note');
check(guideIndex(completionSteps,anchor=>anchors(a).filter(x=>x===anchor).length,4,true)===0,
  'Contract all resets even after completion');

if (process.argv.includes('--registry')) {
  const data=JSON.parse(read('assets/proof-rules.json'));
  const prop=data.propositions[propId];
  const alias=data.rules[mi.id];
  assert.equal(alias.aliasOf,propId,'Generated registry must record the alias');
  assert(!('template' in alias),'Alias must not duplicate the proposition template');
  assert(prop.variants[alias.aliasVariant].premises.length===2,'Alias must select the binary variant');
  assert(prop.variants.some(v=>v.premises.length===1 && v.kind==='direct'),'Existing unary proposition variant lost');
  assert.deepEqual(data.dependencies.rules[mi.id].requires,[propId],
    'MI should cite Antisymmetry as its sole direct nonlogical dependency');
  assert.deepEqual(data.dependencies.rules[mi.id].issues,[],
    'A registered alias has a fully indexed justification');
}
// Responsive composition uses viewport coordinates, not screen edges.
const layoutStart=commentary.indexOf('  function composeCommentary(');
const layoutEnd=commentary.indexOf('  // Guided steps describe',layoutStart);
assert(layoutStart>=0&&layoutEnd>layoutStart,'Cannot locate composition helper');
const {compose,opening,dependency}=new Function(commentary.slice(layoutStart,layoutEnd)+'\nreturn {compose:composeCommentary,opening:composeOpeningCommentary,dependency:composeDependencyCommentary};')();
const rect=(left,top,width,height)=>({left,top,right:left+width,bottom:top+height,width,height});
const view=rect(100,80,1400,800),tree=rect(550,250,450,300),anchor=rect(580,280,15,15),card={width:340,height:220};
const left=compose(view,tree,anchor,card,'left-of-anchor');
check(left && left.x>view.left+20 && left.x+card.width+28===tree.left+left.dx,
  'Left commentary sits next to centered proof, not screen edge');
const combinedCenter=(left.x+tree.right+left.dx)/2;
check(Math.abs(combinedCenter-(view.left+view.right)/2)<1,'Combined horizontal composition is centered');
for(const side of ['left-of-tree','right-of-tree']){
  const plan=compose(view,tree,anchor,card,side);
  check(plan && Math.abs(plan.y+card.height/2-(tree.top+plan.dy+tree.height/2))<.01,
    side+' shares the tree vertical centerline, not the eccentric anchor');
  check(Math.abs(tree.top+plan.dy+tree.height/2-(view.top+view.bottom)/2)<.01,
    side+' centers the entire composition vertically');
  check(side==='left-of-tree'?plan.x+card.width+28===tree.left+plan.dx:
    plan.x===tree.right+plan.dx+28,side+' respects the horizontal gap');
}
const tallCard={width:440,height:420};
const topTree=rect(550,85,450,180);
const tallSide=compose(view,topTree,anchor,tallCard,'left-of-tree');
check(tallSide && tallSide.y>=view.top+20 &&
  Math.abs(tallSide.y+tallCard.height/2-(topTree.top+tallSide.dy+topTree.height/2))<.01,
  'Taller card and proof share the vertical midpoint');
check(Math.abs(topTree.top+tallSide.dy+topTree.height/2-(view.top+view.bottom)/2)<.01,
  'An initially high proof is recentered vertically');
const right=compose(view,tree,anchor,card,'right-of-anchor');
check(right && right.x===tree.right+right.dx+28,'Right preference respects gap');
const below=compose(view,tree,anchor,card,'below-tree');
check(below && below.y===tree.bottom+below.dy+28,'Below preference respects gap');
const openingTree=rect(430,300,220,72);
const openingCard={width:410,height:240};
const firstLayout=opening(view,openingTree,openingCard);
check(firstLayout&&Math.abs(firstLayout.x+openingCard.width/2-(view.left+view.right)/2)<1,
  'Opening note is centered on the viewport, not the expansion label');
check(Math.abs(openingTree.left+firstLayout.dx+openingTree.width/2-(view.left+view.right)/2)<1,
  'Opening tree shares the note centerline');
check(Math.abs(openingTree.top+firstLayout.dy+openingTree.height/2-(view.top+view.bottom)/2+16)<1,
  'Opening tree sits slightly above the vertical center when space permits');
check(firstLayout.y===openingTree.bottom+firstLayout.dy+44,'Opening composition respects the increased vertical gap');
const tightView=rect(100,80,900,450);
const tightOpening=opening(tightView,openingTree,openingCard);
check(tightOpening&&Math.abs((openingTree.top+tightOpening.dy+tightOpening.y+openingCard.height)/2-(tightView.top+tightView.bottom)/2)<1,
  'Shorter viewport centers the complete opening composition');
check(opening(rect(0,0,350,450),openingTree,openingCard)===null,'Opening falls back when space is insufficient');
// The measured failed browser configurations still have room for a
// centered vertical composition after the note grows to its final height.
for(const [width,height] of [[1440,900],[1100,800]]){
  const measuredView=rect(0,107.03,width,height-107.03);
  const measuredTree=rect(width/2-113.84,(height+107.03)/2-43.27,227.68,86.54);
  const measuredCard={width:410,height:330.28};
  const fixed=opening(measuredView,measuredTree,measuredCard);
  check(fixed && Math.abs(fixed.x+205-width/2)<.01 &&
    fixed.y+measuredCard.height<=height-20 &&
    fixed.y===measuredTree.bottom+fixed.dy+44,
    'Final measured opening layout fits at '+width+'x'+height);
}
// Preserve existing zoom and center on the canvas if possible.
function dependencyClear(plan,proof,note){
  return plan.treeX+proof.width*plan.ratio<=plan.x-28+.01 ||
    plan.treeX>=plan.x+note.width+28-.01 ||
    plan.treeY+proof.height*plan.ratio<=plan.y-28+.01 ||
    plan.treeY>=plan.y+note.height+28-.01;
}
for(const [width,height] of [[1440,900],[1100,800]]){
  const canvas=rect(0,107,width,height-107),proof=rect(150,270,1000,360);
  const note={width:440,height:290},button=rect(width-240,48,110,32);
  const plan=dependency(canvas,proof,note,button);
  check(plan && plan.ratio<=1 && plan.ratio>0,'Dependency instruction fits at '+width);
  check(dependencyClear(plan,proof,note),'Complete proof remains clear of note');
  check(plan.treeX>=20 && plan.treeX+proof.width*plan.ratio<=width-20+.01 &&
    plan.treeY>=canvas.top+20 && plan.treeY+proof.height*plan.ratio<=canvas.bottom-20+.01,
    'Complete proof fits within canvas');
  check(plan.x+note.width===button.right && plan.y>=canvas.top+20 &&
    plan.y+note.height<=canvas.bottom-20,'Dependency note stays below its toolbar control');
  check(dependency(canvas,rect(0,0,180,120),note,button).ratio===1,'Never zoom in');
}
const wideView=rect(0,100,1760,730),wideProof=rect(190,350,930,320);
const wideNote={width:365,height:235},wideButton=rect(1570,45,95,28);
const centered=dependency(wideView,wideProof,wideNote,wideButton);
check(centered && centered.ratio===1 && Math.abs(centered.treeX+465-880)<.01 &&
  dependencyClear(centered,wideProof,wideNote),'Wide tutorial proof keeps zoom and horizontal center');
const unobstructed=dependency(wideView,rect(0,0,180,120),wideNote,wideButton);
check(unobstructed.ratio===1 && Math.abs(unobstructed.treeX+90-880)<.01 &&
  Math.abs(unobstructed.treeY+60-465)<.01,'Unobstructed proof centered on both axes');
const offsetView=rect(0,100,1600,800),offsetProof=rect(0,0,1000,350);
const offsetNote={width:400,height:412},offsetButton=rect(1390,45,95,28);
const improved=dependency(offsetView,offsetProof,offsetNote,offsetButton);
check(improved && improved.ratio>=.85 && improved.ratio<1 &&
  Math.abs(improved.treeX+offsetProof.width*improved.ratio/2-800)<.01 &&
  dependencyClear(improved,offsetProof,offsetNote),
  'Modest zoom reduction enables horizontal centering of a wider proof');
const constrained=dependency(rect(0,100,1100,600),rect(0,0,1600,650),
  {width:440,height:290},rect(860,30,110,32));
check(constrained && constrained.ratio<1,'Reduce zoom only if no full-scale clear region exists');
check(dependency(rect(0,100,420,350),tree,{width:440,height:290},rect(280,30,110,32))===null,
  'Narrow canvas uses docked fallback');
const narrow=rect(100,80,650,800);
check(compose(narrow,tree,anchor,card,'left-of-anchor')===null,'Narrow screen rejects impossible side composition');
const small=rect(100,80,500,350);
check(compose(small,tree,anchor,card,'below-tree')===null,'Short screen rejects impossible vertical composition');
check(compose(view,tree,anchor,card,'auto')===null,'Automatic placement retains its own fallback');
const checkThrows=(fn,name)=>{let threw=false;try{fn()}catch(_){threw=true}check(threw,name)};
const initialHit=first[0];
const splice=replacement=>initial.slice(0,initialHit.start)+replacement+initial.slice(initialHit.end);
check(out.allApplications(initial+'\\AxiomC{\\(a=a\\)}',rules,props).length===0,
  'Disconnected source is not offered for expansion');
checkThrows(()=>out.validateExpansion(initial,initialHit,splice('\\AxiomC{\\(A=B\\)}\\AxiomC{\\(A=B\\)}')),
  'Disconnected replacement rejected');
checkThrows(()=>out.validateExpansion(initial,initialHit,splice('\\AxiomC{\\(A\\ne B\\)}')),
  'Changed conclusion rejected');
checkThrows(()=>out.validateExpansion(initial,initialHit,splice('@@PE_PREMISE_0@@\\AxiomC{\\(A=B\\)}')),
  'Unresolved placeholder rejected');
checkThrows(()=>out.validateExpansion(initial,initialHit,'outside'+antisymProof),
  'Modification outside inference span rejected');
check(out.validateExpansion(initial,initialHit,antisymProof)===antisymProof,
  'Valid MI expansion preserved exactly');
// Concrete identity applications, including the builder's own bound name.
// These are intentionally independent of the guide and the corpus.
if(process.argv.includes('--registry')){
  const cbI='rule:class-builder-identity-intro',cbE='rule:class-builder-identity-elim';
  const identity=String.raw`A=\{x\mid x=x\}`;
  const spec=String.raw`\forall_S x(x\in A\leftrightarrow x=x)`;
  const freshSpec=String.raw`\forall_S u(u\in A\leftrightarrow u=u)`;
  const unary=(premise,conclusion,label)=>'\\AxiomC{\\('+premise+'\\)}\n\\RightLabel{'+label+'}\n\\UnaryInfC{\\('+conclusion+'\\)}';
  for(const specification of [spec,freshSpec]){
    for(const [id,premise,conclusion] of [[cbI,specification,identity],[cbE,identity,specification]]){
      const rule=rules.find(r=>r.id===id);
      assert(rule,'Missing registry rule '+id);
      const source=unary(premise,conclusion,rule.label);
      const hits=out.allApplications(source,rules,props);
      check(hits.length===1&&hits[0].rule.id===id,id+' recognizes '+specification);
      const expanded=out.expandWithForwarding(source,hits[0].id,rules,props).source;
      check(out.scanProofInferences(expanded).roots[0].formula===out.scanProofInferences(source).roots[0].formula,
        id+' preserves the conclusion');
      check(expanded.includes(rule.lawLabel),id+' cites its actual defining principle');
    }
  }
  const badIdentity=String.raw`A=\{x\mid x\in u\}`;
  const badSpec=String.raw`\forall_S u(u\in A\leftrightarrow u\in u)`;
  check(out.allApplications(unary(badSpec,badIdentity,rules.find(r=>r.id===cbI).label),rules,props).length===0,
    'CB identity rejects capture of a free builder parameter');
  const trans=rules.find(r=>r.id==='rule:subset-trans');
  assert(trans,'Subclass Transitivity not registered');
  const transSource=String.raw`\AxiomC{\(A\subseteq B\)}
\AxiomC{\(B\subseteq C\)}
\RightLabel{\(\subseteq\)-Trans}
\BinaryInfC{\(A\subseteq C\)}`;
  const transHit=out.allApplications(transSource,rules,props).find(h=>h.rule.id===trans.id);
  check(!!transHit,'Subclass transitivity is expandable');
  const transExpansion=out.expandWithForwarding(transSource,transHit.id,rules,props).source;
  check(transExpansion.includes('prop:subclasshood-transitive'),'Subclass transitivity cites its authored proposition');
  check(out.allApplications(transExpansion,rules,props).some(h=>h.type==='proposition'&&h.proposition.id==='prop:subclasshood-transitive'),
    'Subclass transitivity proposition expands recursively');
}

// Cover all complete authored proofs from the exact published HTML and
// reference-aware registry. Every advertised expansion at the current
// state must succeed; follow a bounded deterministic recursive path.
if(process.argv.includes('--corpus')) {
  assert(process.argv.includes('--registry'),'--corpus requires --registry');
  const manifest=JSON.parse(read('staging-coverage.json'));
  const decode=s=>s.replace(/&(?:amp|lt|gt|quot|apos|#\d+|#x[\da-f]+);/gi,x=>
    ({"&amp;":"&","&lt;":"<","&gt;":">","&quot;":'"',"&apos;":"'"}[x] ??
      String.fromCodePoint(x.startsWith("&#x")?parseInt(x.slice(3,-1),16):parseInt(x.slice(2,-1),10))));
  const sources=new Map();
  for(const page of new Set(Object.values(manifest).map(record=>record.page))){
    const html=read('site/'+page);
    const pattern=/<div\s+class="explorerderivation"\s+style="--explorer-id:\s*([^;"]+);\s*"\s*>[\s\S]*?(\\begin\{prooftree\}[\s\S]*?\\end\{prooftree\})/g;
    for(const m of html.matchAll(pattern)){
      const id=m[1].trim();
      assert(!sources.has(id),'Duplicate corpus proof '+id);
      sources.set(id,decode(m[2]));
    }
  }
  assert.equal(sources.size,Object.keys(manifest).length,'Corpus and authored manifest differ');
  const {performance}=require('node:perf_hooks');
  const fs=require('node:fs');
  const discoveryMs=[],rewriteMs=[];
  let checked=0,steps=0,maxSourceChars=0,authoredOccurrences=0;
  const kinds=new Set();
  let recursiveOccurrences=0;
  // Do not infer success from the list of advertised controls. Compare
  // every relevant inference in the output with that list, including
  // outputs on paths we don't follow recursively.
  function auditExpandableOccurrences(id,parsed,candidates,authored=false){
    const matched=new Set(candidates.map(hit=>hit.labelStart));
    for(const inference of parsed.inferences){
      if(!inference.label)continue;
      const label=inference.label.value;
      const prop=out.referencedProposition(label);
      const isBuilderLabel=/(?:^|[^A-Za-z])B?CB(?:[^A-Za-z]|$)/.test(label) &&
        /\\in|=/.test(label) && /-[IE]/.test(label);
      if(!isBuilderLabel && !rules.some(rule=>out.applicationLabel(rule,label)) && !(prop&&props[prop]))continue;
      if(authored)authoredOccurrences++;
      else recursiveOccurrences++;
      assert(matched.has(inference.label.start),id+': registered inference has no expansion: '+label+' → '+inference.arg.content);
    }
  }
  for(const id of Object.keys(manifest).sort()){
    let source=sources.get(id);
    assert(source,'Missing rendered proof '+id);
    // Bounded recursive exploration, with every candidate at each visited
    // state checked individually, not just the chosen path.
    for(let depth=0;depth<8;depth++){
      const parsed=out.scanProofInferences(source);
      assert(!parsed.malformed&&parsed.roots.length===1,id+': malformed tree');
      maxSourceChars=Math.max(maxSourceChars,source.length);
      const discoveryStart=performance.now();
      const candidates=out.allApplications(source,rules,props);
      discoveryMs.push(performance.now()-discoveryStart);
      auditExpandableOccurrences(id,parsed,candidates,depth===0);
      if(!candidates.length)break;
      let next=null;
      for(const hit of candidates.slice().reverse()){
        const key=hit.type==='proposition'?hit.proposition.id:hit.rule.id;
        try{
          const rewriteStart=performance.now();
          const expanded=out.expandWithForwarding(source,hit.id,rules,props);
          rewriteMs.push(performance.now()-rewriteStart);
          assert(expanded?.source&&expanded.source!==source,'No expansion produced');
          const result=out.scanProofInferences(expanded.source);
          assert(!result.malformed&&result.roots.length===1,'Disconnected result');
          assert.equal(result.roots[0].formula,parsed.roots[0].formula,'Whole proof conclusion changed');
          assert(!/@@PE_(?:PREMISE|LOCAL|DISCHARGE)/.test(expanded.source),'Leaked template slot');
          auditExpandableOccurrences(id+' / after '+key,result,out.allApplications(expanded.source,rules,props));
          kinds.add(key);checked++;
          if(!next&&expanded.source.length<100000)next=expanded.source;
        }catch(error){throw new Error(id+' / depth '+depth+' / '+key+': '+error.message)}
      }
      if(!next)break;
      source=next;steps++;
    }
    console.log('PASS corpus: '+id);
  }
  console.log('CORPUS: '+sources.size+' proofs, '+checked+' expansion candidates, '+steps+
    ' recursive steps, '+kinds.size+' distinct rule/proposition IDs');
  const stats=samples=>{
    const sorted=samples.slice().sort((a,b)=>a-b);
    const q=p=>sorted.length?Number(sorted[Math.floor((sorted.length-1)*p)].toFixed(3)):null;
    return {samples:samples.length,medianMs:q(.5),p95Ms:q(.95),maxMs:q(1),
      totalMs:Number(samples.reduce((a,b)=>a+b,0).toFixed(3))};
  };
  const benchmark={schema:1,revision:process.env.GITHUB_SHA||null,
    node:process.version,proofs:sources.size,ruleVariants:rules.length,
    propositions:Object.keys(props).length,expansionCandidates:checked,recursiveSteps:steps,
    maxSourceChars,discovery:stats(discoveryMs),expansion:stats(rewriteMs)};
  console.log('AUTHORED OCCURRENCES: '+authoredOccurrences+' registered occurrences all expandable');
  console.log('RECURSIVE OCCURRENCES: '+recursiveOccurrences+' registered occurrences all expandable');
  fs.writeFileSync('expansion-benchmark.json',JSON.stringify(benchmark,null,2)+'\n');
  console.log('BENCHMARK '+JSON.stringify(benchmark));
  if(process.env.GITHUB_STEP_SUMMARY){
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,
      '\n## Expansion corpus performance\n\n'+
      '| Operation | Samples | Median | p95 | Maximum |\n|---|---:|---:|---:|---:|\n'+
      ['discovery','expansion'].map(key=>{
        const s=benchmark[key];
        return '| '+key+' | '+s.samples+' | '+s.medianMs+' ms | '+s.p95Ms+' ms | '+s.maxMs+' ms |';
      }).join('\n')+'\n\nTimings include matching, instantiation and validation, not browser rendering. No timing threshold is enforced.\n');
  }
}
console.log('All commentary expansion, guide-state, composition and structural checks passed.');
