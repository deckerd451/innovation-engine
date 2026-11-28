#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const { compose } = require('../../assets/js/hpoe-compose');
const now = Date.parse('2026-11-26T00:00:00Z');
const objective = { id:'garden', shared:true, kind:'organization', description:'Trial community growing beds', capabilityGaps:['growing','coordination'] };
const needs = [{ shared:true, objectiveId:'garden', description:'Accessible growing space', capabilities:['access design'], resources:['space','water'] },
  { shared:false, objectiveId:'garden', description:'private', capabilities:['private skill'], resources:['private resource'] }];
const participants = [
  { id:'a', shared:true, capabilities:['growing'], aspirations:['coordination'] },
  { id:'b', shared:true, capabilities:['access design'] },
  { id:'c', shared:true, capabilities:['coordination'] },
  { id:'d', shared:false, capabilities:['growing','access design','coordination'] },
  { id:'e', shared:true, aspirations:['growing'] }
];
const resources = [
  { id:'space', kind:'space', shared:true, available:true, evidenceRef:'provider-review:space', verifiedAt:'2026-11-25', availableUntil:'2026-11-27' },
  { id:'old-water', kind:'water', shared:true, available:true, evidenceRef:'provider-review:old', verifiedAt:'2026-11-20', availableUntil:'2026-11-26' },
  { id:'unknown-water', kind:'water', shared:true, available:true, availableUntil:'2026-11-27' }
];
const input = { objective, needs, participants, resources };
assert.equal(compose(input, { now }), null);
const plan = compose(input, { enabled:true, now });
assert.deepEqual(plan.team.map(p=>p.id), ['a','b','c','e']);
assert.deepEqual(plan.team[0].aspirations, ['coordination']);
assert.deepEqual(plan.team[3], { id:'e', capabilities:[], aspirations:['growing'] });
assert.deepEqual(plan.sharedNeeds, ['Accessible growing space']);
assert.deepEqual(plan.missing, { capabilities:[], resources:['water'] });
assert.equal(plan.feasibility, 'prerequisites_missing');
assert.equal(plan.firstAction.item, 'water');
assert.equal(plan.verifiedResources.length, 1);
assert.equal(plan.status, 'proposal');
assert.equal(compose({...input, objective:{...objective,shared:false}}, {enabled:true,now}), null);
assert.equal(compose({...input, participants:[participants[3]]}, {enabled:true,now}), null);
const complete = compose({ ...input, objective:{...objective,kind:'project'}, resources:resources.concat({
  ...resources[0], id:'water', kind:'water', evidenceRef:'provider-review:water'
}) }, {enabled:true,now});
assert.equal(complete.feasibility, 'ready_to_discuss');
assert.match(complete.explanation, /commitments still need confirmation/);
for (const [id, capability, asset] of [
  ['market', 'cost estimation', 'pricing worksheet'],
  ['class', 'lesson design', 'practice exercise'],
  ['venture', 'customer interviews', 'interview guide'],
  ['studio', 'audio editing', 'sound library'],
  ['neighborhood', 'site assessment', 'site checklist']
]) {
  const caseInput = {
    objective: { id, shared: true, kind: 'project', description: id, capabilityGaps: [capability], resources: [asset] },
    participants: [
      { id: 'provider', shared: true, capabilities: [capability] },
      { id: 'learner', shared: true, aspirations: [capability] }
    ],
    outcomes: [{
      id: 'source-' + id, type: 'asset', kind: asset, shared: true, confirmed: true, reuseAuthorized: true,
      authorizedObjectives: [id], available: true, evidenceRef: 'synthetic:attestation',
      verifiedAt: '2026-11-25', availableUntil: '2026-11-27'
    }]
  };
  const result = compose(caseInput, { enabled: true, now });
  assert.equal(result.feasibility, 'ready_to_discuss');
  assert.equal(result.verifiedResources[0].sourceOutcomeId, 'source-' + id);
  assert.deepEqual(result.participantReasons.find(person => person.id === 'learner').learningPossibilities, [capability]);
  for (const override of [{ confirmed: false }, { reuseAuthorized: false }, { authorizedObjectives: ['different'] },
    { shared: false }, { availableUntil: '2026-11-26' }]) {
    const restricted = compose({ ...caseInput, outcomes: [{ ...caseInput.outcomes[0], ...override }] }, { enabled: true, now });
    assert.deepEqual(restricted.missing.resources, [asset]);
    assert.deepEqual(restricted.verifiedResources, []);
  }
}

const overlapping = compose({
  objective: { id: 'class', shared: true, kind: 'project', description: 'Prepare a class',
    capabilityGaps: ['teaching', 'planning', 'coordination'] },
  participants: [
    { id: 'a', shared: true, capabilities: ['teaching', 'planning'], aspirations: ['teaching'] },
    { id: 'b', shared: true, capabilities: ['teaching', 'coordination'] }
  ]
}, { enabled: true, now });
assert.deepEqual(overlapping.team[1].capabilities, ['coordination']);
assert.deepEqual(overlapping.participantReasons[0].learningPossibilities, ['teaching']);

const coverageGaps = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const limitedTeam = compose({
  objective: { id: 'venture', kind: 'project', shared: true, description: 'Test a venture',
    capabilityGaps: coverageGaps },
  participants: [
    ['a', 'b', 'd', 'e'], ['a', 'b', 'c'], ['d', 'e', 'f'], ['g'], ['h']
  ].map((capabilities, index) => ({ id: String(index), shared: true, capabilities }))
}, { enabled: true, now });
assert.deepEqual(limitedTeam.team.map(person => person.id), ['1', '2', '3', '4']);
assert.deepEqual(limitedTeam.missing.capabilities, []);
assert.equal(limitedTeam.feasibility, 'ready_to_discuss');

console.log('HPOE compositional evidence, reuse scope, abstention and feasibility checks passed');


const { scopedTransferReferences, composeFollowOn } = require('../../assets/js/hpoe-collaboration');
const incoming = {
  direction: 'incoming', target_scope: 'target', source_confirmed: true, outcome_kind: 'asset',
  transfer_id: 'grant', expires_at: '2099-01-01', description: 'private description'
};
const authorized = scopedTransferReferences('target', [incoming,
  { ...incoming, direction: 'outgoing' }, { ...incoming, target_scope: 'other' },
  { ...incoming, source_confirmed: false }, { ...incoming, expires_at: '2000-01-01' }]);
assert.equal(authorized.length, 1);
assert.equal(Object.hasOwn(authorized[0], 'description'), false);
const followOn = composeFollowOn('workshop', ['JavaScript'], [{ profile_id: 'peer', skills: ['Teaching'] }],
  compose, authorized, 'target');
assert.deepEqual(followOn.team.map(person => person.id).sort(), ['peer', 'self']);
assert.deepEqual(followOn.authorizedReferences, [{ id: 'grant', kind: 'asset' }]);
assert.equal(followOn.verifiedResources.length, 0, 'reuse permission does not establish real availability');
assert.deepEqual(composeFollowOn('workshop', ['JavaScript'], [], compose, authorized, 'other').authorizedReferences, []);
