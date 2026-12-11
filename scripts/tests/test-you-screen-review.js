#!/usr/bin/env node
// You screen review (Dec 9): the pieces that are logic or wording rather
// than layout. Layout is checked in run-you-screen.mjs.
//   - A project's avatar letter comes from the first word that names
//     something, so a title typed as a sentence ("I want to design…") does
//     not show "I".
//   - Your steps describe what the member did, including steps saved before
//     the wording changed, and say plainly where they are kept.
//   - Participation and collaboration settings are found through a kept
//     reference, so they keep working after You moves them under Account,
//     and they leave with the member on sign-out.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');
const home = fs.readFileSync(path.join(root, 'assets/js/home-view.js'), 'utf8');
const discover = fs.readFileSync(path.join(root, 'assets/js/discover.js'), 'utf8');
const xp = fs.readFileSync(path.join(root, 'assets/js/experience-v033.js'), 'utf8');

// projectInitial, evaluated from the source.
const start = home.indexOf('  const FILLER = new Set(');
const end = home.indexOf('\n  }\n', home.indexOf('function projectInitial', start)) + 4;
assert.ok(start > 0 && end > start, 'projectInitial is defined');
const projectInitial = new Function(`${home.slice(start, end)}; return projectInitial;`)();
for (const [title, letter] of [
  ['I want to design a robotic electrician for the home.', 'D'],
  ['Show and Tell', 'S'],
  ['We’re trying to start a community garden', 'S'],
  ['  "Harborhack 2026 prep"', 'H'],
  ['the 5k fun run', '5'],
  ['I', 'I'],
  ['', '?'],
  [null, '?'],
  ['élan studio', 'É'],
]) assert.equal(projectInitial(title), letter, JSON.stringify(title));
assert.match(home, /<span class="home-mine-icon" aria-hidden="true">\$\{esc\(projectInitial\(project\.title\)\)\}<\/span>/);

// Your steps wording.
// Self-report stays labelled as such (evidence labels), in plainer words.
assert.match(home, /Steps you picked in Discover, saved on this device and seen only by you\. “It happened” is your own report\./);
assert.doesNotMatch(home, /What you chose in Discover, kept on this device/);
assert.match(home, /const STEP_ACTIONS = \{ 'Opened the project form': 'Started a project' \};/, 'older steps read as what the member did');
assert.match(home, /\$\{stepAction\(step\.action\)\} \$\{shortDate\(step\.at\)\}/);
// Recorded only once the project exists (project-created), as a project step.
assert.match(discover, /title: String\(event\.detail\?\.name \|\| pending\.title\), action: 'Started a project' \}, pending\.memberId\);/);
assert.doesNotMatch(discover, /action: 'Opened the project form'/);
// Self-report stays labelled as such on each step.
assert.match(home, /done: 'You said it happened'/);

// View all: the row chevron, not a text glyph.
assert.match(home, /<span class="home-more-cta" aria-hidden="true">\$\{chevron\}<\/span>/);

// Settings by reference; removed on sign-out.
assert.equal((home.match(/workEl\?\.querySelector\('\[data-pilot-control\]'\)/g) || []).length, 0);
// The pilot is found by its own reference (Settings shows it while open).
assert.equal((home.match(/pilotEl\?\.querySelector\('\[data-pilot-control\]'\)/g) || []).length, 2);
assert.equal((home.match(/pilotEl\?\.remove\(\);/g) || []).length, 2, 'the pilot leaves on sign-out and on a rebuild');
assert.match(home, /const settings = settingsEl\(\);/);
assert.match(home, /entrySettings = workEl\.querySelector\('\.home-entry-settings'\);/);
assert.equal((home.match(/entrySettings\?\.remove\(\);/g) || []).length, 2, 'settings leave on sign-out and on a rebuild for another width');
assert.match(home, /if \(workEl && entrySettings && !entrySettings\.isConnected\) workEl\.append\(entrySettings\);/, 'settings survive You re-rendering');

// You: Account is a section heading holding the settings, apps and actions.
assert.match(xp, /created\('h2', 'xp-account-label home-work-title'\)/);
assert.match(xp, /arrange\(top, \[header, edit, rightNow, cards, \.\.\.others, network, work, label, label && settings, apps, actions\]\)/);

console.log('You screen review: initials, steps wording, settings placement checks passed');
