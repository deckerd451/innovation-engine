#!/usr/bin/env node
'use strict';

// Home layout (Phase 2), checked from the source so it runs in CI
// (the browser test, scripts/tests/browser/run-home-layout.mjs, measures it):
//  1. arrangeHome lists every Home section in both modes. A section left out
//     is pushed to the end by the moves; Your activity was, before this.
//  2. Returning members: what needs them, their work, what came of it, then
//     recommendations. New members keep discovery first.
//  3. The page is built in the new-member order, so nothing jumps before the
//     first arrangement.
//  4. Desktop is one column (the two-column grid left large gaps).

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');
const js = fs.readFileSync(path.join(root, 'assets/js/home-view.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'assets/css/home-view.css'), 'utf8');

const lists = js.match(/const order = participating\s*\?\s*(\[[^\]]*\])\s*:\s*(\[[^\]]*\]);/);
assert.ok(lists, 'arrangeHome has its two order lists');
const parse = text => JSON.parse(text.replace(/'/g, '"'));
const participating = parse(lists[1]);
const discover = parse(lists[2]);

const build = js.slice(js.indexOf('function build('), js.indexOf('async function refreshMine'));
const sections = [...build.matchAll(/<section class="home-section[^"]*" data-home="([a-z]+)"/g)].map(m => m[1]);
assert.deepEqual(sections.slice().sort(), ['attention', 'goal', 'happening', 'mine', 'picked', 'profile', 'signals', 'steps']);

// 1
assert.deepEqual(participating.slice().sort(), sections.slice().sort(), 'every section in the returning-member order');
assert.deepEqual(discover.slice().sort(), sections.slice().sort(), 'every section in the new-member order');
// 2
assert.deepEqual(participating, ['attention', 'goal', 'steps', 'mine', 'signals', 'picked', 'happening', 'profile']);
assert.deepEqual(discover, ['goal', 'attention', 'steps', 'picked', 'mine', 'signals', 'happening', 'profile']);
assert.ok(participating.indexOf('signals') < participating.indexOf('picked'), 'Your activity comes before recommendations');
assert.ok(participating.indexOf('attention') === 0, 'Needs your attention comes first for returning members');
// 3
assert.deepEqual(sections, discover, 'built in the new-member order');
// 4
const desktop = css.match(/\.home-view\[data-layout="desktop"\] \.home-grid \{([^}]*)\}/);
assert.ok(desktop, 'the desktop grid rule exists');
assert.match(desktop[1], /grid-template-columns:\s*minmax\(0,\s*1fr\);/, 'one column on desktop');
assert.doesNotMatch(css, /grid-template-columns:\s*minmax\(0,\s*1\.6fr\)\s*minmax\(0,\s*1fr\)/, 'the two-column Home grid is gone');

console.log('home layout order: ok');
