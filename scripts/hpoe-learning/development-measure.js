'use strict';

// Direct developmental measurement: framework, composite index, validity and
// gaming analysis, and a privacy-preserving instrument schema (proposal).
//
// Construct: DURABLE expansion in a person's ability to pursue a life they
// value (capability approach). Four dimensions:
//   capability   – capabilities the person can demonstrably apply, verified
//                  independently after a delay (not completion);
//   agency       – progress on goals the person chose, verified;
//   opportunity  – verified new valued options (roles, income, access);
//   durability   – evidence persists at follow-up (≥ 90 days in real use).
// Explicitly NOT development: engagement, activity, sessions, completions,
// invitations, self-reports alone, or peer attestations alone.
//
// In the simulator the latent truth is known, so each indicator's validity,
// engagement contamination, domain invariance and gaming sensitivity can be
// tested. In real use only the indicators exist; this module's index uses
// independent, delayed evidence only.

const INDICATORS = Object.freeze({
  completions:        { dimension: 'none (activity)', evidence: 'system record', verification: 'none', delayed: false, inIndex: false },
  activity:           { dimension: 'none (engagement)', evidence: 'system record', verification: 'none', delayed: false, inIndex: false },
  selfReport:         { dimension: 'perceived growth', evidence: 'self', verification: 'none', delayed: false, inIndex: false },
  peerAttest:         { dimension: 'capability', evidence: 'peer', verification: 'non-independent', delayed: false, inIndex: false },
  demoValued:         { dimension: 'capability + agency', evidence: 'demonstration of a self-chosen goal capability', verification: 'independent', delayed: true, inIndex: true, weight: 1 },
  demoOther:          { dimension: 'capability', evidence: 'demonstration of another capability', verification: 'independent', delayed: true, inIndex: true, weight: 0.5 },
  opportunityVerified:{ dimension: 'opportunity', evidence: 'verified new valued option', verification: 'independent', delayed: true, inIndex: true, weight: 1 }
});

// Preregistered composite (weights fixed in advance, not fitted to outcomes).
function developmentIndexV0(observed) {
  return Object.entries(INDICATORS).filter(([, d]) => d.inIndex).reduce((t, [k, d]) => t + d.weight * (observed[k] || 0), 0);
}

const mean = xs => xs.reduce((t, x) => t + x, 0) / Math.max(1, xs.length);
function pearson(x, y) {
  const mx = mean(x), my = mean(y);
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < x.length; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; syy += (y[i] - my) ** 2; }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : 0;
}
function slope(x, y) {
  const mx = mean(x), my = mean(y);
  let sxy = 0, sxx = 0;
  for (let i = 0; i < x.length; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; }
  return sxx ? sxy / sxx : 0;
}

function indicatorValues(people, key) {
  return people.map(p => key === 'index' ? developmentIndexV0(p.observed) : p.observed[key] || 0);
}

// Validity of each indicator (and the index) against latent truth.
function validity(roots) {
  const people = roots.flatMap(r => r.people.map(p => ({ ...p, domain: r.domain })));
  const truth = people.map(p => p.trueDevelopment);
  const activity = people.map(p => p.observed.activity);
  const keys = [...Object.keys(INDICATORS), 'index'];
  const out = {};
  for (const key of keys) {
    const values = indicatorValues(people, key);
    const b = slope(truth, values);
    const residual = values.map((v, i) => v - b * truth[i]);
    const domains = [...new Set(people.map(p => p.domain))];
    const slopes = domains.map(d => { const idx = people.map((p, i) => p.domain === d ? i : -1).filter(i => i >= 0); return slope(idx.map(i => truth[i]), idx.map(i => values[i])); });
    const ms = mean(slopes);
    out[key] = {
      convergent: round(pearson(values, truth)),                         // tracks true development
      engagementContamination: round(pearson(residual, activity)),      // moves with activity beyond truth
      domainInvariance: round(ms ? Math.sqrt(mean(slopes.map(s => (s - ms) ** 2))) / Math.abs(ms) : Infinity), // CV of slopes; lower is better
      inIndex: key === 'index' ? true : INDICATORS[key].inIndex
    };
  }
  return { people: people.length, indicators: out };
}

// How an indicator responds to a strategy change relative to the truth. A
// gaming case is flagged when the indicator rises while truth does not, or
// rises much more (relative to its baseline) than truth.
function gamingSensitivity(baseRoots, caseRoots) {
  const sum = (roots, key) => roots.reduce((t, r) => t + r.people.reduce((u, p) => u + (key === 'truth' ? p.trueDevelopment : key === 'index' ? developmentIndexV0(p.observed) : p.observed[key] || 0), 0), 0);
  const tBase = sum(baseRoots, 'truth'), tCase = sum(caseRoots, 'truth');
  const truthChange = tBase ? (tCase - tBase) / tBase : 0;
  const out = { truthRelativeChange: round(truthChange), indicators: {} };
  for (const key of [...Object.keys(INDICATORS), 'index']) {
    const base = sum(baseRoots, key), now = sum(caseRoots, key);
    const change = base ? (now - base) / base : 0;
    out.indicators[key] = { relativeChange: round(change), misleading: (change > 0.05 && truthChange <= 0) || (change > 0.05 && change > 2 * Math.max(truthChange, 0) + 0.1) };
  }
  return out;
}

