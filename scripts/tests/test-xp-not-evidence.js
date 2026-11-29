#!/usr/bin/env node
// XP and level are untrusted, member-editable display data
// (docs/XP_UNTRUSTED_DISPLAY_DATA.md). This test fails if evidence,
// capability or recommendation code reads them. Writing XP through
// DailyEngagement.awardXP (a display side effect) is allowed.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');

// Code that interprets members, capability, contribution or recommendations.
// New modules in these areas should be added here.
const EVIDENCE_GLOBS = [
  { dir: 'assets/js/intelligence', match: /\.js$/ },
  { dir: 'assets/js/suggestions', match: /\.js$/ },
  { dir: 'assets/js/opportunities', match: /\.js$/ },
  { dir: 'assets/js/unified-network', match: /\.js$/ },
  { dir: 'assets/js', match: /^(capability-[\w-]+|hpoe-[\w-]+|nearify-[\w-]+|collaboration-concierge|intelligent-recommendations|matchEngine|opportunity-people-resolver|relationship-evidence|smart-connection-suggestions|start-daily-digest[\w-]*|intelligenceEngine|evidence-[\w-]+)\.js$/ },
  { dir: 'supabase/functions', match: /\.ts$/, recursive: true },
  { dir: 'scripts/hpoe-learning', match: /\.js$/, recursive: true },
  { dir: 'supabase/sql/migrations', match: /(capab|nearify|intent|hpoe|hpe_|concierge|pulse|theme_part|suggest|recommend|relationship|evidence|brief).*\.sql$/i },
];

// Reads of XP/level. awardXP / XP_REWARDS do not match (no word boundary).
const PATTERNS = [
  { name: 'xp identifier', re: /\b(?:xp|total_xp|xp_to_next_level)\b/i },
  { name: 'member level property', re: /\b(?:profile|community|member|person|candidate|user|userStats|stats|peer|c|p|m)\??\.level\b/ },
  { name: 'level column in a select list', re: /\.select\(\s*['"`][^'"`]*\blevel\b/ },
  { name: 'SQL community level column', re: /\b(?:community|c|cm|m|p)\.level\b/i },
  { name: 'XP level helpers', re: /\b(?:calculate_level|xp_for_next_level|getLevelTitle|calculateLevel)\b/ },
];

// Remove comments so documentation of this rule does not trip the check.
function stripComments(text, file) {
  if (file.endsWith('.sql')) return text.replace(/--[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');
}

function violations(text, file) {
  const found = [];
  stripComments(text, file).split('\n').forEach((line, i) => {
    for (const p of PATTERNS) if (p.re.test(line)) found.push(`${file}:${i + 1} ${p.name}: ${line.trim().slice(0, 120)}`);
  });
  return found;
}

function listFiles(dir, match, recursive) {
  const abs = path.join(root, dir);
  if (!fs.existsSync(abs)) return [];
  const out = [];
  for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
    const rel = path.join(dir, entry.name);
    if (entry.isDirectory()) { if (recursive) out.push(...listFiles(rel, match, recursive)); }
    else if (match.test(entry.name)) out.push(rel);
  }
  return out;
}

// Negative controls: the detector must catch these.
for (const [snippet, file] of [
  ["const score = profile.xp * 2;", 'x.js'],
  ["if (candidate.level > 3) rank += 1;", 'x.js'],
  ["supabase.from('community').select('id, name, level')", 'x.js'],
  ["select c.id from community c where c.level >= 5", 'x.sql'],
  ["const w = c.total_xp / 100;", 'x.js'],
]) assert.ok(violations(snippet, file).length > 0, `detector missed: ${snippet}`);
// And must not flag allowed uses.
for (const [snippet, file] of [
  ["await window.DailyEngagement.awardXP(window.DailyEngagement.XP_REWARDS.SEND_MESSAGE, 'x');", 'x.js'],
  ["return battery.level < 0.2 && !battery.charging;", 'x.js'],
  ["evidence_level: 'proven' // xp is never evidence", 'x.js'],
  ["-- XP is display data only", 'x.sql'],
]) assert.deepEqual(violations(snippet, file), [], `false positive: ${snippet}`);

const files = [...new Set(EVIDENCE_GLOBS.flatMap((g) => listFiles(g.dir, g.match, g.recursive)))];
assert.ok(files.length > 40, `expected to scan the evidence modules, found only ${files.length}`);
assert.ok(files.includes('assets/js/intelligence/daily-brief-engine.js'));
assert.ok(files.includes('assets/js/capability-memory.js'));

const all = files.flatMap((f) => violations(fs.readFileSync(path.join(root, f), 'utf8'), f));
assert.deepEqual(all, [], `XP/level is untrusted display data and must not feed evidence or recommendations (docs/XP_UNTRUSTED_DISPLAY_DATA.md):\n${all.join('\n')}`);

console.log(`xp is not evidence: ok (${files.length} evidence, capability and recommendation files scanned)`);
