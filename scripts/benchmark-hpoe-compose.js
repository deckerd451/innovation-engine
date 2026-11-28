'use strict';

const path = require('node:path');
const { performance } = require('node:perf_hooks');
const { compose } = require('../assets/js/hpoe-compose');

const gaps = Array.from('abcdefghijkl');
const input = (capabilityGaps, teams) => ({
  objective: { id: 'synthetic', kind: 'project', shared: true, description: 'Benchmark', capabilityGaps },
  participants: teams.map((capabilities, index) => ({
    id: String(index).padStart(2, '0'), shared: true, capabilities
  }))
});
const trap = input(gaps.slice(0, 8), ['abde', 'abc', 'def', 'g', 'h'].map(group => [...group]));
let seed = 277;
function nextGap() {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return gaps[seed % gaps.length];
}
const bounded = Array.from({ length: 100 }, () => input(gaps, Array.from({ length: 50 }, () => {
  const capabilities = new Set();
  while (capabilities.size < 2) capabilities.add(nextGap());
  return [...capabilities];
})));

function measure(planner, cases, repeats) {
  let coverage = 0;
  const elapsed = [];
  for (let repeat = 0; repeat < repeats; repeat++) {
    for (const sample of cases) {
      const start = performance.now();
      const plan = planner(sample, { enabled: true, now: 10 });
      elapsed.push(performance.now() - start);
      coverage += sample.objective.capabilityGaps.length - plan.missing.capabilities.length;
    }
  }
  elapsed.sort((a, b) => a - b);
  return {
    meanCoveredGaps: coverage / elapsed.length,
    p95Milliseconds: Number(elapsed[Math.ceil(elapsed.length * .95) - 1].toFixed(3))
  };
}

const comparisons = { current: compose };
if (process.argv[2]) comparisons.baseline = require(path.resolve(process.argv[2])).compose;
for (const [version, planner] of Object.entries(comparisons)) {
  console.log(JSON.stringify({
    version,
    coverageTrap: measure(planner, [trap], 100),
    boundedInput: measure(planner, bounded, 3)
  }));
}
