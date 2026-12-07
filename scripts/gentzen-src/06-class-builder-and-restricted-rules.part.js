  const BUILDER_IGNORED = new Set(['\\,', '\\;', '\\:', '\\!', '\\quad', '\\qquad']);
  const BUILDER_SIZES = /^\\(?:left|right|middle|big|Big|bigg|Bigg)(?:[lrm])?$/;
  function builderTokens(formula) {
    return mathTokens(formula).filter(t => !BUILDER_IGNORED.has(t) && !BUILDER_SIZES.test(t))
      .map(t => t === '\\lbrace' ? '\\{' : t === '\\rbrace' ? '\\}' : t);
  }
  function builderJoin(tokens) {
    let text = '', preceding = '';
    for (const token of tokens) {
      // A TeX control word must not absorb the next bare symbol.
      if ((/^\\[A-Za-z@]+(?:_S)?$/.test(preceding) && /^[A-Za-z]/.test(token)) ||
          (BINDER_VAR.test(preceding) && BINDER_VAR.test(token))) text += ' ';
      text += token;
      preceding = token;
    }
    return text;
  }
  function builderEncloses(tokens, opener, closer) {
    if (tokens[0] !== opener || tokens[tokens.length - 1] !== closer) return false;
    let depth = 0;
    for (let i = 0; i < tokens.length; ++i) {
      if (tokens[i] === opener) depth++;
      else if (tokens[i] === closer && --depth === 0 && i !== tokens.length - 1) return false;
    }
    return depth === 0;
  }
  function builderStripGrouping(tokens) {
    while (builderEncloses(tokens, '(', ')') || builderEncloses(tokens, '{', '}')) {
      tokens = tokens.slice(1, -1);
    }
    return tokens;
  }
  // Russell subclass notation is an authored defined term, not an
  // atomic variable. Recognize its single class parameter explicitly.
  function namedClassTermAt(tokens, i = 0) {
    if (tokens[i] !== 'R' || tokens[i+1] !== '_') return null;
    const grouped = tokens[i+2] === '{';
    const parameter = tokens[i+(grouped?3:2)];
    if (!parameter || !BINDER_VAR.test(parameter) ||
        (grouped && tokens[i+4] !== '}')) return null;
    return {parameter, term:'R_{'+parameter+'}', length:grouped?5:3};
  }
  function builderFormulaKey(formula) {
    const tokens = builderStripGrouping(builderTokens(formula));
    const normalized = [];
    for(let i=0;i<tokens.length;) {
      const named=namedClassTermAt(tokens,i);
      if(named){normalized.push(named.term);i+=named.length;}
      else normalized.push(tokens[i++]);
    }
    return normalized.join('');
  }
  function parseGeneralBuilder(tokens) {
    if (!builderEncloses(tokens, '\\{', '\\}')) return null;
    let depth = 0, mid = -1;
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      if (token === '\\{') depth++;
      else if (token === '\\}') depth--;
      else if (depth === 1 && (token === '\\mid' || token === '|')) {
        if (mid !== -1) return null;
        mid = i;
      }
    }
    if (mid !== 2 || !BINDER_VAR.test(tokens[1]) || mid === tokens.length - 2) return null;
    return {binder: tokens[1], body: tokens.slice(mid + 1, -1), term: builderJoin(tokens)};
  }
  // Bounded builder syntax is a definitional abbreviation for a general
  // builder. Keep the binder explicit, since a formula may be substituted
  // for the defining condition (not just one variable).
  function parseBoundedBuilder(tokens) {
    if (!builderEncloses(tokens, '\\{', '\\}')) return null;
    if (!BINDER_VAR.test(tokens[1] || '') || tokens[2] !== '\\in') return null;
    let depth = 1, mid = -1;
    for (let i = 3; i < tokens.length - 1; i++) {
      if (tokens[i] === '\\{') depth++;
      if (tokens[i] === '\\}') depth--;
      if (depth === 1 && (tokens[i] === '\\mid' || tokens[i] === '|')) {
        if (mid !== -1) return null;
        mid = i;
      }
    }
    if (mid <= 3 || mid >= tokens.length - 2) return null;
    const container = builderJoin(builderStripGrouping(tokens.slice(3, mid)));
    if (!container) return null;
    return {binder: tokens[1], container, body: tokens.slice(mid + 1, -1),
      term: builderJoin(tokens)};
  }
  // Every free class-term position may contain a general or bounded builder.
  // In contrast, the bound variables and eigenvariables remain atomic.
  function builderClassArgument(tokens) {
    const data = builderStripGrouping(tokens);
    if (data.length === 1 && BINDER_VAR.test(data[0])) return data[0];
    const named = namedClassTermAt(data);
    if(named && named.length===data.length) return named.term;
    const term = parseGeneralBuilder(data) || parseBoundedBuilder(data);
    return term ? term.term : null;
  }
  function parseBoundedMembership(formula) {
    const pair = builderSplitBinary(builderTokens(formula), '\\in');
    if (!pair) return null;
    const witness = builderClassArgument(pair[0]);
    const builder = parseBoundedBuilder(pair[1]);
    return witness && builder ? {witness, ...builder} : null;
  }
  // Recognize a top-level operator while respecting braces and parentheses.
  function builderSplitBinary(tokens, op) {
    const data = builderStripGrouping(tokens);
    const opens = {'(': ')', '[': ']', '{': '}', '\\{' : '\\}' };
    const stack = [];
    let position = -1;
    for (let i = 0; i < data.length; i++) {
      const token = data[i];
      if (opens[token]) stack.push(opens[token]);
      else if ([')', ']', '}', '\\}'].includes(token)) {
        if (stack.pop() !== token) return null;
      } else if (token === op && !stack.length) {
        if (position !== -1) return null;
        position = i;
      }
    }
    if (stack.length || position < 1 || position >= data.length - 1) return null;
    return [builderStripGrouping(data.slice(0,position)),
            builderStripGrouping(data.slice(position+1))];
  }
  // Conjunction/negation congruence and biconditional symmetry operate on
  // whole formulas. Their earlier connective splitter recognized parentheses
  // and ordinary braces but not the escaped TeX braces of class-builder
  // terms. A connective *inside* {x | phi} is not a top-level connective.
  // Preserve the established parser when no builder is present.
  const splitConFormulaWithoutBuilders = splitConFormula;
  splitConFormula = function splitConFormulaWithBuilders(formula, connective) {
    const tokens = builderTokens(formula);
    if (!tokens.includes('\\{')) {
      return splitConFormulaWithoutBuilders(formula, connective);
    }
    const parts = builderSplitBinary(tokens, '\\' + connective);
    return parts ? parts.map(builderJoin) : null;
  };

  function matchBoundedBuilderApplication(rule, branches, conclusion) {
    const mode = rule.mode;
    if (!['bounded-i', 'bounded-e1', 'bounded-e2'].includes(mode)) return null;
    if (branches.length !== (mode === 'bounded-i' ? 2 : 1)) return null;
    const parsed = parseBoundedMembership(mode === 'bounded-i'
      ? conclusion : branches[0].formula);
    if (!parsed) return null;
    const instance = instantiateBuilderBody(parsed.body, parsed.binder, parsed.witness);
    if (instance === null) return null;
    if (mode === 'bounded-i') {
      for (const order of [[0, 1], [1, 0]]) {
        if (builderFormulaKey(branches[order[0]].formula) ===
              builderFormulaKey(`${parsed.witness}\\in ${parsed.container}`) &&
            builderFormulaKey(branches[order[1]].formula) ===
              builderFormulaKey(instance)) {
          return {bindings:{}, order,
            builder:{...parsed,instance}};
        }
      }
      return null;
    }
    const target = mode === 'bounded-e1'
      ? `${parsed.witness}\\in ${parsed.container}` : instance;
    return builderFormulaKey(conclusion) === builderFormulaKey(target)
      ? {bindings:{},order:[0],builder:{...parsed,instance}} : null;
  }
  function matchBoundedSubclassProposition(proposition, variant, premise, conclusion) {
    if (proposition.id !== 'prop:bounded-class-builder-subclass' ||
        variant.kind !== 'theorem' || builderFormulaKey(premise)) return null;
    const implication = builderSplitBinary(builderTokens(conclusion),'\\to');
    if (!implication) return null;
    const identity = builderSplitBinary(implication[0], '=');
    const subset = builderSplitBinary(implication[1], '\\subseteq');
    if (!identity || !subset) return null;
    const subject = builderClassArgument(identity[0]);
    const otherSubject = builderClassArgument(subset[0]);
    if (!subject || !otherSubject ||
        builderFormulaKey(subject) !== builderFormulaKey(otherSubject)) return null;
    const builder = parseBoundedBuilder(identity[1]);
    if (!builder || builderFormulaKey(builder.container) !== builderFormulaKey(builderJoin(subset[1]))) return null;
    return {bindings:{},order:[0],
      boundedSubclass:{subject,...builder}};
  }
  function boundedSubclassProof(hit, fresh) {
    const {subject,container,term} = hit.boundedSubclass;
    const a = fresh.a || 'a';
    const equality = `${subject}=${term}`;
    const application = `${a}\\in ${term}`;
    return `\\AxiomC{}\n\\RightLabel{\\(1\\)}\n\\UnaryInfC{\\(${equality}\\)}\n` +
      `\\AxiomC{}\n\\RightLabel{\\(2\\)}\n\\UnaryInfC{\\(${a}\\in ${subject}\\)}\n` +
      `\\RightLabel{\\(=\\)-E}\n\\BinaryInfC{\\(${application}\\)}\n` +
      `\\RightLabel{BCB$\\in$-E$_1$}\n\\UnaryInfC{\\(${a}\\in ${container}\\)}\n` +
      `\\RightLabel{\\(\\subseteq\\)-I, \\(2\\)}\n\\UnaryInfC{\\(${subject}\\subseteq ${container}\\)}\n` +
      `\\RightLabel{\\(\\to\\)-I, \\(1\\)}\n\\UnaryInfC{${hit.originalConclusion}}`;
  }
  function parseBuilderMembership(formula) {
    const pair = builderSplitBinary(builderTokens(formula), '\\in');
    if (!pair) return null;
    const witness = builderClassArgument(pair[0]);
    const builder = parseGeneralBuilder(pair[1]);
    return witness && builder ? {witness, ...builder} : null;
  }
  // Ordinary schemata and proposition instances use the SAME matcher.
  // The original one-token unifier is retained as the first, preferred path.
  // A second, narrowly structured path lets free class metavariables denote
  // whole general or bounded class-builder terms, including nested builders.
  // This repairs Set-I, subclass rules and ordinary proposition instances at
  // their common source rather than adding one exception per inference rule.
  const matchRuleWithoutClassTerms = matchRule;

  function classTermAtoms(formula) {
    const tokens = builderTokens(formula);
    const atoms = [];
    for (let i = 0; i < tokens.length;) {
      const named = namedClassTermAt(tokens,i);
      if(named){
        atoms.push({text:named.term,builder:true});
        i+=named.length;
        continue;
      }
      if (tokens[i] !== '\\{') {
        atoms.push({text: tokens[i], builder: false});
        i++;
        continue;
      }
      let depth = 0, end = -1;
      for (let j = i; j < tokens.length; j++) {
        if (tokens[j] === '\\{') depth++;
        else if (tokens[j] === '\\}' && --depth === 0) {
          end = j;
          break;
        }
      }
      if (end < 0) return null;
      const entire = tokens.slice(i, end + 1);
      if (!parseGeneralBuilder(entire) && !parseBoundedBuilder(entire)) {
        // Do not mistake a brace-delimited arbitrary formula for a class term.
        return null;
      }
      atoms.push({text: builderJoin(entire), builder: true});
      i = end + 1;
    }
    return atoms;
  }

  function classTermBindingKey(value) {
    return builderFormulaKey(value);
  }

  function unifyWithClassTerms(schematic, actual, metavariables, bindings) {
    const left = classTermAtoms(schematic);
    const right = classTermAtoms(actual);
    if (!left || !right || left.length !== right.length) return false;
    for (let i = 0; i < left.length; i++) {
      const expected = left[i], value = right[i];
      if (!expected.builder && metavariables.includes(expected.text)) {
        // Quantifier and uniqueness binders must still be variables. Only
        // FREE term occurrences can be instantiated with builder expressions.
        const previous = i ? left[i - 1].text : '';
        const binderPosition = ['\\forall', '\\exists', '\\forall_S',
          '\\exists_S', '\\Unique'].includes(previous) ||
          (previous === '!' && i > 1 && left[i - 2].text === '\\exists');
        if (binderPosition && (value.builder || !SIMPLE_VAR.test(value.text))) {
          return false;
        }
        if (!value.builder && !SIMPLE_VAR.test(value.text)) return false;
        const assigned = bindings[expected.text];
        if (assigned !== undefined &&
            classTermBindingKey(assigned) !== classTermBindingKey(value.text)) return false;
        bindings[expected.text] = value.text;
      } else if (expected.builder || value.builder) {
        if (!expected.builder || !value.builder ||
            classTermBindingKey(expected.text) !== classTermBindingKey(value.text)) return false;
      } else if (expected.text !== value.text) {
        return false;
      }
    }
    return true;
  }

  matchRule = function matchRuleAllowingClassTerms(rule, premises, conclusion) {
    const ordinary = matchRuleWithoutClassTerms(rule, premises, conclusion);
    if (ordinary || !rule || !Array.isArray(rule.premises) ||
        premises.length !== rule.premises.length || !Array.isArray(rule.vars) ||
        !rule.vars.length) return ordinary;
    // These rules have formula-valued metavariables and dedicated structural
    // matchers; their correct substitutions are not class terms in isolation.
    if (['rule:nc', 'rule:iff-sym', 'rule:and-con'].includes(rule.id)) return null;
    const orders = [premises.map((_, i) => i)];
    if (premises.length === 2) orders.push([1, 0]);
    for (const order of orders) {
      const bindings = Object.create(null);
      const matchedPremises = rule.premises.every((schema, i) =>
        unifyWithClassTerms(schema, premises[order[i]], rule.vars, bindings));
      if (matchedPremises &&
          unifyWithClassTerms(rule.conclusion, conclusion, rule.vars, bindings)) {
        return {bindings, order};
      }
    }
    return null;
  };

  function instantiateBuilderBody(body, binder, witness) {
    // Quantifiers are binders too. Reject potential shadowing/capture until
    // the full binder-aware formula parser is implemented. These checks must
    // not confuse the binder of an *inner class builder* with a quantifier.
    const witnessSymbols = new Set(builderTokens(witness));
    for (let i = 0; i < body.length; ++i) {
      if (['\\forall', '\\exists', '\\forall_S', '\\exists_S', '\\Unique'].includes(body[i])) {
        let j = i + 1;
        if (body[i] === '\\exists' && body[j] === '!') j++;
        if (body[j] === binder || witnessSymbols.has(body[j])) return null;
      }
    }
    function rewrite(tokens) {
      const out = [];
      for (let i = 0; i < tokens.length; ++i) {
        if (tokens[i] !== '\\{') {
          // In the authored bounded-builder rule templates, a bare \\varphi
          // denotes the defining formula in the builder's binder. An actual
          // application uses the syntactically explicit \\varphi[witness/binder].
          // Never rewrite this marker inside a shadowing nested builder.
          if (tokens[i] === '\\varphi') {
            out.push('\\varphi', '[', ...builderTokens(witness), '/', ...builderTokens(binder), ']');
          } else {
            out.push(tokens[i] === binder ? witness : tokens[i]);
          }
          continue;
        }
        // Locate the matching end of this nested builder.
        let depth = 0, end = -1;
        for (let j = i; j < tokens.length; ++j) {
          if (tokens[j] === '\\{') depth++;
          if (tokens[j] === '\\}' && --depth === 0) {end = j; break;}
        }
        if (end < 0) return null;
        const nested = parseGeneralBuilder(tokens.slice(i, end + 1));
        if (!nested) return null;
        if (nested.binder === binder) {
          out.push(...tokens.slice(i, end + 1)); // binder shadows outer binder
        } else {
          if (witnessSymbols.has(nested.binder) && nested.body.includes(binder)) return null;
          const inner = rewrite(nested.body);
          if (!inner) return null;
          out.push('\\{', nested.binder, '\\mid', ...inner, '\\}');
        }
        i = end;
      }
      return out;
    }
    const rewritten = rewrite(body);
    return rewritten && builderJoin(rewritten);
  }
  // The identity rules admit three presentations of a class specification:
  // Real_T(A), forall_S u(u in A <-> Cond_T(u)), and (for an explicit
  // builder) forall_S u(u in A <-> its defining formula at u).
  // These are NOT interchangeable strings: the expansion supplies the
  // necessary definition and logical inferences for each presentation.
  // The bounded notation is an abbreviation for an ordinary class builder.
  // Its realized condition is (x in B and phi), with the original bounded
  // term retained as the name in the displayed Identity/Specification law.
  function definingBuilder(term) {
    const tokens = builderTokens(term);
    const ordinary = parseGeneralBuilder(tokens);
    if (ordinary) return ordinary;
    const bounded = parseBoundedBuilder(tokens);
    if (!bounded) return null;
    const matrix = `(${bounded.binder}\\in ${bounded.container}\\land (${builderJoin(bounded.body)}))`;
    return {...bounded, body: builderTokens(matrix)};
  }
  function identityTerm(tokens) {
    if (tokens.length === 1 && tokens[0] === 'T') return 'T';
    const builder = parseGeneralBuilder(tokens) || parseBoundedBuilder(tokens);
    return builder ? builder.term : null;
  }
  function parseBuilderIdentity(formula) {
    const pair = builderSplitBinary(builderTokens(formula), '=');
    if (!pair) return null;
    const witness = builderClassArgument(pair[0]);
    const term = identityTerm(pair[1]);
    return witness && term ? {witness, term} : null;
  }
  function parseBuilderIndexedPredicate(formula, operator) {
    const tokens = builderStripGrouping(builderTokens(formula));
    if (tokens.length < 6 || tokens[0] !== operator || tokens[1] !== '_') return null;
    let i = 2, subscript;
    if (tokens[i] === '{') {
      let depth = 1, start = ++i;
      for (; i < tokens.length && depth; i++) {
        if (tokens[i] === '{') depth++;
        else if (tokens[i] === '}') depth--;
      }
      if (depth !== 0) return null;
      subscript = tokens.slice(start, i - 1);
    } else {
      subscript = [tokens[i++]];
    }
    const term = identityTerm(subscript);
    if (!term || tokens[i] !== '(' ||
        !builderEncloses(tokens.slice(i), '(', ')')) return null;
    const witness = builderClassArgument(tokens.slice(i + 1, -1));
    return witness ? {witness, term} : null;
  }
  function parseBuilderRealization(formula) {
    return parseBuilderIndexedPredicate(formula, '\\Real');
  }
  function sameBuilderIdentityData(left, right) {
    return !!left && !!right && builderFormulaKey(left.witness) === builderFormulaKey(right.witness) &&
      builderFormulaKey(left.term) === builderFormulaKey(right.term);
  }
  function builderSplitBiconditional(tokens) {
    const data = builderStripGrouping(tokens);
    const opens = {'(': ')', '[': ']', '{': '}', '\\{' : '\\}' };
    const stack = [];
    let split = -1;
    for (let i = 0; i < data.length; i++) {
      const token = data[i];
      if (opens[token]) stack.push(opens[token]);
      else if ([')', ']', '}', '\\}' ].includes(token)) {
        if (stack.pop() !== token) return null;
      } else if (token === '\\leftrightarrow' && !stack.length) {
        if (split !== -1) return null;
        split = i;
      }
    }
    if (stack.length || split < 1 || split >= data.length - 1) return null;
    return [builderStripGrouping(data.slice(0, split)),
            builderStripGrouping(data.slice(split + 1))];
  }
  function parseBuilderSpecification(formula, identity) {
    const tokens = builderStripGrouping(builderTokens(formula));
    // Be tolerant of either tokenizer spelling for the restricted quantifier.
    const prefix = tokens[0] === '\\forall_S' ? 1 :
      tokens[0] === '\\forall' && tokens[1] === '_' && tokens[2] === 'S' ? 3 : 0;
    if (!prefix || !BINDER_VAR.test(tokens[prefix] || '')) return null;
    const binder = tokens[prefix];
    if (builderTokens(identity.witness).includes(binder)) return null;
    // The specification variable is allowed to be the builder's own bound
    // variable. In A={x|phi(x)}, the x inside that general builder is bound,
    // not a free parameter that the specification quantifier can capture.
    // For other variables (and bounded builders, whose domain may contain
    // parameters) retain the conservative rejection of possible capture.
    const general = parseGeneralBuilder(builderTokens(identity.term));
    if (builderTokens(identity.term).includes(binder) && general?.binder!==binder) return null;
    const pair = builderSplitBiconditional(tokens.slice(prefix + 1));
    const membership = pair && builderSplitBinary(pair[0], '\\in');
    if (!membership || membership[0].length !== 1 ||
        membership[0][0] !== binder ||
        builderFormulaKey(builderJoin(membership[1])) !==
          builderFormulaKey(identity.witness)) return null;
    const rhs = builderJoin(pair[1]);
    const cond = parseBuilderIndexedPredicate(rhs, '\\Cond');
    if (cond && cond.witness === binder &&
        builderFormulaKey(cond.term) === builderFormulaKey(identity.term)) {
      return {kind: 'cond', binder};
    }
    const builder = definingBuilder(identity.term);
    if (!builder) return null;  // A schematic T has no visible defining formula.
    const instance = instantiateBuilderBody(builder.body, builder.binder, binder);
    if (instance === null || builderFormulaKey(rhs) !== builderFormulaKey(instance)) return null;
    return {kind: 'articulated', binder};
  }
  function parseBuilderIdentityCondition(formula, identity) {
    const real = parseBuilderRealization(formula);
    if (sameBuilderIdentityData(identity, real)) return {kind: 'real'};
    return parseBuilderSpecification(formula, identity);
  }
  function matchBuilderApplication(rule, branches, conclusion) {
    if (rule.mode === 'identity-i' || rule.mode === 'identity-e') {
      if (branches.length !== 1) return null;
      const identity = parseBuilderIdentity(rule.mode === 'identity-i'
        ? conclusion : branches[0].formula);
      if (!identity) return null;
      const specification = parseBuilderIdentityCondition(rule.mode === 'identity-i'
        ? branches[0].formula : conclusion, identity);
      return specification
        ? {bindings: {}, order: [0], builder: {...identity, specification}} : null;
    }
    const isIntro = rule.mode === 'membership-i';
    if (!['membership-i', 'membership-e'].includes(rule.mode) ||
        branches.length !== (isIntro ? 2 : 1)) return null;
    const parsed = parseBuilderMembership(isIntro ? conclusion : branches[0].formula);
    if (!parsed) return null;
    const instance = instantiateBuilderBody(parsed.body, parsed.binder, parsed.witness);
    if (instance === null) return null;
    if (isIntro) {
      const orders = [[0,1], [1,0]];
      for (const order of orders) {
        if (builderFormulaKey(branches[order[0]].formula) === builderFormulaKey(`\\Set(${parsed.witness})`) &&
            builderFormulaKey(branches[order[1]].formula) === builderFormulaKey(instance)) {
          return {bindings: {}, order, builder: {...parsed, instance}};
        }
      }
      return null;
    }
    return builderFormulaKey(conclusion) === builderFormulaKey(instance)
      ? {bindings: {}, order: [0], builder: {...parsed, instance}} : null;
  }

  // Schematic class-term laws are indexed like ordinary propositions, but
  // their T argument denotes a whole admitted class term, not one letter.
  // Recognize only the two declared law shapes. This is not general formula
  // matching; every occurrence of the term must agree syntactically.
  // Match current explicit builder-law schemata. The defining body is a
  // formula, not a one-letter term binding. Check every occurrence.
  function matchExplicitBuilderLaw(proposition, variant, premise, conclusion) {
    if(variant.kind!=='theorem'||builderFormulaKey(premise))return null;
    const membership=proposition.id==='prop:class-builder-membership-law';
    const restricted=proposition.id==='prop:class-builder-restricted-membership-specification';
    if(!membership&&!restricted)return null;
    if(!variant.conclusion.includes('\\varphi')||!variant.template.includes('\\{\\xi\\mid\\varphi\\}'))return null;
    let tokens=builderStripGrouping(builderTokens(conclusion)), binder=null;
    if(restricted){
      const offset=tokens[0]==='\\forall_S'?1:
        tokens[0]==='\\forall'&&tokens[1]==='_'&&tokens[2]==='S'?3:0;
      if(!offset||!BINDER_VAR.test(tokens[offset]||''))return null;
      binder=tokens[offset];tokens=tokens.slice(offset+1);
    }
    const pair=builderSplitBiconditional(tokens);
    if(!pair)return null;
    const data=parseBuilderMembership(builderJoin(pair[0]));
    if(!data)return null;
    if(restricted&&(data.witness!==binder||
       (builderTokens(data.term).includes(binder)&&data.binder!==binder)))return null;
    const instance=instantiateBuilderBody(data.body,data.binder,data.witness);
    if(instance===null)return null;
    if(membership){
      const rhs=builderSplitBinary(pair[1],'\\land');
      if(!rhs||builderFormulaKey(builderJoin(rhs[0]))!==builderFormulaKey('\\Set('+data.witness+')')||
         builderFormulaKey(builderJoin(rhs[1]))!==builderFormulaKey(instance))return null;
    }else if(builderFormulaKey(builderJoin(pair[1]))!==builderFormulaKey(instance))return null;
    return {bindings:membership?{a:data.witness}:{u:binder},order:[0],explicitBuilderLaw:data};
  }

  function matchClassTermLawInstance(proposition, variant, premise, conclusion) {
    const kind = proposition.id === 'prop:class-builder-membership-law'
      ? {op: '\\in', condition: 'Cond', variable: 'a'}
      : proposition.id === 'prop:class-builder-identity-law'
        ? {op: '=', condition: 'Real', variable: 'A'} : null;
    if (!kind) return null;
    function atomic(termFormula) {
      const pair = builderSplitBinary(builderTokens(termFormula), kind.op);
      if (!pair) return null;
      const witness = builderClassArgument(pair[0]);
      const termTokens = pair[1];
      if (!((termTokens.length === 1 && BINDER_VAR.test(termTokens[0])) ||
            parseGeneralBuilder(termTokens) || parseBoundedBuilder(termTokens))) return null;
      return witness ? {witness, term: builderJoin(termTokens)} : null;
    }
    function condition(data) {
      return `\\${kind.condition}_{${data.term}}(${data.witness})`;
    }
    function sameCondition(actual, data) {
      const compact = builderFormulaKey(actual);
      return compact === builderFormulaKey(condition(data)) ||
        compact === builderFormulaKey(`\\${kind.condition}_${data.term}(${data.witness})`);
    }
    let instance;
    if (variant.kind === 'theorem' && !builderFormulaKey(premise)) {
      const tokens = builderStripGrouping(builderTokens(conclusion));
      let depth = 0, split = -1;
      for (let i = 0; i < tokens.length; i++) {
        const token = tokens[i];
        if (['(', '[', '{', '\\{'].includes(token)) depth++;
        else if ([')', ']', '}', '\\}'].includes(token)) depth--;
        if (depth === 0 && token === '\\leftrightarrow') {
          if (split !== -1) return null;
          split = i;
        }
        if (depth < 0) return null;
      }
      if (split < 0 || depth !== 0) return null;
      const lhs = atomic(builderJoin(builderStripGrouping(tokens.slice(0,split))));
      if (!lhs || !sameCondition(builderJoin(builderStripGrouping(tokens.slice(split+1))),lhs)) return null;
      instance = lhs;
    } else if (variant.kind === 'direction') {
      const membershipOnLeft = !variant.premises[0].includes(`\\${kind.condition}`);
      instance = atomic(membershipOnLeft ? premise : conclusion);
      if (!instance || !sameCondition(membershipOnLeft ? conclusion : premise,instance)) return null;
    } else return null;
    return {bindings: {[kind.variable]: instance.witness, T: instance.term}, order: [0]};
  }

  function restrictedLabel(rule, actual) {
    const s = normalizeRuleLabel(actual);
    const quantifier = rule.mode.startsWith('forall') ? '\\forall_S' : '\\exists_S';
    const op = rule.mode.endsWith('-i') ? 'I' : 'E';
    const head = `${quantifier}-${op}`;
    if (rule.mode === 'forall-e' || rule.mode === 'exists-i') {
      return s === head ? {tag: null} : null;
    }
    if (!s.startsWith(head + ',')) return null;
    const tail = s.slice(head.length + 1);
    if (rule.mode === 'forall-i') {
      return /^[1-9]\d*$/.test(tail) ? {tag: tail} : null;
    }
    const match = tail.match(/^([1-9]\d*),([1-9]\d*)$/);
    return match && match[1] !== match[2]
      ? {tag: null, n: match[1], m: match[2]} : null;
  }

  function tagIsDischargedWithin(source, tag) {
    const labels = /\\(?:RightLabel|RL)\b/g;
    let match;
    while ((match = labels.exec(source))) {
      const arg = braced(source, labels.lastIndex);
      if (!arg) return true;
      labels.lastIndex = arg.end;
      if (normalizeRuleLabel(arg.content).includes(',') && labelNumbers(arg.content).includes(tag)) {
        return true;
      }
    }
    return false;
  }

  // Treat the author's explicit substitution notation phi[zeta/xi] as an
  // instance of schematic phi under the restricted quantifier. This is a
  // *matching* convention only: the rendered conclusion stays as authored.
  // Ordinary literal instances remain the first, preferred case.
  function restrictedUniversalInstance(matrix, binder, witness, conclusion) {
    const literal = instantiatedMatrix(matrix, binder, witness);
    if (literal === null) return null;
    if (formulaKey(literal) === formulaKey(conclusion)) return literal;

    // \bigl(...\bigr) and similar TeX sizes do not affect logical formulas.
    const withoutSizes = text => text.replace(
      /\\(?:biggl|biggr|Biggl|Biggr|bigl|bigr|Bigl|Bigr|big|Big|bigg|Bigg|left|right|middle)\b/g,
      ''
    );
    let found = false;
    let mismatched = false;
    const annotated = bareMath(conclusion).replace(
      /\\(varphi|phi|psi|chi|theta)\s*\[\s*(\\[A-Za-z]+|[A-Za-z](?:_\{?[0-9]+\}?)?)\s*\/\s*(\\[A-Za-z]+|[A-Za-z](?:_\{?[0-9]+\}?)?)\s*\]/g,
      (whole, variable, to, from) => {
        if (to !== witness || from !== binder) {
          mismatched = true;
          return whole;
        }
        found = true;
        return `\\${variable}`;
      }
    );
    if (!found || mismatched ||
        formulaKey(withoutSizes(literal)) !== formulaKey(withoutSizes(annotated))) {
      return null;
    }
    return bareMath(conclusion);
  }

  // The eigenvariable condition concerns FREE occurrences in still-open
  // assumptions, not every textual mention of the variable. In particular,
  // \forall_S x (...x...) does not contain a free x. This lightweight scope
  // scan is only for matching authored restricted introductions; it is not a
  // general formula validator. Unrecognized syntax conservatively fails.
  function restrictedHasFreeVariable(formula, variable) {
    const tokens = forallStarTokens(formula);
    const opening = {'(': ')', '[': ']', '{': '}', '\\{': '\\}'};
    const closings = new Set(Object.values(opening));
    const stack = [];
    const enclosing = [];
    const matching = new Map();
    for (let i = 0; i < tokens.length; ++i) {
      enclosing[i] = stack.length ? stack[stack.length - 1].at : null;
      if (opening[tokens[i]]) stack.push({at: i, close: opening[tokens[i]]});
      else if (closings.has(tokens[i])) {
        const last = stack.pop();
        if (!last || last.close !== tokens[i]) return null;
        matching.set(last.at, i);
      }
    }
    if (stack.length) return null;

    const binderIndices = new Set();
    const boundRanges = [];
    for (let i = 0; i < tokens.length; ++i) {
      if (!['\\forall', '\\exists', '\\forall_S', '\\exists_S', '\\Unique'].includes(tokens[i])) continue;
      let j = i + 1;
      if (tokens[i] === '\\exists' && tokens[j] === '!') j++;
      if (!BINDER_VAR.test(tokens[j] || '')) return null;
      binderIndices.add(j);
      if (tokens[j] !== variable) continue;
      const scopeAt = j + 1;
      // A parenthesized matrix ends at its matching delimiter. Otherwise
      // the matrix continues to the end of the enclosing formula group.
      const end = matching.has(scopeAt)
        ? matching.get(scopeAt) + 1
        : enclosing[i] !== null ? matching.get(enclosing[i]) : tokens.length;
      if (end === undefined || end <= scopeAt) return null;
      boundRanges.push([scopeAt, end]);
    }
    for (let i = 0; i < tokens.length; ++i) {
      if (tokens[i] !== variable || binderIndices.has(i)) continue;
      if (!boundRanges.some(([a, b]) => a <= i && i < b)) return true;
    }
    return false;
  }

  function setClassTerm(formula) {
    const tokens = builderTokens(formula);
    if (tokens[0] !== '\\Set' || tokens[1] !== '(' ||
        !builderEncloses(tokens.slice(1), '(', ')')) return null;
    return builderClassArgument(tokens.slice(2, -1));
  }
  const instantiatedMatrixForVariables = instantiatedMatrix;
  instantiatedMatrix = function instantiatedMatrixWithClassTerms(body, binder, witness) {
    if (SIMPLE_VAR.test(witness)) return instantiatedMatrixForVariables(body, binder, witness);
    const tokens = builderTokens(witness);
    if (!parseGeneralBuilder(tokens) && !parseBoundedBuilder(tokens)) return null;
    // Reject even potential capture under nested quantifiers and builders.
    // This is conservative, rather than altering the author's proof.
    const bodyTokens = builderTokens(body);
    const symbols = new Set(tokens);
    for (let i = 0; i < bodyTokens.length; i++) {
      if (['\\forall', '\\exists', '\\forall_S', '\\exists_S', '\\Unique'].includes(bodyTokens[i])) {
        let j = i + 1;
        if (bodyTokens[i] === '\\exists' && bodyTokens[j] === '!') j++;
        if (bodyTokens[j] === binder || symbols.has(bodyTokens[j])) return null;
      }
      if (bodyTokens[i] === '\\{' && BINDER_VAR.test(bodyTokens[i+1] || '') &&
          (bodyTokens[i+1] === binder || symbols.has(bodyTokens[i+1]))) return null;
    }
    try { return substituteFormula(body, {[binder]: witness}); }
    catch { return null; }
  };

  function matchRestrictedApplication(rule, branches, conclusion, labelInfo, source) {
    const mode = rule.mode;
    const arity = mode === 'forall-i' ? 1 : 2;
    if (branches.length !== arity) return null;
    const orders = arity === 1 ? [[0]] : [[0, 1], [1, 0]];
    const check = (tag, leaves, expected, witness) => {
      if (!leaves?.some(leaf => leaf.tag === tag)) return false;
      return leaves.every(leaf => {
        if (leaf.tag === tag) return formulaKey(leaf.formula) === formulaKey(expected);
        // A quantified occurrence is not an open eigenvariable occurrence.
        return restrictedHasFreeVariable(leaf.formula, witness) === false;
      });
    };
    for (const order of orders) {
      const first = branches[order[0]], second = branches[order[1]];
      if (mode === 'forall-e') {
        const q = restrictedQuantifier(first.formula, 'forall');
        const witness = second && setClassTerm(second.formula);
        if (!q || !witness) continue;
        const instance = restrictedUniversalInstance(q.body, q.binder, witness, conclusion);
        if (instance === null) continue;
        return {bindings: {}, order, restricted: {q, witness, instance}};
      }
      if (mode === 'exists-i') {
        const q = restrictedQuantifier(conclusion, 'exists');
        const witness = setClassTerm(first.formula);
        if (!q || !witness || !second) continue;
        const instance = instantiatedMatrix(q.body, q.binder, witness);
        if (instance === null || formulaKey(instance) !== formulaKey(second.formula)) continue;
        return {bindings: {}, order, restricted: {q, witness, instance}};
      }
      if (mode === 'forall-i') {
        const q = restrictedQuantifier(conclusion, 'forall');
        if (!q || !labelInfo.tag) continue;
        const branchSource = source.slice(first.start, first.end);
        if (/\\(?:vdots|cdots|ldots)\b/.test(branchSource) ||
            tagIsDischargedWithin(branchSource, labelInfo.tag)) continue;
        // This reconstructs the UNDISCHARGED assumptions at the root of
        // the premise. Counting historical leaves would incorrectly reject
        // inner assumptions already discharged by ->-I or other rules.
        const leaves = forallStarDependencies(branchSource);
        const possible = leaves?.filter(leaf => leaf.tag === labelInfo.tag).map(leaf => setVariable(leaf.formula));
        const witness = possible?.[0];
        if (!witness || possible.some(item => item !== witness) ||
            (witness !== q.binder &&
             restrictedHasFreeVariable(q.body, witness) !== false)) continue;
        const instance = instantiatedMatrix(q.body, q.binder, witness);
        if (instance === null || formulaKey(instance) !== formulaKey(first.formula) ||
            !check(labelInfo.tag, leaves, `\\(\\Set(${witness})\\)`, witness)) continue;
        return {bindings: {}, order, restricted: {q, witness, instance, tag: labelInfo.tag}};
      }
      if (mode === 'exists-e') {
        const q = restrictedQuantifier(first.formula, 'exists');
        if (!q || !second || !labelInfo.n || !labelInfo.m ||
            formulaKey(second.formula) !== formulaKey(conclusion)) continue;
        const majorSource = source.slice(first.start, first.end);
        const minorSource = source.slice(second.start, second.end);
        if (/\\(?:vdots|cdots|ldots)\b/.test(minorSource) ||
            tagIsDischargedWithin(minorSource, labelInfo.n) ||
            tagIsDischargedWithin(minorSource, labelInfo.m)) continue;
        const minorLeaves = openAssumptions(minorSource);
        const majorLeaves = openAssumptions(majorSource);
        const taggedSet = minorLeaves?.filter(leaf => leaf.tag === labelInfo.n);
        const witnesses = taggedSet?.map(leaf => setVariable(leaf.formula));
        const witness = witnesses?.[0];
        if (!witness || !witnesses.length || witnesses.some(v => v !== witness) ||
            appearsVariable(q.body, witness) || appearsVariable(conclusion, witness)) continue;
        const instance = instantiatedMatrix(q.body, q.binder, witness);
        if (instance === null || !minorLeaves || !minorLeaves.some(l => l.tag === labelInfo.m) ||
            !minorLeaves.every(l => l.tag === labelInfo.n ?
              formulaKey(l.formula) === formulaKey(`\\(\\Set(${witness})\\)`) :
              l.tag === labelInfo.m ? formulaKey(l.formula) === formulaKey(instance) :
              !appearsVariable(l.formula, witness)) ||
            !majorLeaves || majorLeaves.some(leaf => appearsVariable(leaf.formula, witness))) continue;
        // Both discharged tags must occur, and every leaf bearing one must
        // represent its specified assumption (never an unrelated formula).
        return {bindings: {}, order, restricted: {q, witness, instance,
          n: labelInfo.n, m: labelInfo.m}};
      }
    }
    return null;
  }

  function replaceRestrictedAssumptions(minor, data) {
    const cmd = /\\(AxiomC|RightLabel|RL|UnaryInfC)\b/g;
    const calls = [];
    let match;
    while ((match = cmd.exec(minor))) {
      const arg = braced(minor, cmd.lastIndex);
      if (!arg) throw new Error('Malformed assumption line');
      calls.push({name: match[1], arg: arg.content, start: match.index, end: arg.end});
      cmd.lastIndex = arg.end;
    }
    const conjunct = `\\(\\Set(${data.witness})\\land (${stripMatrixParens(data.instance)})\\)`;
    const changes = [];
    const counts = {[data.n]: 0, [data.m]: 0};
    for (let i = 0; i + 2 < calls.length; i++) {
      const a = calls[i], b = calls[i+1], c = calls[i+2];
      if (a.name !== 'AxiomC' || formulaKey(a.arg) ||
          !['RightLabel','RL'].includes(b.name) || c.name !== 'UnaryInfC') continue;
      const tag = bareMath(b.arg).trim();
      if (tag !== data.n && tag !== data.m) continue;
      const expected = tag === data.n ? `\\Set(${data.witness})` : data.instance;
      if (formulaKey(c.arg) !== formulaKey(expected)) throw new Error('Incorrect discharged minor assumption');
      counts[tag]++;
      changes.push([a.start, c.end,
        `\\AxiomC{}\n\\RightLabel{@@PE_LOCAL_k@@}\n\\UnaryInfC{${conjunct}}\n` +
        `\\RightLabel{\\(\\land\\)-E}\n\\UnaryInfC{${c.arg}}`]);
      i += 2;
    }
    if (!counts[data.n] || !counts[data.m]) throw new Error('Missing restricted existential assumptions');
    for (const [start, end, value] of changes.reverse()) {
      minor = minor.slice(0, start) + value + minor.slice(end);
    }
    return minor;
  }

  function stripMatrixParens(source) {
    let s = source.trim();
    while (balancedOuterParen(s)) s = s.slice(1, -1).trim();
    return s;
  }

  // The restricted-rule expansions are reconstructed for each concrete
  // quantifier instance, but their definitional justification is authored in
  // the registry template. Reuse its already-resolved reference (including
  // the link and number) rather than displaying an anonymous "Def.".
  function restrictedDefinitionLabel(rule) {
    const source = rule?.template || '';
    const labels = /\\(?:RightLabel|RL)\b/g;
    let match;
    while ((match = labels.exec(source))) {
      const arg = braced(source, labels.lastIndex);
      if (!arg) break;
      labels.lastIndex = arg.end;
      const value = arg.content.trim();
      if (/^D\s*\\(?:href|ref)\b/.test(value)) return value;
    }
    throw new Error(`Missing numbered definition citation for ${rule?.id || 'restricted rule'}`);
  }

  // Render a complete tree using only ordinary inference rules and cited
  // definitions. Formulas are supplied without their outer \(...\) wrappers.
  const cbMath = formula => `\\(${formula}\\)`;
  const cbAxiom = () => '\\AxiomC{}';
  const cbAssume = (formula, tag) =>
    `\\AxiomC{}\n\\RightLabel{@@PE_LOCAL_${tag}@@}\n\\UnaryInfC{${cbMath(formula)}}`;
  const cbUnary = (tree, label, formula, definition = false) =>
    `${tree}\n\\RightLabel{${label}}${definition ? '\n\\dashedLine' : ''}\n` +
    `\\UnaryInfC{${cbMath(formula)}}`;
  const cbBinary = (left, right, label, formula) =>
    `${left}\n${right}\n\\RightLabel{${label}}\n\\BinaryInfC{${cbMath(formula)}}`;
  const cbLabel = {
    iffE: '\\(\\leftrightarrow\\)-E', iffI: '\\(\\leftrightarrow\\)-I',
    impE: '\\(\\to\\)-E', andI: '\\(\\land\\)-I', andE: '\\(\\land\\)-E',
    forallE: '\\(\\forall_S\\)-E'
  };
  const cbIntro = tag => `\\(\\to\\)-I, @@PE_LOCAL_${tag}@@`;
  const cbForallIntro = tag => `\\(\\forall_S\\)-I, @@PE_LOCAL_${tag}@@`;

  function cbFreshVariable(source, term) {
    const used = new Set(builderTokens(source + ' ' + term));
    return ['u', 'v', 'w', 'x', 'y', 'z', 'a', 'b', 'c', 't', 's', 'r']
      .find(variable => !used.has(variable)) || null;
  }

  // Derive E -> E' from sethood, where E is one of
  //   a in A <-> phi(a),      a in A <-> Cond_T(a)
  // and E' is the other. The E assumption is used twice but discharged
  // once; this avoids duplicating the reader's original proof subtree.
  function cbConditionEquivalence(data, variable, toCanonical, conditionLabel) {
    const {witness, term} = data;
    const builder = definingBuilder(term);
    if (!builder) throw new Error('Articulated identity needs a concrete class-builder term');
    const phi = instantiateBuilderBody(builder.body, builder.binder, variable);
    if (phi === null) throw new Error('Unsafe substitution in articulated identity');
    const atom = `${variable}\\in ${witness}`;
    const cond = `\\Cond_{${term}}(${variable})`;
    const set = `\\Set(${variable})`;
    const conjunction = `${set}\\land (${phi})`;
    const before = `${atom}\\leftrightarrow ${toCanonical ? phi : cond}`;
    const after = `${atom}\\leftrightarrow ${toCanonical ? cond : phi}`;
    const E = () => cbAssume(before, 'cb_equiv');
    const S = () => cbAssume(set, 'cb_set');
    let forward, backward;
    if (toCanonical) {
      // From a in A derive phi(a), and combine it with sethood to obtain Cond.
      const p = cbBinary(E(), cbAssume(atom, 'cb_left'), cbLabel.iffE, phi);
      const conj = cbBinary(S(), p, cbLabel.andI, conjunction);
      const c = cbUnary(conj, conditionLabel, cond, true);
      forward = cbUnary(c, cbIntro('cb_left'), `${atom}\\to ${cond}`);
      // From Cond extract phi and use E to obtain membership in A.
      const def = cbUnary(cbAssume(cond, 'cb_right'), conditionLabel, conjunction, true);
      const pp = cbUnary(def, cbLabel.andE, phi);
      const aa = cbBinary(E(), pp, cbLabel.iffE, atom);
      backward = cbUnary(aa, cbIntro('cb_right'), `${cond}\\to ${atom}`);
    } else {
      // From membership obtain Cond, and hence its defining condition.
      const c = cbBinary(E(), cbAssume(atom, 'cb_left'), cbLabel.iffE, cond);
      const def = cbUnary(c, conditionLabel, conjunction, true);
      const pp = cbUnary(def, cbLabel.andE, phi);
      forward = cbUnary(pp, cbIntro('cb_left'), `${atom}\\to ${phi}`);
      // From phi and the temporary sethood assumption obtain Cond, then a in A.
      const conj = cbBinary(S(), cbAssume(phi, 'cb_right'), cbLabel.andI, conjunction);
      const cc = cbUnary(conj, conditionLabel, cond, true);
      const aa = cbBinary(E(), cc, cbLabel.iffE, atom);
      backward = cbUnary(aa, cbIntro('cb_right'), `${phi}\\to ${atom}`);
    }
    const both = cbBinary(forward, backward, cbLabel.iffI, after);
    return {before, after, theorem: cbUnary(both, cbIntro('cb_equiv'),
      `(${before})\\to (${after})`)};
  }

  function builderIdentityTemplate(hit) {
    const {witness, term, specification} = hit.builder;
    const intro = hit.rule.mode === 'identity-i';
    const law = hit.rule.lawLabel;
    const realizationDef = hit.rule.realizationDefinitionLabel;
    const conditionDef = hit.rule.conditionDefinitionLabel;
    // The current chapter has *two directional* defining implications:
    // Identification (specification -> identity) and Specification
    // (identity -> specification). Never fabricate a biconditional from D.
    // Retain the conversion routes for Real_T and Cond_T applications.
    if (hit.rule.directIdentityPrinciple && law?.startsWith('D')) {
      const builder = definingBuilder(term);
      if (!builder) throw new Error('Directional identity principle needs a concrete class-builder term');
      const original = bareMath(hit.originalConclusion);
      const identity = `${witness}=${term}`;
      const variable = specification.kind === 'real'
        ? cbFreshVariable(hit.premiseSources[0], `${term} ${witness}`)
        : specification.kind === 'cond' && intro
          ? cbFreshVariable(hit.premiseSources[0], `${term} ${witness}`)
          : specification.binder;
      if (!variable) throw new Error('No safe variable for identity principle');
      const instance = instantiateBuilderBody(builder.body, builder.binder, variable);
      if (instance === null) throw new Error('Unsafe substitution in identity principle');
      const quantified = `\\forall_S ${variable} (${variable}\\in ${witness}\\leftrightarrow ${instance})`;
      const implication = intro
        ? `${quantified}\\to ${identity}`
        : `${identity}\\to ${quantified}`;
      const principle = cbUnary(cbAxiom(), law, implication);
      if (specification.kind === 'articulated') {
        return cbBinary(principle, '@@PE_PREMISE_0@@', cbLabel.impE, original);
      }
      if (specification.kind === 'real') {
        if (!realizationDef?.startsWith('D')) {
          throw new Error('Missing realization definition citation');
        }
        if (intro) {
          const expanded = cbUnary('@@PE_PREMISE_0@@', realizationDef,
            quantified, true);
          return cbBinary(principle, expanded, cbLabel.impE, original);
        }
        const expanded = cbBinary(principle, '@@PE_PREMISE_0@@',
          cbLabel.impE, quantified);
        return cbUnary(expanded, realizationDef, original, true);
      }
      if (specification.kind === 'cond') {
        if (!conditionDef?.startsWith('D')) {
          throw new Error('Missing canonical membership definition citation');
        }
        if (intro) {
          // Cond_T -> the actual defining condition, under a fresh
          // restricted-quantifier witness and a discharged set assumption.
          const evidence = cbConditionEquivalence(hit.builder, variable,
            false, conditionDef);
          const matrix = cbBinary('@@PE_PREMISE_0@@',
            cbAssume(`\\Set(${variable})`, 'cb_set'),
            cbLabel.forallE, evidence.before);
          const converted = cbBinary(matrix, evidence.theorem,
            cbLabel.impE, evidence.after);
          const specified = cbUnary(converted, cbForallIntro('cb_set'),
            quantified);
          return cbBinary(principle, specified, cbLabel.impE, original);
        }
        // First derive a conditional from a *temporary* identity
        // assumption. This protects forall_S introduction even when the
        // authored identity proof has additional open assumptions.
        const assumedIdentity = cbAssume(identity, 'cb_identity');
        const specified = cbBinary(principle, assumedIdentity,
          cbLabel.impE, quantified);
        const evidence = cbConditionEquivalence(hit.builder, variable,
          true, conditionDef);
        const matrix = cbBinary(specified,
          cbAssume(`\\Set(${variable})`, 'cb_set'),
          cbLabel.forallE, evidence.before);
        const converted = cbBinary(matrix, evidence.theorem,
          cbLabel.impE, evidence.after);
        const condQuant = cbUnary(converted, cbForallIntro('cb_set'),
          original);
        const conditional = cbUnary(condQuant, cbIntro('cb_identity'),
          `(${identity})\\to (${original})`);
        return cbBinary(conditional, '@@PE_PREMISE_0@@',
          cbLabel.impE, original);
      }
      throw new Error('Unsupported identity specification presentation');
    }
    if (!law || !(law.startsWith('P') || law.startsWith('D'))) {
      throw new Error('Missing Identity Law/Principle citation');
    }
    if (specification.kind !== 'real' && !realizationDef?.startsWith('D')) {
      throw new Error('Missing realization definition citation');
    }
    if (specification.kind === 'articulated' && !conditionDef?.startsWith('D')) {
      throw new Error('Missing canonical membership definition citation');
    }
    const identity = `${witness}=${term}`;
    const real = `\\Real_{${term}}(${witness})`;
    const lawTree = cbUnary(cbAxiom(), law, `${identity}\\leftrightarrow ${real}`);
    let result;
    if (intro) {
      let premise = '@@PE_PREMISE_0@@';
      if (specification.kind === 'cond') {
        premise = cbUnary(premise, realizationDef, real, true);
      } else if (specification.kind === 'articulated') {
        const variable = cbFreshVariable(hit.premiseSources[0], term);
        if (!variable) throw new Error('No safe fresh variable for identity introduction');
        const evidence = cbConditionEquivalence(hit.builder, variable, true, conditionDef);
        const matrix = cbBinary(premise, cbAssume(`\\Set(${variable})`, 'cb_set'),
          cbLabel.forallE, evidence.before);
        const converted = cbBinary(matrix, evidence.theorem, cbLabel.impE, evidence.after);
        const canon = cbUnary(converted, cbForallIntro('cb_set'),
          `\\forall_S ${variable} (${evidence.after})`);
        premise = cbUnary(canon, realizationDef, real, true);
      }
      result = cbBinary(lawTree, premise, cbLabel.iffE,
        bareMath(hit.originalConclusion));
    } else {
      const realTree = cbBinary(lawTree, '@@PE_PREMISE_0@@', cbLabel.iffE, real);
      if (specification.kind === 'real') {
        // Preserve the exact typography of the user's original conclusion.
        result = cbBinary(lawTree, '@@PE_PREMISE_0@@', cbLabel.iffE,
          bareMath(hit.originalConclusion));
      } else if (specification.kind === 'cond') {
        result = cbUnary(realTree, realizationDef,
          bareMath(hit.originalConclusion), true);
      } else {
        // Construct the universally quantified consequence from a temporary
        // equality assumption FIRST, then apply it to the actual proof. This
        // is necessary: the chosen binder may occur free in open assumptions
        // of the author's proof of equality.
        const variable = specification.binder;
        const scopedReal = cbBinary(lawTree, cbAssume(identity, 'cb_identity'),
          cbLabel.iffE, real);
        const evidence = cbConditionEquivalence(hit.builder, variable, false, conditionDef);
        const canonical = cbUnary(scopedReal, realizationDef,
          `\\forall_S ${variable} (${evidence.before})`, true);
        const matrix = cbBinary(canonical, cbAssume(`\\Set(${variable})`, 'cb_set'),
          cbLabel.forallE, evidence.before);
        const converted = cbBinary(matrix, evidence.theorem, cbLabel.impE, evidence.after);
        const specified = bareMath(hit.originalConclusion);
        const quantified = cbUnary(converted, cbForallIntro('cb_set'), specified);
        const conditional = cbUnary(quantified, cbIntro('cb_identity'),
          `(${identity})\\to (${specified})`);
        result = cbBinary(conditional, '@@PE_PREMISE_0@@', cbLabel.impE, specified);
      }
    }
    return result;
  }

  function boundedBuilderTemplate(hit) {
    const {witness, term, instance, container, binder, body} = hit.builder;
    const mode = hit.rule.mode;
    const unfolded = `\\{${binder}\\mid(${binder}\\in ${container}\\land ${builderJoin(body)})\\}`;
    const expandedBody = instantiateBuilderBody(
      builderTokens(`(${binder}\\in ${container}\\land ${builderJoin(body)})`),
      binder, witness);
    if (expandedBody === null) throw new Error('Unsafe bounded class-builder substitution');
    const conjunction = `\\(${expandedBody}\\)`;
    const intro = mode === 'bounded-i';
    const selected = intro ? hit.originalConclusion : `\\(${witness}\\in ${term}\\)`;
    if (intro) {
      return `@@PE_PREMISE_0@@\n\\RightLabel{Set-I}\n\\UnaryInfC{\\(\\Set(${witness})\\)}\n` +
        `@@PE_PREMISE_0@@\n@@PE_PREMISE_1@@\n\\RightLabel{\\(\\land\\)-I}\n` +
        `\\BinaryInfC{${conjunction}}\n` +
        `\\RightLabel{CB$\\in$-I}\n` +
        `\\BinaryInfC{\\(${witness}\\in ${unfolded}\\)}\n` +
        `\\RightLabel{${hit.rule.definitionLabel}}\n\\dashedLine\n` +
        `\\UnaryInfC{${hit.originalConclusion}}`;
    }
    return `@@PE_PREMISE_0@@\n` +
      `\\RightLabel{${hit.rule.definitionLabel}}\n\\dashedLine\n` +
      `\\UnaryInfC{\\(${witness}\\in ${unfolded}\\)}\n` +
      `\\RightLabel{CB$\\in$-E}\n` +
      `\\UnaryInfC{${conjunction}}\n` +
      `\\RightLabel{\\(\\land\\)-E}\n\\UnaryInfC{${hit.originalConclusion}}`;
  }
  function builderTemplate(hit) {
    if (hit.rule.mode.startsWith('bounded-')) return boundedBuilderTemplate(hit);
    const {witness, term, instance} = hit.builder;
    const mode = hit.rule.mode;
    const definition = hit.rule.definitionLabel;
    const law = hit.rule.lawLabel;
    if (mode === 'identity-i' || mode === 'identity-e') {
      return builderIdentityTemplate(hit);
    }
    if (!law?.startsWith('P')) {
      throw new Error('Class-builder membership rule needs its Membership Law citation');
    }
    const membership = `${witness}\\in ${term}`;
    const conjunction = `\\(\\Set(${witness})\\land (${instance})\\)`;
    // In the main chapter the law already states a direct conjunction.
    // Preserve the old Cond_T-mediated expansion when the author supplied
    // an actual definition step (used by legacy proofs and the appendix).
    if (!definition) {
      const equivalence = `\\(${membership}\\leftrightarrow(\\Set(${witness})\\land (${instance}))\\)`;
      if (mode === 'membership-i') {
        return `@@PE_PREMISE_0@@\n@@PE_PREMISE_1@@\n` +
          `\\RightLabel{\\(\\land\\)-I}\n\\BinaryInfC{${conjunction}}\n` +
          `\\AxiomC{}\n\\RightLabel{${law}}\n\\UnaryInfC{${equivalence}}\n` +
          `\\RightLabel{\\(\\leftrightarrow\\)-E}\n` +
          `\\BinaryInfC{${hit.originalConclusion}}`;
      }
      if (mode === 'membership-e') {
        return `\\AxiomC{}\n\\RightLabel{${law}}\n\\UnaryInfC{${equivalence}}\n` +
          `@@PE_PREMISE_0@@\n\\RightLabel{\\(\\leftrightarrow\\)-E}\n` +
          `\\BinaryInfC{${conjunction}}\n\\RightLabel{\\(\\land\\)-E}\n` +
          `\\UnaryInfC{${hit.originalConclusion}}`;
      }
      throw new Error('Unsupported direct class-builder expansion mode');
    }
    if (!definition.startsWith('D')) {
      throw new Error('Invalid canonical membership definition citation');
    }
    const condition = `\\Cond_{${term}}(${witness})`;
    const equivalence = `\\(${membership}\\leftrightarrow ${condition}\\)`;
    const canonical = `\\(${condition}\\)`;
    if (mode === 'membership-i') {
      return `@@PE_PREMISE_0@@\n@@PE_PREMISE_1@@\n` +
        `\\RightLabel{\\(\\land\\)-I}\n\\BinaryInfC{${conjunction}}\n` +
        `\\RightLabel{${definition}}\n\\dashedLine\n\\UnaryInfC{${canonical}}\n` +
        `\\AxiomC{}\n\\RightLabel{${law}}\n\\UnaryInfC{${equivalence}}\n` +
        `\\RightLabel{\\(\\leftrightarrow\\)-E}\n` +
        `\\BinaryInfC{${hit.originalConclusion}}`;
    }
    if (mode === 'membership-e') {
      return `\\AxiomC{}\n\\RightLabel{${law}}\n\\UnaryInfC{${equivalence}}\n` +
        `@@PE_PREMISE_0@@\n\\RightLabel{\\(\\leftrightarrow\\)-E}\n` +
        `\\BinaryInfC{${canonical}}\n\\RightLabel{${definition}}\n\\dashedLine\n` +
        `\\UnaryInfC{${conjunction}}\n\\RightLabel{\\(\\land\\)-E}\n` +
        `\\UnaryInfC{${hit.originalConclusion}}`;
    }
    throw new Error('Unsupported class-builder expansion mode');
  }

  function restrictedTemplate(hit) {
    const {q, witness, instance} = hit.restricted;
    const definitionLabel = restrictedDefinitionLabel(hit.rule);
    const matrix = `(${stripMatrixParens(q.body)})`;
    const instanceMatrix = `(${stripMatrixParens(instance)})`;
    const universal = `\\(\\forall ${q.binder}(\\Set(${q.binder})\\to ${matrix})\\)`;
    const existential = `\\(\\exists ${q.binder}(\\Set(${q.binder})\\land ${matrix})\\)`;
    const instanceImp = `\\(\\Set(${witness})\\to ${instanceMatrix}\\)`;
    const instanceConj = `\\(\\Set(${witness})\\land ${instanceMatrix}\\)`;
    const final = hit.originalConclusion;
    switch (hit.rule.mode) {
      case 'forall-i':
        return `@@PE_PREMISE_0@@\n\\RightLabel{\\(\\to\\)-I, ${hit.restricted.tag}}\n` +
          `\\UnaryInfC{${instanceImp}}\n\\RightLabel{\\(\\forall\\)-I}\n` +
          `\\UnaryInfC{${universal}}\n\\RightLabel{${definitionLabel}}\n\\dashedLine\n\\UnaryInfC{${final}}`;
      case 'forall-e':
        return `@@PE_PREMISE_0@@\n\\RightLabel{${definitionLabel}}\n\\dashedLine\n\\UnaryInfC{${universal}}\n` +
          `\\RightLabel{\\(\\forall\\)-E}\n\\UnaryInfC{${instanceImp}}\n` +
          `@@PE_PREMISE_1@@\n\\RightLabel{\\(\\to\\)-E}\n\\BinaryInfC{${final}}`;
      case 'exists-i':
        return `@@PE_PREMISE_0@@\n@@PE_PREMISE_1@@\n\\RightLabel{\\(\\land\\)-I}\n` +
          `\\BinaryInfC{${instanceConj}}\n\\RightLabel{\\(\\exists\\)-I}\n` +
          `\\UnaryInfC{${existential}}\n\\RightLabel{${definitionLabel}}\n\\dashedLine\n\\UnaryInfC{${final}}`;
      case 'exists-e':
        return `@@PE_PREMISE_0@@\n\\RightLabel{${definitionLabel}}\n\\dashedLine\n\\UnaryInfC{${existential}}\n` +
          `@@PE_PREMISE_1@@\n\\RightLabel{\\(\\exists\\)-E, @@PE_LOCAL_k@@}\n\\BinaryInfC{${final}}`;
      default: throw new Error('Unsupported restricted quantifier rule');
    }
  }

  // R* is a DISPLAY CONVENTION, not a derived rule in proof-rules.json.
  // In particular, forall-I* has a variable-length, formula-valued matrix.
  // It must reconstruct ordinary introductions rather than use the registry's
  // single-symbol schematic unifier. We deliberately fail closed on syntax
  // whose substitutions or assumption dependencies we cannot establish.
