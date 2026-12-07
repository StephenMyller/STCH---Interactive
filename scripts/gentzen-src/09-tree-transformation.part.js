  function formulaVariablesInProof(tex) {
    const variables = new Set();
    const formulas = /\\(?:AxiomC|UnaryInfC|BinaryInfC|TrinaryInfC|QuaternaryInfC|QuinaryInfC)\b/g;
    let command;
    while ((command = formulas.exec(tex))) {
      const arg = braced(tex, formulas.lastIndex);
      if (!arg) throw new Error('Malformed proof formula while selecting fresh variables');
      formulas.lastIndex = arg.end;
      for (const token of mathTokens(arg.content)) {
        if (SIMPLE_VAR.test(token)) variables.add(token);
      }
    }
    return variables;
  }

  function freshSubstitutions(source, hit) {
    const substitutions = Object.assign(Object.create(null), hit.bindings);
    const fresh = hit.rule.fresh || [];
    const template = hit.variant?.template || hit.rule.template || '';
    const used = formulaVariablesInProof(source);
    // Names already occurring in the template, including its quantified
    // binders, are unavailable unless they are exactly the local variables
    // that this expansion itself renames. This prevents \\forall B(B\\in C)
    // from turning into \\forall B(B\\in B) when C is freshened.
    const locals = new Set(fresh);
    for (const variable of formulaVariablesInProof(template)) {
      if (!locals.has(variable)) used.add(variable);
    }
    for (const value of Object.values(substitutions)) {
      used.add(value);
      // A class-term binding may itself contain variables. Fresh auxiliary
      // variables must not capture any of its free parameters (or binders).
      for (const token of mathTokens(value)) if (BINDER_VAR.test(token)) used.add(token);
    }

    const lower = ['a', 'b', 'c', 'x', 'y', 'z'];
    const upper = ['A', 'B', 'C', 'X', 'Y', 'Z'];
    for (const local of fresh) {
      const isUpper = /^[A-Z]/.test(local);
      const options = isUpper ? upper : lower;
      let candidate = options.find(variable => !used.has(variable));
      if (!candidate) {
        const stem = isUpper ? 'Z' : 'z';
        let next = 0;
        do { candidate = `${stem}_{${next++}}`; } while (used.has(candidate));
      }
      used.add(candidate);
      substitutions[local] = candidate;
    }
    return substitutions;
  }

  // Substitute only the actual formula arguments, not rule names, hyperlinks,
  // label numbers or filenames. Preserve the original final conclusion verbatim.
  function instantiateTemplate(template, substitutions, originalConclusion) {
    const command = /\\(AxiomC|UnaryInfC|BinaryInfC|TrinaryInfC|QuaternaryInfC|QuinaryInfC)\b/g;
    const found = [];
    let match;
    while ((match = command.exec(template))) {
      const arg = braced(template, command.lastIndex);
      if (!arg) throw new Error('Bad formula argument in registered derivation');
      found.push({name: match[1], arg});
      command.lastIndex = arg.end;
    }
    const last = found.length - 1;
    let rewritten = template;
    for (let i = last; i >= 0; i--) {
      const {name, arg} = found[i];
      let formula = (i === last && name !== 'AxiomC')
        ? originalConclusion : substituteFormula(arg.content, substitutions);
      const term = substitutions.T;
      if (term && term.startsWith('\\{') && !(i === last && name !== 'AxiomC')) {
        // Subscripts on the metalinguistic Cond_T and Real_T must be braced
        // when T is instantiated by an actual class-builder expression.
        formula = formula.replaceAll('\\Cond_' + term, '\\Cond_{' + term + '}')
          .replaceAll('\\Real_' + term, '\\Real_{' + term + '}');
      }
      rewritten = rewritten.slice(0, arg.start + 1) + formula +
        rewritten.slice(arg.end - 1);
    }
    return rewritten;
  }

  // Freshen local assumptions by editing only inference labels.
  function freshenLocalDischarges(source, template, localNumbers) {
    if (!localNumbers?.length) return template;
    const used = new Set();
    const command = /\\(?:RightLabel|RL|LeftLabel|LL)\b/g;
    const harvest = tex => {
      const re = new RegExp(command.source, 'g');
      let match;
      while ((match = re.exec(tex))) {
        const arg = braced(tex, re.lastIndex);
        if (!arg) throw new Error('Malformed assumption label');
        re.lastIndex = arg.end;
        for (const tag of labelNumbers(arg.content)) used.add(Number(tag));
      }
    };
    harvest(source);
    harvest(template);
    let result = template;
    for (const local of localNumbers) {
      const placeholder = `@@PE_LOCAL_${local}@@`;
      if (!result.includes(placeholder)) throw new Error(`Missing local discharge slot ${local}`);
      let candidate = 1;
      while (used.has(candidate)) candidate++;
      used.add(candidate);
      result = result.replaceAll(placeholder, String(candidate));
    }
    if (result.includes('@@PE_LOCAL_')) throw new Error('Unresolved local discharge slot');
    return result;
  }

  // Rename assumption classes in a complete theorem proof, along with ALL
  // of their discharge references, to avoid capture in its surrounding proof.
  function freshenTheoremLabels(source, theorem) {
    const command = /\\(?:RightLabel|RL|LeftLabel|LL)\b/g;
    const scan = (tex, fn) => {
      const re = new RegExp(command.source, 'g');
      let match;
      while ((match = re.exec(tex))) {
        const arg = braced(tex, re.lastIndex);
        if (!arg) throw new Error('Malformed theorem inference label');
        re.lastIndex = arg.end;
        fn(arg);
      }
    };
    const used = new Set();
    scan(source, arg => {
      for (const tag of labelNumbers(arg.content)) used.add(Number(tag));
    });
    const labels = new Set();
    scan(theorem, arg => {
      const label = normalizeRuleLabel(arg.content);
      if (/^[1-9]\d*$/.test(label)) labels.add(label);
    });
    const translation = new Map();
    let candidate = 1;
    for (const label of labels) {
      while (used.has(candidate)) candidate++;
      translation.set(label, String(candidate));
      used.add(candidate++);
    }
    const edits = [];
    scan(theorem, arg => {
      const updated = rewrittenLabelNumbers(arg.content, translation);
      if (updated !== arg.content) edits.push([arg.start + 1, arg.end - 1, updated]);
    });
    let result = theorem;
    for (const [start, end, replacement] of edits.reverse()) {
      result = result.slice(0, start) + replacement + result.slice(end);
    }
    return result;
  }

  // Expand the class-specification instance of Eqv-Rep using only
  // primitive logical rules.  No "contextual congruence" leaf is invented;
  // the existing theorem premise is grafted into each needed branch.
  function eqvRepClassFormationTemplate(source, hit) {
    const {eta, xi, before, after} = hit.eqvRep;
    const occupied = new Set(mathTokens(source).filter(token => BINDER_VAR.test(token)));
    let witness = ['h', 'k', 'm', 'H', 'K', 'Z']
      .find(variable => !occupied.has(variable));
    if (!witness) {
      let i = 0;
      do { witness = `z_{${i++}}`; } while (occupied.has(witness));
    }
    const specification = condition =>
      `\\forall_S ${xi} (${xi}\\in ${witness}\\leftrightarrow ${condition})`;
    const whole = condition =>
      `\\exists ${eta}\\,\\forall_S ${xi} (${xi}\\in ${eta}\\leftrightarrow ${condition})`;
    const oldSpec = specification(before);
    const newSpec = specification(after);
    const oldWhole = whole(before);
    const newWhole = whole(after);
    const equivFirst = freshenTheoremLabels(source, hit.premiseSources[0]);
    const equivSecond = freshenTheoremLabels(source + equivFirst, hit.premiseSources[0]);
    const originalExistence = hit.premiseSources[1];
    // One connected tree, with four locally fresh discharge numbers.
    let derivation = String.raw`
${originalExistence}
    \AxiomC{}
    \RightLabel{@@PE_LOCAL_e1@@}
    \UnaryInfC{\(${oldSpec}\)}
    \AxiomC{}
    \RightLabel{@@PE_LOCAL_e2@@}
    \UnaryInfC{\(\Set(${xi})\)}
    \RightLabel{\(\forall_S\)-E}
    \BinaryInfC{\(${xi}\in ${witness}\leftrightarrow ${before}\)}
    \AxiomC{}
    \RightLabel{@@PE_LOCAL_e3@@}
    \UnaryInfC{\(${xi}\in ${witness}\)}
    \RightLabel{\(\leftrightarrow\)-E}
    \BinaryInfC{\(${before}\)}
${equivFirst}
    \RightLabel{\(\leftrightarrow\)-E}
    \BinaryInfC{\(${after}\)}
    \RightLabel{\(\to\)-I, @@PE_LOCAL_e3@@}
    \UnaryInfC{\(${xi}\in ${witness}\to ${after}\)}
${equivSecond}
    \AxiomC{}
    \RightLabel{@@PE_LOCAL_e4@@}
    \UnaryInfC{\(${after}\)}
    \RightLabel{\(\leftrightarrow\)-E}
    \BinaryInfC{\(${before}\)}
    \AxiomC{}
    \RightLabel{@@PE_LOCAL_e1@@}
    \UnaryInfC{\(${oldSpec}\)}
    \AxiomC{}
    \RightLabel{@@PE_LOCAL_e2@@}
    \UnaryInfC{\(\Set(${xi})\)}
    \RightLabel{\(\forall_S\)-E}
    \BinaryInfC{\(${xi}\in ${witness}\leftrightarrow ${before}\)}
    \RightLabel{\(\leftrightarrow\)-E}
    \BinaryInfC{\(${xi}\in ${witness}\)}
    \RightLabel{\(\to\)-I, @@PE_LOCAL_e4@@}
    \UnaryInfC{\(${after}\to ${xi}\in ${witness}\)}
    \RightLabel{\(\leftrightarrow\)-I}
    \BinaryInfC{\(${xi}\in ${witness}\leftrightarrow ${after}\)}
    \RightLabel{\(\forall_S\)-I, @@PE_LOCAL_e2@@}
    \UnaryInfC{\(${newSpec}\)}
    \RightLabel{\(\exists\)-I}
    \UnaryInfC{\(${newWhole}\)}
    \RightLabel{\(\exists\)-E, @@PE_LOCAL_e1@@}
    \BinaryInfC{${hit.originalConclusion}}
`;
    derivation = freshenLocalDischarges(source, derivation,
      ['e1', 'e2', 'e3', 'e4']);
    if (derivation.includes('@@PE_LOCAL_'))
      throw new Error('Unresolved Eqv-Rep assumption marker');
    return derivation;
  }

  // Structural contract, not a logical proof checker. Reject any rewrite
  // that changes the surrounding source, leaves placeholders, disconnects
  // the subtree or changes the conclusion of the selected inference.
  function validateExpansion(source, hit, next) {
    if(typeof next!=='string') throw new Error('Expansion returned no proof source');
    const before=source.slice(0,hit.start), after=source.slice(hit.end);
    if(!next.startsWith(before)||!next.endsWith(after)||next.length<before.length+after.length)
      throw new Error('Expansion modified source outside the selected inference');
    const replacement=next.slice(before.length,next.length-after.length);
    if(/@@PE_(?:PREMISE|LOCAL|DISCHARGE)/.test(replacement))
      throw new Error('Expansion contains an unresolved proof placeholder');
    const parsed=scanProofInferences(replacement);
    if(parsed.malformed||parsed.roots.length!==1)
      throw new Error('Expansion did not produce one connected proof subtree');
    if(formulaKey(parsed.roots[0].formula)!==formulaKey(hit.originalConclusion))
      throw new Error('Expansion changed the conclusion of the selected inference');
    return next;
  }

  function expandApplication(source, hit) {
    if (!hit) return null;
    return validateExpansion(source, hit, transformApplication(source, hit));
  }

  function expandOnce(source, id, rules, propositions) {
    return expandApplication(source,
      allApplications(source,rules,propositions).find(item=>item.id===id));
  }

  // The matcher supplies premises in SCHEMATIC slot order. Preserve the
  // registered justification's primitive inference order even when the
  // derived application was displayed in reverse order.
  // A repeated premise is still the reader's proof. Its external
  // assumptions must retain their identities. Only assumption classes
  // discharged inside the copied subtree receive fresh numbers.
  function freshenCopiedDischarges(source, branch) {
    const labels=/\\(?:RightLabel|RL|LeftLabel|LL)\b/g;
    function scan(tex){
      const re=new RegExp(labels.source,'g'),result=[];
      let match;
      while((match=re.exec(tex))){
        const arg=braced(tex,re.lastIndex);
        if(!arg)throw Error('Malformed copied proof label');
        result.push(arg);re.lastIndex=arg.end;
      }
      return result;
    }
    const original=scan(branch);
    const introduced=new Set(original.map(arg=>normalizeRuleLabel(arg.content))
      .filter(tag=>/^[1-9]\d*$/.test(tag)));
    if(!introduced.size)return branch;
    const dependencies=forallStarDependencies(branch);
    if(!dependencies)throw Error('Cannot establish scope in copied proof');
    const open=new Set(dependencies.map(leaf=>leaf.tag).filter(Boolean));
    const referenced=new Set(original.filter(arg=>normalizeRuleLabel(arg.content).includes(','))
      .flatMap(arg=>labelNumbers(arg.content)));
    // A selected tag which is still open yet referenced by a discharge
    // is ambiguous under the supported scope conventions. Do not copy it.
    for(const tag of introduced)if(open.has(tag)&&referenced.has(tag))
      throw Error('Cannot safely copy ambiguous assumption class '+tag);
    const closed=[...introduced].filter(tag=>!open.has(tag));
    if(!closed.length)return branch;
    const used=new Set([...scan(source),...original].flatMap(arg=>labelNumbers(arg.content)));
    const renaming=new Map();
    let next=1;
    for(const tag of closed){
      while(used.has(String(next)))next++;
      const fresh=String(next++);
      used.add(fresh);renaming.set(tag,fresh);
    }
    let result=branch;
    for(const arg of original.reverse()){
      const label=rewrittenLabelNumbers(arg.content,renaming);
      if(label!==arg.content)
        result=result.slice(0,arg.start+1)+label+result.slice(arg.end-1);
    }
    return result;
  }

  function graftPremises(template, premises, repeat=false, surrounding='') {
    const seen=premises.map(()=>0);
    let occupied=surrounding+template+premises.join('\n');
    const result=template.replace(/@@PE_PREMISE_(\d+)@@/g,(_slot,digits)=>{
      const i=Number(digits);
      if(!Number.isSafeInteger(i)||i>=premises.length)
        throw Error('Invalid premise slot '+digits);
      if(!repeat&&seen[i])throw Error('Repeated premise slot '+digits);
      const branch=seen[i] ? freshenCopiedDischarges(occupied,premises[i]) : premises[i];
      seen[i]++;
      occupied+='\n'+branch;
      return branch;
    });
    if(seen.some(n=>n===0))throw Error('Missing premise slot in registered proof');
    if(/@@PE_PREMISE_/.test(result))throw Error('Unresolved premise slot in registered proof');
    return result;
  }

  // Instantiate the registered authored derivation, retaining its citations.
  // Replace placeholders in one pass so inserted formulas are not rewritten.
  function explicitBuilderLawProof(hit, substitutions) {
    const data=hit.explicitBuilderLaw;
    const template=hit.variant.template;
    const commands=/\\(?:AxiomC|UnaryInfC|BinaryInfC|TrinaryInfC|QuaternaryInfC|QuinaryInfC)\b/g;
    const found=[];let match;
    while((match=commands.exec(template))){
      const arg=braced(template,commands.lastIndex);
      if(!arg)throw Error('Malformed builder-law template');
      found.push(arg);commands.lastIndex=arg.end;
    }
    let result=template;
    const slots=/\\\{\\xi\\mid\\varphi\\\}|\\varphi\[([au])\/\\xi\]|(?<![A-Za-z\\])[au](?![A-Za-z])/g;
    for(let i=found.length-1;i>=0;i--){
      const arg=found[i];
      let formula;
      if(i===found.length-1)formula=hit.originalConclusion;
      else formula=arg.content.replace(slots,(whole,at)=>{
        if(whole==='\\{\\xi\\mid\\varphi\\}')return data.term;
        if(at){
          const witness=substitutions[at];
          if(!witness)throw Error('Unbound builder-law formula argument');
          const body=instantiateBuilderBody(data.body,data.binder,witness);
          if(body===null)throw Error('Unsafe builder-law substitution');
          // Preserve grouping of formula-valued substitution slots.
          return ' ('+body+') ';
        }
        return substitutions[whole]||whole;
      });
      result=result.slice(0,arg.start+1)+formula+result.slice(arg.end-1);
    }
    return result;
  }

  function transformApplication(source, hit) {
    if (hit.type === 'proposition') {
      const substitutions = freshSubstitutions(source, hit);
      let replacement = hit.boundedSubclass
        ? boundedSubclassProof(hit, substitutions)
        : hit.explicitBuilderLaw ? explicitBuilderLawProof(hit,substitutions)
        : instantiateTemplate(hit.variant.template, substitutions, hit.originalConclusion);
      replacement = freshenLocalDischarges(source, replacement, hit.variant.locals);
      if (hit.variant.kind === 'theorem') {
        replacement = freshenTheoremLabels(source, replacement);
      } else {
        replacement = graftPremises(replacement, hit.premiseSources, true, source);
      }
      if (/@@PE_(?:PREMISE|LOCAL)_/.test(replacement)) {
        throw new Error('Unresolved placeholder in proposition proof');
      }
      return source.slice(0, hit.start) + replacement + source.slice(hit.end);
    }
    if (hit.rule.kind === 'eqv-rep') {
      const replacement = eqvRepClassFormationTemplate(source, hit);
      return source.slice(0, hit.start) + replacement + source.slice(hit.end);
    }
    if (hit.rule.kind === 'forall-i-star') {
      let replacement = hit.premiseSources[0];
      for (const formula of hit.forallStar.steps) {
        replacement += `\n\\RightLabel{\\(\\forall\\)-I}\n\\UnaryInfC{${formula}}`;
      }
      return source.slice(0, hit.start) + replacement + source.slice(hit.end);
    }
    if (hit.rule.kind === 'unique' && hit.rule.variant === 'atmost-intro') {
      return expandAtMostIntroduction(source, hit);
    }
    if (hit.rule.kind === 'unique') {
      let replacement = uniqueTemplate(hit);
      replacement = graftPremises(replacement, hit.premiseSources, true, source);
      if (replacement.includes('@@PE_PREMISE_')) {
        throw new Error('Unresolved unique-existence premise placeholder');
      }
      return source.slice(0, hit.start) + replacement + source.slice(hit.end);
    }
    if (hit.rule.kind === 'builder') {
      let replacement = builderTemplate(hit);
      replacement = graftPremises(replacement, hit.premiseSources, true, source);
      if (hit.rule.mode === 'identity-i' || hit.rule.mode === 'identity-e') {
        replacement = freshenLocalDischarges(source, replacement,
          ['cb_set', 'cb_equiv', 'cb_left', 'cb_right', 'cb_identity'].filter(name =>
            replacement.includes(`@@PE_LOCAL_${name}@@`)));
      }
      if (/@@PE_(?:PREMISE|LOCAL)_/.test(replacement)) {
        throw new Error('Unresolved class-builder proof premise');
      }
      return source.slice(0, hit.start) + replacement + source.slice(hit.end);
    }
    if (hit.rule.kind === 'restricted') {
      let replacement = restrictedTemplate(hit);
      const premises=hit.premiseSources.slice();
      if (hit.rule.mode === 'exists-e') {
        premises[1] = replaceRestrictedAssumptions(premises[1],hit.restricted);
      }
      replacement = graftPremises(replacement, premises, true, source);
      if (hit.rule.mode === 'exists-e') {
        replacement = freshenLocalDischarges(source, replacement, ['k']);
      }
      if (/@@PE_(?:PREMISE|LOCAL)_/.test(replacement)) {
        throw new Error('Unresolved restricted-quantifier proof placeholder');
      }
      return source.slice(0, hit.start) + replacement + source.slice(hit.end);
    }
    const substitutions = freshSubstitutions(source, hit);
    const chosenTemplate = hit.rule.kind === 'and-con' && hit.andConSide === 'right'
      ? hit.rule.templateRight : hit.rule.template;
    if (!chosenTemplate) throw new Error('Missing conjunction-congruence template');
    let replacement = instantiateTemplate(
      chosenTemplate, substitutions, hit.originalConclusion
    );
    if (hit.rule.kind === 'subproof') {
      if (!hit.dischargeTag || !replacement.includes('@@PE_DISCHARGE@@')) {
        throw new Error('Missing discharge marker in the registered subproof');
      }
      replacement = replacement.replaceAll('@@PE_DISCHARGE@@',
        hit.dischargeTag);
    }
    if(hit.rule.kind==='scoped'){
      for(let i=0;i<hit.rule.discharges.length;i++){
        const slot='@@PE_DISCHARGE_'+hit.rule.discharges[i]+'@@';
        if(!hit.scopedTags?.[i]||!replacement.includes(slot))throw new Error('Missing scoped discharge marker');
        replacement=replacement.replaceAll(slot,hit.scopedTags[i]);
      }
    }
    replacement = freshenLocalDischarges(source, replacement, hit.rule.locals);
    replacement = graftPremises(replacement, hit.premiseSources);
    return source.slice(0, hit.start) + replacement + source.slice(hit.end);
  }

  // A direction of a proposition may consist solely of forwarding the
  // existing premise to an earlier proposition. That is a real dependency,
  // but it introduces no new proof steps. Transparently expand the earlier
  // proposition in the same click, preserving both provenance links.
  function isPropositionForwarder(hit) {
    return hit?.type === 'proposition' &&
      /^@@PE_PREMISE_0@@\s*\\(?:RightLabel|RL)\s*\{\s*P\s*\\href\{[^{}]+\}\{[^{}]+\}\s*\}\s*\\UnaryInfC\s*\{[^{}]*\}\s*$/.test(
        hit.variant.template.trim()
      );
  }

  function expandWithForwarding(source, id, rules, propositions) {
    const application = allApplications(source, rules, propositions)
      .find(hit => hit.id === id);
    return expandMatchedWithForwarding(source,application,rules,propositions);
  }

  // A bulk caller already has an application found in this exact source.
  function expandMatchedWithForwarding(source,application,rules,propositions){
    if (!application) return null;
    let next = expandApplication(source, application);
    if (!next) return null;
    const origins = application.type === 'proposition'
      ? [application.proposition] : application.aliasProposition
        ? [application.aliasProposition] : [];

    if (isPropositionForwarder(application)) {
      const forwarded = allApplications(next, rules, propositions).find(hit =>
        hit.type === 'proposition' &&
        hit.start === application.start &&
        hit.proposition.id !== application.proposition.id
      );
      if (forwarded) {
        const further = expandApplication(next, forwarded);
        if (further) {
          next = further;
          origins.push(forwarded.proposition);
        }
      }
    }
    return {source: next, origins};
  }

