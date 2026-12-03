'use strict';

// PR #469's lexical matcher (ChatGPT, head be1079c77aa7f0c4f50b1b8b39126cc6ef57dc1a),
// ported to CommonJS unchanged in behaviour, for evaluation as a baseline
// only. Not used for retrieval.

const tokens = value => new Set((typeof value === 'string' ? value.toLowerCase().match(/[a-z0-9]+/g) || [] : [])
  .filter(t => t.length > 2 && !['the', 'and', 'for', 'with', 'how', 'can', 'could', 'what', 'about', 'find', 'help', 'project', 'projects', 'charleston'].includes(t)));

function matchProjects(query, items, limit = 3) {
  const q = tokens(query);
  if (!q.size || !Number.isInteger(limit) || limit < 1) return [];
  return items.map(item => {
    const title = tokens(item.title), summary = tokens(item.summary);
    let score = 0, overlap = 0;
    for (const t of q) { if (title.has(t) || summary.has(t)) overlap++; score += (title.has(t) ? 2 : 0) + (summary.has(t) ? 1 : 0); }
    return { ...item, score, overlap };
  }).filter(item => item.overlap >= Math.min(2, q.size))
    .sort((a, b) => b.score - a.score || (a.url < b.url ? -1 : a.url > b.url ? 1 : 0)).slice(0, Math.min(limit, 10));
}

module.exports = { matchProjects };
