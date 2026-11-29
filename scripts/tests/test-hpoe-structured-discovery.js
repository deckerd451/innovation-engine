#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const { compose } = require('../../assets/js/hpoe-compose');
const now = Date.parse('2026-11-28T00:00:00Z');
const cases = [
  ['economic-security', 'Compare two realistic routes to a shift', 'shift checklist', 'transit timetable',
    'shift planning', 'route research', 'practice interview', 'commute scenarios', 'shift trial plan'],
  ['education', 'Try a bilingual practice lesson', 'lesson outline', 'terminology glossary',
    'lesson design', 'translation', 'facilitation', 'translated lesson', 'practice lesson'],
  ['entrepreneurship', 'Test a small quote for a new service', 'interview guide', 'cost worksheet',
    'customer research', 'cost estimation', 'sales practice', 'test brief', 'trial quote'],
  ['creative-development', 'Prototype an accessible audio exhibition', 'sound library', 'consent checklist',
    'sound editing', 'access review', 'exhibition design', 'reviewed sound excerpt', 'exhibition prototype'],
  ['community-contribution', 'Trial a neighborhood repair exchange', 'repair checklist', 'venue access notes',
    'repair planning', 'venue coordination', 'community facilitation', 'reviewed repair activity', 'exchange trial']
];

let directCovered = 0;
let fixedOrderCovered = 0;
let discovered = 0;
for (const [id, description, priorA, priorB, skillA, skillB, skillC, intermediate, output] of cases) {
  const objective = { id, kind: 'aspiration', shared: true, description, outputs: [output],
    constraints: { maxCost: 10, maxMinutes: 60, maxParticipants: 3 } };
  const participants = [
    { id: 'a', shared: true, capabilities: [skillA], aspirations: [skillB] },
    { id: 'b', shared: true, capabilities: [skillB], aspirations: [skillC] },
    { id: 'c', shared: true, capabilities: [skillC] },
    { id: 'private', shared: false, capabilities: [skillA, skillB, skillC] }
  ];
  const outcomes = [priorA, priorB].map((kind, index) => ({
    id: id + '-prior-' + index, kind, type: 'asset', confirmed: true, reuseAuthorized: true,
    authorizedObjectives: [id], shared: true, available: true, evidenceRef: 'synthetic-attestation',
    verifiedAt: '2026-11-27', availableUntil: '2026-11-29'
  }));
  // The producer is intentionally listed after the step that needs its output.
  const developmentSteps = [
    { id: 'final', objectiveId: id, shared: true, action: 'Review and try ' + output,
      requires: [intermediate, priorB], produces: output, capabilities: [skillC], minutes: 20, cost: 5 },
    { id: 'prep', objectiveId: id, shared: true, action: 'Prepare ' + intermediate,
      requires: [priorA], produces: intermediate, capabilities: [skillA, skillB], minutes: 20, cost: 5 }
  ];
  const input = { objective, participants, outcomes, developmentSteps,
    needs: [{ shared: true, objectiveId: id, description: 'Review with another collaborator' }] };

  // Conventional baseline checks for one directly available output. The
  // non-adaptive baseline attempts the supplied order once, without replanning.
  directCovered += Number(outcomes.some(outcome => outcome.kind === output));
  for (const ordered of [developmentSteps, [...developmentSteps].reverse()]) {
    const fixedSupplies = new Set(outcomes.map(outcome => outcome.kind));
    for (const step of ordered) {
      if (step.requires.every(item => fixedSupplies.has(item))) fixedSupplies.add(step.produces);
    }
    fixedOrderCovered += Number(fixedSupplies.has(output));
    const tested = compose({ ...input, developmentSteps: ordered }, { enabled: true, now });
    discovered += Number(!tested.development.missingOutputs.length);
  }

  const plan = compose(input, { enabled: true, now });
  assert.equal(plan.feasibility, 'ready_to_discuss', id);
  assert.deepEqual(plan.development.steps.map(step => step.id), ['prep', 'final']);
  assert.deepEqual(plan.development.sourceResources.map(resource => resource.kind), [priorA, priorB]);
  assert.deepEqual(plan.team.map(person => person.id), ['a', 'b', 'c']);
  assert.deepEqual(plan.participantReasons.find(person => person.id === 'b').learningPossibilities, [skillC]);
  assert.equal(plan.firstAction.item, 'Prepare ' + intermediate);
  assert.equal(plan.verifiedResources.length, 0, 'proposed outputs are never verified resources');

  for (const restriction of [
    { reuseAuthorized: false }, { authorizedObjectives: ['other'] }, { confirmed: false },
    { availableUntil: '2026-11-28' }, { available: false }
  ]) {
    const blocked = compose({ ...input, outcomes: [outcomes[0], { ...outcomes[1], ...restriction }] },
      { enabled: true, now });
    assert.equal(blocked.feasibility, 'prerequisites_missing');
    assert.deepEqual(blocked.development.missingOutputs, [output]);
    assert.ok(blocked.development.unmetInputs.includes(priorB));
  }
  const overBudget = compose({ ...input, objective: { ...objective, constraints: { maxCost: 5 } } },
    { enabled: true, now });
  assert.equal(overBudget.feasibility, 'prerequisites_missing');
  assert.equal(overBudget.development.unknownOrOverLimit, true);
  const shortTeam = compose({ ...input, objective: { ...objective, constraints: { maxParticipants: 2 } } },
    { enabled: true, now });
  assert.ok(shortTeam.missing.capabilities.length);
  assert.equal(shortTeam.feasibility, 'prerequisites_missing');
  const unavailable = compose({ ...input, participants: participants.map(person =>
    person.id === 'c' ? { ...person, available: false } : person) }, { enabled: true, now });
  assert.ok(unavailable.development.unmetCapabilities.includes(skillC));
  assert.equal(unavailable.feasibility, 'prerequisites_missing');
}
assert.deepEqual([directCovered, fixedOrderCovered, discovered], [0, 5, 10]);
console.log('Synthetic output reachability: direct matching 0/5, fixed-order planning 5/10, bounded discovery 10/10 across both input orders');

