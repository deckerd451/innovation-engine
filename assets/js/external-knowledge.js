// External knowledge retrieval, shared by the browser (Discover, behind the
// DiscoverExternalKnowledge pilot flag) and Node (scripts/external-knowledge:
// tests, evaluation, audit), so both run exactly the same matching.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ExternalKnowledge = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

// Retrieval over external knowledge records (records.js) for one member query.
//
// Evidence, strongest first:
//   - the member's own specific words in the title, summary or tools;
//   - a Gemini concept for this query (the searchTerms Discover already
//     receives in its single discover-intelligence request, so no extra
//     request) matching a record's own words or its cached concepts;
//   - the member's words matching a record's cached concepts.
// Concepts are AI-generated and labelled as such; facts are only what the
// source states. Broad words ("community", "app", "help") never count alone,
// and without specific evidence nothing is returned (abstention).
//
// Native Innovation Engine projects come first: an external record that
// duplicates one is suppressed, never shown beside it.

const KINDS = Object.freeze({ HISTORICAL: 'historical-project', EVENT: 'upcoming-event' });
// Canonical Devpost project pages (rules from PR #469): no credentials,
// lowercase, query and hash dropped.
// CharlestonHacks' own hackathon galleries, by Devpost host, with the name
// shown as the source. A new hackathon is added here on purpose; any other
// Devpost subdomain is rejected.
const HACKATHON_GALLERIES = Object.freeze({
  'innovation-engine.devpost.com': 'Innovation Engine hackathon 2025 (CharlestonHacks)',
  'harborhack-2026.devpost.com': 'HarborHack 2026 (CharlestonHacks)',
});
const galleryName = (url) => { try { return HACKATHON_GALLERIES[new URL(url).hostname] || null; } catch { return null; } };
function canonicalDevpostUrl(value) {
  try {
    const u = new URL(String(value || '').trim());
    const standard = u.origin === 'https://devpost.com' && /^\/software\/[a-z0-9-]+\/?$/i.test(u.pathname);
    const submission = u.protocol === 'https:' && !u.port && Object.hasOwn(HACKATHON_GALLERIES, u.hostname) && /^\/submissions\/[0-9]+-[a-z0-9_-]+\/?$/i.test(u.pathname);
    if (u.username || u.password || !(standard || submission)) return null;
    return u.origin + u.pathname.replace(/\/$/, '').toLowerCase();
  } catch { return null; }
}
// Reuse: only a record carrying granted reuse rights (see authorization.js).
const reusable = (record) => record?.rights?.reuse === true;

const STOP = new Set(['a', 'an', 'the', 'and', 'or', 'but', 'of', 'in', 'on', 'to', 'by', 'at', 'as', 'be', 'is', 'it', 'we', 'me', 'my', 'do', 'so', 'if', 'no', 'up', 'us',
  'for', 'with', 'want', 'would', 'like', 'could', 'should', 'some', 'something', 'more', 'make', 'get', 'have', 'need', 'about', 'around', 'that', 'this', 'what',
  'how', 'can', 'are', 'our', 'you', 'your', 'from', 'way', 'ways', 'things', 'thing', 'really', 'just', 'there', 'their', 'they', 'them', 'better', 'able', 'where',
  'know', 'not', 'sure', 'here', 'when', 'who', 'which', 'into', 'over', 'out', 'all', 'any', 'every', 'also', 'than', 'then', 'its', 'has', 'had', 'was', 'were',
  'will', 'one', 'new', 'keep', 'keeps', 'kept', 'lot', 'lots', 'very', 'much', 'many', 'i', 'im', 'ive', 'id', 'let', 'lets', 'try', 'trying', 'use', 'using', 'used']);

