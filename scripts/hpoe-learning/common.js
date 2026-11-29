'use strict';

// Shared deterministic helpers for the offline HPOE learning loop.
// Node built-ins only: no runtime dependencies, no network.

const { createHash } = require('node:crypto');

function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().filter(key => value[key] !== undefined)
      .map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
  }
  if (typeof value === 'number' && !Number.isFinite(value)) throw new TypeError('Non-finite number');
  return JSON.stringify(value);
}

const sha256 = text => createHash('sha256').update(text).digest('hex');
const digest = value => sha256(canonical(value));

function hashSeed(...parts) {
  return parseInt(sha256(parts.join('\u0000')).slice(0, 8), 16) >>> 0;
}

// mulberry32: small, fast, reproducible across platforms.
function rng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Common random numbers: the same (seed, world, actor, event) always draws the
// same uniform value, so paired strategy comparisons share their randomness.
const draw = (...parts) => rng(hashSeed(...parts))();

function wilson(successes, n, z = 1.96) {
  if (!n) return { p: 0, low: 0, high: 1 };
  const p = successes / n;
  const denom = 1 + z * z / n;
  const centre = (p + z * z / (2 * n)) / denom;
  const half = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / denom;
  return { p, low: Math.max(0, centre - half), high: Math.min(1, centre + half) };
}

// Inverse standard normal CDF (Acklam), for multiplicity-adjusted intervals.
function zFor(alphaTwoSided) {
  const p = 1 - alphaTwoSided / 2;
  const a = [-39.6968302866538, 220.946098424521, -275.928510446969, 138.357751867269, -30.6647980661472, 2.50662827745924];
  const b = [-54.4760987982241, 161.585836858041, -155.698979859887, 66.8013118877197, -13.2806815528857];
  const c = [-0.00778489400243029, -0.322396458041136, -2.40075827716184, -2.54973253934373, 4.37466414146497, 2.93816398269878];
  const d = [0.00778469570904146, 0.32246712907004, 2.445134137143, 3.75440866190742];
  if (p > 0.97575) {
    const q = Math.sqrt(-2 * Math.log(1 - p));
    return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  const q = p - 0.5;
  const r = q * q;
  return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q /
    (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

function mean(values) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
}

// Deterministic percentile bootstrap of a mean.
function bootstrapMean(values, { seed = 1, resamples = 2000, alpha = 0.05 } = {}) {
  if (!values.length) return { mean: 0, low: 0, high: 0, n: 0 };
  const next = rng(seed);
  const means = [];
  for (let r = 0; r < resamples; r++) {
    let sum = 0;
    for (let i = 0; i < values.length; i++) sum += values[Math.floor(next() * values.length)];
    means.push(sum / values.length);
  }
  means.sort((x, y) => x - y);
  const pick = q => means[Math.min(resamples - 1, Math.max(0, Math.floor(q * resamples)))];
  return { mean: mean(values), low: pick(alpha / 2), high: pick(1 - alpha / 2), n: values.length };
}

const round = (value, places = 4) => Number(value.toFixed(places));

module.exports = { canonical, sha256, digest, hashSeed, rng, draw, wilson, zFor, mean, bootstrapMean, round };
