'use strict';

// Preregistered evaluation protocol for real developmental outcomes:
// machine-readable plan plus the analysis functions it names. Nothing here
// reads real data. Methods are validated on simulated units with known truth
// in scripts/tests/test-hpoe-learning-protocol.js; that validation is about
// the estimators, not about people. See docs/HPOE_REAL_OUTCOME_PROTOCOL.md.

const { createHmac } = require('node:crypto');
const { digest, wilson, zFor, rng, round } = require('./common');

const PROTOCOL = Object.freeze({
  id: 'hpoe-real-outcome-protocol/v1',
  status: 'draft-unfrozen',
  question: 'Among consenting pilot members, does a candidate orchestration strategy that passed offline validation increase jointly reported reuse of independently confirmed outcomes, without increasing declines or harming any recipe, compared with the active strategy?',
  population: 'Pilot members where both members of the proposed pair hold valid learning consent before the proposal is generated. Designated synthetic accounts are excluded.',
  unit: 'proposal (one generated invitation), clustered by initiator pseudonym',
  arms: { control: 'active production composition strategy', candidate: 'single offline-validated strategy, fixed version recorded before enrolment' },
  assignment: '1:1 concealed assignment by keyed HMAC of the proposal reference, computed at proposal time; key held by the operator; stratified analysis by recipe',
  primaryEndpoint: 'jointly reported reuse of an independently confirmed outcome within 30 days of acceptance (binary; a PROXY for development)',
  secondaryEndpoints: ['independent outcome confirmation within 30 days', 'joint action confirmation', 'decline (burden)', 'follow-on reuse in a distinct collaboration within 60 days'],
  excludedEndpoints: ['invitations', 'acceptances', 'sessions', 'clicks', 'proposal counts'],
  estimand: 'intention-to-treat risk difference (candidate minus control) over all randomized consented proposals, including declined ones',
  sampleSize: { controlRate: 0.10, minimumImportantDifference: 0.08, alpha: 0.05, power: 0.8, designEffect: 1.2 },
  // Enrolment must also power the burden guardrail, not just the primary.
  declineNonInferiority: { assumedDeclineRate: 0.30, margin: 0.08, alpha: 0.05, power: 0.8, designEffect: 1.2 },
  interim: { at: 0.5, harmOnly: true, harmRule: 'stop if decline-rate difference lower bound > 0.10 or primary difference upper bound < 0 at alpha 0.001' },
  privacy: { minimumCell: 10, aggregatesOnly: true, snapshot: 'ephemeral, consent-filtered, pseudonymous', content: 'none' },
  withdrawal: 'withdrawn units are removed; per-arm counts are reported; Manski bounds treat withdrawn units as worst and best case',
  confounding: 'randomization for the primary analysis; legacy unattributed episodes only in hypothesis-generating IPW analyses with E-values',
  validation: 'operator runs the frozen analysis on a snapshot with a recorded hash; an independent validator reruns the same code on the same snapshot and must match the report hash',
  decisionRule: 'candidate-supported-for-release-review only if primary lower bound > 0, decline difference upper bound < 0.08, no recipe with difference upper bound < -0.10, withdrawal bounds exclude harm, and validation matches; production promotion remains a separate human-reviewed release',
  analysisFunctions: ['assignArm', 'sampleSizeTwoProportions', 'sampleSizeNonInferiority', 'requiredEnrolment', 'analyzeITT', 'withdrawalBounds', 'ipwRiskDifference', 'eValue', 'decide']
});

const protocolHash = (protocol = PROTOCOL) => digest(protocol);

function assertFrozen(recordedHash, protocol = PROTOCOL) {
  if (protocol.status !== 'frozen') throw new Error('Protocol is not frozen; real-outcome analysis is disabled');
  if (recordedHash !== protocolHash(protocol)) throw new Error('Protocol differs from the recorded preregistration');
}

function assignArm(proposalRef, key) {
  if (typeof key !== 'string' || key.length < 32) throw new TypeError('assignment key of at least 32 characters required');
  if (typeof proposalRef !== 'string' || !proposalRef) throw new TypeError('proposalRef required');
  const value = parseInt(createHmac('sha256', key).update(PROTOCOL.id + ':' + proposalRef).digest('hex').slice(0, 8), 16) / 2 ** 32;
  return value < 0.5 ? 'candidate' : 'control';
}