// Words too broad to be a reason on their own (they can add to a match that
// has specific evidence).
// "ai" and "agent" joined this list with HarborHack 2026 ("Agent In The
// Loop"): nearly every project says them, so alone they match nothing.
const BROAD = new Set(['ai', 'agent', 'agents', 'agentic', 'community', 'communities', 'app', 'apps', 'application', 'platform', 'tool', 'tools', 'system', 'website', 'site', 'web', 'online', 'digital',
  'project', 'projects', 'help', 'helping', 'helps', 'people', 'person', 'local', 'charleston', 'city', 'build', 'building', 'create', 'creating', 'start', 'starting',
  'idea', 'ideas', 'solution', 'solutions', 'support', 'service', 'services', 'connect', 'connecting', 'connection', 'together', 'everyone', 'user', 'users', 'data',
  'technology', 'tech', 'innovation', 'hackathon', 'team', 'world', 'life', 'easy', 'easier', 'simple', 'smart', 'better', 'improve', 'improving', 'make', 'making',
  'find', 'finding', 'access', 'resource', 'resources', 'information', 'info', 'network', 'program', 'programs', 'public', 'social', 'work', 'working', 'time',
  // When, not what: a time word is never a topic.
  'weekend', 'weekends', 'week', 'weekly', 'night', 'nights', 'evening', 'evenings', 'morning', 'mornings', 'day', 'days', 'daily', 'month', 'monthly',
  'year', 'yearly', 'today', 'tonight', 'tomorrow', 'summer', 'winter', 'spring', 'fall', 'autumn', 'season']);

// Two-letter tokens that carry meaning.
const SHORT = new Set(['ai', 'ar', 'vr', 'xr', '3d', 'ml', 'ux', 'ui', 'iot', 'gis']);

function stem(word) {
  if (SHORT.has(word)) return word;
  if (word.length > 5 && word.endsWith('ing')) return word.slice(0, -3).replace(/(.)\1$/, '$1');
  if (word.length > 4 && word.endsWith('ies')) return `${word.slice(0, -3)}y`;
  if (word.length > 4 && word.endsWith('ed') && !word.endsWith('eed')) return word.slice(0, -2).replace(/(.)\1$/, '$1');
  if (word.length > 4 && word.endsWith('es') && /(ss|sh|ch|x|z)es$/.test(word)) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
  return word;
}

function words(text) {
  return (String(text || '').toLowerCase().match(/[a-z0-9]+/g) || [])
    .filter(word => (word.length > 2 || SHORT.has(word)) && !STOP.has(word));
}
const stems = (text) => new Set(words(text).map(stem));
const specific = (word) => !BROAD.has(word) && !BROAD.has(stem(word));
const phraseKey = (text) => words(text).map(stem).join(' ');

// A concept matches a record when the whole phrase appears in its text or
// equals one of its concepts. It must contain at least one specific word:
// "community app" or "local people" are as broad as their words.
function conceptHits(concepts, haystackStems, recordConcepts) {
  const keys = new Set((recordConcepts || []).map(phraseKey).filter(Boolean));
  const out = [];
  for (const concept of concepts) {
    const key = phraseKey(concept);
    if (!key) continue;
    const parts = key.split(' ');
    if (!parts.some(specific)) continue;
    if (keys.has(key) || parts.every(part => haystackStems.has(part))) out.push(concept);
  }
  return out;
}

const normTitle = (text) => words(text).map(stem).join(' ');

// Devpost pages a native project names, canonicalised exactly as records are,
// so /software/tidewatch-v2 is never mistaken for /software/tidewatch.
const DEVPOST_LINK = /(?:https?:\/\/)?(?:(?:innovation-engine|harborhack-2026)\.)?devpost\.com\/(?:software|submissions)\/[a-z0-9_-]+/gi;
function linkedPages(project) {
  const text = `${project.description || ''} ${project.website || ''}`;
  return new Set((text.match(DEVPOST_LINK) || []).map(link => canonicalDevpostUrl(/^https?:/i.test(link) ? link.replace(/^http:/i, 'https:') : `https://${link}`)).filter(Boolean));
}

// An external record duplicates a native project when the native project
// names its exact page, or their titles are the same once normalised.
function duplicateOf(record, nativeProjects) {
  const title = normTitle(record.title);
  for (const project of nativeProjects || []) {
    if (!project) continue;
    if (record.source?.url && linkedPages(project).has(record.source.url)) return project;
    if (title && normTitle(project.title) === title) return project;
  }
  return null;
}

const DEFAULTS = Object.freeze({ minScore: 3, historical: 2, events: 1 });

