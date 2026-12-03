// Experimental planner. Callers supply permission-filtered facts; the planner
// neither discovers private records nor makes commitments.
(function (root) {
  'use strict';
  const clean = value => typeof value === 'string' ? value.trim() : '';
  const terms = value => new Set((Array.isArray(value) ? value : []).map(clean).filter(Boolean));

  function improveCoverage(options, gaps, incumbentCoverage, teamLimit) {
    const upperBound = options.map(person => person.covers.length).sort((a, b) => b - a)
      .slice(0, teamLimit).reduce((sum, count) => sum + count, 0);
    if (upperBound <= incumbentCoverage) return undefined;
    const bits = new Map(gaps.map((gap, index) => [gap, 1 << index]));
    const teams = new Map([[0, []]]);
    options = [...options].sort((a, b) => a.id.localeCompare(b.id));
    for (const person of options) {
      const capabilityMask = person.covers.reduce((mask, gap) => mask | bits.get(gap), 0);
      if (!capabilityMask) continue;
      for (const [coverage, selected] of [...teams]) {
        if (selected.length === teamLimit) continue;
        const joined = coverage | capabilityMask;
        if (joined === coverage) continue;
        const prior = teams.get(joined);
        if (!prior || prior.length > selected.length + 1) teams.set(joined, [...selected, person]);
      }
    }
    let best;
    let bestCoverage = incumbentCoverage;
    for (const [coverage, people] of teams) {
      const count = gaps.reduce((sum, gap) => sum + Number(Boolean(coverage & bits.get(gap))), 0);
      if (count > bestCoverage || (count === bestCoverage && best && people.length < best.length)) {
        best = people;
        bestCoverage = count;
      }
    }
    return best;
  }

  function sharedPeople(participants) {
    const people = new Map();
    const seen = new Set();
    for (const person of (Array.isArray(participants) ? participants : []).slice(0, 50)) {
      if (person?.shared !== true || person.available === false || !clean(person.id)) continue;
      if (seen.has(person.id)) people.delete(person.id);
      else people.set(person.id, { capabilities: terms(person.capabilities), aspirations: [...terms(person.aspirations)] });
      seen.add(person.id);
    }
    return people;
  }

  // Only explicit, objective-scoped steps are eligible. The planner explores
  // their combinations locally and treats every new output as proposed.
  function develop(input, objective, resources, requiredCapabilities, people, teamLimit, now) {
    const goals = [...terms(objective.outputs)];
    if (!goals.length) return null;
    const steps = (Array.isArray(input.developmentSteps) ? input.developmentSteps : []).slice(0, 24);
    const usable = steps.filter(step => step?.shared === true && step.objectiveId === objective.id &&
      clean(step.id) && clean(step.action) && clean(step.produces) && terms(step.capabilities).size)
      .map(step => ({ id: step.id, action: step.action, produces: clean(step.produces),
        needs: [...terms(step.requires)], capabilities: [...terms(step.capabilities)],
        minutes: Number.isFinite(step.minutes) && step.minutes >= 0 ? step.minutes : null,
        cost: Number.isFinite(step.cost) && step.cost >= 0 ? step.cost : null }));
    const available = new Map(resources.filter(resource => resource?.shared === true && resource.available === true &&
      clean(resource.id) && clean(resource.evidenceRef) && clean(resource.kind) &&
      Date.parse(resource.verifiedAt) <= now && Date.parse(resource.availableUntil) > now)
      .map(resource => [resource.kind, resource.id]));
    const offered = new Set([...people.values()].flatMap(person => [...person.capabilities]));
    const teamFits = new Map();
    function fitsTeam(capabilities) {
      const gaps = [...new Set([...requiredCapabilities, ...capabilities])].sort();
      if (!gaps.length) return true;
      const key = JSON.stringify(gaps);
      if (!teamFits.has(key)) {
        const options = [...people].map(([id, person]) => ({
          id, covers: gaps.filter(gap => person.capabilities.has(gap))
        }));
        const team = gaps.length <= 12 ? improveCoverage(options, gaps, 0, teamLimit) : null;
        teamFits.set(key, Boolean(team && new Set(team.flatMap(person => person.covers)).size === gaps.length));
      }
      return teamFits.get(key);
    }
    const constraints = objective.constraints || {};
    const within = (limit, estimate, total) => !Number.isFinite(limit) || (estimate !== null && total + estimate <= limit);

    // Walk backward from requested outputs so unrelated steps cannot consume
    // the bounded search budget. Walk forward to require evidence for inputs.
    const relevant = new Set(goals);
    for (let depth = 0; depth < 4; depth++) {
      for (const step of usable) {
        if (relevant.has(step.produces)) step.needs.forEach(item => relevant.add(item));
      }
    }
    const candidates = usable.filter(step => relevant.has(step.produces));
    const origin = { sequence: [], supplies: new Set(available.keys()), minutes: 0, cost: 0 };
    const queue = [origin];
    let best = origin;
    let bestFits = fitsTeam([]);
    const seenStates = new Set();
    const coverage = state => goals.filter(goal => state.supplies.has(goal)).length;
    for (let cursor = 0; cursor < queue.length && queue.length < 256; cursor++) {
      const state = queue[cursor];
      if (state.sequence.length === 4 || coverage(state) === goals.length) continue;
      for (const step of candidates) {
        if (queue.length >= 256) break;
        if (state.supplies.has(step.produces) || !step.needs.every(item => state.supplies.has(item)) ||
            !step.capabilities.every(skill => offered.has(skill)) ||
            !within(constraints.maxMinutes, step.minutes, state.minutes) ||
            !within(constraints.maxCost, step.cost, state.cost)) continue;
        const next = { sequence: state.sequence.concat(step), supplies: new Set([...state.supplies, step.produces]),
          cost: state.cost + (step.cost || 0), minutes: state.minutes + (step.minutes || 0) };
        const neededCapabilities = [...new Set(next.sequence.flatMap(item => item.capabilities))].sort();
        const stateKey = JSON.stringify([[...next.supplies].sort(), neededCapabilities, next.cost, next.minutes]);
        if (seenStates.has(stateKey)) continue;
        seenStates.add(stateKey);
        queue.push(next);
        const nextCoverage = coverage(next);
        const bestCoverage = coverage(best);
        if (nextCoverage < bestCoverage) continue;
        const nextFits = fitsTeam(neededCapabilities);
        if (nextCoverage > bestCoverage || (nextFits && !bestFits) ||
            (nextFits === bestFits && nextCoverage < goals.length && next.sequence.length > best.sequence.length)) {
          best = next;
          bestFits = nextFits;
        }
      }
    }
    const missingOutputs = goals.filter(goal => !best.supplies.has(goal));
    const relevantSteps = candidates.filter(step => missingOutputs.includes(step.produces));
    return {
      steps: best.sequence,
      sourceResources: [...new Set(best.sequence.flatMap(step => step.needs)
        .concat(goals).filter(item => available.has(item)))].map(kind => ({ kind, id: available.get(kind) })),
      missingOutputs,
      unmetInputs: [...new Set(relevantSteps.flatMap(step => step.needs).filter(item => !best.supplies.has(item)))],
      unmetCapabilities: [...new Set(relevantSteps.flatMap(step => step.capabilities).filter(skill => !offered.has(skill)))],
      unknownOrOverLimit: relevantSteps.some(step => !within(constraints.maxMinutes, step.minutes, best.minutes) ||
        !within(constraints.maxCost, step.cost, best.cost))
    };
  }

  function compose(input, { enabled = false, now = Date.now() } = {}) {
    if (enabled !== true || !input || !Number.isFinite(now)) return null;
    const objective = input.objective;
    if (objective?.shared !== true || !clean(objective.id) || !clean(objective.description)) return null;
    if (!['project', 'organization', 'aspiration'].includes(objective.kind) || terms(objective.outputs).size > 4) return null;
    const reusableAssets = (Array.isArray(input.outcomes) ? input.outcomes : []).slice(0, 100)
      .filter(outcome => outcome?.confirmed === true && outcome.reuseAuthorized === true &&
        ['asset', 'capability'].includes(outcome.type) && Array.isArray(outcome.authorizedObjectives) &&
        outcome.authorizedObjectives.includes(objective.id));
    const resources = (Array.isArray(input.resources) ? input.resources : []).slice(0, 100);
    const needs = (Array.isArray(input.needs) ? input.needs : []).filter(need =>
      need?.shared === true && need.objectiveId === objective.id && clean(need.description));
    const requiredCapabilities = [...terms([...(Array.isArray(objective.capabilityGaps) ? objective.capabilityGaps : []),
      ...needs.flatMap(need => Array.isArray(need.capabilities) ? need.capabilities : [])])];
    const maxPeople = objective.constraints?.maxParticipants;
    const teamLimit = Number.isInteger(maxPeople) && maxPeople > 0 ? Math.min(maxPeople, 4) : 4;
    const people = sharedPeople(input.participants);
    const development = develop(input, objective, [...reusableAssets, ...resources], requiredCapabilities, people, teamLimit, now);
    const gaps = [...new Set([...requiredCapabilities,
      ...(development?.steps.flatMap(step => step.capabilities) || [])])].sort();
    if ((!gaps.length && !development) || gaps.length > 12) return null;

    const options = [...people].map(([id, person]) => ({
      id, ...person, covers: gaps.filter(skill => person.capabilities.has(skill))
    })).filter(person => person.covers.length || person.aspirations.length);

    // Prefer coverage and smaller teams. Aspirations affect the explanation,
    // never eligibility or a score about the person.
    const team = [];
    const remaining = new Set(gaps);
    while (team.length < teamLimit && remaining.size) {
      const ranked = options.map(person => ({
        person, added: person.covers.filter(skill => remaining.has(skill))
      })).filter(entry => entry.added.length)
        .sort((a, b) => b.added.length - a.added.length || a.person.id.localeCompare(b.person.id));
      if (!ranked.length) break;
      const { person, added } = ranked[0];
      team.push({ id: person.id, capabilities: added, aspirations: person.aspirations });
      for (const skill of added) remaining.delete(skill);
    }
    if (!team.length && objective.kind !== 'aspiration' && !development) return null;

    // Search alternative teams only when the fast path leaves gaps. At most
    // 2^12 coverage states are retained, each storing up to four people.
    if (remaining.size) {
      const alternative = improveCoverage(options, gaps, gaps.length - remaining.size, teamLimit);
      if (alternative) {
        team.length = 0;
        for (const gap of gaps) remaining.add(gap);
        for (const person of alternative) {
          const added = person.covers.filter(gap => remaining.delete(gap));
          team.push({ id: person.id, capabilities: added, aspirations: person.aspirations });
        }
      }
    }

    const provided = new Set(team.flatMap(person => person.capabilities));
    if (team.length < teamLimit) {
      const learner = options.filter(person => !team.some(member => member.id === person.id) &&
        person.aspirations.some(skill => provided.has(skill)))
        .sort((a, b) => a.id.localeCompare(b.id))[0];
      if (learner) team.push({ id: learner.id, capabilities: [], aspirations: learner.aspirations.filter(skill => provided.has(skill)) });
    }
    const participantReasons = team.map(person => ({
      id: person.id,
      contribution: person.capabilities,
      learningPossibilities: person.aspirations.filter(skill =>
        team.some(peer => peer.id !== person.id && people.get(peer.id).capabilities.has(skill)))
    }));
    const requiredResources = terms([...(Array.isArray(objective.resources) ? objective.resources : []),
      ...needs.flatMap(need => Array.isArray(need.resources) ? need.resources : [])]);
    const verifiedResources = [];
    for (const resource of [...reusableAssets, ...resources]) {
      const checked = Date.parse(resource?.verifiedAt);
      const expiry = Date.parse(resource?.availableUntil);
      if (resource?.shared !== true || resource.available !== true || !clean(resource.id) ||
          !clean(resource.evidenceRef) || !(checked <= now && expiry > now) ||
          !requiredResources.has(resource.kind)) continue;
      requiredResources.delete(resource.kind);
      const evidence = { id: resource.id, kind: resource.kind, evidenceRef: resource.evidenceRef };
      if (reusableAssets.includes(resource)) evidence.sourceOutcomeId = resource.id;
      verifiedResources.push(evidence);
    }

    const authorizedReferences = (Array.isArray(input.authorizedReferences) ? input.authorizedReferences : [])
      .slice(0, 50).filter(reference => reference?.objectiveId === objective.id &&
        reference.confirmed === true && clean(reference.id) &&
        ['asset', 'capability'].includes(reference.kind) && Date.parse(reference.expiresAt) > now)
      .map(reference => ({ id: reference.id, kind: reference.kind }));
    const missing = { capabilities: [...remaining], resources: [...requiredResources].sort() };
    const blocked = missing.capabilities.length > 0 || missing.resources.length > 0 ||
      Boolean(development?.missingOutputs.length);
    const firstAction = blocked
      ? { action: 'Verify one missing prerequisite', item: missing.capabilities[0] || missing.resources[0] ||
        development?.unmetInputs[0] || development?.unmetCapabilities[0] || development?.missingOutputs[0] }
      : development?.steps.length
        ? { action: 'Ask the proposed collaborators to review this first step', item: development.steps[0].action }
      : authorizedReferences.length
        ? { action: 'Ask the collaborators to verify whether the authorized prior outcome can help with one small trial', item: objective.description }
        : { action: 'Ask the prospective participants to review and agree on one small trial', item: objective.description };
    return {
      status: 'proposal', objective: { id: objective.id, kind: objective.kind, description: objective.description },
      sharedNeeds: needs.map(need => need.description), team, participantReasons, verifiedResources, authorizedReferences, development, missing,
      feasibility: blocked ? 'prerequisites_missing' : 'ready_to_discuss',
      explanation: 'The proposed team covers ' + (gaps.length - remaining.size) + ' of ' + gaps.length +
        ' explicitly listed capability gaps. Availability and commitments still need confirmation.',
      firstAction
    };
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { compose };
  else root.HPOECompose = Object.freeze({ compose });
})(globalThis);
