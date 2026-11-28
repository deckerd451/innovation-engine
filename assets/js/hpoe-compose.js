// Experimental planner. Callers supply permission-filtered facts; the planner
// neither discovers private records nor makes commitments.
(function (root) {
  'use strict';
  const clean = value => typeof value === 'string' ? value.trim() : '';
  const terms = value => new Set((Array.isArray(value) ? value : []).map(clean).filter(Boolean));

  function improveCoverage(options, gaps, incumbentCoverage) {
    const upperBound = options.map(person => person.covers.length).sort((a, b) => b - a)
      .slice(0, 4).reduce((sum, count) => sum + count, 0);
    if (upperBound <= incumbentCoverage) return undefined;
    const bits = new Map(gaps.map((gap, index) => [gap, 1 << index]));
    const teams = new Map([[0, []]]);
    options = [...options].sort((a, b) => a.id.localeCompare(b.id));
    for (const person of options) {
      const capabilityMask = person.covers.reduce((mask, gap) => mask | bits.get(gap), 0);
      if (!capabilityMask) continue;
      for (const [coverage, selected] of [...teams]) {
        if (selected.length === 4) continue;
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

  function compose(input, { enabled = false, now = Date.now() } = {}) {
    if (enabled !== true || !input || !Number.isFinite(now)) return null;
    const objective = input.objective;
    if (objective?.shared !== true || !clean(objective.id) || !clean(objective.description)) return null;
    if (objective.kind !== 'project' && objective.kind !== 'organization') return null;

    const needs = (Array.isArray(input.needs) ? input.needs : []).filter(need =>
      need?.shared === true && need.objectiveId === objective.id && clean(need.description));
    const gaps = [...terms([...(Array.isArray(objective.capabilityGaps) ? objective.capabilityGaps : []),
      ...needs.flatMap(need => Array.isArray(need.capabilities) ? need.capabilities : [])])].sort();
    if (!gaps.length || gaps.length > 12) return null;

    const aspirational = new Set(gaps);
    const byId = new Map();
    const seen = new Set();
    for (const person of (Array.isArray(input.participants) ? input.participants : []).slice(0, 50)) {
      if (person?.shared !== true || !clean(person.id)) continue;
      if (seen.has(person.id)) { byId.delete(person.id); continue; }
      seen.add(person.id);
      const capabilities = terms(person.capabilities);
      const aspirations = [...terms(person.aspirations)].filter(skill => aspirational.has(skill));
      const covers = gaps.filter(skill => capabilities.has(skill));
      if (covers.length || aspirations.length) byId.set(person.id, { id: person.id, covers, aspirations });
    }

    // Prefer coverage and smaller teams. Aspirations affect the explanation,
    // never eligibility or a score about the person.
    const team = [];
    const remaining = new Set(gaps);
    const options = [...byId.values()];
    while (team.length < 4 && remaining.size) {
      const ranked = options.map(person => ({
        person, added: person.covers.filter(skill => remaining.has(skill))
      })).filter(entry => entry.added.length)
        .sort((a, b) => b.added.length - a.added.length || a.person.id.localeCompare(b.person.id));
      if (!ranked.length) break;
      const { person, added } = ranked[0];
      team.push({ id: person.id, capabilities: added, aspirations: person.aspirations });
      for (const skill of added) remaining.delete(skill);
    }
    if (!team.length) return null;

    // Search alternative teams only when the fast path leaves gaps. At most
    // 2^12 coverage states are retained, each storing up to four people.
    if (remaining.size) {
      const alternative = improveCoverage(options, gaps, gaps.length - remaining.size);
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
    if (team.length < 4) {
      const learner = options.filter(person => !team.some(member => member.id === person.id) &&
        person.aspirations.some(skill => provided.has(skill)))
        .sort((a, b) => a.id.localeCompare(b.id))[0];
      if (learner) team.push({ id: learner.id, capabilities: [], aspirations: learner.aspirations.filter(skill => provided.has(skill)) });
    }
    const participantReasons = team.map(person => ({
      id: person.id,
      contribution: person.capabilities,
      learningPossibilities: person.aspirations.filter(skill =>
        team.some(peer => peer.id !== person.id && byId.get(peer.id).covers.includes(skill)))
    }));
    const requiredResources = terms([...(Array.isArray(objective.resources) ? objective.resources : []),
      ...needs.flatMap(need => Array.isArray(need.resources) ? need.resources : [])]);
    const verifiedResources = [];
    // A trusted adapter must supply the confirmed record and its reuse scope.
    // Ordinary resource records and reusable outcomes retain distinct provenance.
    const reusableAssets = (Array.isArray(input.outcomes) ? input.outcomes : []).slice(0, 100)
      .filter(outcome => outcome?.confirmed === true && outcome.reuseAuthorized === true &&
        outcome.type === 'asset' && Array.isArray(outcome.authorizedObjectives) &&
        outcome.authorizedObjectives.includes(objective.id));
    const resources = (Array.isArray(input.resources) ? input.resources : []).slice(0, 100);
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
    const blocked = missing.capabilities.length > 0 || missing.resources.length > 0;
    const firstAction = blocked
      ? { action: 'Verify one missing prerequisite', item: missing.capabilities[0] || missing.resources[0] }
      : authorizedReferences.length
        ? { action: 'Ask the collaborators to verify whether the authorized prior outcome can help with one small trial', item: objective.description }
        : { action: 'Ask the prospective participants to review and agree on one small trial', item: objective.description };
    return {
      status: 'proposal', objective: { id: objective.id, kind: objective.kind, description: objective.description },
      sharedNeeds: needs.map(need => need.description), team, participantReasons, verifiedResources, authorizedReferences, missing,
      feasibility: blocked ? 'prerequisites_missing' : 'ready_to_discuss',
      explanation: 'The proposed team covers ' + (gaps.length - remaining.size) + ' of ' + gaps.length +
        ' explicitly listed capability gaps. Availability and commitments still need confirmation.',
      firstAction
    };
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { compose };
  else root.HPOECompose = Object.freeze({ compose });
})(globalThis);
