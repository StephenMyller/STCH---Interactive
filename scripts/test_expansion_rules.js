/* Require a concrete positive fixture for every registered rule variant. */
'use strict';
const assert=require('node:assert/strict');
const {loadEngine,read}=require('./explorer-test-engine');
const out=loadEngine();
const data=JSON.parse(read('assets/proof-rules.json'));
const rules=Object.values(data.rules),props=data.propositions;
const fixtures=[
  {"id":"rule:class-builder-membership-intro","name":"explicit authored spelling CB$\\in$-I","source":"\\AxiomC{\\(\\Set(a)\\)}\n\\AxiomC{\\(a=a\\)}\n\\RightLabel{CB$\\in$-I}\n\\BinaryInfC{\\(a\\in\\{x\\mid x=x\\}\\)}"},
  {"id":"rule:class-builder-membership-intro","name":"explicit authored spelling CB\\(\\in\\)-I","source":"\\AxiomC{\\(\\Set(a)\\)}\n\\AxiomC{\\(a=a\\)}\n\\RightLabel{CB\\(\\in\\)-I}\n\\BinaryInfC{\\(a\\in\\{x\\mid x=x\\}\\)}"},
  {"id":"rule:class-builder-membership-intro","name":"explicit authored spelling \\(\\mathrm{CB}{\\in}\\text{-I}\\)","source":"\\AxiomC{\\(\\Set(a)\\)}\n\\AxiomC{\\(a=a\\)}\n\\RightLabel{\\(\\mathrm{CB}{\\in}\\text{-I}\\)}\n\\BinaryInfC{\\(a\\in\\{x\\mid x=x\\}\\)}"},
  {"id":"rule:bounded-class-builder-membership-intro","name":"Russell subclass witness and short label","source":"\\AxiomC{\\(R_A\\in A\\)}\n\\AxiomC{\\(R_A\\notin R_A\\)}\n\\RightLabel{BCB$\\in$-I}\n\\BinaryInfC{\\(R_A\\in\\{x\\in A\\mid x\\notin x\\}\\)}"},
  {"id":"rule:bounded-class-builder-membership-elim2","name":"Russell subclass second elimination","source":"\\AxiomC{\\(R_A\\in\\{x\\in A\\mid x\\notin x\\}\\)}\n\\RightLabel{BCB$\\in$-E$_2$}\n\\UnaryInfC{\\(R_A\\notin R_A\\)}"},
  {"id":"rule:set-I","name":"defined Russell subclass term","source":"\\AxiomC{\\(R_A\\in A\\)}\n\\RightLabel{Set-I}\n\\UnaryInfC{\\(\\Set(R_A)\\)}"},
  {
    "id": "rule:uniqueness-intro:atmost-intro",
    "name": "two discharged instances",
    "source": "\\AxiomC{}\n\\RightLabel{7}\n\\UnaryInfC{\\(a=A\\)}\n\\AxiomC{}\n\\RightLabel{8}\n\\UnaryInfC{\\(b=A\\)}\n\\RightLabel{\\(=\\)-E}\n\\BinaryInfC{\\(a=b\\)}\n\\RightLabel{\\(\\Unique\\)-I, \\(7,8\\)}\n\\UnaryInfC{\\(\\Unique x(x=A)\\)}"
  },
  {
    "id": "rule:unique-existence-intro",
    "name": "concrete matrix",
    "source": "\\AxiomC{\\(\\exists x(x=A)\\)}\n\\AxiomC{\\(\\Unique x(x=A)\\)}\n\\RightLabel{\\(\\exists!\\)-I}\n\\BinaryInfC{\\(\\exists!x(x=A)\\)}"
  },
  {
    "id": "rule:unique-existence-elim:existence",
    "name": "existence",
    "source": "\\AxiomC{\\(\\exists!x(x=A)\\)}\n\\RightLabel{\\(\\exists!\\)-E}\n\\UnaryInfC{\\(\\exists x(x=A)\\)}"
  },
  {
    "id": "rule:unique-existence-elim:atmostone",
    "name": "at most one",
    "source": "\\AxiomC{\\(\\exists!x(x=A)\\)}\n\\RightLabel{\\(\\exists!\\)-E}\n\\UnaryInfC{\\(\\Unique x(x=A)\\)}"
  },
  {
    "id": "rule:subset-i",
    "name": "discharged membership",
    "source": "\\AxiomC{\\(A\\subseteq B\\)}\n\\AxiomC{}\n\\RightLabel{7}\n\\UnaryInfC{\\(a\\in A\\)}\n\\RightLabel{\\(\\subseteq\\)-E}\n\\BinaryInfC{\\(a\\in B\\)}\n\\RightLabel{\\(\\subseteq\\)-I, \\(7\\)}\n\\UnaryInfC{\\(A\\subseteq B\\)}"
  },
  {
    "id": "rule:restricted-forall-i",
    "name": "sethood assumption",
    "source": "\\AxiomC{}\n\\RightLabel{7}\n\\UnaryInfC{\\(\\Set(a)\\)}\n\\RightLabel{\\(\\forall_S\\)-I, \\(7\\)}\n\\UnaryInfC{\\(\\forall_S x(\\Set(x))\\)}"
  },
  {
    "id": "rule:restricted-forall-e",
    "name": "concrete witness",
    "source": "\\AxiomC{\\(\\forall_S x(x\\in A)\\)}\n\\AxiomC{\\(\\Set(a)\\)}\n\\RightLabel{\\(\\forall_S\\)-E}\n\\BinaryInfC{\\(a\\in A\\)}"
  },
  {
    "id": "rule:restricted-exists-i",
    "name": "concrete witness",
    "source": "\\AxiomC{\\(\\Set(a)\\)}\n\\AxiomC{\\(a\\in A\\)}\n\\RightLabel{\\(\\exists_S\\)-I}\n\\BinaryInfC{\\(\\exists_S x(x\\in A)\\)}"
  },
  {
    "id": "rule:restricted-exists-e",
    "name": "two discharged minor assumptions",
    "source": "\\AxiomC{\\(\\exists_S x(x\\in A)\\)}\n\\AxiomC{}\n\\RightLabel{7}\n\\UnaryInfC{\\(\\Set(a)\\)}\n\\AxiomC{}\n\\RightLabel{8}\n\\UnaryInfC{\\(a\\in A\\)}\n\\RightLabel{\\(\\land\\)-I}\n\\BinaryInfC{\\(\\Set(a)\\land a\\in A\\)}\n\\RightLabel{\\(\\land\\)-E}\n\\UnaryInfC{\\(a\\in A\\)}\n\\RightLabel{\\(\\exists\\)-I}\n\\UnaryInfC{\\(\\exists x(x\\in A)\\)}\n\\RightLabel{\\(\\exists_S\\)-E, \\(7,8\\)}\n\\BinaryInfC{\\(\\exists x(x\\in A)\\)}"
  },
  {
    "id": "rule:class-builder-identity-intro",
    "name": "same binder",
    "source": "\\AxiomC{\\(\\forall_S x(x\\in A\\leftrightarrow x=x)\\)}\n\\RightLabel{\\(\\mathrm{CB}{=}\\text{-I}\\)}\n\\UnaryInfC{\\(A=\\{x\\mid x=x\\}\\)}"
  },
  {
    "id": "rule:class-builder-identity-elim",
    "name": "same binder",
    "source": "\\AxiomC{\\(A=\\{x\\mid x=x\\}\\)}\n\\RightLabel{\\(\\mathrm{CB}{=}\\text{-E}\\)}\n\\UnaryInfC{\\(\\forall_S x(x\\in A\\leftrightarrow x=x)\\)}"
  },
  {
    "id": "rule:class-builder-membership-intro",
    "name": "concrete builder",
    "source": "\\AxiomC{\\(\\Set(a)\\)}\n\\AxiomC{\\(a=a\\)}\n\\RightLabel{\\(\\mathrm{CB}{\\in}\\text{-I}\\)}\n\\BinaryInfC{\\(a\\in\\{x\\mid x=x\\}\\)}"
  },
  {
    "id": "rule:class-builder-membership-elim",
    "name": "concrete builder",
    "source": "\\AxiomC{\\(a\\in\\{x\\mid x=x\\}\\)}\n\\RightLabel{\\(\\mathrm{CB}{\\in}\\text{-E}\\)}\n\\UnaryInfC{\\(a=a\\)}"
  },
  {
    "id": "rule:bounded-class-builder-membership-intro",
    "name": "bounded builder",
    "source": "\\AxiomC{\\(a\\in A\\)}\n\\AxiomC{\\(a=a\\)}\n\\RightLabel{\\(\\mathrm{BCB}{\\in}\\text{-I}\\)}\n\\BinaryInfC{\\(a\\in\\{x\\in A\\mid x=x\\}\\)}"
  },
  {
    "id": "rule:bounded-class-builder-membership-elim1",
    "name": "bounded membership",
    "source": "\\AxiomC{\\(a\\in\\{x\\in A\\mid x=x\\}\\)}\n\\RightLabel{\\(\\mathrm{BCB}{\\in}\\text{-E}_1\\)}\n\\UnaryInfC{\\(a\\in A\\)}"
  },
  {
    "id": "rule:bounded-class-builder-membership-elim2",
    "name": "bounded condition",
    "source": "\\AxiomC{\\(a\\in\\{x\\in A\\mid x=x\\}\\)}\n\\RightLabel{\\(\\mathrm{BCB}{\\in}\\text{-E}_2\\)}\n\\UnaryInfC{\\(a=a\\)}"
  },
  {
    "id": "rule:transitivity-intro",
    "name": "two scoped assumptions",
    "source": "\\AxiomC{\\(\\operatorname{Trans}(A)\\)}\n\\AxiomC{}\n\\RightLabel{7}\n\\UnaryInfC{\\(z\\in y\\)}\n\\AxiomC{}\n\\RightLabel{8}\n\\UnaryInfC{\\(y\\in A\\)}\n\\RightLabel{Trans-E}\n\\TrinaryInfC{\\(z\\in A\\)}\n\\RightLabel{Trans-I, \\(7,8\\)}\n\\UnaryInfC{\\(\\operatorname{Trans}(A)\\)}"
  },
  {
    "id": "rule:downward-closure-intro",
    "name": "one scoped assumption, two eigenvariables",
    "source": "\\AxiomC{\\(\\operatorname{Down}(A)\\)}\n\\AxiomC{}\n\\RightLabel{9}\n\\UnaryInfC{\\(x\\subseteq y\\land y\\in A\\)}\n\\RightLabel{\\(\\land\\)-E}\n\\UnaryInfC{\\(x\\subseteq y\\)}\n\\AxiomC{}\n\\RightLabel{9}\n\\UnaryInfC{\\(x\\subseteq y\\land y\\in A\\)}\n\\RightLabel{\\(\\land\\)-E}\n\\UnaryInfC{\\(y\\in A\\)}\n\\RightLabel{Down-E}\n\\TrinaryInfC{\\(x\\in A\\)}\n\\RightLabel{Down-I, \\(9\\)}\n\\UnaryInfC{\\(\\operatorname{Down}(A)\\)}"
  }
];
const rejects=[
  {
    "id": "rule:transitivity-intro",
    "name": "reused discharge tag",
    "source": "\\AxiomC{\\(\\operatorname{Trans}(A)\\)}\n\\AxiomC{}\n\\RightLabel{7}\n\\UnaryInfC{\\(z\\in y\\)}\n\\AxiomC{}\n\\RightLabel{8}\n\\UnaryInfC{\\(y\\in A\\)}\n\\RightLabel{Trans-E}\n\\TrinaryInfC{\\(z\\in A\\)}\n\\RightLabel{Trans-I, \\(7,7\\)}\n\\UnaryInfC{\\(\\operatorname{Trans}(A)\\)}"
  },
  {
    "id": "rule:transitivity-intro",
    "name": "open eigenvariable",
    "source": "\\AxiomC{\\(z\\in A\\)}\n\\AxiomC{}\n\\RightLabel{7}\n\\UnaryInfC{\\(z\\in y\\)}\n\\AxiomC{}\n\\RightLabel{8}\n\\UnaryInfC{\\(y\\in A\\)}\n\\RightLabel{Trans-E}\n\\TrinaryInfC{\\(z\\in A\\)}\n\\RightLabel{Trans-I, \\(7,8\\)}\n\\UnaryInfC{\\(\\operatorname{Trans}(A)\\)}"
  },
  {
    "id": "rule:downward-closure-intro",
    "name": "missing discharge",
    "source": "\\AxiomC{\\(\\operatorname{Down}(A)\\)}\n\\AxiomC{}\n\\RightLabel{9}\n\\UnaryInfC{\\(x\\subseteq y\\land y\\in A\\)}\n\\RightLabel{\\(\\land\\)-E}\n\\UnaryInfC{\\(x\\subseteq y\\)}\n\\AxiomC{}\n\\RightLabel{9}\n\\UnaryInfC{\\(x\\subseteq y\\land y\\in A\\)}\n\\RightLabel{\\(\\land\\)-E}\n\\UnaryInfC{\\(y\\in A\\)}\n\\RightLabel{Down-E}\n\\TrinaryInfC{\\(x\\in A\\)}\n\\RightLabel{Down-I, \\(10\\)}\n\\UnaryInfC{\\(\\operatorname{Down}(A)\\)}"
  },
  {
    "id": "rule:class-builder-identity-intro",
    "name": "capture of free parameter",
    "source": "\\AxiomC{\\(\\forall_S u(u\\in A\\leftrightarrow u\\in u)\\)}\n\\RightLabel{\\(\\mathrm{CB}{=}\\text{-I}\\)}\n\\UnaryInfC{\\(A=\\{x\\mid x\\in u\\}\\)}"
  }
];
// Named class terms are not eigenvariables and their free parameter must
// not be captured by an existing quantifier.
assert.throws(()=>out.substituteFormula('\\(\\forall A(a\\in A)\\)',{a:'R_A'}),/captured/);
const failures=[];
let tested=0;
// Ordinary rules use their actual authored schema. Scope-sensitive rules
// have complete concrete proofs rather than an abbreviated schematic tree.
for(const rule of rules){
  if(['ordinary','and-con'].includes(rule.kind)){
    const source=rule.premises.map(p=>'\\AxiomC{'+p+'}').join('\n')+
      '\n\\RightLabel{'+rule.label+'}\n\\'+
      ['','Unary','Binary','Trinary','Quaternary','Quinary'][rule.premises.length]+'InfC{'+rule.conclusion+'}';
    fixtures.push({id:rule.id,name:'authored schema',source});
  }
}
for(const rule of rules){
  const cases=fixtures.filter(f=>f.id===rule.id);
  if(!cases.length){failures.push(rule.id+': no concrete regression fixture');continue;}
  for(const {name,source} of cases){
    try{
      const hits=out.allApplications(source,rules,props);
      const root=out.scanProofInferences(source).roots[0];
      const hit=hits.find(h=>h.rule.id===rule.id&&h.end===root.end);
      assert(hit,'root inference is not expandable');
      const expanded=out.expandWithForwarding(source,hit.id,rules,props);
      assert(expanded?.source&&expanded.source!==source,'no source change');
      const result=out.scanProofInferences(expanded.source);
      assert(!result.malformed&&result.roots.length===1,'malformed expansion');
      assert.equal(out.formulaKey(result.roots[0].formula),out.formulaKey(root.formula),'changed root formula');
      assert(!/@@PE_(?:PREMISE|LOCAL|DISCHARGE)/.test(expanded.source),'unresolved template placeholder');
      tested++;
      console.log('PASS '+rule.id+' — '+name);
    }catch(error){failures.push(rule.id+' — '+name+': '+error.message)}
  }
}
for(const {id,name,source} of rejects){
  if(!data.rules[id])continue;
  if(out.allApplications(source,rules,props).some(h=>h.rule.id===id))
    failures.push(id+' — unsafe fixture accepted: '+name);
  else console.log('PASS rejection '+id+' — '+name);
}
const parents=new Set(rules.map(r=>r.id.split(':').slice(0,2).join(':')));
for(const id of Object.keys(data.dependencies.rules)){
  if(!parents.has(id))failures.push(id+': authored derived rule is not registered');
}

