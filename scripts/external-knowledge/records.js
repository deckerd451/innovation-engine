'use strict';

// External knowledge records for Innovation Engine: historical CharlestonHacks
// Devpost submissions and upcoming events (CharlestonHacks, Nearify), in one
// shape that keeps verified facts apart from AI-generated concepts.
//
// Offline and deterministic. Node built-ins only; no network, no member data.
// Everything read from an export is untrusted text: it is bounded, stripped
// of markup and control characters, and never interpreted.
//
// Canonical Devpost URL rules come from PR #469 (ChatGPT), credited.

const shared = require('../../assets/js/external-knowledge.js');
const KINDS = shared.KINDS;

// What a member is shown about each kind. Neither claims that a project is
// still active, that its makers are available, or that anyone is local.
const LABELS = Object.freeze({
  [KINDS.HISTORICAL]: 'Past hackathon project',
  [KINDS.EVENT]: 'Upcoming event',
});

// ---------------------------------------------------------------- text

const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f​-‏‪-‮⁦-⁩]/g;
function plain(value, max) {
  if (typeof value !== 'string') return '';
  const text = value
    .replace(CONTROL, ' ')
    .replace(/<[^>]*>/g, ' ')          // markup is never rendered or trusted
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ') // markdown images
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1') // markdown links keep their text only
    .replace(/[#*_`>|~]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return '';
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), Math.floor(max * 0.6)))}…`;
}

// Contact details never belong in external knowledge, even in a description.
function scrubContacts(text) {
  return text
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[email removed]')
    .replace(/(\+?\d[\d\s().-]{7,}\d)/g, '[number removed]')
    .replace(/\b(?:https?:\/\/|www\.)\S+|\b[\w-]+(?:\.[\w-]+)*\.(?:com|org|net|io|dev|app|me|co|edu|ly)\/\S*/gi, '[link removed]')
    .replace(/(^|[\s(])@[A-Za-z0-9_]{2,}/g, '$1[handle removed]');
}

// ---------------------------------------------------------------- URLs

// From PR #469 (shared with the browser): only Devpost project pages and the
// Innovation Engine hackathon's own submission pages.
const canonicalDevpostUrl = shared.canonicalDevpostUrl;

// Event pages must be https on a host the source is allowed to use.
function canonicalEventUrl(value, allowedHosts) {
  try {
    const u = new URL(String(value || '').trim());
    if (u.protocol !== 'https:' || u.username || u.password) return null;
    const host = u.hostname.toLowerCase();
    if (!allowedHosts.some(allowed => host === allowed || host.endsWith(`.${allowed}`))) return null;
    u.hash = '';
    return u.href;
  } catch { return null; }
}

// ---------------------------------------------------------------- CSV

// RFC 4180: quoted fields, doubled quotes, newlines inside quotes, CRLF.
function parseCsv(text) {
  const rows = [];
  let row = [], field = '', quoted = false;
  const src = String(text || '').replace(/^﻿/, '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += ch;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  const [header = [], ...body] = rows.filter(r => r.some(cell => cell.trim() !== ''));
  const names = header.map(name => name.trim());
  return body.map(cells => Object.fromEntries(names.map((name, index) => [name, cells[index] ?? ''])));
}

// ---------------------------------------------------------------- Devpost

// Only these columns are ever read from an export, whatever else it holds
// (names, emails, schools, team details are ignored, never copied). Each
// field accepts the first matching header, case-insensitively.
const DEVPOST_COLUMNS = Object.freeze({
  title: ['Project Title', 'Title', 'Project Name', 'Name'],
  url: ['Submission Url', 'Submission URL', 'Project URL', 'Project Url', 'URL', 'Url'],
  tagline: ['Tagline', 'Elevator Pitch', 'Project Tagline'],
  about: ['About The Project', 'About the project', 'Description', 'Project Description', 'Summary'],
  builtWith: ['Built With', 'Built with', 'Technologies'],
  visibility: ['Project Status', 'Gallery Visible', 'Gallery Visibility', 'Visible In Gallery', 'Gallery', 'Visibility', 'Published'],
  submittedAt: ['Project Created At', 'Submitted At', 'Created At'],
});
const VISIBLE = new Set(['yes', 'true', 'visible', 'published', 'public', 'gallery', 'shown', '1', 'y']);
// Devpost's own export says "Submitted (Gallery/Visible)" or "Submitted (Hidden)".
const DEVPOST_VISIBLE = /\(\s*gallery\s*\/\s*visible\s*\)/i;

function pick(row, names) {
  const keys = Object.keys(row);
  for (const name of names) {
    const key = keys.find(k => k.trim().toLowerCase() === name.toLowerCase());
    if (key !== undefined) return row[key];
  }
  return undefined;
}

// A row is imported only when its visibility is explicitly visible: missing,
// blank, unknown or hidden values are excluded (fail closed).
function devpostVisible(row) {
  const value = pick(row, DEVPOST_COLUMNS.visibility);
  if (typeof value !== 'string') return false;
  if (/hidden/i.test(value)) return false;
  return DEVPOST_VISIBLE.test(value) || VISIBLE.has(value.trim().toLowerCase());
}

// "About the project" is free text that can hold team names, contact
// details, costs and links. Only the sections that describe what the
// project is and why are used; when it has no headings, its first
// paragraph. Team, contact, build, deployment, cost and roadmap sections
// are never read.
const KEEP_SECTION = /^(what it does|what does it do|project overview|overview|about|summary|the problem|problem|the challenge|inspiration|why it matters|impact|impact and feasibility|the idea)\b/i;
function heading(line) {
  const m = line.match(/^\s*#{1,6}\s*(.+?)\s*#*\s*$/) || line.match(/^\s*[-*]?\s*\*\*(.+?)\*\*\s*:?\s*$/);
  return m ? m[1].replace(/[^\p{L}\p{N}' ]+/gu, ' ').replace(/\s+/g, ' ').trim() : null;
}
function describingText(about) {
  const lines = String(about || '').replace(/\r\n?/g, '\n').split('\n');
  const sections = [];
  let current = { title: null, lines: [] };
  for (const line of lines) {
    const title = heading(line);
    if (title !== null) { sections.push(current); current = { title, lines: [] }; } else current.lines.push(line);
  }
  sections.push(current);
  const kept = sections.filter(sec => sec.title && KEEP_SECTION.test(sec.title.replace(/^(the )?problem .*/i, 'problem')));
  // Describing sections first ("what it does"), then why.
  kept.sort((a, b) => Number(/inspiration|why|impact/i.test(a.title)) - Number(/inspiration|why|impact/i.test(b.title)));
  if (kept.length) return kept.map(sec => sec.lines.join('\n').trim()).filter(Boolean).join('\n\n');
  if (sections.some(sec => sec.title)) return (sections[0].lines.join('\n').trim().split(/\n\s*\n/)[0] || '');
  return String(about || '').trim().split(/\n\s*\n/)[0] || '';
}

// The section that says what the project does (not why): "what it does",
// overview, the problem. Empty when the text has no such heading.
function describingSection(aboutText) {
  let current = null;
  for (const line of String(aboutText || '').replace(/\r\n?/g, '\n').split('\n')) {
    const title = heading(line);
    if (title !== null) {
      if (current && current.lines.join('').trim()) return current.lines.join('\n').trim();
      const name = title.replace(/^(the )?problem .*/i, 'problem');
      current = KEEP_SECTION.test(name) && !/inspiration|why|impact/i.test(name) ? { lines: [] } : null;
    } else if (current) current.lines.push(line);
  }
  return current ? current.lines.join('\n').trim() : '';
}

function fromDevpostRow(row, { gallery = null } = {}) {
  if (!row || typeof row !== 'object' || !devpostVisible(row)) return null;
  const title = scrubContacts(plain(pick(row, DEVPOST_COLUMNS.title), 120));
  const url = canonicalDevpostUrl(pick(row, DEVPOST_COLUMNS.url));
  const tagline = scrubContacts(plain(pick(row, DEVPOST_COLUMNS.tagline), 200));
  const about = scrubContacts(plain(describingText(pick(row, DEVPOST_COLUMNS.about)), 700));
  // The summary is what the project does: the first describing section only.
  // Inspiration and impact stories (where teammates' names and personal
  // stories tend to be) stay in the longer detail, which is shown only when
  // separately authorized.
  const summary = tagline || plain(scrubContacts(plain(describingSection(pick(row, DEVPOST_COLUMNS.about)), 700)) || about, 320);
  if (!title || !url || !summary) return null;
  const builtWith = [...new Set(String(pick(row, DEVPOST_COLUMNS.builtWith) || '').split(/[,;\n]/)
    .map(item => plain(item, 40).toLowerCase()).filter(item => item && /^[a-z0-9][a-z0-9 .+#/-]*$/.test(item) && scrubContacts(item) === item && !item.includes('/')))].slice(0, 12);
  const submitted = Date.parse(String(pick(row, DEVPOST_COLUMNS.submittedAt) || ''));
  return makeRecord({
    kind: KINDS.HISTORICAL,
    id: `devpost:${url}`,
    title,
    summary,
    detail: about && about !== summary ? about : '',
    builtWith,
    // Each project names its own hackathon (from its gallery host).
    source: { name: gallery || shared.galleryName(url) || 'CharlestonHacks Devpost', url },
    facts: { submittedAt: Number.isFinite(submitted) ? new Date(submitted).toISOString() : null },
  });
}

// The gallery export: hidden and malformed rows are dropped before anything
// else happens, and duplicates collapse to one record per canonical URL.
function importDevpostCsv(text, options = {}) {
  const rows = parseCsv(text);
  const counts = { rows: rows.length, hidden: 0, invalid: 0, duplicate: 0, imported: 0 };
  const byUrl = new Map();
  for (const row of rows) {
    if (!devpostVisible(row)) { counts.hidden++; continue; }
    const record = fromDevpostRow(row, options);
    if (!record) { counts.invalid++; continue; }
    if (byUrl.has(record.id)) { counts.duplicate++; continue; }
    byUrl.set(record.id, record);
  }
  counts.imported = byUrl.size;
  return { records: [...byUrl.values()], counts };
}

// ---------------------------------------------------------------- events

const EVENT_SOURCES = Object.freeze({
  charlestonhacks: { name: 'CharlestonHacks', hosts: ['charlestonhacks.com', 'devpost.com', 'lu.ma', 'luma.com', 'eventbrite.com', 'meetup.com'] },
  nearify: { name: 'Nearify', hosts: ['nearify.app', 'nearify.com', 'charlestonhacks.com', 'lu.ma', 'luma.com', 'eventbrite.com', 'meetup.com'] },
});

// Events are only ever offered while upcoming. The source decides which
// hosts its links may point to.
function fromEvent(row, sourceKey, { now = Date.now() } = {}) {
  const source = EVENT_SOURCES[sourceKey];
  if (!source || !row || typeof row !== 'object') return null;
  const title = plain(row.title, 120);
  const summary = scrubContacts(plain(row.summary || row.description, 400));
  const url = canonicalEventUrl(row.url, source.hosts);
  const startsAt = Date.parse(String(row.startsAt || ''));
  const endsAt = Date.parse(String(row.endsAt || row.startsAt || ''));
  if (!title || !url || !Number.isFinite(startsAt) || !Number.isFinite(endsAt) || endsAt < startsAt) return null;
  if (endsAt <= now) return null;
  return makeRecord({
    kind: KINDS.EVENT,
    id: `${sourceKey}:${url}`,
    title,
    summary,
    builtWith: [],
    source: { name: source.name, url },
    facts: { startsAt: new Date(startsAt).toISOString(), endsAt: new Date(endsAt).toISOString(), location: plain(row.location, 80) || null },
  });
}

// ---------------------------------------------------------------- shape

// A past project that carries the native platform's own name is kept as
// context (what was tried before) but never offered as a recommendation that
// competes with the platform itself.
const PLATFORM_NAMES = Object.freeze(['innovation engine']);
const nameKey = (text) => String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
function platformContext(kind, title) {
  if (kind !== KINDS.HISTORICAL || !PLATFORM_NAMES.includes(nameKey(title))) return null;
  return 'Shares the name of the Innovation Engine platform: shown as context, never as a competing recommendation';
}

// Verified facts are only what the source states. Activity, availability of
// the makers and local eligibility are unknown unless a source verifies them,
// and nothing here ever creates a member or infers who made what.
function makeRecord({ kind, id, title, summary, detail = '', builtWith, source, facts }) {
  const contextReason = platformContext(kind, title);
  return Object.freeze({
    id,
    kind,
    label: LABELS[kind],
    title,
    summary,
    detail,
    builtWith: Object.freeze(builtWith),
    source: Object.freeze({ ...source }),
    facts: Object.freeze({ activity: 'unknown', makersAvailable: 'unknown', localEligibility: 'unknown', ...facts }),
    recommend: !contextReason,
    contextReason,
    concepts: null,
  });
}

// AI-generated concepts are attached beside the facts, never mixed into them,
// and always marked unverified with where they came from.
function withConcepts(record, entry) {
  if (!record || !entry || !Array.isArray(entry.terms) || !entry.terms.length) return record;
  return Object.freeze({
    ...record,
    concepts: Object.freeze({
      terms: Object.freeze([...entry.terms]),
      generatedBy: entry.generatedBy || 'gemini',
      model: entry.model || null,
      generatedAt: entry.generatedAt || null,
      verified: false,
    }),
  });
}

function attachConcepts(records, cache) {
  const byId = cache && typeof cache === 'object' && cache.records && typeof cache.records === 'object' ? cache.records : {};
  return records.map(record => withConcepts(record, byId[record.id] && {
    ...byId[record.id],
    generatedBy: cache.generatedBy,
    model: cache.model,
    generatedAt: cache.generatedAt,
  }));
}

module.exports = {
  KINDS, LABELS, DEVPOST_COLUMNS, EVENT_SOURCES, PLATFORM_NAMES,
  plain, scrubContacts, canonicalDevpostUrl, canonicalEventUrl,
  parseCsv, devpostVisible, describingText, fromDevpostRow, importDevpostCsv, fromEvent,
  makeRecord, withConcepts, attachConcepts,
};
