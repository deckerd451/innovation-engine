#!/usr/bin/env node
// Experience Presentation 0.3.3 is allowlisted to one pilot member: every rule
// in its stylesheet must be scoped to html.xp-v033 (inside @media too), so
// nothing changes for anyone the flag doesn't list.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Both presentation stylesheets: Home/Discover, and the rest of the app.
const css = ['experience-v033.css', 'experience-v033-app.css']
  .map(file => fs.readFileSync(path.join(__dirname, '../../assets/css', file), 'utf8'))
  .join('\n')
  .replace(/\/\*[\s\S]*?\*\//g, '');

// Split a selector list on top-level commas (not inside (), [] or quotes).
function splitSelectors(list) {
  const out = []; let depth = 0, quote = null, cur = '';
  for (const ch of list) {
    if (quote) { if (ch === quote) quote = null; cur += ch; continue; }
    if (ch === '"' || ch === "'") { quote = ch; cur += ch; continue; }
    if (ch === '(' || ch === '[') depth++;
    if (ch === ')' || ch === ']') depth--;
    if (ch === ',' && depth === 0) { out.push(cur); cur = ''; continue; }
    cur += ch;
  }
  out.push(cur);
  return out;
}

// Collect every style rule's selector list, descending into at-rules.
const selectors = [];
(function walk(text) {
  let i = 0;
  while (i < text.length) {
    const open = text.indexOf('{', i);
    if (open < 0) break;
    const head = text.slice(i, open).trim();
    let depth = 1, j = open + 1;
    while (j < text.length && depth) { if (text[j] === '{') depth++; else if (text[j] === '}') depth--; j++; }
    const body = text.slice(open + 1, j - 1);
    if (head.startsWith('@')) {
      if (/^@(media|supports|layer|container)\b/.test(head)) walk(body);
      else assert.fail(`unexpected at-rule: ${head}`);
    } else {
      selectors.push(...splitSelectors(head).map(s => s.trim()).filter(Boolean));
    }
    i = j;
  }
}(css));

assert.ok(selectors.length > 50, `found ${selectors.length} selectors`);
const unscoped = selectors.filter(s => !/^html\.xp-v033(?![\w-])/.test(s));
assert.deepEqual(unscoped, [], 'every selector starts with html.xp-v033');
// The page script only ever sets the class for listed, signed-in members.
const js = fs.readFileSync(path.join(__dirname, '../../assets/js/experience-v033.js'), 'utf8');
assert.match(js, /root\.classList\.toggle\(CLASS, on\)/);
// No writes, telemetry, storage or direct requests. The only read is the
// photo lookup for people rows on screen: existing columns, read-only, and
// shown only under the app's own photo policy (window.profilePhotoUrl).
assert.ok(!/fetch\(|XMLHttpRequest|localStorage|sessionStorage|sendBeacon|\.insert\(|\.update\(|\.upsert\(|\.delete\(|\.rpc\(|functions\.invoke|\.channel\(/.test(js), 'no writes, calls, storage or telemetry');
const reads = js.match(/\.from\('[a-z_]+'\)/g) || [];
assert.deepEqual(reads, [".from('community')"], 'one read, of community');
assert.match(js, /\.select\('id, user_id, image_url, photo_visible, photo_consent_at, avatar_storage_path'\)/, 'photo columns only (no names)');
// Private avatars are signed only for members the photo policy allows; the
// storage call happens inside refreshProfilePhotoUrl, so check its use too.
assert.ok(!/\.storage\b/.test(js), 'no direct storage calls');
const refreshes = js.match(/refreshProfilePhotoUrl\?\.\(/g) || [];
assert.equal(refreshes.length, 1, 'one place signs private avatars');
assert.match(js, /const allowed = \(data \|\| \[\]\)\.filter\(person => !window\.shouldHideProfilePhoto\(person\)\);\s*[\s\S]{0,200}?await Promise\.all\(allowed\.slice\(i, i \+ 6\)\.map\(person => Promise\.resolve\(window\.refreshProfilePhotoUrl\?\.\(/, 'signing only for members the policy allows');
assert.match(js, /photoCache\.clear\(\)/, 'photo decisions are dropped on stop (they depend on the viewer)');
assert.match(js, /window\.profilePhotoUrl\(person\)/, 'photos only through the app\'s photo policy');
const html = fs.readFileSync(path.join(__dirname, '../../index.html'), 'utf8');
assert.match(html, /window\.ExperiencePresentationV033 = \{ members: \[\"11484362-de0b-4774-8482-0f8d9581c8fc\"\] \};/, 'only the explicitly approved pilot member is allowlisted');
// The pilot member may also be listed in another owner-only pilot flag
// (the external-knowledge pilot, #472), but nowhere else.
const PILOT = '11484362-de0b-4774-8482-0f8d9581c8fc';
const PILOT_FLAGS = /window\.(ExperiencePresentationV033|DiscoverExternalKnowledge) = \{ members: \[/;
const pilotLines = html.split('\n').filter(line => line.includes(PILOT));
assert.ok(pilotLines.length >= 1 && pilotLines.every(line => PILOT_FLAGS.test(line)), 'the pilot member appears only in owner-only pilot flags');
assert.equal(pilotLines.filter(line => line.includes('ExperiencePresentationV033')).length, 1, 'the Experience Presentation lists the pilot member exactly once');
assert.equal((pilotLines.join('\n').match(new RegExp(PILOT, 'g')) || []).length, pilotLines.length, 'once per pilot flag');
console.log(`experience css: ${selectors.length} selectors, all scoped`);
