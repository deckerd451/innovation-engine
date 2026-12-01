'use strict';

// One entry point for external knowledge, for any part of Innovation Engine:
// Discover (recommendations a member can act on) and HPE/HPOE (attributed
// context: prior art for a plan, related upcoming events, what was tried
// before). Always gated by the owner's authorization (authorization.js).
//
//   const kb = createKnowledge({ records, authorization, nativeProjects });
//   kb.recommend(aspiration, { queryConcepts })  // Discover: actionable results
//   kb.context(aspiration, { queryConcepts })    // HPE/HPOE: context, never offered as a recommendation
//   kb.payloadForGemini()                         // only authorized records and fields
//
// Offline module: nothing here is wired into a production path.

const { applyAuthorization, aiPayload, validateAuthorization } = require('./authorization.js');
const { attachConcepts } = require('./records.js');
const { retrieve } = require('./retrieve.js');

function createKnowledge({ records = [], authorization, concepts = null, nativeProjects = [], now = () => Date.now() } = {}) {
  const check = validateAuthorization(authorization);
  const authorized = applyAuthorization(records, authorization);
  const withConcepts = concepts ? attachConcepts(authorized, concepts).map((r, i) => Object.freeze({ ...r, rights: authorized[i].rights })) : authorized;
  const clock = typeof now === 'function' ? now : () => now;

  const attribution = (item) => {
    const record = withConcepts.find(r => r.id === item.id);
    return { source: item.source, url: item.url, authorizedBy: record.rights.authorizedBy, scope: record.rights.scope };
  };

  return Object.freeze({
    valid: check.ok,
    problems: check.problems,
    size: withConcepts.length,

    // Discover: at most 2 past projects and 1 upcoming event, never a
    // context-only record or a duplicate of a native project.
    recommend(text, { queryConcepts = [] } = {}) {
      const r = retrieve(text, { records: withConcepts, queryConcepts, nativeProjects, now: clock() });
      return { results: r.results.map(item => ({ ...item, attribution: attribution(item) })), abstained: r.abstained, suppressed: r.suppressed };
    },

    // HPE/HPOE: what is relevant to an aspiration, each marked with how it
    // may be used. Context items inform plans and explanations; only items
    // marked 'recommendation' may be offered to a member as something to act on.
    context(text, { queryConcepts = [] } = {}) {
      const r = retrieve(text, { records: withConcepts, queryConcepts, nativeProjects, now: clock() });
      return [
        ...r.results.map(item => ({ ...item, use: 'recommendation', attribution: attribution(item) })),
        ...r.context.map(item => ({ ...item, use: 'context', attribution: attribution(item) })),
      ];
    },

    payloadForGemini() { return aiPayload(withConcepts); },
  });
}

module.exports = { createKnowledge };
