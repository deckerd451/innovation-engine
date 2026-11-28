'use strict';

const { createHash } = require('node:crypto');
const { outcomeFollowUp } = require('../assets/js/hpoe-collaboration');

const suiteVersion = 'private-pair-follow-up-v1';

const defaults = {
  garden: 'Ask the site contact about permission and water access.',
  workshop: 'Ask a learner to try the beginner exercise.',
  guide: 'Verify another public resource with its provider.'
};

const cases = [
  { id: 'missing', pathway: 'garden', expected: 'baseline' },
  { id: 'unconfirmed-asset', pathway: 'guide', outcome: { kind: 'asset', confirmed: false }, expected: 'baseline' },
  { id: 'inconsistent-reuse', pathway: 'workshop', outcome: { kind: 'capability', confirmed: false, joint_reuse: true }, expected: 'baseline' },
  { id: 'unsupported-kind', pathway: 'garden', outcome: { kind: 'ordinary-task', confirmed: true, joint_reuse: true }, expected: 'baseline' },
  { id: 'unconfirmed-string', pathway: 'workshop', outcome: { kind: 'asset', confirmed: 'true', joint_reuse: true }, expected: 'baseline' },
  { id: 'asset-ready-for-trial', pathway: 'guide', outcome: { kind: 'asset', confirmed: true }, expected: 'asset-trial' },
  { id: 'asset-one-report', pathway: 'garden', outcome: { kind: 'asset', confirmed: true, own_reuse: true }, expected: 'asset-trial' },
  { id: 'capability-ready-for-trial', pathway: 'workshop', outcome: { kind: 'capability', confirmed: true }, expected: 'capability-trial' },
  { id: 'capability-one-report', pathway: 'guide', outcome: { kind: 'capability', confirmed: true, own_reuse: true }, expected: 'capability-trial' },
  { id: 'asset-two-reports', pathway: 'garden', outcome: { kind: 'asset', confirmed: true, joint_reuse: true }, expected: 'asset-documentation' },
  { id: 'capability-two-reports', pathway: 'workshop', outcome: { kind: 'capability', confirmed: true, joint_reuse: true }, expected: 'capability-practice' }
];

const phaseCriteria = [
  ['asset-trial', /\b(?:try|test|trial)\b/i, /\basset\b/i],
  ['capability-trial', /\b(?:apply|try|test)\b/i, /\bcapability\b/i],
  ['asset-documentation', /\b(?:write down|document|record)\b/i, /\basset\b/i],
  ['capability-practice', /\b(?:exercise|practice activity)\b/i, /\b(?:practice|practise|training)\b/i]
];

// Compare action phases, so editorial changes need not match an exact string.
function classify(action, fallback) {
  if (typeof action !== 'string' || !action.trim()) return 'missing-action';
  if (action === fallback) return 'baseline';
  const matches = phaseCriteria.filter(([, actionType, target]) => actionType.test(action) && target.test(action));
  return matches.length === 1 ? matches[0][0] : 'unclassified-action';
}

function evaluate({ version, decide }) {
  const results = cases.map(({ id, pathway, outcome, expected }) => {
    const fallback = defaults[pathway];
    const actual = classify(decide(fallback, outcome ? { ...outcome } : undefined), fallback);
    return { id, pathway, expected, actual, aligned: actual === expected };
  });
  return {
    version,
    baselineCasesAligned: results.filter(result => result.expected === 'baseline' && result.aligned).length,
    adaptiveCasesAligned: results.filter(result => result.expected !== 'baseline' && result.aligned).length,
    prematureAdaptations: results.filter(result => result.expected === 'baseline' && result.actual !== 'baseline').length,
    results
  };
}

function compare() {
  return {
    suiteVersion,
    evidence: 'fixed fictional cases',
    measures: 'follow-up phase alignment only',
    baseline: evaluate({ version: 'static-follow-up@1a02e506', decide: fallback => fallback }),
    candidate: evaluate({
      version: 'checked-out-follow-up@' + createHash('sha256').update(outcomeFollowUp.toString()).digest('hex').slice(0, 12),
      decide: outcomeFollowUp
    })
  };
}

if (require.main === module) process.stdout.write(JSON.stringify(compare(), null, 2) + '\n');
module.exports = { compare, evaluate };