// query: the member's words. queryConcepts: Gemini searchTerms for this query
// (optional; [] when Gemini is off, unavailable or declined).
function retrieve(query, { records = [], queryConcepts = [], nativeProjects = [], now = Date.now(), options = {} } = {}) {
  const config = { ...DEFAULTS, ...options };
  const own = words(query);
  const ownStems = new Set(own.map(stem));
  const ownSpecific = new Set(own.filter(specific).map(stem));
  const concepts = [...new Set((Array.isArray(queryConcepts) ? queryConcepts : []).map(c => String(c || '').toLowerCase().trim()).filter(Boolean))].slice(0, 12);
  const results = [], suppressed = [], context = [];

  for (const record of Array.isArray(records) ? records : []) {
    if (!record || !record.id || !record.source?.url) continue;
    if (!reusable(record)) continue; // authorized for reuse, or never used
    if (record.kind === KINDS.EVENT && !(Date.parse(record.facts?.endsAt) > now)) continue;
    const titleStems = stems(record.title);
    const bodyStems = new Set([...stems(record.summary), ...stems(record.detail), ...(Array.isArray(record.builtWith) ? record.builtWith : []).flatMap(tool => [...stems(String(tool))])]);
    const allStems = new Set([...titleStems, ...bodyStems]);
    const recordConcepts = record.concepts?.terms || [];
    const conceptStems = new Set(recordConcepts.flatMap(term => [...stems(term)]));

    const why = [];
    let score = 0, evidence = 0;
    // 1. The member's own specific words.
    const ownTitle = [...ownSpecific].filter(word => titleStems.has(word));
    const ownBody = [...ownSpecific].filter(word => !titleStems.has(word) && bodyStems.has(word));
    score += ownTitle.length * 3 + ownBody.length * 2;
    evidence += ownTitle.length + ownBody.length;
    const ownBroad = [...ownStems].filter(word => !ownSpecific.has(word) && allStems.has(word)).length;
    // 2. Gemini's concepts for this query, against the record's text or concepts.
    const viaQuery = conceptHits(concepts, allStems, recordConcepts);
    score += viaQuery.length * 2;
    evidence += viaQuery.length;
    // 3. The member's specific words against the record's cached concepts.
    const viaRecord = [...ownSpecific].filter(word => !allStems.has(word) && conceptStems.has(word));
    score += viaRecord.length * 1.5;
    evidence += viaRecord.length;
    if (!evidence || score < config.minScore) continue;
    score += Math.min(ownBroad, 2) * 0.5;

    const first = own.find(word => ownTitle.includes(stem(word)) || ownBody.includes(stem(word)));
    if (first) why.push({ basis: 'your-words', text: `Mentions “${first}”, as you did` });
    if (viaQuery.length) why.push({ basis: 'ai-concept', text: `Related idea: “${viaQuery[0]}” (suggested by Gemini, not verified)` });
    else if (viaRecord.length) {
      const word = own.find(w => viaRecord.includes(stem(w)));
      why.push({ basis: 'ai-concept', text: `Related to “${word}” (Gemini’s reading of this project, not verified)` });
    }

    const dupe = record.kind === KINDS.HISTORICAL ? duplicateOf(record, nativeProjects) : null;
    if (dupe) { suppressed.push({ id: record.id, reason: 'duplicates-native-project', nativeId: dupe.id ?? null }); continue; }

    const contextOnly = record.recommend === false || record.rights?.recommend === false;
    (contextOnly ? context : results).push({
      id: record.id,
      kind: record.kind,
      label: record.label,
      title: record.title,
      summary: record.summary,
      source: record.source.name,
      url: record.source.url,
      facts: record.facts,
      why,
      score: Math.round(score * 100) / 100,
      ...(contextOnly ? { contextReason: record.rights?.contextReason || record.contextReason } : {}),
    });
  }

  results.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
  const historical = results.filter(r => r.kind === KINDS.HISTORICAL).slice(0, config.historical);
  const events = results.filter(r => r.kind === KINDS.EVENT).slice(0, config.events);
  context.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  // context: relevant knowledge that is never offered as a recommendation.
  return { results: [...historical, ...events], context: context.slice(0, 3), suppressed, abstained: historical.length + events.length === 0 };
}

  return { retrieve, duplicateOf, stem, words, specific, reusable, canonicalDevpostUrl, galleryName, HACKATHON_GALLERIES, KINDS, BROAD, DEFAULTS };
});
