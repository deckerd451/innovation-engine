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
  population: 'Suggestion requests from pilot members holding valid learning consent. In BOTH arms the candidate pool is restricted to members with valid learning consent before composition, so the arm cannot change who is eligible. Designated synthetic accounts are excluded.',
  unit: 'suggestion request, randomized before composition and clustered by initiator pseudonym; every randomized request is analysed, including requests where the strategy produced no proposal and declined invitations (both non-success)',
  arms: { control: 'active production composition strategy', candidate: 'single offline-validated strategy, fixed version recorded before enrolment' },
  assignment: '1:1 concealed assignment by keyed HMAC of the request reference, computed before composition; key held by the operator; recorded in a non-cascading assignment ledger (arm, recipe, time; collaboration link set null on deletion) so withdrawals remain countable per arm',
  primaryEndpoint: 'jointly reported reuse of an independently confirmed outcome within 30 days of acceptance (binary; a PROXY for development)',
  secondaryEndpoints: ['independent outcome confirmation within 30 days', 'joint action confirmation', 'decline (burden)', 'follow-on reuse in a distinct collaboration within 60 days'],
  excludedEndpoints: ['invitations', 'acceptances', 'sessions', 'clicks', 'proposal counts'],
  // The primary proxy can be inflated by pairing previously connected members
  // who report each other's reuse (shown in the #418 adversarial suite).
  proxySafeguards: [
    'candidate strategies may not use prior-connection data to choose pairs unless preregistered',
    'report per arm the share of proposals pairing previously connected members; a difference above 0.10 makes the result inconclusive',
    'report independent outcome confirmation as a sensitivity endpoint; support requires it not to move in the opposite direction'
  ],
  estimand: 'intention-to-treat risk difference (candidate minus control) over all randomized consented proposals, including declined ones',
  sampleSize: { controlRate: 0.10, minimumImportantDifference: 0.08, alpha: 0.05, power: 0.8, designEffect: 1.2 },
  // Enrolment must also power the burden guardrail, not just the primary.
  declineNonInferiority: { assumedDeclineRate: 0.30, margin: 0.08, alpha: 0.05, power: 0.8, designEffect: 1.2 },
  interim: { at: 0.5, harmOnly: true, harmRule: 'stop if decline-rate difference lower bound > 0.10 or primary difference upper bound < 0 at alpha 0.001' },
  privacy: { minimumCell: 10, aggregatesOnly: true, export: 'exportableReport only; full analysis is operator-only', snapshot: 'ephemeral, consent-filtered, pseudonymous', content: 'none' },
  withdrawal: 'withdrawn units leave the snapshot; per-arm withdrawn counts come from the assignment ledger and must reconcile with the snapshot; Manski bounds treat withdrawn units as worst and best case',
  confounding: 'randomization for the primary analysis; legacy unattributed episodes only in hypothesis-generating IPW analyses with E-values',
  validation: 'operator runs the frozen analysis on a snapshot with a recorded hash; an independent validator reruns the same code on the same snapshot and must match the report hash',
  decisionRule: 'candidate-supported-for-release-review only if the protocol is frozen and matches, primary lower bound > 0, decline upper bound < 0.08 (wider of Newcombe and cluster bootstrap), no assessed recipe with point estimate < -0.05 or interval entirely below 0, withdrawal bounds exclude harm, ledger reconciles, and independent validation matches; suppressed recipes are reported as unassessed; production promotion remains a separate human-reviewed release',
  analysisFunctions: ['exportableReport', 'assignArm', 'sampleSizeTwoProportions', 'sampleSizeNonInferiority', 'requiredEnrolment', 'analyzeITT', 'withdrawalBounds', 'ipwRiskDifference', 'eValue', 'decide']
});

const protocolHash = (protocol = PROTOCOL) => digest(protocol);

