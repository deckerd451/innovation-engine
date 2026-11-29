'use strict';

// Strategy families: independent lines of orchestration behaviour, each with
// its own offline registry, evaluator and evidence level.
//
//   composition  – who to invite and when (strategies.js, benchmark.js)
//   follow-up    – what to suggest after an outcome (#404 fixtures)
//   propagation  – whether to carry an authorized outcome into a distinct
//                  follow-on collaboration (propagation.js)
//
// Evidence levels differ. Fixed-fixture alignment checks that behaviour is
// phase-appropriate; it says nothing about benefit, so the registry refuses
// to activate a family whose evaluator does not measure benefit.

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { StrategyRegistry } = require('./strategy-registry');
const { digest } = require('./common');
const { SUPPORTED_REGIMES } = require('./scenarios');
const followUpEvaluation = require('../evaluate-hpoe-follow-up');
const { outcomeFollowUp } = require('../../assets/js/hpoe-collaboration');

const SCENARIO_CHECKS = Object.freeze(['held-out-seeds', 'held-out-domains', 'perturbed', 'regime']);

const FAMILIES = Object.freeze({
  composition: { evidence: 'synthetic-simulation', measuresBenefit: true },
  propagation: { evidence: 'synthetic-simulation', measuresBenefit: true },
  'follow-up': { evidence: 'fixed-fixture-alignment', measuresBenefit: false },
  prerequisite: { evidence: 'synthetic-simulation', measuresBenefit: true, requiredChecks: SCENARIO_CHECKS },
  'team-size': { evidence: 'synthetic-simulation', measuresBenefit: true, requiredChecks: SCENARIO_CHECKS },
  'indirect-discovery': { evidence: 'synthetic-simulation', measuresBenefit: true, requiredChecks: SCENARIO_CHECKS },
  branching: { evidence: 'synthetic-simulation', measuresBenefit: true, requiredChecks: SCENARIO_CHECKS },
  convergence: { evidence: 'synthetic-simulation', measuresBenefit: true, requiredChecks: SCENARIO_CHECKS },
  repeated: { evidence: 'synthetic-simulation', measuresBenefit: true, requiredChecks: SCENARIO_CHECKS }
});

class FamilyRegistry {
  constructor({ dir } = {}) {
    this.dir = dir || null;
    this.registries = new Map();
  }

  family(name) {
    if (!FAMILIES[name]) throw new Error('Unknown strategy family ' + name);
    if (!this.registries.has(name)) {
      const file = this.dir ? path.join(this.dir, 'registry-' + name + '.json') : undefined;
      this.registries.set(name, new StrategyRegistry({ file }));
    }
    return this.registries.get(name);
  }

  // Scenario families additionally require (review of #418 at 85586dc): at
  // least two distinct supported regimes in the recorded validation, and an
  // aggregate adversarial verdict, computed before this call, that passed and
  // is complete. A missing, failed or incomplete verdict refuses activation.
  activate(name, version, { adversarial } = {}) {
    if (!FAMILIES[name].measuresBenefit) {
      const reasons = ['family ' + name + ' is evaluated by ' + FAMILIES[name].evidence + ', which does not measure developmental benefit'];
      this.family(name).append('activation-refused', { version, reasons });
      return { activated: false, reasons };
    }
    // Scenario families must show that every required validation check ran.
    if (FAMILIES[name].requiredChecks) {
      const ran = this.family(name).require(version).validation?.checksRun || [];
      const missing = FAMILIES[name].requiredChecks.filter(c => !ran.includes(c));
      if (missing.length) {
        const reasons = ['validation did not run required checks: ' + missing.join(', ')];
        this.family(name).append('activation-refused', { version, reasons });
        return { activated: false, reasons };
      }
      const regimes = this.family(name).require(version).validation?.regimesValidated || [];
      const distinct = [...new Set(regimes)].filter(r => SUPPORTED_REGIMES.includes(r));
      const reasons = [];
      if (distinct.length < 2 || distinct.length !== regimes.length) reasons.push('validation did not cover at least 2 distinct supported regimes');
      if (!adversarial || adversarial.complete !== true || adversarial.passed !== true) reasons.push('aggregate adversarial validation is missing, incomplete or failed');
      if (reasons.length) {
        this.family(name).append('activation-refused', { version, reasons });
        return { activated: false, reasons };
      }
    }
    return this.family(name).activate(version);
  }

  summary() {
    return Object.fromEntries(Object.keys(FAMILIES).filter(name => this.registries.has(name)).map(name => {
      const registry = this.registries.get(name);
      return [name, { active: registry.state.active, evidence: FAMILIES[name].evidence, logIntact: registry.verifyLog(),
        versions: Object.values(registry.state.versions).map(({ version, status }) => ({ version, status })) }];
    }));
  }
}

// Follow-up family: wraps #404's fixed-fixture evaluator in the registry's
// sealed-report format.
const hash = fn => createHash('sha256').update(fn.toString()).digest('hex').slice(0, 12);
function followUpStrategies() {
  const staticFollowUp = fallback => fallback;
  return {
    baseline: { name: 'static-follow-up', version: 'static-follow-up@' + hash(staticFollowUp), parameters: {}, implementationHash: hash(staticFollowUp), parent: null, rationale: [], decide: staticFollowUp },
    candidate: { name: 'outcome-follow-up', version: 'outcome-follow-up@' + hash(outcomeFollowUp), parameters: {}, implementationHash: hash(outcomeFollowUp), parent: null, rationale: [], decide: outcomeFollowUp }
  };
}

function evaluateFollowUp(candidate, baseline) {
  const a = followUpEvaluation.evaluate({ version: candidate.version, decide: candidate.decide });
  const b = followUpEvaluation.evaluate({ version: baseline.version, decide: baseline.decide });
  const checks = {
    conservativeCasesPreserved: a.baselineCasesAligned === b.baselineCasesAligned,
    noPrematureAdaptation: a.prematureAdaptations === 0,
    adaptationImproved: a.adaptiveCasesAligned > b.adaptiveCasesAligned
  };
  const body = {
    label: 'primary', evidence: 'fixed-fixture-alignment', suite: { name: 'private-pair-follow-up-v1' },
    candidate: { version: candidate.version, adaptiveCasesAligned: a.adaptiveCasesAligned, prematureAdaptations: a.prematureAdaptations },
    baseline: { version: baseline.version, adaptiveCasesAligned: b.adaptiveCasesAligned },
    checks, verdict: Object.values(checks).every(Boolean) ? 'fixture-aligned' : 'reject',
    limitations: ['Fixture phase alignment only; not a measure of developmental benefit.']
  };
  return { ...body, reportHash: digest(body) };
}

module.exports = { FAMILIES, FamilyRegistry, followUpStrategies, evaluateFollowUp };
