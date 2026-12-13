// Community intelligence for Discover: from what someone wants to make
// happen, work out what it would take, who in this community could help,
// what already exists, and what is still missing. Deterministic; it reads
// only what the member is already allowed to see, and works with or without
// Gemini (whose ideas, when the member accepts them, only add search terms).
//
// Evidence is labelled by strength and never inflated:
//   takes part   - an active member of a related project (participation)
//   endorsed     - other members endorsed this skill (social evidence)
//   lists        - the person lists the skill (their own declaration)
//   member of    - an active member of a local organization
// Nothing is a score shown to anyone, and nobody's ability is claimed.
(function () {
  'use strict';

  const lower = (value) => String(value ?? '').toLowerCase();
  const wordsOf = (value) => lower(value).match(/[a-z0-9+#]+/g) || [];
  const stem = (word) => (word.length > 4 && word.endsWith('s') && !word.endsWith('ss') ? word.slice(0, -1) : word);
  const norm = (value) => ` ${wordsOf(value).map(stem).join(' ')} `;
  const listed = (value) => (Array.isArray(value) ? value : String(value || '').split(','))
    .map(item => String(item || '').trim()).filter(Boolean);
  // Single words too broad to mean anything as a skill on their own.
  const GENERIC = new Set(['design', 'management', 'development', 'planning', 'community', 'data', 'business', 'marketing', 'events', 'event',
    'leadership', 'communication', 'communications', 'strategy', 'operations', 'research', 'writing', 'education', 'technology', 'support', 'service', 'services']);

  // What an aspiration can take. `skills` are how members list it;
  // `triggers` are words someone might use when they need it.
  const ROLES = [
    { key: 'organize', label: 'Organizing and coordinating', gives: 'can plan it, coordinate people and keep it moving',
      skills: ['community organizing', 'organizing', 'event planning', 'event management', 'event coordination', 'project management', 'program management', 'program coordination', 'coordination', 'logistics', 'volunteer management', 'volunteer coordination', 'facilitation', 'operations'],
      triggers: ['organize', 'organizing', 'event', 'events', 'gather', 'gathering', 'gatherings', 'meetup', 'meetups', 'festival', 'together', 'host', 'hosting', 'run', 'coordinate', 'launch', 'program', 'pathway', 'series', 'club', 'circle'] },
    { key: 'connect', label: 'Outreach and bringing people in', gives: 'can reach the people this is for and bring them in',
      skills: ['outreach', 'community outreach', 'community engagement', 'community building', 'networking', 'public relations', 'partnerships', 'recruiting', 'volunteer recruitment', 'social media', 'community management', 'marketing'],
      triggers: ['newcomer', 'newcomers', 'welcome', 'welcoming', 'connect', 'connected', 'connecting', 'reach', 'outreach', 'belong', 'belonging', 'join', 'members', 'neighbors', 'network', 'isolated', 'lonely', 'loneliness', 'include', 'inclusive'] },
    { key: 'teach', label: 'Teaching and mentoring', gives: 'can share what they know and help others learn',
      skills: ['teaching', 'mentoring', 'mentorship', 'tutoring', 'coaching', 'education', 'training', 'curriculum development', 'instruction', 'workshop facilitation', 'public speaking'],
      triggers: ['teach', 'teaching', 'learn', 'learning', 'mentor', 'mentoring', 'tutor', 'tutoring', 'class', 'classes', 'workshop', 'workshops', 'students', 'kids', 'youth', 'school', 'training', 'skills', 'coach'] },
    { key: 'tech', label: 'Technology and building tools', gives: 'can build the website, app or tools it needs',
      skills: ['software development', 'software engineering', 'web development', 'javascript', 'python', 'react', 'programming', 'app development', 'mobile development', 'full stack', 'backend', 'frontend', 'databases', 'machine learning', 'ai', 'data engineering', 'typescript', 'node.js'],
      triggers: ['app', 'apps', 'website', 'websites', 'platform', 'tool', 'software', 'online', 'digital', 'tech', 'technology', 'database', 'automate', 'ai', 'code', 'coding'] },
    { key: 'design', label: 'Design and storytelling', gives: 'can make it clear, inviting and easy to share',
      skills: ['graphic design', 'ux design', 'ui design', 'user experience', 'illustration', 'branding', 'photography', 'video', 'video production', 'content creation', 'copywriting', 'storytelling', 'creative writing', 'journalism', 'filmmaking'],
      triggers: ['story', 'stories', 'share', 'visible', 'brand', 'campaign', 'poster', 'posters', 'video', 'media', 'awareness', 'design', 'art', 'arts', 'mural', 'photo', 'photos'] },
    { key: 'resources', label: 'Funding and resources', gives: 'can help find money, sponsors, space or materials',
      skills: ['fundraising', 'grant writing', 'grants', 'sponsorship', 'budgeting', 'finance', 'accounting', 'nonprofit management', 'business development', 'donor relations'],
      triggers: ['fund', 'funding', 'money', 'grant', 'grants', 'sponsor', 'sponsors', 'budget', 'afford', 'cost', 'donation', 'donations', 'resources', 'sustain', 'sustainable', 'space', 'venue'] },
    { key: 'insight', label: 'Research and understanding needs', gives: 'can learn what people actually need and whether it is working',
      skills: ['user research', 'data analysis', 'surveys', 'evaluation', 'program evaluation', 'analytics', 'policy analysis', 'statistics', 'qualitative research', 'market research', 'research'],
      triggers: ['understand', 'needs', 'problem', 'research', 'measure', 'survey', 'evidence', 'impact', 'data', 'map', 'mapping', 'why'] },
    { key: 'local', label: 'Local knowledge and partners', gives: 'knows the local organizations and how things work here',
      skills: ['community development', 'nonprofit', 'local government', 'city planning', 'urban planning', 'public policy', 'government relations', 'social work', 'real estate'],
      triggers: ['charleston', 'neighborhood', 'neighborhoods', 'local', 'city', 'downtown', 'ashley', 'newcomer', 'newcomers', 'partners', 'organizations', 'nonprofits', 'county', 'island', 'pleasant', 'summerville'] },
    { key: 'hands', label: 'Hands-on making and fixing', gives: 'can build, fix, cook or grow what it needs',
      skills: ['construction', 'carpentry', 'woodworking', 'repair', 'electrical', 'plumbing', 'gardening', 'horticulture', 'landscaping', 'cooking', 'culinary', 'baking', 'sewing', 'crafts', 'fabrication', '3d printing'],
      triggers: ['food', 'meals', 'cook', 'cooking', 'garden', 'gardens', 'grow', 'growing', 'repair', 'woodworking', 'makers', 'craft', 'crafts', 'tools', 'homes', 'housing', 'build', 'fix'] },
    { key: 'care', label: 'Care and wellbeing', gives: 'brings experience supporting people’s health and wellbeing',
      skills: ['healthcare', 'nursing', 'counseling', 'social work', 'mental health', 'public health', 'caregiving', 'psychology', 'medicine', 'therapy', 'occupational therapy'],
      triggers: ['health', 'healthy', 'care', 'caregivers', 'wellbeing', 'mental', 'seniors', 'elders', 'elderly', 'lonely', 'loneliness', 'recovery', 'disability', 'disabilities', 'medical', 'stress'] },
    { key: 'advocacy', label: 'Advocacy and policy', gives: 'knows how to work with decision-makers and the rules',
      skills: ['advocacy', 'public policy', 'policy', 'law', 'legal', 'government relations', 'civic engagement', 'community advocacy', 'lobbying'],
      triggers: ['policy', 'council', 'law', 'laws', 'rights', 'advocate', 'advocacy', 'vote', 'voting', 'zoning', 'government', 'rules', 'access', 'equity'] },
  ];
  const role = (key) => ROLES.find(item => item.key === key) || null;
  const DONE = new Set(['archived', 'completed', 'closed', 'cancelled', 'canceled']);

  // Areas (Discover's optional themes) and intents point to roles too.
  // Each area adds only the capability it names, never general help such as
  // organizing or outreach that any idea could use.
  const THEME_ROLES = { food: ['hands'], animals: ['hands', 'care'], housing: ['hands', 'advocacy'], reading: ['teach'],
    history: ['insight'], youth: ['teach'], teaching: ['teach'], green: ['hands'], tech: ['tech'],
    events: ['organize'], organizing: ['organize'] };
  // Only intents that name a kind of help. Starting or helping with something
  // says nothing about what it needs, so those add no roles.
  const INTENT_ROLES = { learn: ['teach'], meet: ['connect'] };

  const BENEFICIARIES = [
    { label: 'Children and young people', words: ['kids', 'children', 'child', 'youth', 'teens', 'teenagers', 'students', 'young'] },
    { label: 'Older adults', words: ['seniors', 'elders', 'elderly', 'older', 'retirees', 'grandparents'] },
    { label: 'Newcomers', words: ['newcomer', 'newcomers', 'immigrants', 'refugees', 'transplants'] },
    { label: 'Neighbors', words: ['neighbors', 'neighbours', 'neighborhood', 'block', 'residents'] },
    { label: 'Families', words: ['families', 'family', 'parents', 'moms', 'dads'] },
    { label: 'Veterans', words: ['veterans', 'veteran'] },
    { label: 'Artists and makers', words: ['artists', 'musicians', 'makers', 'creatives'] },
    { label: 'Small businesses and founders', words: ['businesses', 'founders', 'entrepreneurs', 'startups'] },
    { label: 'People without stable housing', words: ['homeless', 'unhoused', 'homelessness'] },
    { label: 'People with disabilities', words: ['disability', 'disabilities', 'disabled', 'accessible'] },
    { label: 'Women and girls', words: ['women', 'girls'] },
  ];
  const CONSTRAINTS = [
    { label: 'Limited time', test: /\b(weekends?|evenings?|after work|part[- ]time|limited time|busy|an hour|a few hours|spare time)\b/i },
    { label: 'Little or no money', test: /\b(free|no money|low[- ]cost|cheap|on a budget|no budget|affordable|without funding)\b/i },
    { label: 'Online', test: /\b(online|remote|virtual)\b/i },
    { label: 'A specific place', test: /\b(downtown|north charleston|west ashley|james island|johns island|mount pleasant|summerville|my neighborhood|my street|my block)\b/i },
    { label: 'Starting small', test: /\b(small|pilot|first step|try it|test it|one time|once)\b/i },
  ];

  // ------------------------------------------------------------ understanding

  // What it would take, who it is for, what matters. Each with where it came
  // from, so nothing inferred is presented as the person's own words.
  function understand(text, { themes = [], intent = null, concepts = [] } = {}) {
    const words = wordsOf(text);
    const set = new Set(words.map(stem));
    const phrase = norm(text);
    const scores = new Map();
    const add = (key, points, reason) => {
      const entry = scores.get(key) || { key, score: 0, reasons: [] };
      entry.score += points;
      if (reason && !entry.reasons.includes(reason)) entry.reasons.push(reason);
      scores.set(key, entry);
    };
    for (const item of ROLES) {
      // "Build an app" is digital work, not evidence of a physical trade.
      // Specific physical cues, explicit areas and selected concepts still count.
      const digital = /\b(ai|artificial intelligence|software|app|apps|website|websites|digital|online|coding|programming)\b/i.test(text);
      const hit = item.triggers.find(trigger => !(item.key === 'hands' && digital && ['build', 'tools', 'fix'].includes(trigger))
        && (trigger.includes(' ') ? phrase.includes(norm(trigger)) : set.has(stem(trigger))));
      // Quote the word exactly as they wrote it.
      if (hit) add(item.key, 3, { source: 'words', text: hit.includes(' ') ? hit : (words.find(word => stem(word) === stem(hit)) || hit) });
      const skill = item.skills.find(skillName => wordsOf(skillName).length > 1 && phrase.includes(norm(skillName)));
      if (skill) add(item.key, 3, { source: 'words', text: skill });
    }
    for (const key of themes) for (const roleKey of THEME_ROLES[key] || []) add(roleKey, 1.5, { source: 'area', text: key });
    for (const roleKey of INTENT_ROLES[intent] || []) add(roleKey, 1, { source: 'intent', text: intent });
    for (const concept of concepts) {
      const hit = ROLES.find(item => item.skills.some(skillName => fits(concept, skillName)));
      if (hit) add(hit.key, 2, { source: 'gemini', text: concept });
    }
    let roles = [...scores.values()].sort((a, b) => b.score - a.score || ROLES.findIndex(r => r.key === a.key) - ROLES.findIndex(r => r.key === b.key));
    // Only roles the words, kept areas, intent or concepts point to. None are
    // added to make up a number: general advice belongs in the first steps.
    roles = roles.slice(0, 5).map(entry => ({ ...entry, label: role(entry.key).label, gives: role(entry.key).gives }));
    const beneficiaries = BENEFICIARIES.filter(item => item.words.some(word => set.has(stem(word)) || words.includes(word)))
      .map(item => ({ label: item.label, word: words.find(word => item.words.some(w => w === word || stem(w) === stem(word))) }));
    const constraints = CONSTRAINTS.map(item => { const m = String(text || '').match(item.test); return m ? { label: item.label, word: m[0].toLowerCase() } : null; }).filter(Boolean);
    return { roles, beneficiaries, constraints };
  }

  // A listed skill fits a role skill name when it is the same thing, or one
  // clearly contains the other; broad single words never count alone.
  function fits(listedSkill, roleSkill) {
    const a = norm(listedSkill), b = norm(roleSkill);
    if (a.trim() === '' || b.trim() === '') return false;
    if (a === b) return !(GENERIC.has(a.trim()));
    const aWords = a.trim().split(' '), bWords = b.trim().split(' ');
    if (bWords.length > 1 && a.includes(b)) return true;
    if (aWords.length > 1 && b.includes(a)) return true;
    if (bWords.length === 1 && !GENERIC.has(bWords[0]) && aWords.includes(bWords[0])) return true;
    return false;
  }
  const roleSkillOf = (listedSkill, item) => item.skills.find(skillName => fits(listedSkill, skillName)) || null;

  // ------------------------------------------------------------ team

  // A profile linked to a sign-in can see and answer requests; one imported
  // from an event and never claimed can't yet.
  function canAnswer(person) {
    return person?.user_id != null && String(person.user_id) !== '';
  }

  function limitedName(raw) {
    const parts = String(raw || 'Community member').trim().split(/\s+/).filter(Boolean);
    if (parts.length < 2) return parts[0] || 'Community member';
    return `${parts[0]} ${parts[parts.length - 1][0]}.`;
  }

  // Words that make a project, organization or profile relate to the
  // aspiration itself (not just to a role).
  function topicWords(text, concepts = []) {
    const own = wordsOf(text).filter(word => word.length >= 5 && !GENERIC.has(word) && !TOPIC_STOP.has(word));
    return { words: new Set(own.map(stem)), phrases: concepts.filter(c => wordsOf(c).length > 1).map(norm) };
  }
  const TOPIC_STOP = new Set(['would', 'could', 'should', 'there', 'their', 'about', 'people', 'other', 'where', 'which', 'start', 'together', 'really', 'something', 'things', 'charleston', 'community', 'communities', 'better', 'great', 'every', 'everyone', 'place', 'places', 'local', 'around', 'connected', 'resilient', 'change', 'possible', 'happen', 'create', 'helping', 'bring']);
  const touches = (text, topic) => {
    const n = norm(text);
    const hits = [...topic.words].filter(word => n.includes(` ${word} `));
    const phraseHits = topic.phrases.filter(p => n.includes(p));
    return [...phraseHits.map(p => p.trim()), ...hits];
  };

  // data: { me, people, connected:Set, endorsements: Map(personId -> Map(skillLower -> count)),
  //         participation: Map(personId -> [project]), projectsById, myProjects:Set,
  //         organizations, orgMembers: Map(orgId -> [{community_id, title}]), orgOf: Map(personId -> [org]) }
  // options: { text, roles, concepts, steps (member's own Your steps) }
  function assembleTeam(data, { text = '', roles = [], concepts = [], steps = [] } = {}) {
    if (!data?.me) return { members: [], gaps: roles, organizations: [] };
    const topic = topicWords(text, concepts);
    const outcome = new Map(steps.filter(s => s.kind === 'person' && s.entityId).map(s => [String(s.entityId), s.status]));
    const candidates = new Map(); // roleKey -> [candidate]
    const seen = new Set();
    for (const person of data.people || []) {
      if (!person?.id || String(person.id) === String(data.me.id) || (data.me.user_id && String(person.user_id) === String(data.me.user_id))) continue;
      const identity = String(person.user_id ?? person.id);
      if (seen.has(identity)) continue;
      seen.add(identity);
      const id = String(person.id);
      const connected = data.connected?.has(id) || false;
      // Limited profiles: only the first three skills of anyone not connected.
      const skills = listed(person.skills).slice(0, connected ? undefined : 3);
      const endorsed = data.endorsements?.get(id) || new Map();
      const projects = (data.participation?.get(id) || []);
      const orgs = data.orgOf?.get(id) || [];
      // Profile text is only considered for people you're connected to.
      const about = connected ? `${person.bio || ''} ${listed(person.interests).join(' ')}` : '';
      for (const roleKey of roles.map(r => r.key)) {
        const item = role(roleKey);
        if (!item) continue;
        const declared = skills.filter(skill => roleSkillOf(skill, item));
        const viaOrg = roleKey === 'local' ? orgs : [];
        const projectText = (project) => `${project.title} ${project.description || ''} ${listed(project.tags).join(' ')}`;
        const related = projects.filter(project => touches(projectText(project), topic).length
          || listed(project.required_skills).some(need => roleSkillOf(need, item)));
        // Active work on this very idea, in a project whose required skills call
        // for this role, qualifies someone even without a matching listed skill.
        // A word in the project's text is not enough. It is shown as
        // participation only, never as expertise or an endorsement.
        const active = related.filter(project => !DONE.has(lower(project.status)) && touches(projectText(project), topic).length
          && listed(project.required_skills).some(need => roleSkillOf(need, item)));
        if (!declared.length && !viaOrg.length && !active.length) continue;
        const evidence = [];
        let score = 0;
        if (related.length) {
          const live = active[0] || related.find(p => !DONE.has(lower(p.status))) || related[0];
          score += 3;
          evidence.push({ kind: 'participation', text: `${DONE.has(lower(live.status)) ? 'Took part in' : 'Takes part in'} “${live.title}”` });
        }
        const endorsements = declared.reduce((sum, skill) => sum + (endorsed.get(lower(skill)) || 0), 0);
        if (endorsements) { score += 1.5 * Math.min(endorsements, 4); evidence.push({ kind: 'endorsed', text: `Endorsed for ${declared.find(skill => endorsed.get(lower(skill))) } by ${endorsements} ${endorsements === 1 ? 'member' : 'members'}` }); }
        if (declared.length) { score += 2; evidence.push({ kind: 'declared', text: `Lists ${declared.slice(0, 2).join(', ')}` }); }
        if (viaOrg.length) { score += 2; evidence.push({ kind: 'organization', text: `Member of ${viaOrg[0].name}` }); }
        const topical = [...touches(skills.join(' '), topic), ...touches(about, topic), ...touches(viaOrg.map(o => `${o.name} ${o.description || ''}`).join(' '), topic)];
        if (topical.length) { score += 2; evidence.push({ kind: 'topic', text: `Connected to “${topical[0]}”` }); }
        if (connected) { score += 1; evidence.push({ kind: 'connected', text: 'You’re connected' }); }
        if (data.nearifyRelated?.has(id)) { score += 1; evidence.push({ kind: 'nearify', text: 'You have an existing relationship through Nearify' }); }
        // The member's own experience: something that didn't work out ranks lower.
        const was = outcome.get(id);
        if (was === 'didnt') score -= 3;
        if (was === 'done') score += 1;
        // A warm path: a project you both take part in.
        const shared = projects.find(project => data.myProjects?.has(String(project.id)));
        const list = candidates.get(roleKey) || [];
        list.push({ person, id, name: connected ? String(person.name || 'Community member').trim() : limitedName(person.name), connected, roleKey, score, evidence, reachable: canAnswer(person),
          shared: shared ? shared.title : null, skill: declared[0] || null });
        candidates.set(roleKey, list);
      }
    }
    // Members who have signed in come first (they can answer a request);
    // within each group the evidence decides. Nothing about whether someone
    // has signed in is shown.
    const order = (a, b) => (Number(b.reachable) - Number(a.reachable)) || b.score - a.score || a.name.localeCompare(b.name);
    for (const list of candidates.values()) list.sort(order);
    // One person per role. The strongest evidence anywhere is placed first, so
    // someone is put where their evidence is best rather than wherever their
    // role happens to come first; a few alternates each.
    const picked = new Map(), used = new Set();
    const pairs = [...candidates.values()].flat().sort(order);
    for (const c of pairs) {
      if (picked.has(c.roleKey) || used.has(c.id)) continue;
      picked.set(c.roleKey, c);
      used.add(c.id);
    }
    // Fill uncovered roles by reassigning existing picks only when doing so
    // increases coverage. Candidate order retains reachability and evidence,
    // including the consent-checked Nearify signal.
    function fillRole(key, visited) {
      if (visited.has(key)) return false;
      visited.add(key);
      for (const candidate of candidates.get(key) || []) {
        const occupied = [...picked.entries()].find(([, member]) => member.id === candidate.id);
        if (occupied && !fillRole(occupied[0], visited)) continue;
        picked.set(key, candidate);
        return true;
      }
      return false;
    }
    for (const entry of roles) {
      if (!picked.has(entry.key)) fillRole(entry.key, new Set());
    }
    used.clear();
    for (const member of picked.values()) used.add(member.id);
    const members = [], gaps = [];
    for (const entry of roles) {
      const pick = picked.get(entry.key);
      if (!pick) { gaps.push(entry); continue; }
      const alternates = (candidates.get(entry.key) || []).filter(c => c.id !== pick.id && !used.has(c.id)).slice(0, 2).map(c => c.name);
      members.push({ ...pick, role: entry, alternates });
    }
    const organizations = (data.organizations || []).map(org => {
      const hits = touches(`${org.name} ${org.description || ''} ${org.industry || ''}`, topic);
      if (!hits.length) return null;
      const people = (data.orgMembers?.get(String(org.id)) || []).filter(m => String(m.community_id) !== String(data.me.id)).slice(0, 3).map(m => {
        const person = (data.people || []).find(p => String(p.id) === String(m.community_id));
        const connected = data.connected?.has(String(m.community_id));
        return person ? { id: String(person.id), name: connected ? person.name : limitedName(person.name), title: m.title || null } : null;
      }).filter(Boolean);
      return { org, why: `Mentions “${hits[0]}”`, people, strength: hits.length };
    }).filter(Boolean).sort((a, b) => b.strength - a.strength).slice(0, 3);
    return { members, gaps, organizations };
  }

  // The strongest thing to show first: build on something already happening
  // when it clearly fits, otherwise the possibility of starting it.
  function strongest(existing, team) {
    const top = (existing || [])[0] || null;
    const clear = top && (top.strength || 0) >= 3;
    if (clear) return { kind: 'build', item: top, helpers: team.members.slice(0, 2) };
    return { kind: 'create', helpers: team.members, gaps: team.gaps, nearest: top };
  }

  // A plan built only from the member's words and the real people found.
  function teamPlan(text, team) {
    const steps = [
      'Write two sentences on who this is for and what would change for them',
      ...team.members.slice(0, 3).map(m => `Ask ${m.name} whether they’d help with ${m.role.label.toLowerCase()}`),
      ...team.gaps.slice(0, 1).map(g => `Find someone who could help with ${g.label.toLowerCase()}`),
      'Try one small first version and note what you learn',
    ].slice(0, 5);
    return { success: 'You’ve asked a few people who might help and tried one small first version, whatever they decide.', question: 'Who would use this first, and what do they need most?', steps };
  }

  // What's missing so far. `confirmed` was checked against what the member
  // can see on Innovation Engine; `inferred` is only read from their words;
  // `questions` are things nobody has answered yet.
  const NEEDS = {
    'Limited time': 'More hands to share the work',
    'Little or no money': 'Money or free resources',
    'Online': 'An online place to bring people together',
    'A specific place': 'A place to meet nearby',
  };
  function missing(u, team) {
    const confirmed = team.gaps.map(gap => ({ key: `role:${gap.key}`, label: gap.label, detail: 'No member you can see lists this', skill: (role(gap.key)?.skills || [])[0] || null }));
    if (!team.organizations.length) confirmed.push({ key: 'partners', label: 'A partner organization', detail: 'No organization here describes this work yet', skill: null });
    const inferred = (u?.constraints || []).filter(c => NEEDS[c.label])
      .map(c => ({ key: `need:${c.label}`, label: NEEDS[c.label], detail: `You said “${c.word}”`, skill: null }));
    const questions = [
      ...(u?.beneficiaries?.length ? [] : ['Who is this for?']),
      'Who would use this first, and what do they need most?',
      ...(team.members.length ? ['Would the people found want to help? Only they can say.'] : []),
    ];
    return { confirmed, inferred, questions };
  }

  // First steps for a project proposal. Unlike the private plan, it never
  // names other members, because a project description is shared.
  function proposalSteps(team) {
    return [
      'Write two sentences on who this is for and what would change for them',
      'Talk with a few of the people this is for about what they need most',
      ...(team.members.length ? ['Ask members who could help whether they’d like to join'] : []),
      ...(team.gaps.length ? [`Find someone for ${team.gaps.length === 1 ? team.gaps[0].label.toLowerCase() : `each missing role: ${team.gaps.slice(0, 3).map(g => g.label.toLowerCase()).join('; ')}`}`] : []),
      'Try one small first version and note what you learn',
    ];
  }

  window.CommunityIntelligence = { ROLES, understand, assembleTeam, strongest, teamPlan, missing, proposalSteps, fits, limitedName, canAnswer };
})();