function sampleSizeTwoProportions({ controlRate, minimumImportantDifference, alpha, power, designEffect = 1 }) {
  const p0 = controlRate, p1 = controlRate + minimumImportantDifference, pBar = (p0 + p1) / 2;
  const za = zFor(alpha), zb = zFor(2 * (1 - power));
  const n = Math.pow(za * Math.sqrt(2 * pBar * (1 - pBar)) + zb * Math.sqrt(p0 * (1 - p0) + p1 * (1 - p1)), 2) / Math.pow(p1 - p0, 2);
  return { perArm: Math.ceil(n * designEffect), unadjustedPerArm: Math.ceil(n) };
}

// Non-inferiority on a rate with no true difference (two-sided interval upper
// bound must fall below the margin).
function sampleSizeNonInferiority({ assumedDeclineRate: p, margin, alpha, power, designEffect = 1 }) {
  const n = Math.pow(zFor(alpha) + zFor(2 * (1 - power)), 2) * 2 * p * (1 - p) / (margin * margin);
  return { perArm: Math.ceil(n * designEffect), unadjustedPerArm: Math.ceil(n) };
}

function requiredEnrolment(protocol = PROTOCOL) {
  const primary = sampleSizeTwoProportions(protocol.sampleSize).perArm;
  const declines = sampleSizeNonInferiority(protocol.declineNonInferiority).perArm;
  return { perArm: Math.max(primary, declines), primary, declines, drivenBy: declines > primary ? 'decline non-inferiority' : 'primary' };
}

// Newcombe hybrid score interval for a difference of proportions.
function newcombe(s1, n1, s0, n0, alpha = 0.05) {
  const z = zFor(alpha);
  const a = wilson(s1, n1, z), b = wilson(s0, n0, z);
  const d = a.p - b.p;
  return { difference: d, low: d - Math.sqrt((a.p - a.low) ** 2 + (b.high - b.p) ** 2), high: d + Math.sqrt((a.high - a.p) ** 2 + (b.p - b.low) ** 2) };
}

// Cluster bootstrap (resampling initiators) of the risk difference.
function clusterBootstrapRD(units, endpoint, { seed = 7, resamples = 2000, alpha = 0.05 } = {}) {
  const clusters = [...new Set(units.map(u => u.cluster))];
  const byCluster = new Map(clusters.map(c => [c, units.filter(u => u.cluster === c)]));
  const next = rng(seed);
  const diffs = [];
  for (let r = 0; r < resamples; r++) {
    const t = { candidate: [0, 0], control: [0, 0] };
    for (let i = 0; i < clusters.length; i++) {
      for (const u of byCluster.get(clusters[Math.floor(next() * clusters.length)])) { t[u.arm][0] += u[endpoint] ? 1 : 0; t[u.arm][1]++; }
    }
    if (t.candidate[1] && t.control[1]) diffs.push(t.candidate[0] / t.candidate[1] - t.control[0] / t.control[1]);
  }
  diffs.sort((x, y) => x - y);
  return { low: diffs[Math.floor(alpha / 2 * diffs.length)], high: diffs[Math.min(diffs.length - 1, Math.floor((1 - alpha / 2) * diffs.length))] };
}

function withdrawalBounds(units, endpoint) {
  const arms = { candidate: { s: 0, n: 0, w: 0 }, control: { s: 0, n: 0, w: 0 } };
  for (const u of units) {
    const arm = arms[u.arm];
    if (u.withdrawn) { arm.w++; continue; }
    arm.n++; if (u[endpoint]) arm.s++;
  }
  const rate = (arm, fill) => (arm.s + fill * arm.w) / (arm.n + arm.w || 1);
  return {
    withdrawn: { candidate: arms.candidate.w, control: arms.control.w },
    lower: rate(arms.candidate, 0) - rate(arms.control, 1),
    upper: rate(arms.candidate, 1) - rate(arms.control, 0)
  };
}

function suppress(count, minimumCell) { return count < minimumCell ? null : count; }

