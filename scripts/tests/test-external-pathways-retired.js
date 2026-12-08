#!/usr/bin/env node
// External Charleston pathways (data/hpe-published-opportunities.json) were
// retired by the owner on 2026-12-07. They show only where
// window.HPEExternalPathways === true, which index.html does not set:
//   - index.html never switches them on;
//   - each reader (Discover, Home's pick, the collaboration starter plan)
//     returns nothing unless the switch is on, before fetching the file;
//   - the freshness audit no longer runs daily.
// The browser suites run-discover and run-hpoe-collaboration check the
// pathways switched back on; every other suite runs with them off.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..', '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

const html = read('index.html');
assert.doesNotMatch(html, /HPEExternalPathways\s*=\s*true/, 'index.html does not switch the external pathways on');

const guarded = (file, guard, fetchLine) => {
  const source = read(file);
  const at = source.indexOf(guard);
  assert.ok(at >= 0, `${file}: the reader checks the switch`);
  const fetchAt = source.indexOf(fetchLine, at);
  assert.ok(fetchAt > at, `${file}: the switch is checked before the inventory is fetched`);
};
guarded('assets/js/discover.js', "if (window.HPEExternalPathways !== true) return [];", "fetch('./data/hpe-published-opportunities.json'");
guarded('assets/js/hpoe-collaboration.js', "if (root.HPEExternalPathways !== true) return [];", "fetch('./data/hpe-published-opportunities.json'");
guarded('assets/js/home-view.js', "const pathwaysOn = () => window.HPEExternalPathways === true && !!profile()?.id;", "fetch('./data/hpe-published-opportunities.json'");

assert.doesNotMatch(read('.github/workflows/hpe-opportunity-audit.yml'), /^\s*schedule:/m, 'the freshness audit no longer runs daily');

console.log('External pathways retired: off unless switched on, nothing fetched, no daily audit.');