const alternative = compose({
  objective: { id: 'alternative', kind: 'aspiration', shared: true, description: 'Try a demo',
    outputs: ['demo'], constraints: { maxParticipants: 2 } },
  participants: ['draft', 'review', 'present'].map(skill => ({
    id: skill, shared: true, capabilities: [skill]
  })),
  developmentSteps: [
    { id: 'large', action: 'Use a larger team', capabilities: ['draft', 'review', 'present'] },
    { id: 'small', action: 'Try a small demo', capabilities: ['draft', 'review'] }
  ].map(step => ({ ...step, objectiveId: 'alternative', shared: true, produces: 'demo' }))
}, { enabled: true, now });
assert.deepEqual(alternative.development.steps.map(step => step.id), ['small']);
assert.equal(alternative.feasibility, 'ready_to_discuss');

assert.equal(compose({
  objective: { id: 'oversized', kind: 'aspiration', shared: true, description: 'Try five outputs',
    outputs: ['a', 'b', 'c', 'd', 'e'], capabilityGaps: ['planning'] },
  participants: [{ id: 'a', shared: true, capabilities: ['planning'] }]
}, { enabled: true, now }), null, 'a bounded planner must not silently discard requested outputs');

const { composeScopedDiscovery } = require('../../assets/js/hpoe-collaboration');
const scoped = {
  scope_id: 'test-scope', revision: 'revision', approved_at: '2026-11-27', expires_at: '2026-11-29',
  input: { aspiration: 'Try a lesson', outputs: ['trial'], capabilities: [], resources: ['worksheet'],
    availableResources: [], constraints: { maxMinutes: 30, maxParticipants: 2 },
    steps: [{ action: 'Demonstrate the method', produces: 'trial', requires: ['worksheet'],
      capabilities: ['teaching','planning'], minutes: 20 }] },
  participant_capabilities: [{own: true, skills: ['teaching']}, {own: false, skills: ['planning']}],
  scoped_outcomes: [{kind: 'worksheet', transferId: 'approved-grant', outcomeKind: 'capability', expiresAt: '2026-11-29'}]
};
const scopedPlan = composeScopedDiscovery('test-scope', scoped, [], compose, now);
assert.equal(scopedPlan.feasibility, 'ready_to_discuss');
assert.equal(scopedPlan.firstAction.item, 'Demonstrate the method');
assert.equal(scopedPlan.development.sourceResources[0].id, 'approved-grant');
assert.equal(composeScopedDiscovery('other-scope', scoped, [], compose, now), null);
assert.equal(composeScopedDiscovery('test-scope', { ...scoped, approved_at: null }, [], compose, now), null);
const expiredGrant = composeScopedDiscovery('test-scope', {
  ...scoped, scoped_outcomes: scoped.scoped_outcomes.map(item => ({...item, expiresAt: '2026-11-28'}))
}, [], compose, now);
assert.equal(expiredGrant.feasibility, 'prerequisites_missing');
assert.equal(expiredGrant.development.steps.length, 0);
