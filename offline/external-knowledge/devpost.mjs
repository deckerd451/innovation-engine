// Offline only. No network, member data, or production imports.
const tokens = value => new Set((typeof value === 'string' ? value.toLowerCase().match(/[a-z0-9]+/g) || [] : []).filter(t => t.length > 2 && !['the','and','for','with','how','can','could','what','about','find','help','project','projects','charleston'].includes(t)));
function canonical(value) {
  try {
    const u = new URL(value);
    const standard = u.origin === 'https://devpost.com' && /^\/software\/[a-z0-9-]+\/?$/i.test(u.pathname);
    const submission = u.origin === 'https://innovation-engine.devpost.com' && /^\/submissions\/[0-9]+-[a-z0-9_-]+\/?$/i.test(u.pathname);
    if (u.username || u.password || !(standard || submission)) return null;
    return u.origin + u.pathname.replace(/\/$/, '').toLowerCase();
  } catch { return null; }
}
export function indexProjects(records) {
  const seen = new Map();
  for (const row of Array.isArray(records) ? records : []) {
    if (!row || row.reviewed !== true || typeof row.title !== 'string' || !row.title.trim() || typeof row.summary !== 'string' || !row.summary.trim() || typeof row.gallery !== 'string' || !row.gallery.trim()) continue;
    const url = canonical(row.url);
    if (!url) continue;
    const item = { title: row.title.trim().slice(0, 200), summary: row.summary.trim().slice(0, 2000), gallery: row.gallery.trim().slice(0, 200), url, source: 'Devpost', status: 'historical submission', localEligibility: row.localEligibility === 'verified' ? 'verified' : 'unknown' };
    if (!seen.has(url)) seen.set(url, item);
  }
  return [...seen.values()];
}
export function matchProjects(query, records, limit = 3) {
  const q = tokens(query);
  if (!q.size || !Number.isInteger(limit) || limit < 1) return [];
  return indexProjects(records).map(item => {
    const title = tokens(item.title), summary = tokens(item.summary);
    let score = 0, overlap = 0;
    for (const t of q) { if (title.has(t) || summary.has(t)) overlap++; score += (title.has(t) ? 2 : 0) + (summary.has(t) ? 1 : 0); }
    return { ...item, score, overlap };
  }).filter(item => item.overlap >= Math.min(2, q.size)).sort((a,b) => b.score - a.score || (a.url < b.url ? -1 : a.url > b.url ? 1 : 0)).slice(0, Math.min(limit, 10));
}