const reverse=(id,premises,conclusion)=>{
  const rule=data.rules[id];
  const source=premises.map(p=>'\\AxiomC{'+p+'}').join('\n')+
    '\n\\RightLabel{'+rule.label+'}\n\\BinaryInfC{'+conclusion+'}';
  const hit=out.allApplications(source,rules,props).find(h=>h.rule.id===id);
  assert(hit,id+' must accept reversed premise order');
  return out.scanProofInferences(out.expandWithForwarding(source,hit.id,rules,props).source);
};
const revUnique=reverse('rule:unique-existence-intro',['\\(\\Unique x(x=A)\\)','\\(\\exists x(x=A)\\)'],'\\(\\exists!x(x=A)\\)');
const andStep=revUnique.inferences.find(i=>i.label?.value.includes('\\land')&&i.label.value.includes('-I'));
assert(andStep&&andStep.branches[0].formula.includes('\\exists ')&&andStep.branches[1].formula.includes('\\Unique '),
  'Unique existence expansion reordered the conjunction operands');
console.log('PASS reversed unique-existence premise order');
const revCB=reverse('rule:class-builder-membership-intro',['\\(a=a\\)','\\(\\Set(a)\\)'],'\\(a\\in\\{x\\mid x=x\\}\\)');
const cbAnd=revCB.inferences.find(i=>i.label?.value.includes('\\land')&&i.label.value.includes('-I'));
assert(cbAnd&&cbAnd.branches[0].formula.includes('\\Set')&&cbAnd.branches[1].formula==='\\(a=a\\)',
  'Class-builder expansion reordered the conjunction operands');
