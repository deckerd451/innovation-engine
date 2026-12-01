#!/usr/bin/env node
// On phones, tablets and touch screens the Projects dialog (#projects-modal)
// used the generic .modal.active layer (--z-modal: 200), under the mobile Home
// screen (700). Opened from Home (Discover's "Start it as a project",
// onboarding) it was invisible, while the dialog focus trap made Home inert,
// so Home appeared frozen. Like the confirmation dialog
// (test-logout-confirm-layer.js), it gets its own layer: above every surface
// that opens it, below the dialogs that must stay on top of it, and only where
// the mobile Home screen exists, so desktop is unchanged.
// scripts/tests/browser/run-discover.mjs checks the same thing with real taps.
const assert = require('node:assert/strict');
const fs = require('node:fs');

const read = (file) => fs.readFileSync(file, 'utf8');
const designSystem = read('assets/css/design-system.css');
const mobileYouCss = read('assets/css/mobile-you.css');
const base = read('assets/css/base.css');
const nodePanel = read('assets/js/node-panel.js');

const MOBILE = '@media (max-width: 1023px), (pointer: coarse)';
assert.ok(mobileYouCss.includes(MOBILE), 'the mobile Home screen uses the phone, tablet and touch query');
const rule = designSystem.match(/@media \(max-width: 1023px\), \(pointer: coarse\) \{\s*#projects-modal\.modal\.active\s*\{\s*z-index:\s*(\d+)\s*!important;\s*\}\s*\}/);
assert.ok(rule, 'design-system.css layers #projects-modal.modal.active within the same query as the mobile Home screen');
const projectsZ = Number(rule[1]);
// Only there: no unscoped rule changes the desktop layer.
assert.equal((designSystem.match(/#projects-modal/g) || []).length, 1, 'no other rule layers the Projects dialog');

const below = {
  'mobile Home screen': Number((mobileYouCss.match(/#mobile-you-screen\.mobile-you-screen\s*\{[^}]*z-index:\s*(\d+)/) || [])[1]),
  'profile side panel': Number((nodePanel.match(/panelElement\.id = 'node-side-panel';[\s\S]*?z-index:\s*(\d+)/) || [])[1]),
  'tab bar': Number((base.match(/z-index:\s*(\d+);\s*\/\* above every surface, as the previous bottom bar \*\//) || [])[1]),
};
for (const [name, z] of Object.entries(below)) {
  assert.ok(z, `found the ${name} z-index`);
  assert.ok(projectsZ > z, `Projects dialog (${projectsZ}) is above the ${name} (${z})`);
}
const above = {
  'confirmation dialog': Number((designSystem.match(/#ds-confirm-modal\.modal\.active\s*\{\s*z-index:\s*(\d+)\s*!important;/) || [])[1]),
  'profile modal': Number((base.match(/#profile-modal\.modal\s*\{[^}]*z-index:\s*(\d+)/) || [])[1]),
};
for (const [name, z] of Object.entries(above)) {
  assert.ok(z, `found the ${name} z-index`);
  assert.ok(projectsZ < z, `the ${name} (${z}) stays above the Projects dialog (${projectsZ})`);
}

console.log('projects dialog layer contracts passed');
