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

const list = js.match(/const order = (\[[^\]]*\]);/);
assert.ok(list, 'arrangeHome has one order list');
const order = JSON.parse(list[1].replace(/'/g, '"'));

const build = js.slice(js.indexOf('function build('), js.indexOf('async function refreshMine'));
const sections = [...build.matchAll(/<section class="home-section[^"]*" data-home="([a-z]+)"/g)].map(m => m[1]);
const parts = [...build.matchAll(/<div class="home-part[^"]*" data-home="([a-z]+)"/g)].map(m => m[1]);
// 1. Launchpad: Discover, what is waiting, Your steps, the member's own
// activity (their next actions), then one section for existing work.
assert.deepEqual(sections, ['goal', 'attention', 'steps', 'signals', 'more'], 'built in launchpad order');
assert.deepEqual(order, sections, 'arranged in the same order for everyone');
// 2. Existing work is kept, inside the secondary section; Your next step and the profile prompt are gone.
assert.deepEqual(parts, ['mine', 'happening']);
// Your activity is open, not behind a disclosure.
assert.doesNotMatch(build, /home-signals-details/);
assert.doesNotMatch(build, /data-home="(picked|profile)"/);
// 4
const desktop = css.match(/\.home-view\[data-layout="desktop"\] \.home-grid \{([^}]*)\}/);
assert.ok(desktop, 'the desktop grid rule exists');
assert.match(desktop[1], /grid-template-columns:\s*minmax\(0,\s*1fr\);/, 'one column on desktop');
assert.doesNotMatch(css, /grid-template-columns:\s*minmax\(0,\s*1\.6fr\)\s*minmax\(0,\s*1fr\)/, 'the two-column Home grid is gone');

console.log('home layout order: ok');