console.log('PASS reversed class-builder premise order');
assert.throws(()=>out.graftPremises('@@PE_PREMISE_0@@',['A','B']),/Missing premise/);
assert.throws(()=>out.graftPremises('@@PE_PREMISE_0@@@@PE_PREMISE_0@@',['A']),/Repeated premise/);
assert.throws(()=>out.graftPremises('@@PE_PREMISE_1@@',['A']),/Invalid premise/);
console.log('PASS slot integrity checks');


assert.throws(()=>out.substituteFormula('\\(\\forall y(y\\in A)\\)',{A:'\\{x\\mid x\\in y\\}'}),/captured/);
const harmless=out.substituteFormula('\\(\\forall y(y\\in A)\\)',{A:'\\{y\\mid y=y\\}'});
assert(harmless.includes('\\{y\\mid y=y\\}'),'bound builder name must not count as a free parameter');
const occupied='\\AxiomC{\\(a\\in\\{x\\mid x\\in B\\}\\)}';
const fresh=out.freshSubstitutions(occupied,{rule:{fresh:['B'],template:'\\UnaryInfC{\\(\\exists B(a\\in B)\\)}'},bindings:{a:'a',A:'\\{x\\mid x\\in B\\}'}});
assert(fresh.B!=='B','fresh bound name collided with a class term parameter');
const premise='\\AxiomC{}\n\\RightLabel{7}\n\\UnaryInfC{\\(a\\in A\\)}\n'+
  '\\RightLabel{\\(\\to\\)-I, 7}\n\\UnaryInfC{\\(a\\in A\\to a\\in A\\)}\n'+
  '\\AxiomC{}\n\\RightLabel{11}\n\\UnaryInfC{\\(a\\in A\\)}\n'+
  '\\RightLabel{\\(\\to\\)-E}\n\\BinaryInfC{\\(a\\in A\\)}';
