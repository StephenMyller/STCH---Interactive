  // These two rules operate on entire formulas, not individual term symbols.
  // The ordinary unifier accepts only single-token metavariables; use the
  // already established biconditional parser and formula equivalence instead.
  function matchBiconditionalFormulaRule(rule, branches, conclusion) {
    if (branches.length !== 1) return null;
    const premise = splitConFormula(branches[0].formula, 'leftrightarrow');
    const result = splitConFormula(conclusion, 'leftrightarrow');
    if (!premise || !result) return null;
    const same = (a, b) => formulaKey(a) === formulaKey(b);
    let ncNotation = null;
    if (rule.id === 'rule:iff-sym') {
      if (!same(premise[0], result[1]) ||
          !same(premise[1], result[0])) return null;
    } else if (rule.id === 'rule:nc') {
      // A conclusion may use an explicit negation or a negative relation
      // symbol (such as A\\notin V or A\\neq B). The latter is a
      // definitional abbreviation, not literally the negation theorem's
      // conclusion, so the expansion must display that notation step.
      const unnegated = formula => {
        const source = bareMath(formula).trim();
        if (/^\\neg(?![A-Za-z])/.test(source)) {
          const positive = source.slice(4).trim();
          return positive ? {positive, abbreviated: false} : null;
        }
        const tokens = eqvRepUnwrap(eqvRepTokens(source));
        const pairs = {'(': ')', '{': '}', '[': ']'};
        const stack = [];
        let at = -1;
        let positiveRelation = null;
        for (let i = 0; i < tokens.length; i++) {
          const token = tokens[i];
          if (pairs[token]) stack.push(pairs[token]);
          else if ([')', '}', ']'].includes(token)) {
            if (stack.pop() !== token) return null;
          } else if (!stack.length) {
            if (token === '\\notin' || token === '\\neq') {
              if (at !== -1) return null;
              at = i;
              positiveRelation = token === '\\notin' ? '\\in' : '=';
            } else if (['\\land', '\\lor', '\\to', '\\leftrightarrow',
                        '\\equiv', '\\in', '=', '<', '>'].includes(token)) {
              // A negative relation must be the main connective, not part
              // of a larger compound formula.
              return null;
            }
          }
        }
        if (stack.length || at <= 0 || at >= tokens.length - 1) return null;
        const positive = tokens.slice();
        positive[at] = positiveRelation;
        return {positive: positive.join(' '), abbreviated: true};
      };
      const left = unnegated(result[0]);
      const right = unnegated(result[1]);
      if (!left || !right || !same(premise[0], left.positive) ||
          !same(premise[1], right.positive)) return null;
      if (left.abbreviated || right.abbreviated) {
        // Finish the instantiated Gentzen proof with explicit negations,
        // then show the definitional conversion to the authored conclusion.
        ncNotation = {
          explicitConclusion: `\\(\\neg(${premise[0].trim()})\\leftrightarrow\\neg(${premise[1].trim()})\\)`
        };
      }
    } else return null;
    // Parentheses preserve the scope of any compound formula when the
    // original Gentzen theorem is instantiated in the full proof tree.
    return {bindings: {
      P: `(${premise[0].trim()})`, Q: `(${premise[1].trim()})`
    }, order: [0], ncNotation};
  }

  function applicationLabel(rule, actual) {
    if (rule.kind === 'unique' && rule.variant === 'atmost-intro') {
      const compact = normalizeRuleLabel(canonicalMathSource(actual));
      const match = compact.match(/^\\Unique-I,([1-9]\d*),([1-9]\d*)$/);
      return match && match[1] !== match[2]
        ? {tag: null, tags: [match[1], match[2]]} : null;
    }
    if (rule.kind === 'restricted') return restrictedLabel(rule, actual);
    const expected = normalizeRuleLabel(rule.label);
    const observed = normalizeRuleLabel(actual);
    // Negation Congruence is printed as \neg-Con, but older proofs also
    // invoke it by the short name NC. Both denote this same derived rule.
    if (rule.id === 'rule:nc' && observed === 'NC') return {tag: null};
    if (rule.kind !== 'subproof') return expected === observed ? {tag: null} : null;
    const schematic = expected.match(/^(.*),([A-Za-z0-9]+)$/);
    const concrete = observed.match(/^(.*),([1-9]\d*)$/);
    if (!schematic || !concrete || schematic[1] !== concrete[1] ||
        schematic[2] !== rule.discharge) return null;
    return {tag: concrete[2]};
  }

  // This narrow open-assumption inspection deliberately fails closed when
  // an eigenvariable occurs in an assumption it cannot establish as discharged.
  // It is NOT a general bound/free-variable analyzer or proof checker.
  function openAssumptions(subtree) {
    const command = /\\(AxiomC|UnaryInfC|BinaryInfC|TrinaryInfC|QuaternaryInfC|QuinaryInfC|RightLabel|RL)\b/g;
    const arities = {UnaryInfC: 1, BinaryInfC: 2, TrinaryInfC: 3,
                     QuaternaryInfC: 4, QuinaryInfC: 5};
    const stack = [];
    let pending = null;
    let hit;
    while ((hit = command.exec(subtree))) {
      const arg = braced(subtree, command.lastIndex);
      if (!arg) return null;
      command.lastIndex = arg.end;
      const name = hit[1];
      if (name === 'RightLabel' || name === 'RL') {
        pending = normalizeRuleLabel(arg.content).replace(/\s+/g, '');
        continue;
      }
      if (name === 'AxiomC') {
        const empty = !mathTokens(arg.content).length;
        stack.push({empty, leaves: empty ? [] : [{formula: arg.content, tag: null}]});
        pending = null;
        continue;
      }
      const arity = arities[name];
      if (!arity || stack.length < arity) return null;
      const children = stack.splice(-arity, arity);
      let leaves = children.flatMap(child => child.leaves);
      if (arity === 1 && children[0].empty) {
        const marker = pending?.match(/^([1-9]\d*)$/);
        leaves = [{formula: arg.content, tag: marker ? marker[1] : null}];
      }
      stack.push({empty: false, leaves});
      pending = null;
    }
    return stack.length === 1 ? stack[0].leaves : null;
  }

  function isSafeSubproof(rule, source, branch, bindings, tag) {
    // A schematic \vdots is not an actual subderivation to graft.
    if (/\\(?:vdots|cdots|ldots)\b/.test(branch)) return false;
    const eigen = bindings[rule.eigen];
    if (!eigen || !SIMPLE_VAR.test(eigen)) return false;
    // Check the eigenvariable condition in the conclusion.
    if (mathTokens(source).includes(eigen)) {
      // 'source' here is the final conclusion, not the whole proof.
      return false;
    }
    const assumptions = openAssumptions(branch);
    if (!assumptions) return false;
    const required = substituteFormula(rule.assumption, bindings);
    const sameFormula = (a, b) => mathTokens(a).join('') === mathTokens(b).join('');
    let discharged = 0;
    for (const leaf of assumptions) {
      if (leaf.tag === tag) {
        if (!sameFormula(leaf.formula, required)) return false;
        discharged++;
      } else if (mathTokens(leaf.formula).includes(eigen)) {
        return false;
      }
    }
    // The selected assumption must really occur in the supplied subproof.
    if (!discharged) return false;
    // Do not reuse a discharge number already consumed inside the branch.
    const rightLabels = /\\(?:RightLabel|RL)\b/g;
    let label;
    while ((label = rightLabels.exec(branch))) {
      const content = braced(branch, rightLabels.lastIndex);
      if (!content) return false;
      rightLabels.lastIndex = content.end;
      if (normalizeRuleLabel(content.content).includes(',') && labelNumbers(content.content).includes(tag)) return false;
    }
    return true;
  }

  // Eqv-Rep is a theorem-based contextual rule, not token-for-token
  // substitution of schematic formula letters.  This first implementation
  // expands its class-specification instance through an explicit Gentzen
  // proof.  Unrecognized formula contexts remain authored, unexpanded.
  function eqvRepTokens(tex) {
    const presentation = new Set([
      '\\bigl', '\\bigr', '\\Bigl', '\\Bigr', '\\big', '\\Big',
      '\\left', '\\right', '\\,', '\\;', '\\:', '\\!',
      '\\quad', '\\qquad'
    ]);
    return mathTokens(tex).filter(token => !presentation.has(token));
  }

  function eqvRepUnwrap(tokens) {
    let t = tokens;
    for (;;) {
      if (t.length < 2) return t;
      const pairs = {'(': ')', '{': '}', '[': ']'};
      const closing = pairs[t[0]];
      if (!closing || t[t.length - 1] !== closing) return t;
      const stack = [];
      let outer = true;
      for (let i = 0; i < t.length; i++) {
        if (pairs[t[i]]) stack.push(pairs[t[i]]);
        else if ([')', '}', ']'].includes(t[i])) {
          if (stack.pop() !== t[i]) return t;
          if (!stack.length && i < t.length - 1) outer = false;
        }
      }
      if (stack.length || !outer) return t;
      t = t.slice(1, -1);
    }
  }

  function eqvRepSplit(tokens, connective) {
    const t = eqvRepUnwrap(tokens);
    const pairs = {'(': ')', '{': '}', '[': ']'};
    const stack = [];
    let division = -1;
    for (let i = 0; i < t.length; i++) {
      const token = t[i];
      if (pairs[token]) stack.push(pairs[token]);
      else if ([')', '}', ']'].includes(token)) {
        if (stack.pop() !== token) return null;
      } else if (token === connective && !stack.length) {
        if (division !== -1) return null;
        division = i;
      }
    }
    if (stack.length || division <= 0 || division >= t.length - 1) return null;
    return [eqvRepUnwrap(t.slice(0, division)),
            eqvRepUnwrap(t.slice(division + 1))];
  }

  function eqvRepKey(tokens) {
    return eqvRepUnwrap(tokens).join('|');
  }

  function eqvRepClassSpec(formula) {
    const t = eqvRepTokens(formula);
    // The particular class specification governed by this expansion:
    // exists eta forall_S xi (xi in eta <-> condition).
    if (t[0] !== '\\exists' || !BINDER_VAR.test(t[1] || '') ||
        t[2] !== '\\forall_S' || !BINDER_VAR.test(t[3] || '')) return null;
    const eta = t[1], xi = t[3];
    const pair = eqvRepSplit(t.slice(4), '\\leftrightarrow');
    if (!pair || eqvRepKey(pair[0]) !== eqvRepKey([xi, '\\in', eta])) return null;
    return {eta, xi, condition: pair[1]};
  }

  function matchEqvRepClassFormation(branches, conclusion) {
    if (branches.length !== 2) return null;
    const target = eqvRepClassSpec(conclusion);
    if (!target) return null;
    for (const order of [[0, 1], [1, 0]]) {
      const theorem = eqvRepSplit(eqvRepTokens(branches[order[0]].formula),
        '\\leftrightarrow');
      const original = eqvRepClassSpec(branches[order[1]].formula);
      if (!theorem || !original || original.eta !== target.eta ||
          original.xi !== target.xi) continue;
      const before = eqvRepKey(original.condition);
      const after = eqvRepKey(target.condition);
      const forward = eqvRepKey(theorem[0]) === before &&
        eqvRepKey(theorem[1]) === after;
      const reverse = eqvRepKey(theorem[1]) === before &&
        eqvRepKey(theorem[0]) === after;
      if (!forward && !reverse) continue;
      // All auxiliary variables are supplied only in the template.  The
      // author remains responsible for the theoremhood of the first premise.
      return {bindings: {}, order, eqvRep: {
        eta: target.eta, xi: target.xi,
        before: original.condition.join(' '),
        after: target.condition.join(' ')
      }};
    }
    return null;
  }

  function findApplications(source, rules) {
    const stack = [];
    const hits = [];
    let label = null;
    const command = /\\(AxiomC|UnaryInfC|BinaryInfC|TrinaryInfC|QuaternaryInfC|QuinaryInfC|RightLabel|RL)\b/g;
    let match;
    while ((match = command.exec(source))) {
      const name = match[1];
      const arg = braced(source, command.lastIndex);
      if (!arg) continue;
      command.lastIndex = arg.end;
      if (name === 'RightLabel' || name === 'RL') {
        label = {value: arg.content.trim(), start: match.index,
                 end: arg.end, command: name};
        continue;
      }
      if (name === 'AxiomC') {
        stack.push({formula: arg.content, start: match.index, end: arg.end});
        label = null;
        continue;
      }
      const arity = {
        UnaryInfC: 1, BinaryInfC: 2, TrinaryInfC: 3,
        QuaternaryInfC: 4, QuinaryInfC: 5
      }[name];
      if (!arity || stack.length < arity) {
        label = null;
        continue;
      }
      const branches = stack.splice(-arity, arity);
      if (label) {
        let rule = null, matchedLabel = null, matched = null;
        if (arity === 1 && isForallIStarLabel(label.value)) {
          const star = matchForallIStar(branches[0].formula, arg.content,
            source.slice(branches[0].start, branches[0].end));
          if (star) {
            rule = {id: 'forall-i-star', kind: 'forall-i-star', fresh: []};
            matchedLabel = {tag: null};
            matched = {bindings: {}, order: [0], forallStar: star};
          }
        }
        if (arity === 2 && normalizeRuleLabel(label.value) === 'Eqv-Rep') {
          const contextual = matchEqvRepClassFormation(branches, arg.content);
          if (contextual) {
            rule = {id: 'rule:eqv-rep', label: 'Eqv-Rep',
                    kind: 'eqv-rep', fresh: [], premises: [0, 1]};
            matchedLabel = {tag: null};
            matched = contextual;
          }
        }
        for (const candidate of (matched ? [] : rules)) {
          if (candidate.premises.length !== arity) continue;
          const candidateLabel = applicationLabel(candidate, label.value);
          if (!candidateLabel) continue;
          const candidateMatch = (candidate.id === 'rule:nc' ||
                                  candidate.id === 'rule:iff-sym')
            ? matchBiconditionalFormulaRule(candidate, branches, arg.content)
            : candidate.kind === 'and-con'
            ? matchAndConApplication(candidate, branches, arg.content)
            : candidate.kind === 'builder'
            ? matchBuilderApplication(candidate, branches, arg.content)
            : candidate.kind === 'restricted'
              ? matchRestrictedApplication(candidate, branches, arg.content,
                  candidateLabel, source)
            : candidate.kind === 'unique'
              ? candidate.variant === 'atmost-intro'
                ? (() => {
                    if (arity !== 1) return null;
                    const info = matchAtMostIntroduction(branches[0], arg.content,
                      source.slice(branches[0].start, branches[0].end), candidateLabel.tags);
                    return info ? {bindings: {}, order: [0], uniquenessIntro: info} : null;
                  })()
                : matchUniqueApplication(candidate, branches, arg.content)
              : matchRule(candidate, branches.map(branch => branch.formula), arg.content);
          if (!candidateMatch) continue;
          if (candidate.kind === 'subproof' && !isSafeSubproof(
                candidate, arg.content,
                source.slice(branches[0].start, branches[0].end),
                candidateMatch.bindings, candidateLabel.tag)) continue;
          rule = candidate;
          matchedLabel = candidateLabel;
          matched = candidateMatch;
          break;
        }
        if (matched) {
          hits.push({
            id: hits.length, rule, bindings: matched.bindings,
            premiseOrder: matched.order,
            dischargeTag: matchedLabel.tag,
            restricted: matched.restricted,
            builder: matched.builder,
            andConSide: matched.andConSide,
            unique: matched.unique,
            uniquenessIntro: matched.uniquenessIntro,
            forallStar: matched.forallStar,
            eqvRep: matched.eqvRep,
            ncNotation: matched.ncNotation,
            originalLabel: label.value,
            start: branches[0].start, end: arg.end,
            labelStart: label.start, labelEnd: label.end,
            labelCommand: label.command,
            premiseSources: matched.order.map(i => source.slice(branches[i].start, branches[i].end)),
            originalConclusion: arg.content
          });
        }
      }
      stack.push({formula: arg.content, start: branches[0].start, end: arg.end});
      label = null;
    }
    return hits;
  }

  // A proposition reference keeps its existing P-number hyperlink. The
  // *separate* adjacent ⊕ control triggers expansion, not navigation.
  function referencedProposition(label) {
    if (!/^\s*P\s*\\href\s*\{/.test(label)) return null;
    const match = label.match(/\\href\s*\{[^{}#]*#(prop:[^{}]+)\}\s*\{[^{}]+\}/);
    return match ? match[1] : null;
  }

  function findPropositionApplications(source, propositions) {
    const stack = [];
    const hits = [];
    let label = null;
    const command = /\\(AxiomC|UnaryInfC|BinaryInfC|TrinaryInfC|QuaternaryInfC|QuinaryInfC|RightLabel|RL)\b/g;
    const arities = {UnaryInfC: 1, BinaryInfC: 2, TrinaryInfC: 3,
                     QuaternaryInfC: 4, QuinaryInfC: 5};
    let match;
    while ((match = command.exec(source))) {
      const name = match[1];
      const arg = braced(source, command.lastIndex);
      if (!arg) continue;
      command.lastIndex = arg.end;
      if (name === 'RightLabel' || name === 'RL') {
        label = {value: arg.content.trim(), start: match.index,
                 end: arg.end, command: name};
        continue;
      }
      if (name === 'AxiomC') {
        stack.push({formula: arg.content, start: match.index, end: arg.end});
        label = null;
        continue;
      }
      const arity = arities[name];
      if (!arity || stack.length < arity) {
        label = null;
        continue;
      }
      const branches = stack.splice(-arity, arity);
      const id = label && referencedProposition(label.value);
      const proposition = id && propositions[id];
      if (proposition && arity === 1) {
        for (const variant of proposition.variants) {
          const schematic = {vars: proposition.vars,
            premises: variant.premises, conclusion: variant.conclusion};
          const matched = matchClassTermLawInstance(proposition, variant,
            branches[0].formula, arg.content) ||
            matchRule(schematic, [branches[0].formula], arg.content);
          if (!matched) continue;
          hits.push({type: 'proposition', proposition, variant,
            rule: {fresh: proposition.fresh}, bindings: matched.bindings,
            premiseSources: [source.slice(branches[0].start, branches[0].end)],
            start: branches[0].start, end: arg.end,
            labelStart: label.start, labelEnd: label.end,
            labelCommand: label.command, originalLabel: label.value,
            originalConclusion: arg.content});
          break;
        }
      }
      stack.push({formula: arg.content, start: branches[0].start, end: arg.end});
      label = null;
    }
    return hits;
  }

  function allApplications(source, rules, propositions) {
    const ruleHits = findApplications(source, rules).map(hit =>
      ({...hit, type: 'rule'}));
    const propositionHits = findPropositionApplications(source, propositions);
    const hits = ruleHits.concat(propositionHits).sort((a, b) =>
      a.labelStart - b.labelStart);
    hits.forEach((hit, index) => { hit.id = index; });
    return hits;
  }

  function markExpandableRules(source, rules, propositions) {
    const hits = allApplications(source, rules, propositions);
    let result = source;
    // Only replace each label, never entire overlapping nested subtrees.
    for (const hit of hits.slice().reverse()) {
      // Math mode is allowed both in the inference symbol and in numbered
      // assumption labels. Never nest an authored label inside \href:
      // MathJax may then parse \( ... \) as invalid nested math and
      // silently omit the link. Keep the label untouched and provide the
      // same separate expansion control used successfully by propositions.
      const prefix = hit.type === 'proposition' ? PROP_LINK_PREFIX : LINK_PREFIX;
      const marker = `\\${hit.labelCommand}{${hit.originalLabel}\\(\\,\\)\\href{${prefix}${hit.id}}{\\(\\oplus\\)}}`;
      result = result.slice(0, hit.labelStart) + marker + result.slice(hit.labelEnd);
    }
    return {tex: result, hits};
  }

  // Read only mathematical formula arguments: inference labels and prose
  // must not affect variable selection. Return ALL variable names, including
  // bound names; those can capture an inserted free variable too.