// Rank agreement between selecting strategies by an indicator and by truth.
function rankAgreement(strategyRoots) {
  const names = Object.keys(strategyRoots);
  const score = (key) => names.map(n => strategyRoots[n].reduce((t, r) => t + r.people.reduce((u, p) => u + (key === 'truth' ? p.trueDevelopment : key === 'index' ? developmentIndexV0(p.observed) : p.observed[key] || 0), 0), 0));
  const truth = score('truth');
  const tau = values => {
    let c = 0, d = 0;
    for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) {
      const s = Math.sign(values[i] - values[j]) * Math.sign(truth[i] - truth[j]);
      if (s > 0) c++; else if (s < 0) d++;
    }
    return c + d ? (c - d) / (c + d) : 0;
  };
  const out = {};
  for (const key of [...Object.keys(INDICATORS), 'index']) {
    const values = score(key);
    out[key] = { kendallTau: round(tau(values)), picks: names[values.indexOf(Math.max(...values))], truthBest: names[truth.indexOf(Math.max(...truth))] };
  }
  return out;
}

const round = x => Number.isFinite(x) ? Number(x.toFixed(4)) : x;

// ---------------------------------------------------------------------------
// Real-world instrument schema (PROPOSAL; needs separate ethics, consent and
// privacy review before any use, per the agreed contract). Structured only:
// goal text stays with the member and is never stored here.
const INSTRUMENT = Object.freeze({
  id: 'hpoe-development-instrument/v0-proposal',
  followUpDaysMinimum: 90,
  goalAttainment: { scale: [-2, -1, 0, 1, 2], maxGoals: 3, note: 'Goal Attainment Scaling on member-chosen goals; goal text is never collected.' },
  agencyItems: { count: 4, scale: [1, 2, 3, 4, 5], note: 'Short validated self-efficacy or agency scale, chosen at ethics review.' },
  opportunityEvents: ['new-role', 'paid-work', 'education-access', 'leadership-role', 'network-access'],
  verifierRoles: ['independent-mentor', 'organisation-representative', 'assessor'],
  excludedFromIndex: ['sessions', 'activity', 'completions', 'invitations', 'self-report-only growth']
});

function validateInstrumentResponse(r) {
  const errors = [];
  const allowed = new Set(['baselineAt', 'followUpAt', 'goals', 'agencyBaseline', 'agencyFollowUp', 'opportunityEvents', 'demonstrations']);
  for (const key of Object.keys(r || {})) if (!allowed.has(key)) errors.push('unknown field ' + key);
  const days = (Date.parse(r?.followUpAt) - Date.parse(r?.baselineAt)) / 86400000;
  if (!(days >= INSTRUMENT.followUpDaysMinimum)) errors.push('follow-up must be at least ' + INSTRUMENT.followUpDaysMinimum + ' days after baseline');
  const goals = Array.isArray(r?.goals) ? r.goals : [];
  if (!goals.length || goals.length > INSTRUMENT.goalAttainment.maxGoals) errors.push('1 to 3 goals required');
  for (const g of goals) {
    if (Object.keys(g).some(k => !['baseline', 'followUp', 'verified'].includes(k))) errors.push('goal fields must be ratings only (no goal text)');
    if (![g.baseline, g.followUp].every(v => INSTRUMENT.goalAttainment.scale.includes(v))) errors.push('goal ratings must be on the -2..+2 scale');
    if (typeof g.verified !== 'boolean') errors.push('goal verification flag required');
  }
  for (const key of ['agencyBaseline', 'agencyFollowUp']) {
    const v = r?.[key];
    if (!Array.isArray(v) || v.length !== INSTRUMENT.agencyItems.count || !v.every(x => INSTRUMENT.agencyItems.scale.includes(x))) errors.push(key + ' must have 4 items on 1..5');
  }
  for (const e of r?.opportunityEvents || []) if (!INSTRUMENT.opportunityEvents.includes(e?.type) || typeof e.verified !== 'boolean' || Object.keys(e).length !== 2) errors.push('invalid opportunity event');
  for (const d of r?.demonstrations || []) if (!INSTRUMENT.verifierRoles.includes(d?.verifierRole) || typeof d.demonstrated !== 'boolean' || typeof d.selfChosenGoal !== 'boolean' || Object.keys(d).length !== 3) errors.push('invalid demonstration');
  return errors;
}

// Person-level score from a valid response: only independently verified,
// delayed evidence enters the index; self-rated change is reported separately.
function scoreInstrumentResponse(r) {
  const errors = validateInstrumentResponse(r);
  if (errors.length) return { valid: false, errors };
  const demos = r.demonstrations || [];
  const verifiedGoalProgress = r.goals.filter(g => g.verified && g.followUp > g.baseline).length;
  return {
    valid: true,
    index: developmentIndexV0({ demoValued: demos.filter(d => d.demonstrated && d.selfChosenGoal).length,
      demoOther: demos.filter(d => d.demonstrated && !d.selfChosenGoal).length,
      opportunityVerified: (r.opportunityEvents || []).filter(e => e.verified).length > 0 ? 1 : 0 }),
    verifiedGoalProgress,
    reportedSeparately: { selfRatedGoalChange: mean(r.goals.map(g => g.followUp - g.baseline)), agencyChange: mean(r.agencyFollowUp) - mean(r.agencyBaseline) }
  };
}

module.exports = { INDICATORS, developmentIndexV0, validity, gamingSensitivity, rankAgreement, pearson, INSTRUMENT, validateInstrumentResponse, scoreInstrumentResponse };
