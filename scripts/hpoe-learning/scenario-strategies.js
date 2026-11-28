'use strict';

// Versioned strategies for the scenario families. Adversarial parameters
// (gaming, broadcasting, cherry-picking, favourites) exist only for negative
// controls: they are refused unless explicitly requested, and the learner
// never proposes them.

const fs = require('node:fs');
const path = require('node:path');
const { FAMILIES, scenarioHash } = require('./scenarios');
const { digest, sha256 } = require('./common');

const composeHash = sha256(fs.readFileSync(path.join(__dirname, '../../assets/js/hpoe-compose.js'), 'utf8')).slice(0, 12);

function defineScenarioStrategy(family, name, parameters, { adversarial = false } = {}) {
  const spec = FAMILIES[family];
  if (!spec) throw new Error('Unknown scenario family ' + family);
  if (!/^[a-z][a-z0-9-]{2,40}$/.test(name)) throw new TypeError('Invalid strategy name');
  const full = { ...spec.baseline, ...(adversarial ? Object.fromEntries(Object.entries(spec.adversarial || {}).map(([k, v]) => [k, v[0]])) : {}), ...parameters };
  for (const [key, value] of Object.entries(full)) {
    const allowed = spec.space[key] || (adversarial && spec.adversarial?.[key]) ||
      (adversarial && key in spec.space && spec.adversarial?.[key]);
    const adversarialValue = spec.adversarial?.[key]?.includes(value) && !spec.space[key]?.includes(value);
    if (adversarialValue && !adversarial) throw new TypeError('Adversarial value ' + key + '=' + value + ' requires an explicit negative-control definition');
    if (!(spec.space[key]?.includes(value) || (adversarial && spec.adversarial?.[key]?.includes(value)))) {
      if (!allowed) throw new TypeError('Unknown parameter ' + key + ' for ' + family);
      throw new TypeError('Invalid value ' + key + '=' + value + ' for ' + family);
    }
  }
  const frozen = Object.freeze(full);
  const implementationHash = digest({ scenarioHash, composeHash, family: spec.implementationHash || null });
  return Object.freeze({ family, name, parameters: frozen, adversarial, implementationHash, parent: null, rationale: [],
    version: name + '@' + digest({ family, parameters: frozen, implementationHash }).slice(0, 12) });
}

const baselineFor = family => defineScenarioStrategy(family, family + '-baseline', {});

function allCandidates(family) {
  const space = FAMILIES[family].space;
  let combos = [{}];
  for (const [key, values] of Object.entries(space)) combos = combos.flatMap(c => values.map(v => ({ ...c, [key]: v })));
  const base = baselineFor(family);
  return combos.map((parameters, i) => defineScenarioStrategy(family, family + '-c' + i, parameters)).filter(s => digest(s.parameters) !== digest(base.parameters));
}

module.exports = { defineScenarioStrategy, baselineFor, allCandidates, composeHash };
