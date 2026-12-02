#!/usr/bin/env node
// Experience Presentation 0.3.3 is allowlisted to one pilot member: every rule
// in its stylesheet must be scoped to html.xp-v033 (inside @media too), so
// nothing changes for anyone the flag doesn't list.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const css = fs.readFileSync(path.join(__dirname, '../../assets/css/experience-v033.css'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '');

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
      selectors.push(...head.split(/,(?![^(]*\))/).map(s => s.trim()).filter(Boolean));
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
assert.ok(!/fetch\(|XMLHttpRequest|localStorage|sessionStorage|sendBeacon|supabase/.test(js), 'no requests or storage');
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