function analyzeITT(units, { minimumCell = PROTOCOL.privacy.minimumCell, alpha = PROTOCOL.sampleSize.alpha, seed = 7 } = {}) {
  const present = units.filter(u => !u.withdrawn);
  const tally = (arm, key) => present.filter(u => u.arm === arm && (key ? u[key] : true)).length;
  const counts = {};
  for (const arm of ['candidate', 'control']) {
    counts[arm] = { units: suppress(tally(arm), minimumCell), primary: suppress(tally(arm, 'primary'), minimumCell), declined: suppress(tally(arm, 'declined'), minimumCell) };
  }
  const n1 = tally('candidate'), n0 = tally('control');
  if (n1 < minimumCell || n0 < minimumCell) return { suppressed: true, reason: 'arm below minimum cell', counts };
  const primary = newcombe(tally('candidate', 'primary'), n1, tally('control', 'primary'), n0, alpha);
  const declines = newcombe(tally('candidate', 'declined'), n1, tally('control', 'declined'), n0, alpha);
  const cluster = clusterBootstrapRD(present, 'primary', { seed, alpha });
  const recipes = {};
  for (const recipe of [...new Set(present.map(u => u.recipe))].sort()) {
    const subset = present.filter(u => u.recipe === recipe);
    const r1 = subset.filter(u => u.arm === 'candidate'), r0 = subset.filter(u => u.arm === 'control');
    if (r1.length < minimumCell || r0.length < minimumCell) { recipes[recipe] = { suppressed: true }; continue; }
    const ci = newcombe(r1.filter(u => u.primary).length, r1.length, r0.filter(u => u.primary).length, r0.length, alpha);
    recipes[recipe] = { difference: round(ci.difference), interval: [round(ci.low), round(ci.high)] };
  }
  const bounds = withdrawalBounds(units, 'primary');
  return {
    suppressed: false, counts,
    primary: { difference: round(primary.difference), interval: [round(Math.min(primary.low, cluster.low)), round(Math.max(primary.high, cluster.high))],
      newcombe: [round(primary.low), round(primary.high)], clusterBootstrap: [round(cluster.low), round(cluster.high)] },
    declines: { difference: round(declines.difference), interval: [round(declines.low), round(declines.high)] },
    recipes,
    withdrawal: { withdrawn: { candidate: suppress(bounds.withdrawn.candidate, minimumCell) ?? '<' + minimumCell, control: suppress(bounds.withdrawn.control, minimumCell) ?? '<' + minimumCell },
      bounds: [round(bounds.lower), round(bounds.upper)] }
  };
}

// Hypothesis-generating only: inverse probability weighting within strata of
// observed covariates. It cannot remove unmeasured confounding.
function ipwRiskDifference(units, strataKey) {
  const strata = new Map();
  for (const u of units) {
    const key = strataKey(u);
    const s = strata.get(key) || { t: 0, n: 0 };
    s.n++; if (u.exposed) s.t++;
    strata.set(key, s);
  }
  let w1 = 0, y1 = 0, w0 = 0, y0 = 0, dropped = 0;
  for (const u of units) {
    const s = strata.get(strataKey(u));
    const e = s.t / s.n;
    if (e === 0 || e === 1) { dropped++; continue; }  // no overlap
    if (u.exposed) { w1 += 1 / e; y1 += (u.outcome ? 1 : 0) / e; } else { w0 += 1 / (1 - e); y0 += (u.outcome ? 1 : 0) / (1 - e); }
  }
  return { difference: w1 && w0 ? y1 / w1 - y0 / w0 : null, droppedForNoOverlap: dropped, evidence: 'hypothesis-generating observational estimate' };
}

// VanderWeele & Ding E-value for a risk ratio.
function eValue(rr) {
  if (!(rr > 0)) throw new TypeError('risk ratio must be positive');
  const r = rr < 1 ? 1 / rr : rr;
  return r + Math.sqrt(r * (r - 1));
}

function decide(analysis, { validationMatched }) {
  if (analysis.suppressed) return { decision: 'inconclusive', reasons: ['insufficient data'] };
  const reasons = [];
  if (!(analysis.primary.interval[0] > 0)) reasons.push('primary interval includes or is below zero');
  if (!(analysis.declines.interval[1] < PROTOCOL.declineNonInferiority.margin)) reasons.push('declines not shown non-inferior');
  if (Object.values(analysis.recipes).some(r => !r.suppressed && r.interval[1] < -0.10)) reasons.push('a recipe shows harm');
  if (!(analysis.withdrawal.bounds[0] > 0)) reasons.push('withdrawal bounds include harm');
  if (validationMatched !== true) reasons.push('independent validation did not match');
  const harm = analysis.primary.interval[1] < 0 || analysis.declines.interval[0] > 0.10;
  return { decision: harm ? 'harm' : reasons.length ? 'inconclusive' : 'candidate-supported-for-release-review', reasons,
    note: 'No outcome of this protocol promotes a strategy to production; it can only support a separate human-reviewed release proposal.' };
}

module.exports = { PROTOCOL, protocolHash, assertFrozen, assignArm, sampleSizeTwoProportions, sampleSizeNonInferiority, requiredEnrolment, newcombe, clusterBootstrapRD, withdrawalBounds, analyzeITT, ipwRiskDifference, eValue, decide };
