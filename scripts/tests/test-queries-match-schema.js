#!/usr/bin/env node
// Every table, column and function the pages ask the database for must exist.
//
// A query that names a missing column fails in production while the fake
// backend in the browser tests ignores it: the organization page asked for
// community.profile_pic and broke, and "Connection accepted" notifications
// sorted by a connections.updated_at that doesn't exist. This check reads the
// code the pages actually load and compares each .from(...).select(...),
// filter, order and .rpc(...) with production's names
// (fixtures/production-schema.json) plus whatever the repository's migrations
// dated on or after that snapshot create, so a new migration and the code that
// uses it can land together.
//
// Refresh the snapshot (read-only, names only) with:
//   select json_build_object(
//     'tables', (select json_object_agg(table_name, cols) from (select table_name, json_agg(column_name order by ordinal_position) cols
//                from information_schema.columns where table_schema = 'public' group by table_name) t),
//     'functions', (select json_agg(distinct proname order by proname) from pg_proc where pronamespace = 'public'::regnamespace));

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');
const snapshot = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/production-schema.json'), 'utf8'));
const tables = new Map(Object.entries(snapshot.tables).map(([name, cols]) => [name, new Set(cols)]));
const functions = new Set(snapshot.functions);
const ANY = Symbol('any column');

// Objects that migrations on or after the snapshot date create.
const since = snapshot.captured.replace(/-/g, '');
const migrations = path.join(root, 'supabase/sql/migrations');
for (const file of fs.readdirSync(migrations).filter(f => f.endsWith('.sql') && f.slice(0, 8) >= since)) {
  const sql = fs.readFileSync(path.join(migrations, file), 'utf8');
  for (const m of sql.matchAll(/CREATE\s+FUNCTION\s+(?:OR\s+REPLACE\s+)?(?:public\.)?(\w+)\s*\(/gi)) functions.add(m[1]);
  for (const m of sql.matchAll(/CREATE\s+OR\s+REPLACE\s+FUNCTION\s+(?:public\.)?(\w+)\s*\(/gi)) functions.add(m[1]);
  for (const m of sql.matchAll(/CREATE\s+(?:OR\s+REPLACE\s+)?VIEW\s+(?:public\.)?(\w+)/gi)) tables.set(m[1], ANY);
  for (const m of sql.matchAll(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:public\.)?(\w+)\s*\(([\s\S]*?)\n\);/gi)) {
    const cols = m[2].split('\n').map(line => (line.trim().match(/^"?(\w+)"?\s+\w/) || [])[1])
      .filter(name => name && !/^(PRIMARY|UNIQUE|CHECK|FOREIGN|CONSTRAINT|EXCLUDE)$/i.test(name));
    tables.set(m[1], new Set(cols));
  }
  for (const m of sql.matchAll(/ALTER\s+TABLE\s+(?:ONLY\s+)?(?:public\.)?(\w+)([\s\S]*?);/gi)) {
    const set = tables.get(m[1]);
    if (!(set instanceof Set)) continue;
    for (const c of m[2].matchAll(/ADD\s+COLUMN\s+(?:IF\s+NOT\s+EXISTS\s+)?"?(\w+)"?/gi)) set.add(c[1]);
  }
}

// The code the pages load: their scripts and everything those import.
const loaded = new Set();
function load(file) {
  file = path.normalize(file);
  if (loaded.has(file) || !fs.existsSync(file) || !/\.m?js$/.test(file)) return;
  loaded.add(file);
  const src = fs.readFileSync(file, 'utf8');
  for (const m of src.matchAll(/(?:import\s[^'"]*?from\s*|import\s*\(\s*|import\s+)['"](\.{1,2}\/[^'"?]+)/g)) load(path.join(path.dirname(file), m[1]));
  for (const m of src.matchAll(/['"](assets\/js\/[\w/.-]+\.js)/g)) load(path.join(root, m[1]));
}
const pages = fs.readdirSync(root).filter(f => f.endsWith('.html'));
for (const page of pages) {
  const html = fs.readFileSync(path.join(root, page), 'utf8');
  for (const m of html.matchAll(/src=["']\.?\/?([^"'?]+\.m?js)/g)) load(path.join(root, m[1]));
  for (const m of html.matchAll(/(?:from|import\()\s*['"]\.?\/?(assets\/[^'"?]+\.m?js)/g)) load(path.join(root, m[1]));
}
// Inline module scripts in the pages query the database too.
const sources = [...loaded].map(file => [path.relative(root, file), fs.readFileSync(file, 'utf8')])
  .concat(pages.map(page => [page, fs.readFileSync(path.join(root, page), 'utf8')]));

function splitTop(text) {
  const parts = []; let depth = 0, current = '';
  for (const ch of text) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { parts.push(current); current = ''; } else current += ch;
  }
  parts.push(current);
  return parts.map(part => part.replace(/\s+/g, ' ').trim()).filter(Boolean);
}

const problems = [];
const hasColumn = (table, column) => tables.get(table) === ANY || tables.get(table).has(column);

function checkSelect(table, select, where) {
  for (const part of splitTop(select)) {
    const embed = part.match(/^(?:(\w+)\s*:\s*)?(\w+)(?:!\w+)*\s*\((.*)\)$/s);
    if (embed) {
      const [, , target, inner] = embed;
      if (tables.has(target)) checkSelect(target, inner, where);
      else if (!hasColumn(table, target)) problems.push(`${where}: ${table} has no table or foreign key "${target}" to embed`);
      continue;
    }
    if (part === '*' || /^count(\(|$)/.test(part)) continue;
    let column = part.split('::')[0].split('->')[0];
    if (column.includes(':')) column = column.split(':')[1];
    column = column.trim();
    if (/^\w+$/.test(column) && !hasColumn(table, column)) problems.push(`${where}: ${table}.${column} does not exist`);
  }
}

const FROM = /\.from\(\s*['"`](\w+)['"`]\s*\)/g;
for (const [file, src] of sources) {
  const line = index => src.slice(0, index).split('\n').length;
  for (const m of src.matchAll(/\.rpc\(\s*['"](\w+)['"]/g)) {
    if (!functions.has(m[1])) problems.push(`${file}:${line(m.index)}: function ${m[1]} does not exist`);
  }
  const froms = [...src.matchAll(FROM)];
  froms.forEach((m, i) => {
    const table = m[1], where = `${file}:${line(m.index)}`;
    if (!tables.has(table)) { problems.push(`${where}: table ${table} does not exist`); return; }
    const end = Math.min(froms[i + 1]?.index ?? src.length, m.index + 1500);
    let chain = src.slice(m.index + m[0].length, end);
    const statementEnd = chain.search(/;\s*\n/);
    if (statementEnd >= 0) chain = chain.slice(0, statementEnd);
    const select = chain.match(/\.select\(\s*(['"`])([\s\S]*?)\1/);
    if (select && !select[2].includes('${')) checkSelect(table, select[2], where);
    for (const f of chain.matchAll(/\.(eq|neq|in|is|order|gt|gte|lt|lte|ilike|like|contains|overlaps)\(\s*['"](\w+)['"]/g)) {
      if (!hasColumn(table, f[2])) problems.push(`${where}: ${table}.${f[2]} (in .${f[1]}) does not exist`);
    }
  });
}

assert.ok(loaded.size > 50, `expected to find the pages' scripts, found ${loaded.size}`);
assert.deepEqual([...new Set(problems)], [], 'queries name tables, columns or functions that production does not have');
console.log(`queries match the production schema: ok (${sources.length} files the pages load, snapshot ${snapshot.captured})`);
