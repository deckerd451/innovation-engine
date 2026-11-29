'use strict';

// Versioned strategy registry with controlled, reversible activation.
//
// Lifecycle: registered -> evaluated -> active | rejected; active -> retired
// via rollback. Activation requires an independent validation record whose
// validator differs from the proposer and from the primary evaluator, whose
// verdict is promote-eligible, and whose report hash matches the stored
// evaluation. The registry is scoped to offline evaluation: it refuses any
// production environment, because production release controls live outside
// this module and must stay with human operators.

const fs = require('node:fs');
const path = require('node:path');
const { sha256, canonical, digest } = require('./common');

const SCHEMA = 'hpoe-strategy-registry/v1';

class StrategyRegistry {
  constructor({ file, environment = 'offline-evaluation', activationGate } = {}) {
    if (activationGate !== undefined && typeof activationGate !== 'function') throw new TypeError('activationGate must be a function');
    Object.defineProperty(this, 'activationGate', { value: activationGate || null, writable: false, enumerable: false, configurable: false });
    if (environment !== 'offline-evaluation') {
      throw new Error('Strategy registry is offline-only; production promotion requires the release gate');
    }
    this.file = file || null;
    this.state = { schema: SCHEMA, environment, versions: {}, active: null, history: [], log: [] };
    if (this.file && fs.existsSync(this.file)) {
      const data = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (data.schema !== SCHEMA || data.environment !== 'offline-evaluation') throw new Error('Unsupported registry');
      this.state = data;
      if (!this.verifyLog()) throw new Error('Strategy registry log is broken or does not match its state');
    }
  }

  save() {
    if (!this.file) return;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const temp = this.file + '.' + process.pid + '.tmp';
    fs.writeFileSync(temp, JSON.stringify(this.state, null, 2) + '\n');
    fs.renameSync(temp, this.file);
  }

  append(action, detail) {
    const previous = this.state.log.length ? this.state.log[this.state.log.length - 1].hash : 'genesis';
    const entry = { sequence: this.state.log.length + 1, action, detail, previous, stateDigest: this.stateDigest() };
    entry.hash = sha256(canonical(entry));
    this.state.log.push(entry);
    this.save();
  }

  stateDigest() { return digest({ versions: this.state.versions, active: this.state.active, history: this.state.history }); }

  // Integrity checks only: anyone with the code can build a consistent forged
  // report, so this registry is not an authentication boundary. Production
  // promotion still requires the human release gate.
  checkReport(report, version, kind) {
    const { reportHash, ...body } = report || {};
    if (!reportHash || digest(body) !== reportHash) throw new Error(kind + ' report hash does not match its contents');
    const reported = kind === 'evaluation' ? report.candidate?.version : report.candidateVersion;
    if (reported !== version) throw new Error(kind + ' report is for a different strategy');
    const parent = kind === 'evaluation' ? report.baseline?.version : report.baselineVersion;
    if (parent !== this.state.active) throw new Error(kind + ' report was not compared with the active strategy');
  }

  register(strategy, { proposer }) {
    if (!proposer) throw new TypeError('proposer required');
    const existing = this.state.versions[strategy.version];
    if (existing) return existing;
    const record = {
      version: strategy.version, name: strategy.name, parameters: { ...strategy.parameters },
      implementationHash: strategy.implementationHash, parent: strategy.parent,
      rationale: strategy.rationale, proposer, status: 'registered', evaluation: null, validation: null
    };
    this.state.versions[strategy.version] = record;
    this.append('register', { version: strategy.version, proposer });
    return record;
  }

  recordEvaluation(version, report, { evaluator }) {
    const record = this.require(version);
    if (evaluator === record.proposer) throw new Error('Evaluator must differ from the proposer');
    this.checkReport(report, version, 'evaluation');
    record.evaluation = { evaluator, verdict: report.verdict, reportHash: report.reportHash, suite: report.suite };
    record.status = report.verdict === 'promote-eligible' ? 'evaluated' : report.verdict === 'reject' ? 'rejected' : 'not-eligible';
    this.append('evaluate', { version, evaluator, verdict: report.verdict, reportHash: report.reportHash });
    return record;
  }

  recordValidation(version, validation) {
    const record = this.require(version);
    this.checkReport(validation, version, 'validation');
    record.validation = {
      validator: validation.validator, verdict: validation.verdict, reportHash: validation.reportHash,
      reproduced: validation.reproduced, evaluatedReportHash: validation.evaluatedReportHash,
      ...(Array.isArray(validation.checksRun) ? { checksRun: [...validation.checksRun] } : {}),
      ...(Array.isArray(validation.regimesValidated) ? { regimesValidated: [...validation.regimesValidated] } : {})
    };
    if (validation.verdict !== 'promote-eligible' && record.status === 'evaluated') record.status = 'rejected';
    this.append('validate', { version, validator: validation.validator, verdict: validation.verdict });
    return record;
  }

  // context carries evidence an activation gate needs (for scenario families,
  // the raw adversarial evidence). The gate, if any, is fixed at construction
  // and applies to every activation of this registry (review of #418).
  activate(version, context = {}) {
    const record = this.require(version);
    const { evaluation, validation } = record;
    const reasons = [];
    if (this.activationGate) reasons.push(...this.activationGate(record, context));
    if (record.status !== 'evaluated') reasons.push('status is ' + record.status);
    if (!evaluation || evaluation.verdict !== 'promote-eligible') reasons.push('primary evaluation not promote-eligible');
    if (!validation || validation.verdict !== 'promote-eligible') reasons.push('independent validation not promote-eligible');
    if (validation && validation.reproduced !== true) reasons.push('primary evaluation was not reproduced');
    if (validation && evaluation && validation.evaluatedReportHash !== evaluation.reportHash) reasons.push('validation refers to a different evaluation');
    if (validation && [record.proposer, evaluation?.evaluator].includes(validation.validator)) reasons.push('validator is not independent');
    if (record.parent && record.parent !== this.state.active) reasons.push('candidate was derived from a strategy that is no longer active');
    if (reasons.length) {
      this.append('activation-refused', { version, reasons });
      return { activated: false, reasons };
    }
    const previous = this.state.active;
    this.state.history.push({ from: previous, to: version });
    this.state.active = version;
    record.status = 'active';
    if (previous) this.state.versions[previous].status = 'superseded';
    this.append('activate', { version, previous });
    return { activated: true, previous };
  }

  // Seed the registry's starting point (the existing behaviour) without gates.
  setBaseline(version) {
    const record = this.require(version);
    if (this.state.active) throw new Error('Baseline already set');
    this.state.active = version;
    record.status = 'active';
    this.append('baseline', { version });
  }

  rollback({ reason }) {
    if (!reason) throw new TypeError('rollback reason required');
    const last = this.state.history.pop();
    if (!last || !last.from) throw new Error('Nothing to roll back to');
    this.state.versions[last.to].status = 'retired';
    this.state.versions[last.from].status = 'active';
    this.state.active = last.from;
    this.append('rollback', { from: last.to, to: last.from, reason });
    return { active: last.from, retired: last.to };
  }

  require(version) {
    const record = this.state.versions[version];
    if (!record) throw new Error('Unknown strategy version ' + version);
    return record;
  }

  verifyLog() {
    let previous = 'genesis';
    for (const entry of this.state.log) {
      const { hash, ...rest } = entry;
      if (rest.previous !== previous || sha256(canonical(rest)) !== hash) return false;
      previous = hash;
    }
    const last = this.state.log[this.state.log.length - 1];
    return !last || last.stateDigest === this.stateDigest();
  }
}

module.exports = { StrategyRegistry };
