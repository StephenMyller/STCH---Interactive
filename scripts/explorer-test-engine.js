/* Shared headless test entry point for the actual browser expansion engine. */
'use strict';
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');

function loadEngine(){
  const parts=[
    '05-expansion-formulas.part.js',
    '06-class-builder-and-restricted-rules.part.js',
    '07-quantifier-expansion.part.js',
    '08-rule-discovery.part.js',
    '09-tree-transformation.part.js',
    '10-explorer-expansion-interface.part.js'
  ].map(p=>read('scripts/gentzen-src/'+p));
  const engine=parts.join('');
  const last=parts.at(-1);
  const parserStart=last.indexOf('    function parseLayoutTree(tex)');
  const parserEnd=last.indexOf('    function fragmentTex(raw)');
  if(parserStart<0||parserEnd<=parserStart)throw Error('Cannot locate layout parser');
  const parser=last.slice(parserStart,parserEnd);
  const boundary="  if (document.readyState === 'loading') {\n    document.addEventListener('DOMContentLoaded', waitForExplorer, {once: true});";
  const cut=engine.lastIndexOf(boundary);
  if(cut<0)throw Error('Cannot locate engine startup boundary');
  const source=engine.slice(0,cut)+'\n'+parser+
    '\nObject.assign(out,{parseLayoutTree,planProofReveal,allApplications,expandWithForwarding,markExpandableRules,scanProofInferences,validateExpansion,formulaKey,substituteFormula,freshSubstitutions,labelNumbers,forallStarDependencies,graftPremises,proofHistoryTransition,applicationLabel,referencedProposition});\n})();';
  const out={};
  new Function('document','location','URLSearchParams','out',source)(
    {createElement:()=>({}),head:{append(){}}},
    {search:'?proof-explorer=mutual-inclusion'},URLSearchParams,out);
  return out;
}
module.exports={loadEngine,read};