// Checks the module's own PROTOCOL; callers cannot substitute a protocol.
function assertFrozen(recordedHash) {
  if (PROTOCOL.status !== 'frozen') throw new Error('Protocol is not frozen; real-outcome analysis is disabled');
  if (recordedHash !== protocolHash(PROTOCOL)) throw new Error('Protocol differs from the recorded preregistration');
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

// Units present in the snapshot plus withdrawn counts from the ledger.
function withdrawalBounds(units, endpoint, ledger) {
  const arms = { candidate: { s: 0, n: 0, w: ledger.candidate.withdrawn }, control: { s: 0, n: 0, w: ledger.control.withdrawn } };
  for (const u of units) { arms[u.arm].n++; if (u[endpoint]) arms[u.arm].s++; }
  const rate = (arm, fill) => (arm.s + fill * arm.w) / (arm.n + arm.w || 1);
  return {
    withdrawn: { candidate: arms.candidate.w, control: arms.control.w },
    lower: rate(arms.candidate, 0) - rate(arms.control, 1),
    upper: rate(arms.candidate, 1) - rate(arms.control, 0)
  };
}

function suppress(count, minimumCell) { return count < minimumCell ? null : count; }

function validLedger(ledger) {
  return ledger && ['candidate', 'control'].every(arm => Number.isSafeInteger(ledger[arm]?.assigned) && Number.isSafeInteger(ledger[arm]?.withdrawn) &&
    ledger[arm].withdrawn >= 0 && ledger[arm].assigned >= ledger[arm].withdrawn);
}

// Analysis parameters come only from PROTOCOL; there are no caller overrides.
function analyzeITT(units, { ledger, seed = 7 } = {}) {
  const minimumCell = PROTOCOL.privacy.minimumCell, alpha = PROTOCOL.sampleSize.alpha;
  const base = { protocolHash: protocolHash(), alpha, minimumCell };
  if (!validLedger(ledger)) return { ...base, suppressed: true, reason: 'assignment ledger missing or invalid' };
  const tally = (arm, key) => units.filter(u => u.arm === arm && (key ? u[key] : true)).length;
  const reconciled = ['candidate', 'control'].every(arm => ledger[arm].assigned - ledger[arm].withdrawn === tally(arm));
  const counts = {};
  for (const arm of ['candidate', 'control']) {
    counts[arm] = { units: suppress(tally(arm), minimumCell), primary: suppress(tally(arm, 'primary'), minimumCell), declined: suppress(tally(arm, 'declined'), minimumCell) };
  }
  const n1 = tally('candidate'), n0 = tally('control');
  if (n1 < minimumCell || n0 < minimumCell) return { ...base, suppressed: true, reason: 'arm below minimum cell', counts, reconciled };
  const primary = newcombe(tally('candidate', 'primary'), n1, tally('control', 'primary'), n0, alpha);
  const declines = newcombe(tally('candidate', 'declined'), n1, tally('control', 'declined'), n0, alpha);
  const primaryCluster = clusterBootstrapRD(units, 'primary', { seed, alpha });
  const declineCluster = clusterBootstrapRD(units, 'declined', { seed: seed + 1, alpha });
  const wider = (ci, cluster) => [round(Math.min(ci.low, cluster.low)), round(Math.max(ci.high, cluster.high))];
  const recipes = {};
  for (const recipe of [...new Set(units.map(u => u.recipe))].sort()) {
    const subset = units.filter(u => u.recipe === recipe);
    const r1 = subset.filter(u => u.arm === 'candidate'), r0 = subset.filter(u => u.arm === 'control');
    if (r1.length < minimumCell || r0.length < minimumCell) { recipes[recipe] = { suppressed: true, assessed: false }; continue; }
    const ci = newcombe(r1.filter(u => u.primary).length, r1.length, r0.filter(u => u.primary).length, r0.length, alpha);
    recipes[recipe] = { assessed: true, difference: round(ci.difference), interval: [round(ci.low), round(ci.high)] };
  }
  const bounds = withdrawalBounds(units, 'primary', ledger);
  // Proxy safeguards: previously connected share and independent confirmation.
  const share = arm => { const xs = units.filter(u => u.arm === arm); return xs.length ? xs.filter(u => u.previouslyConnected === true).length / xs.length : 0; };
  const previouslyConnectedShare = units.every(u => typeof u.previouslyConnected === 'boolean')
    ? { candidate: round(share('candidate')), control: round(share('control')), difference: round(share('candidate') - share('control')) } : null;
  const confirmation = units.every(u => typeof u.confirmed === 'boolean')
    ? (() => { const ci = newcombe(tally('candidate', 'confirmed'), n1, tally('control', 'confirmed'), n0, alpha); return { difference: round(ci.difference), interval: [round(ci.low), round(ci.high)] }; })() : null;
  const recipeCells = {};
  for (const recipe of Object.keys(recipes)) {
    const subset = units.filter(u => u.recipe === recipe);
    recipeCells[recipe] = { successes: ['candidate', 'control'].map(arm => subset.filter(u => u.arm === arm && u.primary).length),
      totals: ['candidate', 'control'].map(arm => subset.filter(u => u.arm === arm).length) };
  }
  const _cells = { units: [n1, n0], primary: [tally('candidate', 'primary'), tally('control', 'primary')],
    declined: [tally('candidate', 'declined'), tally('control', 'declined')], recipes: recipeCells,
    withdrawn: { candidate: ledger.candidate.withdrawn, control: ledger.control.withdrawn } };
  return {
    _cells,
    ...base, suppressed: false, reconciled, counts, operatorOnly: true,
    assigned: { candidate: ledger.candidate.assigned, control: ledger.control.assigned },
    primary: { difference: round(primary.difference), interval: wider(primary, primaryCluster),
      newcombe: [round(primary.low), round(primary.high)], clusterBootstrap: [round(primaryCluster.low), round(primaryCluster.high)] },
    declines: { difference: round(declines.difference), interval: wider(declines, declineCluster) },
    previouslyConnectedShare, confirmation,
    recipes,
    withdrawal: { withdrawn: { candidate: suppress(bounds.withdrawn.candidate, minimumCell) ?? '<' + minimumCell, control: suppress(bounds.withdrawn.control, minimumCell) ?? '<' + minimumCell },
      bounds: [round(bounds.lower), round(bounds.upper)] }
  };
}

// Exportable aggregate report (Codex review on #412). The full analysis is
// operator-only: a published risk difference plus arm sizes can reconstruct a
// suppressed count. A statistic is exported only when every cell it depends
// on (successes and non-successes in both arms) is at least the minimum cell.
function exportableReport(analysis) {
  const minimumCell = PROTOCOL.privacy.minimumCell;
  const base = { protocolHash: analysis.protocolHash, alpha: analysis.alpha, minimumCell, evidence: 'aggregate, cell-suppressed' };
  if (analysis.suppressed) return { ...base, suppressed: true, reason: analysis.reason };
  const safe = (successes, totals) => successes.every((count, i) => count !== null && count >= minimumCell && totals[i] - count >= minimumCell);
  const n = [analysis.counts.candidate.units, analysis.counts.control.units];
  const raw = analysis._cells;
  const out = { ...base, suppressed: false, reconciled: analysis.reconciled, decisionInputsComplete: true };
  if (safe(raw.primary, raw.units)) out.primary = { difference: analysis.primary.difference, interval: analysis.primary.interval };
  else { out.primary = 'suppressed'; out.decisionInputsComplete = false; }
  if (safe(raw.declined, raw.units)) out.declines = { difference: analysis.declines.difference, interval: analysis.declines.interval };
  else { out.declines = 'suppressed'; out.decisionInputsComplete = false; }
  out.armSizes = n.every(v => v !== null) && out.primary !== 'suppressed' && out.declines !== 'suppressed' ? { candidate: n[0], control: n[1] } : 'suppressed';
  out.recipes = Object.fromEntries(Object.entries(analysis.recipes).map(([name, r]) =>
    [name, r.assessed && raw.recipes[name] && safe(raw.recipes[name].successes, raw.recipes[name].totals) ? { difference: r.difference, interval: r.interval } : 'suppressed']));
  const withdrawn = [raw.withdrawn.candidate, raw.withdrawn.control];
  out.withdrawal = withdrawn.every(v => v >= minimumCell) ? { withdrawn: { candidate: withdrawn[0], control: withdrawn[1] }, bounds: analysis.withdrawal.bounds }
    : { withdrawn: 'suppressed', bounds: 'suppressed' };
  return out;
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

// The decision rule itself. Exported for method validation on simulated data;
// its result is labelled and cannot certify a real outcome.
function applyDecisionRule(analysis, { validationMatched }) {
  if (analysis.suppressed) return { decision: 'inconclusive', reasons: [analysis.reason || 'insufficient data'] };
  const reasons = [];
  if (analysis.protocolHash !== protocolHash() || analysis.alpha !== PROTOCOL.sampleSize.alpha || analysis.minimumCell !== PROTOCOL.privacy.minimumCell) {
    reasons.push('analysis was not produced under this protocol');
  }
  if (analysis.reconciled !== true) reasons.push('assignment ledger does not reconcile with the snapshot');
  // Preregistered enrolment must be complete before any positive decision
  // (Codex review on #412). Harm can still stop enrolment early.
  const required = requiredEnrolment().perArm;
  if (!(analysis.assigned?.candidate >= required && analysis.assigned?.control >= required)) reasons.push('preregistered enrolment of ' + required + ' per arm is incomplete');
  if (!(analysis.primary.interval[0] > 0)) reasons.push('primary interval includes or is below zero');
  if (!(analysis.declines.interval[1] < PROTOCOL.declineNonInferiority.margin)) reasons.push('declines not shown non-inferior');
  if (Object.values(analysis.recipes).some(r => r.assessed && (r.difference < -0.05 || r.interval[1] < 0))) reasons.push('an assessed recipe shows possible harm');
  if (!(analysis.withdrawal.bounds[0] > 0)) reasons.push('withdrawal bounds include harm');
  // Proxy safeguards (see PROTOCOL.proxySafeguards).
  if (typeof analysis.previouslyConnectedShare?.difference !== 'number' || Math.abs(analysis.previouslyConnectedShare.difference) > 0.10) reasons.push('previously connected pair share missing or differs between arms by more than 0.10');
  if (!analysis.confirmation || analysis.confirmation.interval[1] < 0) reasons.push('independent confirmation sensitivity endpoint missing or moves against the primary');
  if (validationMatched !== true) reasons.push('independent validation did not match');
  const harm = analysis.primary.interval[1] < 0 || analysis.declines.interval[0] > 0.10;
  const unassessed = Object.entries(analysis.recipes).filter(([, r]) => !r.assessed).map(([name]) => name);
  return { decision: harm ? 'harm' : reasons.length ? 'inconclusive' : 'candidate-supported-for-release-review', reasons, unassessedRecipes: unassessed,
    note: 'No outcome of this protocol promotes a strategy to production; it can only support a separate human-reviewed release proposal.' };
}

// Real-outcome decision: refuses unless the module's PROTOCOL is frozen and
// matches the recorded preregistration hash.
function decide(analysis, { recordedHash, validationMatched }) {
  assertFrozen(recordedHash);
  return applyDecisionRule(analysis, { validationMatched });
}

module.exports = { PROTOCOL, protocolHash, assertFrozen, assignArm, sampleSizeTwoProportions, sampleSizeNonInferiority, requiredEnrolment, newcombe, clusterBootstrapRD, withdrawalBounds, analyzeITT, exportableReport, ipwRiskDifference, eValue, applyDecisionRule, decide };