const duplicated=out.graftPremises('@@PE_PREMISE_0@@\n@@PE_PREMISE_0@@\n\\RightLabel{\\(\\land\\)-I}\n\\BinaryInfC{\\(a\\in A\\land a\\in A\\)}',[premise],true,premise);
assert.equal((duplicated.match(/\\RightLabel\{7\}/g)||[]).length,1,'local assumption label duplicated');
assert.equal((duplicated.match(/\\RightLabel\{11\}/g)||[]).length,2,'open assumption identity changed');
const remaining=out.forallStarDependencies(duplicated);
assert(remaining&&remaining.length===2&&remaining.every(leaf=>leaf.tag==='11'),'copied local assumption not discharged');
console.log('PASS capture and copied-discharge hygiene');


const initialState={source:'initial',history:[],origins:[],originSnapshots:[]};
const expandedState=out.proofHistoryTransition(initialState,'expanded',{origin:['P1']});
const resetState=out.proofHistoryTransition(expandedState,'initial',{resetOrigins:true});
const undoReset=out.proofHistoryTransition(resetState,'expanded',{revert:true});
assert.equal(JSON.stringify(undoReset),JSON.stringify(expandedState),'undo of contraction lost provenance');
const undoExpand=out.proofHistoryTransition(undoReset,'initial',{revert:true});
assert.equal(JSON.stringify(undoExpand),JSON.stringify(initialState),'undo failed to restore initial state');
const guidedState=out.proofHistoryTransition(expandedState,'guided',{saved:{origins:['P2']}});
assert.equal(JSON.stringify(guidedState.origins),'["P2"]','guide provenance not restored');
assert.equal(JSON.stringify(expandedState.origins),'[["P1"]]','history transaction mutated earlier snapshot');
assert.throws(()=>out.proofHistoryTransition(expandedState,'wrong',{revert:true}),/Undo target/);
console.log('PASS pure proof-history and provenance transactions');


