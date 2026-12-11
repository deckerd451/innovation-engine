#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const html = fs.readFileSync('index.html', 'utf8');
const scriptMatch = html.match(/<script\b[^>]*>\s*\/\/ Nearify referral handoff:[\s\S]*?<\/script>/i);
assert.ok(scriptMatch, 'index.html should contain the Nearify referral handoff script');
const script = scriptMatch[0].replace(/^<script\b[^>]*>|<\/script>$/gi, '');

function run(search, options = {}) {
  const classes = new Set();
  const storage = new Map(Object.entries(options.storage || {}));
  let replacement = null;
  const location = {
    pathname: '/index.html',
    search,
    hash: options.hash || ''
  };
  const localStorage = {
    getItem(key) {
      if (options.storageThrows) throw new Error('storage blocked');
      return storage.has(key) ? storage.get(key) : null;
    },
    setItem(key, value) {
      if (options.storageThrows) throw new Error('storage blocked');
      storage.set(key, String(value));
    }
  };
  const context = {
    URLSearchParams,
    window: { location },
    location,
    history: {
      state: { marker: 'kept' },
      replaceState(state, _title, url) {
        assert.deepEqual(state, { marker: 'kept' });
        replacement = url;
      }
    },
    document: { documentElement: { classList: { add: value => classes.add(value) } } },
    localStorage
  };
  vm.runInNewContext(script, context);
  return { classes, storage, replacement };
}

{
  const result = run('?from=nearify&campaign=spring', { hash: '#section' });
  assert.ok(result.classes.has('ie-door-nearify'), 'Nearify referral should apply co-brand immediately');
  assert.equal(result.storage.get('ie-front-door-brand'), 'nearify', 'referral should persist using existing brand key');
  assert.equal(result.replacement, '/index.html?campaign=spring#section', 'only referral marker should be removed');
}

{
  const result = run('?campaign=spring', {
    storage: { 'ie-front-door-brand': 'nearify' },
    hash: '#section'
  });
  assert.ok(result.classes.has('ie-door-nearify'), 'remembered Nearify brand should still be applied');
  assert.equal(result.replacement, null, 'ordinary arrival should not rewrite URL');
}

{
  const result = run('?campaign=spring');
  assert.ok(!result.classes.has('ie-door-nearify'), 'ordinary IE arrival should keep IE brand');
  assert.equal(result.replacement, null);
}

{
  for (const search of ['?from=innovation-engine', '?from=nearify&from=other']) {
    const result = run(search);
    assert.ok(!result.classes.has('ie-door-nearify'), 'unrecognized or ambiguous marker should not select Nearify');
    assert.equal(result.replacement, null, 'unrecognized or ambiguous marker should not rewrite URL');
  }
}

{
  const result = run('?from=nearify&campaign=spring', { storageThrows: true });
  assert.ok(result.classes.has('ie-door-nearify'), 'co-brand should still appear when storage is blocked');
  assert.equal(result.replacement, '/index.html?campaign=spring', 'referral should still be removed when storage is blocked');
}

console.log('Nearify referral handoff checks passed');