// Recursive contract: every step must reveal the next named justification.
let cbChain="\\AxiomC{\\(\\Set(a)\\)}\n\\AxiomC{\\(a=a\\)}\n\\RightLabel{CB$\\in$-I}\n\\BinaryInfC{\\(a\\in\\{x\\mid x=x\\}\\)}";
for(const id of ['rule:class-builder-membership-intro','prop:class-builder-membership-law','prop:class-builder-restricted-membership-specification']){
  const hit=out.allApplications(cbChain,rules,props).find(h=>(h.proposition?.id||h.rule.id)===id);
  assert(hit,'Missing recursive builder-law expansion '+id);
  cbChain=out.expandWithForwarding(cbChain,hit.id,rules,props).source;
}
assert(cbChain.includes('def:class-builder-specification-principle'),'Recursive chain lost the defining principle');
assert(!/\\varphi|\\xi|\\leftrightarrow[a-z]|\\land[a-z]/.test(cbChain),'Uninstantiated formula or fused TeX control word');
console.log('PASS recursive CB membership-law and restricted-specification chain');


const compoundSource='\\AxiomC{\\(\\Set(a)\\)}\n'+
  '\\AxiomC{\\(a\\in A\\land a=a\\)}\n'+
  '\\RightLabel{CB$\\in$-I}\n'+
  '\\BinaryInfC{\\(a\\in\\{x\\mid(x\\in A\\land x=x)\\}\\)}';
let compoundChain=compoundSource;
for(const id of ['rule:class-builder-membership-intro','prop:class-builder-membership-law','prop:class-builder-restricted-membership-specification']){
  const hit=out.allApplications(compoundChain,rules,props).find(h=>(h.proposition?.id||h.rule.id)===id);
  assert(hit,'Missing compound builder-law expansion '+id);
  compoundChain=out.expandWithForwarding(compoundChain,hit.id,rules,props).source;
}
assert(/\\Set\([a-z]\)\\land\s*\(/.test(compoundChain),'Compound defining condition lost its grouping');
assert(compoundChain.includes('def:class-builder-specification-principle'),'Compound builder chain lost its actual justification');
console.log('PASS compound defining condition in recursive builder-law chain');

console.log('RULE COVERAGE: '+rules.length+' entries, '+tested+' successful fixtures');
if(failures.length){
  failures.forEach(f=>console.error('FAIL '+f));
  throw Error(failures.length+' rule-contract failures');
}
