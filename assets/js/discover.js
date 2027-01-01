// Discover: from something a member wants to change to one real next step.
//
//   Listen   the member says it in their own words (or taps a starting point
//            drawn from real, current needs).
//   Reflect  "Here's what I heard": their words, suggested topics (marked as
//            suggestions), what they want to do, what's in the way, what they
//            bring. Every piece can be changed or removed.
//   Reframe  two to four ways in, each backed by the number of real
//            possibilities behind it.
//   Discover real cards only: reviewed Charleston pathways that are still
//   Connect  current, open projects and their needs, open opportunities,
//            people who list a related skill (limited names unless
//            connected), and a first move from the assistance playbooks.
//   Act      the card's real action: ask to join, I'm interested, the
//            provider's sign-up page, view a profile, start the first move.
//   Evolve   each step is kept on this device under "Your steps" on Home,
//            where the member says whether it happened and builds on it.
//
// Deterministic. No member text leaves the browser except as the database
// writes the member chooses (a join request, an interest). Nothing is
// invented: with no real match, Discover says so.
(function () {
  'use strict';
  if (window.Discover) return;

  const DAY = 86400000;
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[ch]));
  const lower = (value) => String(value ?? '').toLowerCase();
  const wordsOf = (value) => lower(value).match(/[a-z0-9+#]+/g) || [];
  const profile = () => window.currentUserProfile || window.CHProfile?.state?.profile || null;
  const listed = (value) => (Array.isArray(value) ? value : String(value || '').split(','))
    .map(item => String(item || '').trim()).filter(Boolean);

  // ------------------------------------------------------------ reflection

  // Topics a sentence can be about. `words` are what a member might write;
  // `topics` are the reviewed pathways' own topic labels; `skills` are listed
  // skills that plausibly relate. A topic found this way is a suggestion,
  // shown as one, and the member can remove it.
  const THEMES = [
    { key: 'food', label: 'Food and hunger', words: ['food', 'hunger', 'hungry', 'meal', 'meals', 'cook', 'cooking', 'pantry', 'nutrition', 'groceries', 'feed', 'feeding', 'kitchen'], topics: ['food'], skills: ['cooking', 'nutrition', 'food'] },
    { key: 'animals', label: 'Animals', words: ['animal', 'animals', 'pet', 'pets', 'dog', 'dogs', 'cat', 'cats', 'rescue', 'adoption'], topics: ['animals'], skills: ['animal care', 'veterinary'] },
    { key: 'housing', label: 'Housing and homelessness', words: ['housing', 'house', 'houses', 'home', 'homes', 'homeless', 'homelessness', 'shelter', 'affordable', 'construction'], topics: ['construction', 'community'], skills: ['construction', 'carpentry', 'architecture'] },
    { key: 'reading', label: 'Reading and literacy', words: ['read', 'reading', 'book', 'books', 'literacy', 'library', 'libraries', 'writing'], topics: ['literacy'], skills: ['writing', 'editing', 'teaching'] },
    { key: 'history', label: 'History and culture', words: ['history', 'historic', 'museum', 'museums', 'heritage', 'culture', 'cultural', 'art', 'arts'], topics: ['history', 'education'], skills: ['research', 'history', 'writing'] },
    { key: 'youth', label: 'Children and young people', words: ['kids', 'children', 'child', 'youth', 'students', 'student', 'school', 'schools', 'teens', 'foster'], topics: ['community', 'education'], skills: ['teaching', 'mentoring', 'tutoring'] },
    { key: 'teaching', label: 'Teaching and mentoring', words: ['teach', 'teaching', 'mentor', 'mentoring', 'tutor', 'tutoring', 'education', 'educate', 'coach', 'coaching'], topics: ['education'], skills: ['teaching', 'mentoring', 'facilitation', 'tutoring'] },
    { key: 'green', label: 'Parks, gardens and environment', words: ['garden', 'gardens', 'gardening', 'park', 'parks', 'plant', 'plants', 'planting', 'trees', 'green', 'environment', 'environmental', 'nature', 'cleanup', 'climate', 'sustainability'], topics: ['garden', 'gardening', 'community garden'], skills: ['gardening', 'horticulture', 'sustainability', 'environmental science'] },
    { key: 'tech', label: 'Technology', words: ['tech', 'technology', 'code', 'coding', 'software', 'app', 'apps', 'website', 'websites', 'data', 'ai', 'digital', 'computer', 'computers', 'hackathon', 'hackathons'], topics: [], skills: ['software development', 'programming', 'javascript', 'python', 'web development', 'data analysis', 'design'] },
    { key: 'events', label: 'Events and gatherings', words: ['event', 'events', 'festival', 'meetup', 'meetups', 'gathering', 'gatherings', 'host', 'hosting'], topics: ['events'], skills: ['event planning', 'events', 'community organizing'] },
    { key: 'organizing', label: 'Organizing and operations', words: ['organize', 'organizing', 'office', 'admin', 'administration', 'operations', 'coordinate', 'coordinating', 'fundraising', 'nonprofit'], topics: ['administration'], skills: ['project management', 'community organizing', 'fundraising', 'operations'] },
  ];

  const INTENTS = [
    { key: 'help', label: 'Help with something already happening', test: /\b(help|helping|volunteer|volunteering|give back|support|serve|contribute|pitch in|donate)\b/ },
    { key: 'learn', label: 'Learn or get better at something', test: /\b(learn|learning|understand|get better|training|train|practice|skill up|study)\b/ },
    { key: 'start', label: 'Start or build something', test: /\b(start|starting|build|building|create|launch|make|organi[sz]e|host|run|found)\b/ },
    { key: 'meet', label: 'Find people to do it with', test: /\b(meet|people|team|teammates|collaborat\w*|partner|partners|co-?founder|someone|others)\b/ },
  ];

  const OBSTACLES = [
    { key: 'start', label: 'Not sure where to start', test: /\b(where to (start|begin)|don'?t know how|no idea|not sure how|first step)\b/ },
    { key: 'people', label: 'I need people or skills', test: /\b(need (people|someone|help|a team|volunteers|skills?)|looking for (people|someone|help))\b/ },
    { key: 'decide', label: 'I need to decide between options', test: /\b(decide|choose|which one|options)\b/ },
    { key: 'time', label: 'Time or availability', test: /\b(busy|time|schedule|weekends?|evenings?)\b/ },
  ];

  const STOP = new Set(['i', 'a', 'an', 'the', 'and', 'or', 'but', 'of', 'in', 'on', 'to', 'by', 'at', 'as', 'be', 'is', 'it', 'we', 'me', 'my', 'do', 'so', 'if', 'no', 'up', 'us', 'for', 'with', 'want', 'would', 'like', 'could', 'should', 'some', 'something', 'more', 'make', 'help', 'get', 'have', 'need', 'about', 'around', 'that', 'this', 'what', 'how', 'can', 'are', 'our', 'you', 'your', 'im', 'i\'m', 'from', 'people', 'way', 'ways', 'things', 'thing', 'really', 'just', 'there', 'their', 'they', 'them', 'be', 'better', 'able', 'start', 'learn', 'find', 'where', 'know', 'dont', 'not', 'sure', 'local', 'here', 'charleston', 'community', 'change', 'possible', 'happen']);

  // The member's own content words: shown back as "your words".
  function keyTerms(text) {
    const generic = window.AssistanceEngine?.isGenericWord || (() => false);
    return [...new Set(wordsOf(text).filter(word => word.length >= 3 && !STOP.has(word) && !/^\d+$/.test(word) && !generic(word)))].slice(0, 8);
  }

  function reflect(text, memberSkills = []) {
    const value = lower(text);
    const words = new Set(wordsOf(text));
    const themes = THEMES.filter(theme => theme.words.some(word => words.has(word))).map(theme => theme.key);
    const intent = (INTENTS.find(item => item.test.test(value)) || {}).key || null;
    const obstacle = (OBSTACLES.find(item => item.test.test(value)) || {}).key || null;
    return {
      text: String(text || '').trim(),
      terms: keyTerms(text),
      themes,
      intent,
      obstacle,
      bring: listed(memberSkills).slice(0, 12),
      bringOn: listed(memberSkills).slice(0, 12),
    };
  }

  const theme = (key) => THEMES.find(item => item.key === key) || null;

  // ------------------------------------------------------------ data

  // Same rule as the publisher and Home: a reviewed pathway is current for at
  // most seven days after its review and never past its own cutoff.
  function currentPathways(inventory, now = Date.now()) {
    const rows = inventory?.schemaVersion === 1 && Array.isArray(inventory.opportunities) ? inventory.opportunities : [];
    const out = [];
    for (const row of rows) {
      if (!row || row.status !== 'published' || typeof row.title !== 'string' || !row.title.trim() || typeof row.organization !== 'string') continue;
      if (row.geographicRelevance !== 'charleston-sc' || row.eligibility !== 'adult_public' || !['contribution', 'learning', 'social'].includes(row.participationType)) continue;
      const reviewed = Date.parse(row.reviewedAt), deadline = Date.parse(row.deadline);
      if (!Number.isFinite(reviewed) || reviewed > now || !Number.isFinite(deadline)) continue;
      const expires = Math.min(deadline, reviewed + 7 * DAY);
      if (expires <= now) continue;
      let url;
      try { url = new URL(row.sourceUrl); } catch (_) { continue; }
      if (url.protocol !== 'https:' || url.username || url.password) continue;
      out.push({ ...row, url: url.href, reviewed, expires, topics: (Array.isArray(row.topics) ? row.topics : []).map(lower) });
    }
    return out;
  }

  let inventoryCache = null;
  // A pathway shown earlier is current only until its review lapses.
  const stillCurrent = (row, now = Date.now()) => Number.isFinite(row?.expires) && row.expires > now &&
    Number.isFinite(row.reviewed) && row.reviewed <= now && now - row.reviewed < 7 * DAY;
  // The raw reviewed inventory is cached briefly; which rows are current is
  // worked out again on every read.
  async function loadPathways() {
    // External pathways are retired unless switched back on (index.html).
    if (window.HPEExternalPathways !== true) return [];
    if (inventoryCache && Date.now() - inventoryCache.at < 300000) return currentPathways(inventoryCache.raw);
    try {
      const response = await fetch('./data/hpe-published-opportunities.json', { credentials: 'omit', cache: 'no-store' });
      if (!response.ok) throw new Error('unavailable');
      const raw = await response.json();
      inventoryCache = { at: Date.now(), raw };
      return currentPathways(raw);
    } catch (_) {
      return [];
    }
  }

  const DONE_PROJECT = new Set(['archived', 'completed', 'closed', 'cancelled', 'canceled']);

  async function loadCommunity() {
    const client = window.supabase;
    const me = profile();
    if (!client || !me?.id) return null;
    const now = new Date().toISOString();
    // Community intelligence also reads who takes part in which project,
    // endorsements, organizations and the requests this member has sent:
    // all readable by signed-in members, and each optional.
    const optional = (query) => query.then(result => (result.error ? { data: [] } : result), () => ({ data: [] }));
    // Profiles by named columns only (never email).
    const peopleQuery = client.from('community').select('id, user_id, name, skills, interests, bio').or('is_hidden.is.null,is_hidden.eq.false').limit(1000);
    const [people, projects, links, memberships, opportunities, interests, participation, endorsements, organizations, orgMembers, sent, nearifyRelationships] = await Promise.all([
      peopleQuery,
      client.from('projects').select('id, title, description, required_skills, tags, status, creator_id').limit(500),
      client.from('connections').select('from_user_id, to_user_id').or(`from_user_id.eq.${me.id},to_user_id.eq.${me.id}`).eq('status', 'accepted'),
      client.from('project_members').select('project_id, role').eq('user_id', me.id),
      client.from('opportunities').select('id, title, description, status, is_public, application_deadline, posted_by').eq('status', 'open').eq('is_public', true).or(`application_deadline.is.null,application_deadline.gt.${now}`).limit(200),
      client.from('opportunity_interests').select('opportunity_id').eq('community_id', me.id),
      optional(client.from('project_members').select('project_id, user_id, role, left_at').limit(3000)),
      optional(client.from('endorsements').select('endorsed_community_id, skill').limit(3000)),
      optional(client.from('organizations').select('id, name, description, industry, location, status').eq('status', 'active').limit(200)),
      optional(client.from('organization_members').select('organization_id, community_id, title, status').eq('status', 'active').limit(1000)),
      optional(client.from('connections').select('to_user_id, status').eq('from_user_id', me.id)),
      optional(Promise.resolve().then(() => client.rpc('get_nearify_discover_relationships'))),
    ]);
    const failed = [people, projects, links, memberships, opportunities, interests].find(result => result.error);
    if (failed) throw failed.error;
    const allProjects = new Map((projects.data || []).filter(project => project?.id && project.title).map(project => [String(project.id), project]));
    const participationBy = new Map();
    for (const row of participation.data || []) {
      if (!row || row.left_at || lower(row.role) === 'pending') continue;
      const project = allProjects.get(String(row.project_id));
      if (!project) continue;
      const list = participationBy.get(String(row.user_id)) || [];
      if (!list.some(p => p.id === project.id)) list.push(project);
      participationBy.set(String(row.user_id), list);
    }
    const endorsedBy = new Map();
    for (const row of endorsements.data || []) {
      if (!row?.endorsed_community_id || !row.skill) continue;
      const map = endorsedBy.get(String(row.endorsed_community_id)) || new Map();
      map.set(lower(row.skill).trim(), (map.get(lower(row.skill).trim()) || 0) + 1);
      endorsedBy.set(String(row.endorsed_community_id), map);
    }
    const orgsById = new Map((organizations.data || []).filter(org => org?.id && org.name).map(org => [String(org.id), org]));
    const orgMembersBy = new Map(), orgOf = new Map();
    for (const row of orgMembers.data || []) {
      const org = orgsById.get(String(row.organization_id));
      if (!org || !row.community_id) continue;
      orgMembersBy.set(String(org.id), [...(orgMembersBy.get(String(org.id)) || []), row]);
      orgOf.set(String(row.community_id), [...(orgOf.get(String(row.community_id)) || []), org]);
    }
    return {
      me,
      people: people.data || [],
      nearifyRelated: new Set((nearifyRelationships.data || []).map(row => String(row.related_community_id))),
      participation: participationBy,
      endorsements: endorsedBy,
      organizations: [...orgsById.values()],
      orgMembers: orgMembersBy,
      orgOf,
      myProjects: new Set((memberships.data || []).filter(row => lower(row.role) !== 'pending').map(row => String(row.project_id))),
      requested: new Map((sent.data || []).map(row => [String(row.to_user_id), lower(row.status)])),
      projects: (projects.data || []).filter(project => project?.id && project.title && !DONE_PROJECT.has(lower(project.status))),
      connected: new Set((links.data || []).map(row => String(String(row.from_user_id) === String(me.id) ? row.to_user_id : row.from_user_id))),
      membership: new Map((memberships.data || []).map(row => [String(row.project_id), row.role])),
      opportunities: opportunities.data || [],
      interested: new Set((interests.data || []).map(row => String(row.opportunity_id))),
    };
  }

  // ------------------------------------------------------------ matching

  function limitedName(raw) {
    const parts = String(raw || 'Community member').trim().split(/\s+/).filter(Boolean);
    if (parts.length < 2) return parts[0] || 'Community member';
    return `${parts[0]} ${parts[parts.length - 1][0]}.`;
  }

  // Terms used for matching: the member's words, the words of each chosen
  // topic, and (for "what you bring") their listed skills.
  function matchTerms(reflection) {
    const fromThemes = reflection.themes.flatMap(key => theme(key)?.words || []);
    return new Set([...reflection.terms, ...fromThemes].map(lower));
  }

  // Gemini's ideas are matched as whole phrases, with real evidence: a broad
  // word alone ("design", "community", "public") is never a reason to
  // suggest a person, project or opportunity.
  const BROAD = new Set(['design', 'designer', 'community', 'communities', 'people', 'public', 'space', 'spaces', 'local', 'support', 'help', 'work', 'project', 'projects',
    'planning', 'management', 'development', 'data', 'research', 'engagement', 'connection', 'connections', 'together', 'resilience', 'resilient', 'connected',
    'charleston', 'city', 'neighborhood', 'neighborhoods', 'event', 'events', 'social', 'service', 'services', 'program', 'programs', 'education', 'team',
    'leadership', 'communication', 'strategy', 'activation', 'impact', 'innovation', 'building', 'outreach', 'volunteer', 'volunteering', 'art', 'arts']);
  const stem = (word) => (word.length > 4 && word.endsWith('s') && !word.endsWith('ss') ? word.slice(0, -1) : word);
  const norm = (value) => ` ${wordsOf(value).map(stem).join(' ')} `;
  const usable = (phrase) => { const words = wordsOf(phrase); return words.length >= 2 || (words.length === 1 && !BROAD.has(words[0]) && words[0].length >= 4); };
  // The phrase appears in the text, or (for a listed skill or need) the
  // listed text appears in the phrase.
  const phraseIn = (text, phrase) => norm(text).includes(norm(phrase));
  const listedIn = (item, phrase) => usable(item) && phraseIn(phrase, item);
  const aiPhrases = (reflection) => (reflection.aiPhrases || []).filter(usable);

  function pathwayMatches(reflection, pathways) {
    const topics = new Set(reflection.themes.flatMap(key => theme(key)?.topics || []));
    const terms = matchTerms(reflection);
    const phrases = aiPhrases(reflection);
    return pathways.map(row => {
      const topicHits = row.topics.filter(topic => topics.has(topic));
      const titleHits = wordsOf(row.title).filter(word => terms.has(word));
      const aiHits = phrases.filter(phrase => phraseIn(row.title, phrase) || row.topics.some(topic => usable(topic) && norm(topic) === norm(phrase)));
      // Only words the member actually wrote are quoted back as theirs.
      const own = new Set(reflection.terms.map(lower));
      const saidHits = titleHits.filter(word => own.has(word));
      const strength = topicHits.length * 2 + titleHits.length + aiHits.length * 3 + (reflection.intent === 'learn' && row.participationType === 'learning' ? 2 : 0);
      if (!topicHits.length && !titleHits.length && !aiHits.length) return null;
      const why = [];
      if (saidHits.length) why.push(`You said “${saidHits[0]}”`);
      else if (aiHits.length) why.push(`It’s about “${aiHits[0]}”`);
      else if (topicHits.length) why.push(`About ${theme(reflection.themes.find(key => (theme(key)?.topics || []).some(t => topicHits.includes(t))))?.label.toLowerCase() || topicHits[0]}`);
      if (row.participationType === 'learning') why.push('Includes training');
      return { kind: 'pathway', id: `pathway:${row.pathwayId || row.url}`, title: row.title, org: row.organization, url: row.url, expires: row.expires, reviewed: row.reviewed, learning: row.participationType === 'learning', why, strength };
    }).filter(Boolean).sort((a, b) => b.strength - a.strength || a.title.localeCompare(b.title));
  }

  // Only suggest outreach to a visible, consent-eligible person with an
  // existing accepted connection. A listing must independently match first.
  function reconnectTarget(data, ownerId) {
    const id = String(ownerId ?? '');
    if (!data?.me || !id || id === String(data.me.id) || !data.nearifyRelated?.has(id) || !data.connected?.has(id)) return null;
    return data.people.find(person => String(person.id) === id && person.user_id) ? id : null;
  }

  function projectMatches(reflection, data) {
    if (!data) return [];
    const terms = matchTerms(reflection);
    const phrases = aiPhrases(reflection);
    const bring = new Set(reflection.bringOn.map(lower));
    return data.projects.filter(project => String(project.creator_id) !== String(data.me.id)).map(project => {
      const needs = listed(project.required_skills);
      const needHits = needs.filter(need => wordsOf(need).some(word => terms.has(word)) || terms.has(lower(need)));
      const skillHits = needs.filter(need => bring.has(lower(need)));
      const about = new Set(wordsOf(`${project.title} ${project.description || ''}`));
      const aboutHits = [...terms].filter(term => about.has(term));
      // Gemini's ideas: a listed need or the title is direct evidence; the
      // description alone needs two different ideas.
      const aiNeeds = needs.filter(need => phrases.some(phrase => phraseIn(need, phrase) || listedIn(need, phrase)));
      const aiTitle = phrases.filter(phrase => phraseIn(project.title, phrase));
      const aiText = phrases.filter(phrase => phraseIn(project.description || '', phrase));
      const aiStrong = aiNeeds.length + aiTitle.length > 0 || aiText.length >= 2;
      // A project must relate to what the member said; a listed skill alone
      // is not a reason to suggest it.
      if (!needHits.length && !aboutHits.length && !aiStrong) return null;
      const why = [];
      if (skillHits.length) why.push(`Needs ${skillHits.slice(0, 2).join(', ')} · You list ${skillHits.slice(0, 2).join(', ')}`);
      if (needHits.length) why.push(`Needs ${needHits.slice(0, 2).join(', ')}`);
      else if (aiNeeds.length) why.push(`Needs “${aiNeeds[0]}”`);
      const ownAbout = aboutHits.filter(term => reflection.terms.map(lower).includes(term));
      if (!needHits.length && !aiNeeds.length) {
        if (ownAbout.length) why.push(`Mentions “${ownAbout[0]}”, as you did`);
        else if (aiTitle.length) why.push(`It’s about “${aiTitle[0]}”`);
        else if (aiStrong) why.push(`Describes “${aiText[0]}” and “${aiText[1]}”`);
        else if (aboutHits.length) why.push(`About ${theme(reflection.themes[0])?.label.toLowerCase() || 'this'}`);
      }
      if (data.nearifyRelated?.has(String(project.creator_id))) why.push('You have a Nearify relationship with the project creator');
      return { kind: 'project', id: `project:${project.id}`, entityId: project.id, title: project.title, why, role: data.membership.get(String(project.id)) || null,
        reconnectId: ['active', 'open', 'in_progress', 'recruiting'].includes(lower(project.status)) ? reconnectTarget(data, project.creator_id) : null,
        usesSkills: skillHits.length > 0, strength: skillHits.length * 3 + needHits.length * 2 + aboutHits.length + aiNeeds.length * 4 + aiTitle.length * 3 + (aiText.length >= 2 ? aiText.length : 0) + (data.nearifyRelated?.has(String(project.creator_id)) ? 1 : 0) };
    }).filter(Boolean).sort((a, b) => b.strength - a.strength || a.title.localeCompare(b.title));
  }

  function opportunityMatches(reflection, data) {
    if (!data) return [];
    const terms = matchTerms(reflection);
    // A member's own posting is managed from its page, never offered to
    // them as "I'm interested" (the database refuses that interest).
    const phrases = aiPhrases(reflection);
    return data.opportunities.filter(opportunity => String(opportunity.posted_by ?? '') !== String(data.me.id)).map(opportunity => {
      const hits = [...new Set(wordsOf(`${opportunity.title} ${opportunity.description || ''}`).filter(word => terms.has(word)))];
      const aiTitle = phrases.filter(phrase => phraseIn(opportunity.title, phrase));
      const aiText = phrases.filter(phrase => phraseIn(opportunity.description || '', phrase));
      const aiStrong = aiTitle.length > 0 || aiText.length >= 2;
      if (!hits.length && !aiStrong) return null;
      const why = hits.length ? [`Mentions “${hits[0]}”`] : aiTitle.length ? [`It’s about “${aiTitle[0]}”`] : [`Describes “${aiText[0]}” and “${aiText[1]}”`];
      if (data.nearifyRelated?.has(String(opportunity.posted_by))) why.push('You have a Nearify relationship with the person who posted this');
      return { kind: 'opportunity', id: `opportunity:${opportunity.id}`, entityId: opportunity.id, title: opportunity.title,
        why, reconnectId: reconnectTarget(data, opportunity.posted_by), until: opportunity.application_deadline || null, interested: data.interested.has(String(opportunity.id)), strength: hits.length + aiTitle.length * 3 + (aiStrong ? aiText.length : 0) + (data.nearifyRelated?.has(String(opportunity.posted_by)) ? 1 : 0) };
    }).filter(Boolean).sort((a, b) => b.strength - a.strength || a.title.localeCompare(b.title));
  }

  // People who list a related skill. Non-connections show a limited name and
  // only their first three skills are considered, as everywhere else.
  function peopleMatches(reflection, data) {
    if (!data) return [];
    const wanted = new Set([...reflection.themes.flatMap(key => theme(key)?.skills || []), ...reflection.terms].map(lower));
    const phrases = aiPhrases(reflection);
    const seen = new Set();
    const out = [];
    for (const person of data.people) {
      if (!person?.id || String(person.id) === String(data.me.id) || (data.me.user_id && String(person.user_id) === String(data.me.user_id))) continue;
      const identity = String(person.user_id ?? person.id);
      if (seen.has(identity)) continue;
      const connected = data.connected.has(String(person.id));
      const skills = listed(person.skills).slice(0, connected ? undefined : 3);
      // Member's own words or topic skills; Gemini's ideas only as a whole
      // phrase in a listed skill (or a specific listed skill within the idea).
      const own = skills.filter(skill => wanted.has(lower(skill)) || wordsOf(skill).some(word => wanted.has(word) && word.length >= 4 && !BROAD.has(word)));
      const ai = skills.filter(skill => !own.includes(skill) && phrases.some(phrase => phraseIn(skill, phrase) || listedIn(skill, phrase)));
      const hits = [...own, ...ai];
      if (!hits.length) continue;
      seen.add(identity);
      out.push({ kind: 'person', id: `person:${person.id}`, entityId: person.id, title: connected ? String(person.name || 'Community member').trim() : limitedName(person.name),
        connected, why: [`Lists “${hits[0]}” as a skill`, connected ? 'You’re connected' : '', data.nearifyRelated?.has(String(person.id)) ? 'You have an existing relationship through Nearify' : ''].filter(Boolean), strength: hits.length * 3 + (connected ? 1 : 0) + (data.nearifyRelated?.has(String(person.id)) ? 1 : 0),
        reachable: person.user_id != null && String(person.user_id) !== '' });
    }
    // Members who have signed in (and can answer) first; nothing about it is shown.
    return out.sort((a, b) => (Number(b.reachable) - Number(a.reachable)) || b.strength - a.strength || a.title.localeCompare(b.title)).slice(0, 5);
  }

  // Ways in. Each is offered only with real possibilities behind it, except
  // a first move, which the playbooks can always help shape.
  function approaches(reflection, found) {
    const playbook = window.AssistanceEngine?.classify?.(reflection.text) || null;
    const joinable = [...found.pathways.filter(item => !item.learning), ...found.projects.filter(item => item.role !== 'member' && item.role !== 'owner'), ...found.opportunities];
    const skillful = found.projects.filter(item => item.usesSkills);
    const learning = [...found.pathways.filter(item => item.learning), ...(reflection.intent === 'learn' ? found.projects : [])];
    const list = [];
    if (joinable.length) list.push({ key: 'join', title: 'Join people already doing this', body: 'Real organizations and projects working on it now. You’d add your time to something that already exists.', items: joinable });
    if (skillful.length) list.push({ key: 'skills', title: 'Use what you already know', body: 'Projects that list a need matching a skill on your profile.', items: skillful });
    if (learning.length) list.push({ key: 'learn', title: 'Learn by doing', body: 'Ways in that include training or a team you can learn from.', items: learning });
    if (found.people.length) list.push({ key: 'people', title: 'Find people who could help', body: 'Members who list a related skill. Reaching out is up to you.', items: found.people });
    list.push({ key: 'start', title: playbook ? `Start it yourself: ${playbook.label.toLowerCase()}` : 'Start one small thing yourself', body: 'Turn it into a first move you could finish this week, with a guided worksheet.', items: [{ kind: 'start', id: 'start', title: 'Shape a first move', why: [playbook ? `Guide: ${playbook.label}` : 'A short guided worksheet'] }] });
    // What the member said they want leads.
    const lead = { help: 'join', learn: 'learn', start: 'start', meet: 'people' }[reflection.intent];
    if (reflection.bringOn.length && skillful.length && !lead) list.sort((a, b) => (b.key === 'skills') - (a.key === 'skills'));
    if (lead) list.sort((a, b) => (b.key === lead) - (a.key === lead));
    const angles = found.ai || [];
    if (!angles.length) return list.slice(0, 4);
    const own = list.slice(0, 4);
    return [...own.slice(0, 1), ...angles, ...own.slice(1)].slice(0, 7);
  }

  // ------------------------------------------------------------ Gemini (optional)
  //
  // Only when the DiscoverIntelligence flag is on and the member has said yes
  // on this device. Only the aspiration text is sent, to the authenticated
  // discover-intelligence Edge Function (which holds the key, enforces daily
  // limits and validates the answer). Its ideas are labelled as suggestions;
  // every card it leads to is a real listing found by searching. Nothing is
  // stored; with no answer within 12 seconds Discover carries on as before.
  const AI_CONSENT = 'discover-ai-v1';
  const aiEnabled = () => window.DiscoverIntelligence === true && typeof window.supabase?.functions?.invoke === 'function';
  const aiKey = (id) => `discover-ai-consent:v1:${id}`;
  function aiChoice(id = profile()?.id) { try { return id ? window.localStorage.getItem(aiKey(id)) : null; } catch (_) { return null; } }
  function setAiChoice(value, id = profile()?.id) { try { if (id) window.localStorage.setItem(aiKey(id), value); } catch (_) { /* storage unavailable */ } }

  const aiText = (value, max) => {
    const text = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
    return text && text.length <= max && !/https?:|www\.|[<>@]/.test(text) ? text : '';
  };
  const aiTerms = (list, max) => [...new Set((Array.isArray(list) ? list : []).map(item => aiText(item, 40).toLowerCase())
    .filter(item => item && /^[\p{L}\p{N}][\p{L}\p{N} '&+/-]*$/u.test(item)))].slice(0, max);
  // A plan: what done looks like, one open question, 3-5 steps. No dates,
  // deadlines, times, money or claims that anything is agreed (as the server).
  const UNGROUNDED = /\b(jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|june?|july?|aug(ust)?|sep(t(ember)?)?|oct(ober)?|nov(ember)?|dec(ember)?|monday|tuesday|wednesday|thursday|friday|saturday|sunday|tomorrow|tonight|deadline|due|by the end of|next (week|month)|guarantee[ds]?|committed|agreed|confirmed|registered|signed up)\b|\d{1,2}[/:]\d{1,2}|\$\s?\d|\d+\s?(am|pm)\b/i;
  const planLine = (value, max) => { const text = aiText(value, max); return text && !UNGROUNDED.test(text) ? text : ''; };
  function cleanPlan(value) {
    if (!value || typeof value !== 'object') return null;
    const success = planLine(value.success, 180), question = planLine(value.question, 180);
    const steps = [...new Set((Array.isArray(value.steps) ? value.steps : []).map(step => planLine(step, 140)).filter(Boolean))].slice(0, 5);
    return success && question && steps.length >= 3 ? { success, question, steps } : null;
  }

  // The server validates; the browser checks again and only ever escapes it.
  function cleanSuggestions(value) {
    if (!value || typeof value !== 'object') return null;
    const reflection = aiText(value.reflection, 240);
    const approaches = (Array.isArray(value.approaches) ? value.approaches : []).map(item => ({
      title: aiText(item?.title, 70), why: aiText(item?.why, 220), firstStep: aiText(item?.firstStep, 160), searchTerms: aiTerms(item?.searchTerms, 5), plan: cleanPlan(item?.plan),
    })).filter(item => item.title && item.why && item.firstStep && item.searchTerms.length).slice(0, 4);
    if (!reflection || approaches.length < 2) return null;
    return { reflection, approaches, searchTerms: aiTerms(value.searchTerms, 8) };
  }

  // One request per aspiration, never retried. Slightly longer than the
  // server's 20-second limit, so a slow answer still arrives. Resolves to
  // { data } or { failure: 'busy' | 'unavailable' }.
  const AI_TIMEOUT_MS = 25000;
  async function requestSuggestions(text) {
    try {
      const call = window.supabase.functions.invoke('discover-intelligence', { body: { aspiration: String(text).slice(0, 400), consent: AI_CONSENT } });
      const result = await Promise.race([call, new Promise(resolve => setTimeout(() => resolve({ timedOut: true }), AI_TIMEOUT_MS))]);
      if (!result || result.timedOut) return { failure: 'busy' };
      if (result.error) {
        // Google overloaded (503), rate-limited or slow: the server marks it retryable.
        let retryable = false;
        try { retryable = (await result.error.context?.clone?.().json?.())?.retryable === true; } catch (_) { /* not readable */ }
        return { failure: retryable ? 'busy' : 'unavailable' };
      }
      if (result.data?.verified !== false) return { failure: 'unavailable' };
      const data = cleanSuggestions(result.data.suggestions);
      return data ? { data } : { failure: 'unavailable' };
    } catch (_) { return { failure: 'unavailable' }; }
  }

  // Concepts offered as chips: the overall ones first, then each angle's.
  const aiConcepts = (suggestions) => [...new Set([...(suggestions?.searchTerms || []), ...(suggestions?.approaches || []).flatMap(item => item.searchTerms)])].slice(0, 12);
  // Only a few are shown as chips; all accepted ones are used to search.
  const SHOWN_CONCEPTS = 5;

  // ------------------------------------------------------------ steps (Evolve)

  const STEPS_KEY = (memberId) => `discover-steps:v1:${memberId}`;
  function readSteps(memberId = profile()?.id) {
    if (!memberId) return [];
    try {
      const rows = JSON.parse(window.localStorage.getItem(STEPS_KEY(memberId)) || '[]');
      return Array.isArray(rows) ? rows.filter(row => row && row.id && row.title) : [];
    } catch (_) { return []; }
  }
  function writeSteps(rows, memberId = profile()?.id) {
    if (!memberId) return;
    try { window.localStorage.setItem(STEPS_KEY(memberId), JSON.stringify(rows.slice(0, 20))); } catch (_) { /* storage unavailable */ }
    window.dispatchEvent(new CustomEvent('discover-steps-changed'));
  }
  function recordStep(step, memberId = profile()?.id) {
    if (!memberId) return;
    const rows = readSteps(memberId).filter(row => row.id !== step.id);
    rows.unshift({ ...step, status: step.status || 'started', at: new Date().toISOString(), updatedAt: new Date().toISOString() });
    writeSteps(rows, memberId);
  }
  function updateStep(id, status) {
    const rows = readSteps();
    const row = rows.find(item => item.id === id);
    if (!row) return;
    row.status = status;
    row.updatedAt = new Date().toISOString();
    writeSteps(rows);
  }
  function removeStep(id) { writeSteps(readSteps().filter(item => item.id !== id)); }

  // ------------------------------------------------------------ actions

  async function askToJoin(projectId, memberId) {
    const client = window.supabase;
    if (!client || !memberId) throw new Error('Sign in to ask to join');
    const { error } = await client.from('project_members').insert({ project_id: projectId, user_id: memberId, role: 'pending' });
    if (error && error.code !== '23505') throw error;
    return 'pending';
  }

  async function expressInterest(opportunityId, memberId) {
    const client = window.supabase;
    if (!client || !memberId) throw new Error('Sign in to share your interest');
    const { error } = await client.from('opportunity_interests').insert({ opportunity_id: opportunityId, community_id: memberId });
    if (error && error.code !== '23505') throw error;
    return true;
  }

  // ------------------------------------------------------------ UI

  let root = null;
  let session = null;
  let opener = null;

  function close() {
    if (!root) return;
    root.remove();
    root = null;
    session = null;
    document.body.classList.remove('discover-open');
    if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
    opener = null;
  }

  function mount() {
    if (root && document.contains(root)) return root;
    opener = document.activeElement;
    root = document.createElement('div');
    root.className = 'dsc-overlay';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-labelledby', 'dsc-title');
    root.innerHTML = '<div class="dsc-panel"></div>';
    document.body.appendChild(root);
    document.body.classList.add('discover-open');
    root.addEventListener('keydown', event => { if (event.key === 'Escape') close(); });
    return root;
  }

  // The member's words for each screen (the design names were Listen,
  // Reflect, Reframe, Discover, Act).
  const STEP_NAMES = ['Your idea', 'What I heard', 'Ways in', 'A closer look', 'Done'];
  function frame(stepIndex, title, body, { back = true } = {}) {
    const panel = root.querySelector('.dsc-panel');
    panel.innerHTML = `<div class="dsc-header">
        ${back && stepIndex > 0 ? '<button type="button" class="dsc-back" data-dsc-back>‹ Back</button>' : '<span></span>'}
        <ol class="dsc-progress" aria-label="Step ${stepIndex + 1} of ${STEP_NAMES.length}">${STEP_NAMES.map((name, index) => `<li${index === stepIndex ? ' aria-current="step"' : ''}${index < stepIndex ? ' class="dsc-done"' : ''}>${esc(name)}</li>`).join('')}</ol>
        <button type="button" class="dsc-close" data-dsc-close aria-label="Close Discover">×</button>
      </div>
      <h1 id="dsc-title" tabindex="-1">${esc(title)}</h1>
      <div class="dsc-body">${body}</div>`;
    panel.querySelector('[data-dsc-close]').addEventListener('click', close);
    panel.querySelector('[data-dsc-back]')?.addEventListener('click', () => session?.back?.());
    panel.scrollTop = 0;
    panel.querySelector('#dsc-title').focus({ preventScroll: true });
    return panel;
  }

  function renderListen() {
    session.view = 'listen';
    session.back = null;
    // The person's own words come first; no topic is needed to begin.
    const panel = frame(0, 'What would you like to change, create, or make possible?', `
      <p class="dsc-lead">Big or small, clear or still taking shape, in one area or several. Say it however it comes to you.</p>
      <form class="dsc-listen">
        <label class="dsc-sr" for="dsc-text">What would you like to change, create, or make possible?</label>
        <textarea id="dsc-text" rows="3" maxlength="400" placeholder="For example: I want to start a repair café where neighbors fix things together">${esc(session.text || '')}</textarea>
        <button type="submit" class="dsc-primary">Continue</button>
      </form>
      <p class="dsc-fine">What you type stays in this browser unless you choose to get ideas from Gemini.</p>`);
    const input = panel.querySelector('#dsc-text');
    panel.querySelector('form').addEventListener('submit', event => {
      event.preventDefault();
      const text = input.value.trim();
      if (!text) { input.focus(); return; }
      session.text = text;
      session.reflection = reflect(text, profile()?.skills);
      renderReflect();
    });
  }

  function chip(attrs, label, on, title = '') {
    return `<button type="button" class="dsc-chip" role="checkbox" aria-checked="${on ? 'true' : 'false'}" ${attrs}${title ? ` title="${esc(title)}"` : ''}>${esc(label)}</button>`;
  }

  function renderReflect() {
    session.view = 'reflect';
    session.back = renderListen;
    const r = session.reflection;
    const unchosen = THEMES.filter(item => !r.themes.includes(item.key));
    const panel = frame(1, 'Here’s what I heard', `
      <p class="dsc-note">In your words, which is what everything below works from:</p>
      <blockquote class="dsc-quote">“${esc(r.text)}”</blockquote>
      <div data-dsc-ai></div>

      <h2 class="dsc-h2">Words to look for</h2>
      ${r.terms.length ? `<div class="dsc-chips">${r.terms.map(term => chip(`data-dsc-term="${esc(term)}"`, term, true)).join('')}</div>` : ''}
      <form class="dsc-add-word" data-dsc-add-word><label class="dsc-sr" for="dsc-word">Add a word or idea to look for</label><input id="dsc-word" maxlength="40" autocomplete="off" placeholder="Add a word or idea"><button type="submit" class="dsc-link">Add</button></form>

      <h2 class="dsc-h2">Related areas <span class="dsc-optional">optional</span></h2>
      ${r.themes.length
        ? `<p class="dsc-note">Areas your words seem to touch. Keep any that help, turn off any that don’t.</p><div class="dsc-chips">${r.themes.map(key => chip(`data-dsc-theme="${esc(key)}"`, theme(key).label, true)).join('')}</div>`
        : `<p class="dsc-note">${r.noArea ? 'None of these: fine. We’ll work from your words.' : 'No area needed. We’ll work from your words.'}</p>`}
      <details class="dsc-areas"><summary>${r.themes.length ? 'Add another area' : 'Pick areas if you’d like'}</summary>
        <div class="dsc-chips">${unchosen.map(item => chip(`data-dsc-add-theme="${esc(item.key)}"`, item.label, false)).join('')}<button type="button" class="dsc-chip" data-dsc-no-area aria-pressed="${r.noArea ? 'true' : 'false'}">Something else</button></div>
      </details>

      <h2 class="dsc-h2">What you’d like to do <span class="dsc-optional">optional</span></h2>
      <div class="dsc-chips" role="radiogroup" aria-label="What you’d like to do">${INTENTS.map(item => `<button type="button" class="dsc-chip" role="radio" aria-checked="${r.intent === item.key}" data-dsc-intent="${item.key}">${esc(item.label)}</button>`).join('')}</div>

      <h2 class="dsc-h2">What’s in the way <span class="dsc-optional">optional</span></h2>
      <div class="dsc-chips" role="radiogroup" aria-label="What’s in the way">${OBSTACLES.map(item => `<button type="button" class="dsc-chip" role="radio" aria-checked="${r.obstacle === item.key}" data-dsc-obstacle="${item.key}">${esc(item.label)}</button>`).join('')}</div>

      <section data-dsc-understanding></section>

      <h2 class="dsc-h2">What you bring <span class="dsc-optional">optional</span></h2>
      ${r.bring.length ? `<p class="dsc-note">Skills you list on your profile. Turn off any you don’t want to use for this.</p><div class="dsc-chips">${r.bring.map(skill => chip(`data-dsc-bring="${esc(skill)}"`, skill, r.bringOn.includes(skill))).join('')}</div>` : '<p class="dsc-note">You haven’t listed skills yet. That’s fine: you can still find ways to help. <button type="button" class="dsc-link" data-dsc-profile>Add skills to your profile</button></p>'}

      <button type="button" class="dsc-primary" data-dsc-next>That’s right, show me what could happen</button>`);
    const toggle = (button) => button.setAttribute('aria-checked', button.getAttribute('aria-checked') === 'true' ? 'false' : 'true');
    panel.querySelectorAll('[data-dsc-term]').forEach(button => button.addEventListener('click', () => {
      toggle(button);
      r.terms = r.terms.filter(term => term !== button.dataset.dscTerm || button.getAttribute('aria-checked') === 'true');
      if (button.getAttribute('aria-checked') === 'true' && !r.terms.includes(button.dataset.dscTerm)) r.terms.push(button.dataset.dscTerm);
    }));
    panel.querySelectorAll('[data-dsc-theme]').forEach(button => button.addEventListener('click', () => {
      toggle(button);
      const key = button.dataset.dscTheme;
      r.themes = button.getAttribute('aria-checked') === 'true' ? [...new Set([...r.themes, key])] : r.themes.filter(item => item !== key);
    }));
    panel.querySelectorAll('[data-dsc-add-theme]').forEach(button => button.addEventListener('click', () => {
      r.themes = [...new Set([...r.themes, button.dataset.dscAddTheme])];
      r.noArea = false;
      renderReflect();
    }));
    // "Something else": no area fits; matching continues from their words.
    panel.querySelector('[data-dsc-no-area]')?.addEventListener('click', () => { r.themes = []; r.noArea = true; renderReflect(); });
    // Their own extra words are added as theirs, never rewritten.
    panel.querySelector('[data-dsc-add-word]')?.addEventListener('submit', event => {
      event.preventDefault();
      const added = keyTerms(event.currentTarget.querySelector('input').value).filter(word => !r.terms.includes(word));
      r.terms.push(...added);
      renderReflect();
      root?.querySelector('#dsc-word')?.focus({ preventScroll: true });
    });
    const radio = (attr, field) => panel.querySelectorAll(`[${attr}]`).forEach(button => button.addEventListener('click', () => {
      const value = button.getAttribute(attr);
      r[field] = r[field] === value ? null : value;
      panel.querySelectorAll(`[${attr}]`).forEach(other => other.setAttribute('aria-checked', String(other.getAttribute(attr) === r[field])));
    }));
    radio('data-dsc-intent', 'intent');
    radio('data-dsc-obstacle', 'obstacle');
    panel.querySelectorAll('[data-dsc-bring]').forEach(button => button.addEventListener('click', () => {
      toggle(button);
      const skill = button.dataset.dscBring;
      r.bringOn = button.getAttribute('aria-checked') === 'true' ? [...new Set([...r.bringOn, skill])] : r.bringOn.filter(item => item !== skill);
    }));
    panel.querySelector('[data-dsc-profile]')?.addEventListener('click', () => { close(); window.openProfileModal?.(); });
    panel.querySelector('[data-dsc-next]').addEventListener('click', () => renderReframe());
    paintUnderstanding(panel);
    paintAI(panel);
    startAI();
  }

  // ------------------------------------------------------------ understanding
  //
  // What it would take, who it is for and what matters: each traced to the
  // person's words, an area they kept, what they want to do, or (marked) a
  // Gemini idea they accepted. They can turn any capability off or add one.
  const CI = () => window.CommunityIntelligence || null;
  function understanding() {
    const r = session.reflection;
    if (!CI() || !r) return null;
    const ai = acceptedAI();
    const base = CI().understand(r.text, { themes: r.themes, intent: r.intent, concepts: ai ? aiConcepts(ai) : [] });
    r.roleOff = r.roleOff || new Set();
    r.roleAdd = r.roleAdd || new Set();
    const added = [...r.roleAdd].filter(key => !base.roles.some(item => item.key === key)).map(key => {
      const def = CI().ROLES.find(item => item.key === key);
      return def ? { key, label: def.label, gives: def.gives, score: 0, reasons: [{ source: 'you' }] } : null;
    }).filter(Boolean);
    const roles = [...base.roles, ...added];
    return { ...base, roles, active: roles.filter(item => !r.roleOff.has(item.key)) };
  }
  const reasonText = (reason) => !reason ? '' : reason.source === 'words' ? `you said “${reason.text}”`
    : reason.source === 'area' ? 'from an area you kept' : reason.source === 'intent' ? 'from what you want to do'
    : reason.source === 'gemini' ? `Gemini idea “${reason.text}”` : reason.source === 'you' ? 'you added this' : 'most ideas need this';

  function paintUnderstanding(panel) {
    const slot = panel.querySelector('[data-dsc-understanding]');
    const u = understanding();
    if (!slot || !u) return;
    const r = session.reflection;
    const others = CI().ROLES.filter(item => !u.roles.some(have => have.key === item.key));
    slot.innerHTML = `
      <h2 class="dsc-h2">What it would take</h2>
      ${u.roles.length ? '<p class="dsc-note">The kinds of help your words point to. Turn off any that don’t apply.</p>'
        : '<p class="dsc-note">Nothing in your words points to a particular kind of help yet. If you know what it needs, add it below.</p>'}
      <ul class="dsc-needs">${u.roles.map(item => `<li><button type="button" class="dsc-chip" role="checkbox" aria-checked="${r.roleOff.has(item.key) ? 'false' : 'true'}" data-dsc-role="${esc(item.key)}">${esc(item.label)}</button><span class="dsc-why-from">${esc(reasonText(item.reasons[0]))}</span></li>`).join('')}</ul>
      ${others.length ? `<details class="dsc-areas"${u.roles.length ? '' : ' open'}><summary>Add another kind of help</summary><div class="dsc-chips">${others.map(item => chip(`data-dsc-add-role="${esc(item.key)}"`, item.label, false)).join('')}</div></details>` : ''}
      ${u.beneficiaries.length ? `<h2 class="dsc-h2">Who it’s for</h2><p class="dsc-note">${u.beneficiaries.map(b => `${esc(b.label)} <span class="dsc-why-from">(you said “${esc(b.word)}”)</span>`).join(' · ')}</p>` : ''}
      ${u.constraints.length ? `<h2 class="dsc-h2">What matters</h2><p class="dsc-note">${u.constraints.map(c => `${esc(c.label)} <span class="dsc-why-from">(you said “${esc(c.word)}”)</span>`).join(' · ')}</p>` : ''}`;
    slot.querySelectorAll('[data-dsc-role]').forEach(button => button.addEventListener('click', () => {
      const key = button.dataset.dscRole;
      if (r.roleOff.has(key)) r.roleOff.delete(key); else r.roleOff.add(key);
      button.setAttribute('aria-checked', String(!r.roleOff.has(key)));
    }));
    slot.querySelectorAll('[data-dsc-add-role]').forEach(button => button.addEventListener('click', () => {
      r.roleAdd.add(button.dataset.dscAddRole);
      r.roleOff.delete(button.dataset.dscAddRole);
      paintUnderstanding(panel);
    }));
  }

  // Asks Gemini once per aspiration, only with the member's yes. The answer
  // updates the Reflect screen only if this session is still on it.
  function startAI() {
    const origin = session;
    if (!origin || !aiEnabled() || aiChoice() !== 'yes') return;
    const text = origin.reflection?.text || '';
    if (!text || (origin.ai && origin.ai.text === text)) return;
    origin.ai = { text, status: 'loading', data: null, dismissed: false, off: new Set() };
    const state = origin.ai;
    requestSuggestions(text).then(({ data, failure }) => {
      state.data = data || null;
      state.status = data ? 'ready' : 'failed';
      state.failure = failure || null;
      if (session !== origin || origin.ai !== state || !root) return;
      const panel = root.querySelector('.dsc-panel');
      // The member may have moved on while waiting: Reflect updates in place.
      // On the results screen nothing is redrawn under them (their place,
      // edits and open notes stay): the note says the ideas are ready, and
      // they're added when the member asks.
      if (origin.view === 'reflect' && panel?.querySelector('[data-dsc-ai]')) { paintAI(panel); paintUnderstanding(panel); }
      else if (origin.view === 'reframe') paintLateAI(panel);
    });
  }

  function paintAI(panel) {
    const slot = panel.querySelector('[data-dsc-ai]');
    if (!slot) return;
    if (!aiEnabled()) { slot.innerHTML = ''; return; }
    const choice = aiChoice();
    const ai = session.ai;
    if (choice !== 'yes' && choice !== 'no') {
      slot.innerHTML = `<section class="dsc-ai dsc-ai-ask" aria-labelledby="dsc-ai-ask-title">
        <h2 class="dsc-h2" id="dsc-ai-ask-title">Get more ideas from Google Gemini?</h2>
        <p class="dsc-note">Gemini can read the sentence above and suggest other ways to approach it and related things to look for. Only that sentence is sent: not your name, profile or anything else. Innovation Engine doesn’t keep it, but it’s sent on Gemini’s free tier, where Google may use it to improve its products.</p>
        <p class="dsc-note">Because Google may use what you send, please don’t include anything sensitive or private.</p>
        <p class="dsc-note">Gemini’s ideas are suggestions. The opportunities, projects and people you’ll see are still real listings.</p>
        <div class="dsc-ai-actions"><button type="button" class="dsc-secondary dsc-ai-yes" data-dsc-ai-yes>Yes, use Gemini</button><button type="button" class="dsc-link" data-dsc-ai-no>No thanks</button></div>
      </section>`;
      slot.querySelector('[data-dsc-ai-yes]').addEventListener('click', () => { setAiChoice('yes'); paintAI(panel); startAI(); });
      slot.querySelector('[data-dsc-ai-no]').addEventListener('click', () => { setAiChoice('no'); paintAI(panel); });
      return;
    }
    if (choice === 'no') {
      slot.innerHTML = '<p class="dsc-fine dsc-ai-off">Gemini ideas are off. <button type="button" class="dsc-link" data-dsc-ai-on>Turn on</button></p>';
      slot.querySelector('[data-dsc-ai-on]').addEventListener('click', () => { window.localStorage.removeItem(aiKey(profile()?.id)); paintAI(panel); });
      return;
    }
    const off = '<button type="button" class="dsc-link" data-dsc-ai-stop>Turn off Gemini ideas</button>';
    if (!ai || ai.status === 'loading') slot.innerHTML = `<p class="dsc-fine" role="status">Gemini is reading what you wrote… You can carry on meanwhile.</p>`;
    else if (ai.status === 'failed') slot.innerHTML = `<p class="dsc-fine" role="status">${ai.failure === 'busy' ? 'Gemini is busy right now, so there are no extra ideas this time.' : 'Gemini ideas aren’t available right now.'} Everything below still works. ${off}</p>`;
    else if (ai.dismissed) slot.innerHTML = `<p class="dsc-fine">Gemini’s reading is set aside for this one. ${off}</p>`;
    else {
      // Every concept that shapes matching can be reviewed and turned off;
      // the first five show, the rest behind Show more. Choices persist.
      const all = aiConcepts(ai.data);
      const extra = Math.max(0, all.length - SHOWN_CONCEPTS);
      const concepts = ai.expanded ? all : all.slice(0, SHOWN_CONCEPTS);
      slot.innerHTML = `<section class="dsc-ai" aria-labelledby="dsc-ai-title">
        <h2 class="dsc-h2" id="dsc-ai-title">How Gemini understood it</h2>
        <p class="dsc-ai-reflection">${esc(ai.data.reflection)}</p>
        ${concepts.length ? `<p class="dsc-note">It will also look for these. Tap any that don’t fit.</p><div class="dsc-chips" id="dsc-ai-concepts">${concepts.map(term => chip(`data-dsc-ai-term="${esc(term)}"`, term, !ai.off.has(term))).join('')}${extra ? `<button type="button" class="dsc-link dsc-ai-more" data-dsc-ai-more aria-expanded="${ai.expanded ? 'true' : 'false'}" aria-controls="dsc-ai-concepts">${ai.expanded ? 'Show fewer' : `Show ${extra} more`}</button>` : ''}</div>` : ''}
        <p class="dsc-fine"><button type="button" class="dsc-link" data-dsc-ai-dismiss>That’s not what I meant</button> · ${off}</p>
      </section>`;
      slot.querySelectorAll('[data-dsc-ai-term]').forEach(button => button.addEventListener('click', () => {
        const value = button.dataset.dscAiTerm;
        if (ai.off.has(value)) ai.off.delete(value); else ai.off.add(value);
        button.setAttribute('aria-checked', String(!ai.off.has(value)));
      }));
      slot.querySelector('[data-dsc-ai-more]')?.addEventListener('click', () => {
        ai.expanded = !ai.expanded;
        paintAI(panel);
        slot.querySelector('[data-dsc-ai-more]')?.focus({ preventScroll: true });
      });
      slot.querySelector('[data-dsc-ai-dismiss]').addEventListener('click', () => { ai.dismissed = true; paintAI(panel); });
    }
    slot.querySelector('[data-dsc-ai-stop]')?.addEventListener('click', () => { setAiChoice('no'); paintAI(panel); });
  }

  // Gemini's accepted ideas for this aspiration, or null.
  function acceptedAI() {
    const ai = session?.ai;
    if (!aiEnabled() || aiChoice() !== 'yes' || !ai || ai.status !== 'ready' || ai.dismissed || ai.text !== session.reflection?.text) return null;
    const keep = (terms) => terms.filter(term => !ai.off.has(term));
    return { ...ai.data, searchTerms: keep(ai.data.searchTerms), approaches: ai.data.approaches.map(item => ({ ...item, searchTerms: keep(item.searchTerms) })) };
  }

  async function findAll() {
    const r = session.reflection;
    const ai = acceptedAI();
    r.aiPhrases = ai ? aiConcepts(ai) : [];
    let data = session.data;
    if (data === undefined) {
      try { data = await loadCommunity(); } catch (error) { console.warn('[Discover] community unavailable:', error?.message || error); data = null; }
      session.data = data;
    }
    return {
      aiIncluded: !!ai,
      pathways: pathwayMatches(r, session.pathways || []),
      projects: projectMatches(r, data),
      opportunities: opportunityMatches(r, data),
      people: peopleMatches(r, data),
      partial: data === null,
      ai: ai ? ai.approaches.map((angle, index) => {
        // Each angle searches the same real data with its own concepts.
        // The angle's own phrases, nothing else, decide what it shows.
        const sub = { text: r.text, terms: [], themes: [], intent: r.intent, bringOn: r.bringOn, aiPhrases: angle.searchTerms };
        const seen = new Set();
        const order = { opportunity: 0, pathway: 1, project: 2, person: 3 };
        const items = [...pathwayMatches(sub, session.pathways || []), ...projectMatches(sub, data), ...opportunityMatches(sub, data), ...peopleMatches(sub, data)]
          .filter(item => !seen.has(item.id) && seen.add(item.id))
          .sort((a, b) => b.strength - a.strength || order[a.kind] - order[b.kind])
          .slice(0, 4);
        return { key: `ai-${index}`, ai: true, title: angle.title, body: angle.why, firstStep: angle.firstStep,
          items: [...items, { kind: 'start', id: `start-ai-${index}`, title: angle.plan ? 'Start with a plan' : 'Shape this first step', objective: angle.firstStep, plan: angle.plan || null,
            why: [angle.plan ? `${angle.plan.steps.length} steps to start, ready to edit` : 'A guided worksheet to make it concrete'] }] };
      }) : [],
    };
  }

  // ------------------------------------------------------------ CharlestonHacks projects
  //
  // Projects from CharlestonHacks' own hackathons that a team member claimed
  // and chose to publish (published_hackathon_projects, 20261208). Matched by
  // the shared ExternalKnowledge module (assets/js/external-knowledge.js) on
  // the member's own words and the concepts this Discover search already has:
  // no added Gemini request. Native results come first and are unchanged;
  // context-only projects are never shown. Team names appear only where each
  // person chose to show theirs; "Ask the team" only when someone allows
  // messages, and who that is is asked for only when the member presses it.
  // Useful / Not relevant stays on this device: window.DiscoverExternalPilot.report().
  const PILOT_KEY = (id) => `discover-external-pilot:v1:${id}`;
  function externalEnabled() {
    return !!(profile()?.id && typeof window.ExternalKnowledge?.retrieve === 'function' && typeof window.supabase?.rpc === 'function');
  }
  let externalCache = null;
  const EXTERNAL_TIMEOUT_MS = 2500;
  const PROJECT_STATUS = { active: 'Still going', open_to_help: 'Open to help', done: 'Done' };
  const eventName = (name) => String(name || '').replace(/\s*\(CharlestonHacks\)\s*$/, '').trim();
  async function loadExternal() {
    const me = profile()?.id;
    if (externalCache && externalCache.me === me && Date.now() - externalCache.at < 300000) return externalCache.records;
    let records = [];
    try {
      // Optional data: never allowed to hold up Discover for long. (The query
      // builder is thenable; Promise.resolve makes it a real Promise.)
      const answer = await Promise.race([
        Promise.resolve(window.supabase.rpc('published_hackathon_projects', {})),
        new Promise(resolve => setTimeout(() => resolve({ timedOut: true }), EXTERNAL_TIMEOUT_MS)),
      ]);
      if (answer?.timedOut || answer?.error || !Array.isArray(answer?.data)) return [];
      const canonical = window.ExternalKnowledge.canonicalDevpostUrl;
      records = answer.data.filter(row => row && typeof row.id === 'string' && typeof row.title === 'string' && row.title
          && (row.summary == null || typeof row.summary === 'string') && (row.built_with == null || Array.isArray(row.built_with))
          && typeof row.source_url === 'string' && canonical(row.source_url) === row.source_url)
        .map(row => ({
          id: `hackathon:${row.id}`, projectId: row.id, kind: 'historical-project', label: `Built at ${eventName(row.hackathon) || 'a CharlestonHacks hackathon'}`,
          title: row.title, summary: row.summary || '', builtWith: (row.built_with || []).filter(t => typeof t === 'string'),
          source: { name: row.hackathon || 'CharlestonHacks', url: row.source_url }, facts: { submittedAt: row.submitted_at || null },
          rights: { reuse: true, recommend: row.context_only !== true },
          status: PROJECT_STATUS[row.status] || 'Status not given',
          team: (Array.isArray(row.team) ? row.team : []).map(t => t && typeof t.name === 'string' ? t.name : '').filter(Boolean),
          canMessage: row.can_message === true,
        }));
      // Only a successful read is cached.
      externalCache = { at: Date.now(), me, records };
    } catch (_) { records = []; }
    return records;
  }
  function readPilot(id = profile()?.id) {
    try { const rows = JSON.parse(window.localStorage.getItem(PILOT_KEY(id)) || '[]'); return Array.isArray(rows) ? rows : []; } catch (_) { return []; }
  }
  function writePilot(rows, id = profile()?.id) {
    try { if (id) window.localStorage.setItem(PILOT_KEY(id), JSON.stringify(rows.slice(-100))); } catch (_) { /* storage unavailable */ }
  }
  async function findExternal() {
    if (!externalEnabled()) return null;
    const started = performance.now();
    const records = await loadExternal();
    const ai = acceptedAI();
    const concepts = ai ? aiConcepts(ai) : [];
    const result = window.ExternalKnowledge.retrieve(session.reflection.text, {
      records, queryConcepts: concepts, nativeProjects: session.data?.projects || [], now: Date.now(),
    });
    // Carry the team's own fields (status, names, messaging) onto each result.
    const byId = new Map(records.map(r => [r.id, r]));
    result.results = result.results.map(item => {
      const record = byId.get(item.id);
      return record ? { ...item, projectId: record.projectId, status: record.status, team: record.team, canMessage: record.canMessage } : item;
    });
    const latencyMs = Math.round(performance.now() - started);
    const entry = {
      at: new Date().toISOString(), text: String(session.reflection.text).slice(0, 200), records: records.length, conceptsUsed: concepts.length,
      latencyMs, abstained: result.abstained, suppressed: result.suppressed.length,
      shown: result.results.map(item => ({ id: item.id, title: item.title, basis: [...new Set(item.why.map(w => w.basis))], feedback: null })),
    };
    writePilot([...readPilot(), entry]);
    return { ...result, logAt: entry.at };
  }
  function pilotFeedback(logAt, id, value) {
    const rows = readPilot();
    const row = rows.find(r => r.at === logAt);
    const item = row?.shown.find(s => s.id === id);
    if (!item) return;
    item.feedback = value;
    writePilot(rows);
  }
  window.DiscoverExternalPilot = Object.freeze({
    // Forget the cached projects, so the next search reads them again.
    refresh() { externalCache = null; return true; },
    // Searches, what was shown and why, latency, and your feedback (this device only).
    report() {
      const rows = readPilot();
      const shown = rows.flatMap(r => r.shown);
      const rated = shown.filter(s => s.feedback);
      const median = (list) => { const v = [...list].sort((a, b) => a - b); return v.length ? v[Math.floor(v.length / 2)] : null; };
      return {
        searches: rows.length,
        withResults: rows.filter(r => !r.abstained).length,
        shown: shown.length,
        rated: rated.length,
        useful: rated.filter(s => s.feedback === 'useful').length,
        notRelevant: rated.filter(s => s.feedback === 'not-relevant').length,
        viaGeminiConcepts: shown.filter(s => s.basis.includes('ai-concept') && !s.basis.includes('your-words')).length,
        medianLatencyMs: median(rows.map(r => r.latencyMs)),
        maxLatencyMs: rows.length ? Math.max(...rows.map(r => r.latencyMs)) : null,
        geminiRequestsAdded: 0,
        log: rows,
      };
    },
    clear() { writePilot([]); },
  });
  function hackathonGalleriesHTML() {
    return `<section class="dsc-section" aria-labelledby="dsc-galleries-title">
      <h2 class="dsc-h2" id="dsc-galleries-title">Hackathon galleries</h2>
      <p class="dsc-note">Browse the event submissions on Devpost. Links open in a new tab.</p>
      <a class="dsc-secondary" href="https://innovation-engine.devpost.com/project-gallery" target="_blank" rel="noopener noreferrer">Innovation Engine 2025 · 5 projects</a>
      <a class="dsc-secondary" href="https://harborhack-2026.devpost.com/project-gallery" target="_blank" rel="noopener noreferrer">HarborHack 2026 · 10 projects</a>
    </section>`;
  }
  function externalHTML(external) {
    if (!external || !external.results.length) return '';
    return `<section class="dsc-section" aria-labelledby="dsc-past-title" data-dsc-external>
      <h2 class="dsc-h2" id="dsc-past-title">From CharlestonHacks projects</h2>
      <p class="dsc-note">Built at CharlestonHacks hackathons and shared by their teams. Check where each stands before you reach out.</p>
      <ul class="dsc-orgs">${external.results.map((item, index) => `<li class="dsc-org dsc-past" data-dsc-past="${index}">
        <span class="dsc-kind">${esc(item.label)}</span><strong>${esc(item.title)}</strong>
        ${item.summary ? `<span class="dsc-why-from">${esc(item.summary.length > 180 ? `${item.summary.slice(0, 180).replace(/\s+\S*$/, '')}…` : item.summary)}</span>` : ''}
        <p class="dsc-fine dsc-past-status">${esc(item.status || 'Status not given')}${item.team?.length ? ` · Team: ${item.team.map(esc).join(', ')}` : ''}</p>
        ${item.why.length ? `<ul class="dsc-why" aria-label="Why this fits">${item.why.map(w => `<li>${esc(w.text)}</li>`).join('')}</ul>` : ''}
        <div class="dsc-actions">${item.canMessage ? '<button type="button" class="dsc-primary" data-dsc-ask-team>Ask the team</button>' : ''}
          <a class="dsc-link" href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">View on Devpost</a></div>
        <div data-dsc-ask-choices></div>
        <div class="dsc-past-feedback" role="group" aria-label="Was this useful?"><button type="button" class="dsc-link" data-dsc-past-feedback="useful">Useful</button><button type="button" class="dsc-link" data-dsc-past-feedback="not-relevant">Not relevant</button></div>
        <p class="dsc-result" role="status"></p>
      </li>`).join('')}</ul>
    </section>`;
  }
  // Opens a conversation in Inbox with one team member who allows messages,
  // with a first message the member can change or delete before sending.
  function messageTeamMember(contact, item, idea) {
    close();
    window.AppNav?.go?.('inbox');
    setTimeout(async () => {
      let opened = null;
      try { opened = await window.MessagingModule?.startConversationWith?.(contact.member_id); } catch (_) { return; }
      // Only into the conversation that just opened with this person: never
      // into another conversation's box if opening this one failed.
      const active = window.MessagingModule?.getState?.()?.activeConversation?.id;
      if (!opened || active !== opened) return;
      const input = document.querySelector('#messages-modal #chat-panel .message-input');
      if (input && !input.value.trim()) {
        input.value = `Hi ${contact.name ? contact.name.split(/\s+/)[0] : 'there'}, I found ${item.title} in Discover. I'm working on: “${String(idea).slice(0, 200)}”. Would you be open to talking about it?`;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.focus();
      }
    }, 300);
  }
  function bindExternal(panel, external) {
    panel.querySelectorAll('[data-dsc-past]').forEach(row => {
      const item = external.results[Number(row.dataset.dscPast)];
      const result = row.querySelector('.dsc-result');
      row.querySelectorAll('[data-dsc-past-feedback]').forEach(button => button.addEventListener('click', () => {
        pilotFeedback(external.logAt, item.id, button.dataset.dscPastFeedback);
        row.querySelectorAll('[data-dsc-past-feedback]').forEach(b => b.setAttribute('aria-pressed', String(b === button)));
        result.textContent = 'Thanks, noted on this device.';
      }));
      const ask = row.querySelector('[data-dsc-ask-team]');
      ask?.addEventListener('click', async () => {
        ask.disabled = true;
        const idea = session.reflection.text;
        // The client's query builder is thenable, not a full Promise: await it.
        let data = null, error = null;
        try { ({ data, error } = await window.supabase.rpc('hackathon_team_contacts', { p_project: item.projectId })); } catch (failure) { error = failure || true; }
        ask.disabled = false;
        const contacts = Array.isArray(data) ? data.filter(c => c && c.member_id) : [];
        if (error || !contacts.length) { result.textContent = 'No one on this team can be messaged right now. Try the Devpost page.'; return; }
        if (contacts.length === 1) { messageTeamMember(contacts[0], item, idea); return; }
        const choices = row.querySelector('[data-dsc-ask-choices]');
        choices.innerHTML = `<p class="dsc-fine">Who would you like to ask?</p><div class="dsc-actions">${contacts.map((c, i) => `<button type="button" class="dsc-secondary" data-dsc-ask-one="${i}">Ask ${esc(c.name || 'a team member')}</button>`).join('')}</div>`;
        choices.querySelectorAll('[data-dsc-ask-one]').forEach(b => b.addEventListener('click', () => messageTeamMember(contacts[Number(b.dataset.dscAskOne)], item, idea)));
        choices.querySelector('button')?.focus();
      });
    });
  }

  async function renderReframe() {
    session.view = 'reframe';
    session.back = renderReflect;
    const panel = frame(2, 'What could happen', '<p class="dsc-note" role="status">Looking across the community…</p>');
    const token = session.token = {};
    const found = await findAll();
    if (!root || session?.token !== token) return;
    session.found = found;
    // Pilot: past projects, after native results and from the same search.
    // Bounded: at most EXTERNAL_TIMEOUT_MS more, and never an error.
    session.external = await Promise.race([
      findExternal().catch(() => null),
      new Promise(resolve => setTimeout(() => resolve(null), EXTERNAL_TIMEOUT_MS + 500)),
    ]);
    if (!root || session?.token !== token) return;
    const list = approaches(session.reflection, found);
    session.approaches = list;
    const r = session.reflection;
    const u = understanding();
    const steps = readSteps();
    const ai = acceptedAI();
    const team = CI() && session.data ? CI().assembleTeam(session.data, { text: r.text, roles: u ? u.active : [], concepts: ai ? aiConcepts(ai) : [], steps })
      : { members: [], gaps: u ? u.active : [], organizations: [] };
    session.team = team;
    // Already happening: the strongest real listings, never one that didn't work out for this member.
    const skip = new Set(steps.filter(step => step.status === 'didnt').map(step => step.id));
    const existing = [...found.pathways, ...found.projects.filter(item => item.role !== 'member' && item.role !== 'owner'), ...found.opportunities]
      .filter(item => !skip.has(item.id)).sort((a, b) => (b.strength || 0) - (a.strength || 0)).slice(0, 3);
    const lead = CI() ? CI().strongest(existing, team) : { kind: 'create', helpers: [], gaps: [] };
    session.lead = lead;
    const body = panel.querySelector('.dsc-body');
    if (lead.kind === 'create') { renderStartScreen(panel, { u, team, list, ai }); heardLine(panel); return; }
    body.innerHTML = `
      ${heroHTML(lead)}
      ${team.members.length ? `<section class="dsc-section" aria-labelledby="dsc-team-title"><h2 class="dsc-h2" id="dsc-team-title">Who could help</h2>
        <p class="dsc-note">Real members whose skills, endorsements or projects fit what this needs. Whether they’re available is up to them, so ask.</p>
        <ul class="dsc-team">${team.members.map((member, index) => personHTML(member, index)).join('')}</ul></section>` : ''}
      ${existing.length ? `<section class="dsc-section" aria-labelledby="dsc-existing-title"><h2 class="dsc-h2" id="dsc-existing-title">Already happening</h2><div data-dsc-existing>${cardsHTML(existing)}</div></section>` : ''}
      ${externalHTML(session.external)}
      ${team.organizations.length ? `<section class="dsc-section" aria-labelledby="dsc-orgs-title"><h2 class="dsc-h2" id="dsc-orgs-title">Local organizations</h2>
        <ul class="dsc-orgs">${team.organizations.map((entry, index) => `<li class="dsc-org"><strong>${esc(entry.org.name)}</strong><span class="dsc-why-from">${esc(entry.why)}</span>
          ${entry.people.length ? `<p class="dsc-fine">Members here: ${entry.people.map(p => esc(p.name) + (p.title ? ` (${esc(p.title)})` : '')).join(', ')}</p>` : ''}
          <button type="button" class="dsc-link" data-dsc-org="${index}">See the organization</button></li>`).join('')}</ul></section>` : ''}
      ${team.gaps.length ? `<section class="dsc-section" aria-labelledby="dsc-gaps-title"><h2 class="dsc-h2" id="dsc-gaps-title">Missing so far</h2>
        <p class="dsc-note">No one here lists this yet, so it’s a gap to fill or a role you might take on:</p>
        <ul class="dsc-gaps">${team.gaps.map(gap => `<li>${esc(gap.label)}</li>`).join('')}</ul></section>` : ''}
      <section class="dsc-section" aria-labelledby="dsc-ways-title"><h2 class="dsc-h2" id="dsc-ways-title">More ways in</h2>
        <ul class="dsc-approaches">${list.map((item, index) => `<li><button type="button" class="dsc-approach" data-dsc-approach="${index}">
          ${item.ai ? '<span class="dsc-ai-tag">Idea from Gemini</span>' : ''}<strong>${esc(item.title)}</strong><span>${esc(item.body)}</span>
          ${item.key === 'start' ? '' : item.ai ? `<em>${realCount(item) ? `${realCount(item)} real ${realCount(item) === 1 ? 'listing fits' : 'listings fit'}` : 'No listings fit yet · start with a plan'}</em>` : `<em>${item.items.length} real ${item.items.length === 1 ? 'possibility' : 'possibilities'}</em>`}</button></li>`).join('')}</ul>
      </section>
      ${found.partial ? '<p class="dsc-note">Projects and people couldn’t be loaded right now, so only reviewed Charleston opportunities are included.</p>' : ''}
      ${hackathonGalleriesHTML()}
      ${aiNote()}
      <div class="dsc-row"><button type="button" class="dsc-link" data-dsc-edit>Change what I heard</button><button type="button" class="dsc-link" data-dsc-explore>Browse everything in Explore</button></div>`;
    panel.querySelectorAll('[data-dsc-approach]').forEach(button => button.addEventListener('click', () => renderDiscover(list[Number(button.dataset.dscApproach)])));
    panel.querySelector('[data-dsc-edit]').addEventListener('click', renderReflect);
    bindAIOffer(panel);
    if (session.external) bindExternal(panel, session.external);
    panel.querySelector('[data-dsc-explore]').addEventListener('click', () => { close(); window.AppNav?.go?.('explore'); });
    const existingSlot = panel.querySelector('[data-dsc-existing]');
    if (existingSlot) bindCards(existingSlot, existing);
    const heroCard = panel.querySelector('[data-dsc-hero-card]');
    if (heroCard && lead.kind === 'build') bindCards(heroCard, [lead.item]);
    panel.querySelectorAll('[data-dsc-person]').forEach(row => bindPerson(row, team.members[Number(row.dataset.dscPerson)]));
    panel.querySelectorAll('[data-dsc-org]').forEach(button => button.addEventListener('click', () => {
      const entry = team.organizations[Number(button.dataset.dscOrg)];
      close();
      window.openNodePanel?.({ id: entry.org.id, type: 'organization', name: entry.org.name });
    }));
    heardLine(panel);
  }

  // With the lighter path, results lead with one tap to adjust what was
  // heard (the Reflect screen, unchanged).
  function heardLine(panel) {
    if (!lighterPath() || panel.querySelector('[data-dsc-heard]')) return;
    const body = panel.querySelector('.dsc-body');
    const line = document.createElement('p');
    line.className = 'dsc-heard';
    line.dataset.dscHeard = '';
    // Part of the pilot presentation: removed with it if it's turned off.
    line.setAttribute('data-xp', '');
    // The member's words, then the way to adjust them. (Where the
    // presentation already shows the words as their message, CSS hides the
    // repeat.)
    const lead = document.createElement('span');
    lead.className = 'dsc-heard-quote';
    lead.textContent = `For “${(session.reflection?.text || '').slice(0, 160)}”`;
    const change = document.createElement('button');
    change.type = 'button';
    change.className = 'dsc-link';
    change.setAttribute('data-xp', '');
    change.textContent = 'Change what I heard';
    change.addEventListener('click', renderReflect);
    line.append(lead, ' ', change);
    body.prepend(line);
    // Reflect is where the Gemini question is asked; when it's skipped and the
    // member hasn't answered yet, ask here, with the same words and choices.
    if (aiEnabled() && aiChoice() !== 'yes' && aiChoice() !== 'no') {
      const slot = document.createElement('div');
      slot.setAttribute('data-dsc-ai', '');
      slot.setAttribute('data-xp', '');
      line.after(slot);
      paintAI(panel);
      slot.querySelector('[data-dsc-ai-yes]')?.addEventListener('click', () => {
        // paintAI's own handler records the yes and starts Gemini; here the
        // answer is shown as the results screen's note, offered when ready.
        slot.innerHTML = '<p class="dsc-note dsc-ai-wait" role="status" data-dsc-ai-note>Gemini is reading what you wrote. You can add its ideas here when they’re ready.</p>';
        if (session?.ai?.status && session.ai.status !== 'loading') paintLateAI(panel);
      });
    }
  }

  // The member's idea as they last wrote it on this screen.
  const ideaText = () => (session.ideaDraft ?? session.reflection?.text ?? '').trim();

  // Nothing here does this yet: one screen to act from. Start it as a
  // project, who could help, what's missing, and more ways in.
  function renderStartScreen(panel, { u, team, list, ai }) {
    const r = session.reflection;
    const gap = CI().missing(u, team);
    const steps = CI().proposalSteps(team);
    const picks = session.proposalPicks = session.proposalPicks?.text === r.text ? session.proposalPicks
      : { text: r.text, keys: new Set(gap.confirmed.filter(item => item.key.startsWith('role:')).map(item => item.key)) };
    const geminiPlan = ai ? ai.approaches.find(item => item.plan)?.plan : null;
    const related = list.find(item => item.key === 'join');
    const others = list.filter(item => item.key !== 'join');
    const invitable = team.members.map((member, index) => ({ member, index }))
      .filter(({ member }) => !member.connected && !session.data?.requested?.has(member.id));
    const planAvailable = !!window.MobileTaskAssistance?.openObjective;
    const approachHTML = (item) => `<li><button type="button" class="dsc-approach" data-dsc-approach="${list.indexOf(item)}">
      ${item.ai ? '<span class="dsc-ai-tag">Idea from Gemini</span>' : ''}<strong>${esc(item.title)}</strong><span>${esc(item.body)}</span>
      ${item.key === 'start' ? '' : item.ai ? `<em>${realCount(item) ? `${realCount(item)} real ${realCount(item) === 1 ? 'listing fits' : 'listings fit'}` : 'No listings fit yet · start with a plan'}</em>` : `<em>${item.items.length} real ${item.items.length === 1 ? 'possibility' : 'possibilities'}</em>`}</button></li>`;
    const pickHTML = (item, kind) => `<li><label class="dsc-pick"><input type="checkbox" data-dsc-pick="${esc(item.key)}" ${picks.keys.has(item.key) ? 'checked' : ''}>
      <span>${esc(item.label)}</span><span class="dsc-pick-from">${kind}</span></label></li>`;
    panel.querySelector('.dsc-body').innerHTML = `
      <section class="dsc-hero dsc-start" aria-labelledby="dsc-hero-title"><span class="dsc-hero-kicker">No project does this yet</span>
        <h2 class="dsc-hero-title" id="dsc-hero-title">Start it as a project</h2>
        <label class="dsc-idea"><span>Your idea</span><textarea rows="3" maxlength="500" data-dsc-idea>${esc(ideaText())}</textarea></label>
        <button type="button" class="dsc-link" data-dsc-relook hidden>Look again with these words</button>
        <button type="button" class="dsc-primary" data-dsc-start-project>Start it as a project</button>
        <details class="dsc-start-details"><summary class="dsc-fine dsc-start-label">What the project form will include</summary>
          <ol class="dsc-start-steps">${steps.map(step => `<li>${esc(step)}</li>`).join('')}</ol></details>
        <p class="dsc-fine">Opens the project form with your idea, who it’s for, these steps and what you tick below. Nothing is created until you press Create Project.</p>
      </section>

      <section class="dsc-section" aria-labelledby="dsc-team-title"><h2 class="dsc-h2" id="dsc-team-title">Who could help</h2>
        ${team.members.length ? `<p class="dsc-note">Real members whose skills, endorsements or projects fit what this needs. Whether they’re available is up to them, so ask.</p>
        <ul class="dsc-team">${team.members.map((member, index) => personHTML(member, index)).join('')}</ul>`
          : '<p class="dsc-note">No member you can see lists what this needs yet. What’s missing is below.</p>'}
      </section>
      ${externalHTML(session.external)}

      <section class="dsc-section" aria-labelledby="dsc-gaps-title"><h2 class="dsc-h2" id="dsc-gaps-title">What’s missing so far</h2>
        ${gap.confirmed.length ? `<h3 class="dsc-h3">Checked against Innovation Engine</h3>
        <ul class="dsc-missing">${gap.confirmed.map(item => `<li><strong>${esc(item.label)}</strong><span>${esc(item.detail)}</span></li>`).join('')}</ul>` : ''}
        ${gap.inferred.length ? `<h3 class="dsc-h3">Possible, from your words (not checked)</h3>
        <ul class="dsc-missing dsc-missing-inferred">${gap.inferred.map(item => `<li><strong>${esc(item.label)}</strong><span>${esc(item.detail)}</span></li>`).join('')}</ul>` : ''}
        <h3 class="dsc-h3">Still to find out</h3>
        <ul class="dsc-missing dsc-missing-questions">${gap.questions.map(q => `<li>${esc(q)}</li>`).join('')}
          ${geminiPlan ? `<li><span class="dsc-ai-tag">Idea from Gemini</span> ${esc(geminiPlan.question)}</li>` : ''}</ul>
      </section>

      <section class="dsc-section" aria-labelledby="dsc-ways-title"><h2 class="dsc-h2" id="dsc-ways-title">More ways in</h2>
        <div class="dsc-ways">
          <div class="dsc-way" data-dsc-way="projects"><h3 class="dsc-h3">Find related projects</h3>
            ${related ? `<ul class="dsc-approaches">${approachHTML(related)}</ul>`
              : '<p class="dsc-fine">None you can see fits closely yet.</p><button type="button" class="dsc-secondary" data-dsc-explore-projects>Search all projects in Explore</button>'}</div>
          <div class="dsc-way" data-dsc-way="organizations"><h3 class="dsc-h3">Explore relevant organizations</h3>
            ${team.organizations.length ? `<ul class="dsc-orgs">${team.organizations.map((entry, index) => `<li class="dsc-org"><strong>${esc(entry.org.name)}</strong><span class="dsc-why-from">${esc(entry.why)}</span>
              ${entry.people.length ? `<p class="dsc-fine">Members here: ${entry.people.map(p => esc(p.name) + (p.title ? ` (${esc(p.title)})` : '')).join(', ')}</p>` : ''}
              <button type="button" class="dsc-link" data-dsc-org="${index}">See the organization</button></li>`).join('')}</ul>`
              : '<p class="dsc-fine">None here describes this work yet.</p><a class="dsc-secondary dsc-a" href="organizations.html">Browse all organizations</a>'}</div>
          <div class="dsc-way" data-dsc-way="invite"><h3 class="dsc-h3">Invite someone found</h3>
            ${invitable.length ? `<div class="dsc-invites">${invitable.map(({ member, index }) => `<button type="button" class="dsc-secondary" data-dsc-invite="${index}">Invite ${esc(member.name)}</button>`).join('')}</div>
              <p class="dsc-fine">Opens a connection request with a note you can edit. Nothing is sent until you press Send.</p>`
              : `<p class="dsc-fine">${team.members.length ? 'Everyone found is already connected or has been asked.' : 'No one has been found to invite yet.'}</p>`}</div>
          ${planAvailable ? `<div class="dsc-way" data-dsc-way="smaller"><h3 class="dsc-h3">Break it into smaller challenges</h3>
            <button type="button" class="dsc-secondary" data-dsc-plan>Plan it step by step</button>
            <p class="dsc-fine">Opens a private worksheet with each step as its own challenge. Nothing is shared.</p></div>` : ''}
          <div class="dsc-way" data-dsc-way="alternative"><h3 class="dsc-h3">Explore an alternative approach</h3>
            <ul class="dsc-approaches">${others.map(approachHTML).join('')}</ul></div>
          ${gap.confirmed.length || gap.inferred.length ? `<div class="dsc-way" data-dsc-way="proposal"><h3 class="dsc-h3">Add what’s missing to the project proposal</h3>
            <ul class="dsc-picks">${gap.confirmed.map(item => pickHTML(item, 'None found here')).join('')}${gap.inferred.map(item => pickHTML(item, 'From your words')).join('')}</ul>
            <button type="button" class="dsc-secondary" data-dsc-start-project>Start the project with these</button></div>` : ''}
        </div>
      </section>
      ${session.found?.partial ? '<p class="dsc-note">Projects and people couldn’t be loaded right now, so only reviewed Charleston opportunities are included.</p>' : ''}
      ${hackathonGalleriesHTML()}
      ${aiNote()}
      <div class="dsc-row"><button type="button" class="dsc-link" data-dsc-edit>Change what I heard</button><button type="button" class="dsc-link" data-dsc-explore>Browse everything in Explore</button></div>`;

    const idea = panel.querySelector('[data-dsc-idea]');
    const relook = panel.querySelector('[data-dsc-relook]');
    idea.addEventListener('input', () => { session.ideaDraft = idea.value; relook.hidden = !idea.value.trim() || idea.value.trim() === r.text; });
    relook.addEventListener('click', () => {
      const text = idea.value.trim();
      if (!text) return;
      session.text = text;
      session.reflection = reflect(text, profile()?.skills);
      session.ideaDraft = undefined;
      renderReframe();
    });
    panel.querySelectorAll('[data-dsc-approach]').forEach(button => button.addEventListener('click', () => renderDiscover(list[Number(button.dataset.dscApproach)])));
    panel.querySelector('[data-dsc-edit]').addEventListener('click', renderReflect);
    bindAIOffer(panel);
    if (session.external) bindExternal(panel, session.external);
    panel.querySelector('[data-dsc-explore]').addEventListener('click', () => { close(); window.AppNav?.go?.('explore'); });
    panel.querySelector('[data-dsc-explore-projects]')?.addEventListener('click', () => { close(); window.AppNav?.go?.('explore'); });
    panel.querySelectorAll('[data-dsc-person]').forEach(row => bindPerson(row, team.members[Number(row.dataset.dscPerson)]));
    panel.querySelectorAll('[data-dsc-org]').forEach(button => button.addEventListener('click', () => {
      const entry = team.organizations[Number(button.dataset.dscOrg)];
      close();
      window.openNodePanel?.({ id: entry.org.id, type: 'organization', name: entry.org.name });
    }));
    panel.querySelectorAll('[data-dsc-invite]').forEach(button => button.addEventListener('click', () => {
      const row = panel.querySelector(`[data-dsc-person="${button.dataset.dscInvite}"]`);
      row?.querySelector('[data-dsc-connect]')?.click();
      row?.scrollIntoView?.({ block: 'center' });
      row?.querySelector('[data-dsc-note]')?.focus?.();
    }));
    panel.querySelectorAll('[data-dsc-pick]').forEach(box => box.addEventListener('change', () => {
      if (box.checked) picks.keys.add(box.dataset.dscPick); else picks.keys.delete(box.dataset.dscPick);
    }));
    panel.querySelectorAll('[data-dsc-start-project]').forEach(button => button.addEventListener('click', () => {
      const text = ideaText();
      if (!text) { idea.focus(); return; }
      const chosen = [...gap.confirmed, ...gap.inferred].filter(item => picks.keys.has(item.key));
      startProject({ text, u, team, steps, chosen });
    }));
    panel.querySelector('[data-dsc-plan]')?.addEventListener('click', () => {
      const text = ideaText() || r.text;
      recordStep({ aspiration: text, kind: 'start', id: `start:${Date.now()}`, title: text, action: 'Started a plan with the people found' });
      const plan = CI().teamPlan(text, team);
      close();
      window.MobileTaskAssistance?.openObjective?.(text, { plan });
    });
  }

  // The strongest possibility, first.
  function heroHTML(lead) {
    if (lead.kind === 'build') {
      return `<section class="dsc-hero" aria-labelledby="dsc-hero-title"><span class="dsc-hero-kicker">Strongest possibility</span>
        <h2 class="dsc-hero-title" id="dsc-hero-title">Build on something already happening</h2>
        <div data-dsc-hero-card>${cardsHTML([lead.item])}</div>
        ${lead.helpers.length ? `<p class="dsc-note">And bring in ${lead.helpers.map(h => `<strong>${esc(h.name)}</strong> (${esc(h.role.label.toLowerCase())})`).join(' and ')}, below.</p>` : ''}
      </section>`;
    }
    return '';
  }

  const EVIDENCE_ORDER = { participation: 0, endorsed: 1, declared: 2, organization: 3, topic: 4, connected: 5, nearify: 6 };
  function personHTML(member, index) {
    const evidence = member.evidence.slice().sort((a, b) => EVIDENCE_ORDER[a.kind] - EVIDENCE_ORDER[b.kind]);
    const state = session.data?.requested?.get(member.id);
    const reconnect = evidence.some(item => item.kind === 'nearify') && session.data?.nearifyRelated?.has(String(member.id));
    const messageButton = `<button type="button" class="dsc-primary" data-dsc-message>${reconnect ? 'Reconnect' : 'Message'}</button>`;
    return `<li class="dsc-person" data-dsc-person="${index}">
      <span class="dsc-kind">${esc(member.role.label)}</span>
      <strong class="dsc-card-title">${esc(member.name)}</strong>
      <ul class="dsc-why" aria-label="Why them">${evidence.map(item => `<li class="dsc-ev-${esc(item.kind)}">${esc(item.text)}</li>`).join('')}</ul>
      ${member.shared ? `<p class="dsc-fine">You both take part in “${esc(member.shared)}”.</p>` : ''}
      ${member.alternates.length ? `<p class="dsc-fine">Also could help: ${member.alternates.map(esc).join(', ')}</p>` : ''}
      <div class="dsc-actions">${member.connected
        ? messageButton
        : state === 'pending' ? '<p class="dsc-state">Connection request sent · they can accept or decline</p>'
        : state === 'accepted' ? messageButton
        : '<button type="button" class="dsc-primary" data-dsc-connect>Ask to connect</button>'}
        <button type="button" class="dsc-secondary" data-dsc-profile-view>View profile</button></div>
      <div data-dsc-composer></div>
      <p class="dsc-result" role="status"></p>
    </li>`;
  }

  function bindPerson(row, member) {
    const r = session.reflection;
    const base = { aspiration: r.text, kind: 'person', id: `person:${member.id}`, title: member.name, entityId: member.id };
    row.querySelector('[data-dsc-profile-view]')?.addEventListener('click', () => view({ kind: 'person', entityId: member.id, title: member.name }));
    row.querySelector('[data-dsc-message]')?.addEventListener('click', () => {
      recordStep({ ...base, action: 'Messaged them' });
      close();
      window.AppNav?.go?.('inbox');
      setTimeout(() => window.MessagingModule?.startConversationWith?.(member.id), 300);
    });
    // One request at a time for this person, however often Send is pressed
    // or the note is reopened while one is on its way.
    let sending = false;
    row.querySelector('[data-dsc-connect]')?.addEventListener('click', () => {
      // The member sees and edits exactly what the other person will read.
      const about = member.skill ? `you list ${member.skill}`
        : member.evidence.find(e => e.kind === 'organization')?.text.replace(/^Member of/, 'you’re part of')
        || member.evidence.find(e => e.kind === 'participation')?.text.replace(/^Takes part in/, 'you take part in').replace(/^Took part in/, 'you took part in')
        || 'your experience fits';
      const note = `Hi, I’m working on: “${ideaText().slice(0, 200)}”. I found you through Discover because ${about}, and I think you could help with ${member.role.label.toLowerCase()}. Would you be open to connecting?`;
      const slot = row.querySelector('[data-dsc-composer]');
      slot.innerHTML = `<label class="dsc-composer"><span>Your note. They’ll see it with your request, and can accept or decline.</span>
        <textarea rows="4" maxlength="500" data-dsc-note>${esc(note)}</textarea></label>
        <div class="dsc-actions"><button type="button" class="dsc-primary" data-dsc-send>Send request</button><button type="button" class="dsc-secondary" data-dsc-cancel>Cancel</button></div>`;
      slot.querySelector('[data-dsc-note]').focus();
      slot.querySelector('[data-dsc-cancel]').addEventListener('click', () => { slot.innerHTML = ''; });
      slot.querySelector('[data-dsc-send]').addEventListener('click', async (event) => {
        const origin = session;
        const result = row.querySelector('.dsc-result');
        const text = slot.querySelector('[data-dsc-note]').value.replace(/\s+/g, ' ').trim().slice(0, 500);
        if (!text || sending) return;
        const button = event.currentTarget;
        sending = true;
        button.disabled = true;
        result.textContent = 'Sending…';
        let outcome;
        try { outcome = await requestConnection(member.id, text, member.role.label); } finally { sending = false; }
        if (outcome === 'sent' || outcome === 'exists') {
          origin.data?.requested?.set(member.id, 'pending');
          if (outcome === 'sent') recordStep({ ...base, action: 'Asked to connect' });
        }
        if (session !== origin || !document.contains(row)) return;
        if (outcome === 'failed') {
          // Keep the note exactly as they edited it, and let them try again.
          button.disabled = false;
          result.textContent = 'That didn’t go through. Check your connection and try again.';
          return;
        }
        slot.innerHTML = '';
        if (outcome === 'sent') row.querySelector('.dsc-actions').innerHTML = '<p class="dsc-state">Connection request sent · they can accept or decline</p><button type="button" class="dsc-secondary" data-dsc-profile-view>View profile</button>';
        else if (outcome === 'exists') row.querySelector('.dsc-actions').innerHTML = '<p class="dsc-state">You’ve already asked to connect</p><button type="button" class="dsc-secondary" data-dsc-profile-view>View profile</button>';
        row.querySelector('[data-dsc-profile-view]')?.addEventListener('click', () => view({ kind: 'person', entityId: member.id, title: member.name }));
        result.textContent = '';
      });
    });
  }

  // A connection request with the member's note, through the same
  // collaboration-invitation fields the app already shows to recipients.
  async function requestConnection(toId, note, roleLabel) {
    const client = window.supabase;
    const me = profile();
    if (!client || !me?.id || String(me.id) === String(toId)) return 'failed';
    try {
      const { error } = await client.from('connections').insert({
        from_user_id: me.id, to_user_id: toId, status: 'pending', type: 'collaborator',
        context_type: 'collaboration_concierge', context_reason: note, context_prompt: `Could help with ${roleLabel.toLowerCase()}`.slice(0, 500), context_status: 'pending',
      });
      if (!error) { window.Telemetry?.logEvent?.('connection_requested', { entityType: 'person', entityId: toId }); return 'sent'; }
      return error.code === '23505' ? 'exists' : 'failed';
    } catch (_) { return 'failed'; }
  }

  // A project name from the member's words: "I want to start a plumbing
  // business." -> "Start a plumbing business". Their full sentence still opens
  // the description.
  function projectTitle(text) {
    const words = String(text || '').trim();
    let title = words
      .replace(/^(?:i|we)(?:\s+really)?(?:\s+(?:want|would like|need|hope|plan|am going|are going)|['’]d like)\s+to\s+/i, '')
      .replace(/^let['’]s\s+/i, '')
      .replace(/[.!\s]+$/, '');
    if (!title) title = words;
    title = title.charAt(0).toUpperCase() + title.slice(1);
    return title.length <= 60 ? title : `${title.slice(0, 60).replace(/\s+\S*$/, '')}…`;
  }

  // Where Your steps are shown (Home, in every layout).
  function stepsPlace() {
    return 'on Home';
  }

  // "Started a project" goes into Your steps only once the project exists:
  // the form announces project-created (its id and name) after the insert
  // succeeds, and project-form-closed when it closes, created or not.
  let pendingProject = null;
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('project-created', (event) => {
      const pending = pendingProject;
      pendingProject = null;
      const id = event.detail?.id;
      if (!pending || !id) return;
      recordStep({ aspiration: pending.text, kind: 'project', id: `project:${id}`, entityId: id,
        title: String(event.detail?.name || pending.title), action: 'Started a project' }, pending.memberId);
    });
    document.addEventListener('project-form-closed', () => { pendingProject = null; });
  }

  // Opens the app's own project form with the member's words; nothing is
  // created until they press Create Project. Other members are never named.
  async function startProject({ text, u, team, steps, chosen }) {
    const skills = [...new Set([...team.members.map(m => m.role.key), ...chosen.filter(item => item.skill).map(item => item.key.slice(5))]
      .map(key => (CI().ROLES.find(r => r.key === key)?.skills || [])[0]).filter(Boolean))];
    const title = projectTitle(text);
    const description = [
      text,
      u?.beneficiaries?.length ? `Who it would help: ${u.beneficiaries.map(b => b.label).join(', ')}` : '',
      `First steps:\n${steps.map((step, index) => `${index + 1}. ${step}`).join('\n')}`,
      chosen.length ? `Still needed: ${chosen.map(item => item.label).join('; ')}` : '',
    ].filter(Boolean).join('\n\n');
    close();
    try {
      await window.openProjectsModal?.();
      await window.showCreateProjectForm?.();
    } catch (_) { /* the form may not be available */ }
    // After the form is shown (showing it may close an earlier one, which
    // clears any pending start).
    pendingProject = { text, title, memberId: profile()?.id };
    // Always this idea's words, even over text left in the form earlier.
    const fill = (id, value) => { const el = document.getElementById(id); if (el) { el.value = value; el.dispatchEvent(new Event('input', { bubbles: true })); } };
    fill('project-name', title);
    fill('project-description', description);
    fill('project-skills', skills.join(', '));
    document.getElementById('project-name')?.focus?.();
  }

  const shortDate = (value) => {
    const date = new Date(value);
    return Number.isFinite(date.getTime()) ? date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '';
  };

  function sourceLine(item) {
    if (item.kind === 'pathway') return `${item.org} · Official page checked ${shortDate(item.reviewed)} · Adults; they confirm openings`;
    if (item.kind === 'project') return 'Project on Innovation Engine · The project lead approves requests';
    if (item.kind === 'opportunity') return `Posted on Innovation Engine${item.until ? ` · Closes ${shortDate(item.until)}` : ''}`;
    if (item.kind === 'person') return item.connected ? 'Member · Connected' : 'Member · Skills they list, not verified';
    return '';
  }

  function actionFor(item) {
    if (item.kind === 'pathway') return `<a class="dsc-primary dsc-a" href="${esc(item.url)}" target="_blank" rel="noopener noreferrer" data-dsc-act>Sign up on their site (new tab)</a>`;
    if (item.kind === 'project') {
      if (item.role === 'pending') return '<p class="dsc-state">You’ve asked to join · waiting for the project lead</p><button type="button" class="dsc-secondary" data-dsc-view>See the project</button>';
      if (item.role) return '<p class="dsc-state">You’re on this project</p><button type="button" class="dsc-secondary" data-dsc-view>Open the project</button>';
      return '<button type="button" class="dsc-primary" data-dsc-act>Ask to join</button><button type="button" class="dsc-secondary" data-dsc-view>See the project first</button>';
    }
    if (item.kind === 'opportunity') {
      if (item.interested) return '<p class="dsc-state">You’ve shared your interest</p><button type="button" class="dsc-secondary" data-dsc-view>See details</button>';
      return '<button type="button" class="dsc-primary" data-dsc-act>I’m interested</button><p class="dsc-fine">Shares your profile privately with whoever posted it.</p><button type="button" class="dsc-secondary" data-dsc-view>See details first</button>';
    }
    if (item.kind === 'person') return '<button type="button" class="dsc-primary" data-dsc-act>View profile</button><p class="dsc-fine">From their profile you can connect or send a message.</p>';
    if (item.kind === 'start') return '<button type="button" class="dsc-primary" data-dsc-act>Start the first move</button>';
    return '';
  }

  // While Gemini is still answering, the member can carry on; its ideas join
  // this list when they arrive. If it was busy, say so plainly.
  function aiNote() {
    const ai = session?.ai;
    if (!aiEnabled() || aiChoice() !== 'yes' || !ai || ai.text !== session.reflection?.text || ai.dismissed) return '';
    if (ai.status === 'loading') return '<p class="dsc-note dsc-ai-wait" role="status" data-dsc-ai-note>Gemini is still thinking about other ways in. You can add them here when they’re ready.</p>';
    // Ready, but these results were found before it arrived (for example
    // while they were still loading): offer it rather than lose it.
    if (ai.status === 'ready' && session.found && !session.found.aiIncluded) return `<p class="dsc-note dsc-ai-ready" role="status" data-dsc-ai-note>${AI_OFFER}</p>`;
    if (ai.status === 'failed') return `<p class="dsc-fine" role="status">${ai.failure === 'busy' ? 'Gemini was busy, so these come from Innovation Engine alone.' : 'Gemini ideas aren’t available right now, so these come from Innovation Engine alone.'}</p>`;
    return '';
  }

  const AI_OFFER = 'Gemini has more ideas for this. <button type="button" class="dsc-link" data-dsc-ai-show>Add them</button>';
  const bindAIOffer = (scope) => scope?.querySelector('[data-dsc-ai-show]')?.addEventListener('click', () => renderReframe());
  // A Gemini answer that arrives on the results screen only changes its note.
  // If the results are still loading there is no note yet: they offer it
  // themselves when they render (see aiNote).
  function paintLateAI(panel) {
    const note = panel?.querySelector('[data-dsc-ai-note]');
    const ai = session?.ai;
    if (!note || !ai) return;
    if (ai.status === 'ready') {
      note.className = 'dsc-note dsc-ai-ready';
      note.innerHTML = AI_OFFER;
      bindAIOffer(note);
    } else {
      note.className = 'dsc-fine';
      note.textContent = ai.failure === 'busy' ? 'Gemini was busy, so these come from Innovation Engine alone.' : 'Gemini ideas aren’t available right now, so these come from Innovation Engine alone.';
    }
  }

  const realCount = (approach) => approach.items.filter(item => item.kind !== 'start').length;

  const KIND_LABEL = { pathway: 'Charleston opportunity', project: 'Project', opportunity: 'Opportunity', person: 'Person', start: 'First move' };
  function cardsHTML(items) {
    return `<ul class="dsc-cards">${items.map((item, index) => `<li class="dsc-card" data-dsc-card="${index}">
        <span class="dsc-kind">${esc(KIND_LABEL[item.kind])}</span>
        <strong class="dsc-card-title">${esc(item.title)}</strong>
        ${item.why?.length ? `<ul class="dsc-why" aria-label="Why this fits">${item.why.map(line => `<li>${esc(line)}</li>`).join('')}</ul>` : ''}
        <p class="dsc-source">${esc(sourceLine(item))}</p>
        <div class="dsc-actions">${actionFor(item)}${item.reconnectId ? '<button type="button" class="dsc-secondary" data-dsc-reconnect>Reconnect about this</button>' : ''}</div>
        <p class="dsc-result" role="status"></p>
      </li>`).join('')}</ul>`;
  }
  function bindCards(container, items) {
    container.querySelectorAll('[data-dsc-card]').forEach(card => {
      const item = items[Number(card.dataset.dscCard)];
      card.querySelector('[data-dsc-act]')?.addEventListener('click', event => act(item, card, event));
      card.querySelector('[data-dsc-view]')?.addEventListener('click', () => view(item));
      card.querySelector('[data-dsc-reconnect]')?.addEventListener('click', () => {
        if (!item.reconnectId || reconnectTarget(session.data, item.reconnectId) !== item.reconnectId) return;
        close();
        window.AppNav?.go?.('inbox');
        const title = String(item.title || '').replace(/\s+/g, ' ').trim().slice(0, 180);
        const invitation = title ? `Hi! I came across “${title}” and would like to learn more. Would you be open to discussing ways we could collaborate?` : '';
        setTimeout(() => window.MessagingModule?.startConversationWith?.(item.reconnectId, invitation), 300);
      });
    });
  }

  function renderDiscover(approach) {
    session.view = 'discover';
    session.back = renderReframe;
    session.approach = approach;
    const items = approach.ai ? approach.items : approach.items.slice(0, approach.key === 'people' ? 5 : 4);
    const panel = frame(3, approach.title, `
      <p class="dsc-lead">${esc(approach.body)}</p>
      ${approach.ai ? `<p class="dsc-note dsc-ai-note"><span class="dsc-ai-tag">Idea from Gemini</span> A good first step: ${esc(approach.firstStep)}</p>
        <p class="dsc-fine">${realCount(approach) ? 'Each listing below is real, and says why it fits.' : 'We didn’t find a listing that clearly fits this idea yet, so we’re not showing any. You can still start with a plan.'}</p>` : ''}
      ${cardsHTML(items)}
      ${approach.items.length > items.length ? `<p class="dsc-note">${approach.items.length - items.length} more in Explore.</p>` : ''}
      <div class="dsc-row"><button type="button" class="dsc-link" data-dsc-other>Try a different way in</button></div>`);
    panel.querySelector('[data-dsc-other]').addEventListener('click', renderReframe);
    bindCards(panel.querySelector('.dsc-cards'), items);
  }

  function view(item) {
    const type = item.kind === 'person' ? 'person' : item.kind;
    close();
    window.openNodePanel?.({ id: item.entityId, type, name: item.title });
  }

  async function act(item, card, event) {
    // Everything an in-flight action needs is captured now: the session it
    // started in and the member it acts for. A later close or reopen never
    // loses a successful write, and never lets this action touch a newer
    // session's screen.
    const origin = session;
    const memberId = profile()?.id;
    if (!origin || !memberId) return;
    const active = () => session === origin && !!root && document.contains(card);
    const result = card.querySelector('.dsc-result');
    const base = { aspiration: origin.text, kind: item.kind, title: item.title, org: item.org || null, url: item.url || null, entityId: item.entityId || null };
    if (item.kind === 'pathway') {
      // Freshness is checked again at the moment of the click.
      if (!stillCurrent(item)) {
        event?.preventDefault?.();
        inventoryCache = null;
        result.textContent = 'This opportunity’s review has lapsed, so it’s no longer shown as current. Showing what’s current now…';
        const fresh = await loadPathways();
        if (!active()) return;
        origin.pathways = fresh;
        renderReframe();
        return;
      }
      recordStep({ ...base, id: item.id, action: 'Opened their sign-up page' }, memberId);
      renderAct(item, 'You opened their sign-up page in a new tab. Finish signing up there; they’ll confirm a shift or next step with you.', `Saved to Your steps ${stepsPlace()}, so you can say how it went.`);
      return;
    }
    if (item.kind === 'person') {
      recordStep({ ...base, id: item.id, action: 'Looked at their profile' }, memberId);
      view(item);
      return;
    }
    if (item.kind === 'start') {
      // The first move stays in Discover, built from the people it just
      // found (or Gemini's plan, labelled), rather than a separate worksheet.
      renderFirstMove(item, origin, memberId);
      return;
    }
    const button = event?.currentTarget;
    if (button) button.disabled = true;
    result.textContent = 'Sending…';
    let done = null;
    try {
      if (item.kind === 'project') {
        await askToJoin(item.entityId, memberId);
        done = { action: 'Asked to join', what: 'Your request to join was sent. The project lead will see it and can accept you.', next: `It’s in Your steps ${stepsPlace()}. Once you’re accepted, the project appears under your projects.` };
      } else if (item.kind === 'opportunity') {
        await expressInterest(item.entityId, memberId);
        done = { action: 'Shared interest', what: 'Your interest was shared privately with whoever posted it. They can reach out to you.', next: `It’s in Your steps ${stepsPlace()}, so you can follow up.` };
      }
    } catch (error) {
      console.warn('[Discover] action failed:', error?.message || error);
      if (!active()) return;
      if (button) button.disabled = false;
      result.textContent = 'That didn’t go through. Check your connection and try again.';
      return;
    }
    if (!done) return;
    // The write succeeded: record it for the member it was made for, and
    // update the session it came from, whether or not it is still open.
    if (item.kind === 'project') { item.role = 'pending'; origin.data?.membership?.set(String(item.entityId), 'pending'); }
    else { item.interested = true; origin.data?.interested?.add(String(item.entityId)); }
    recordStep({ ...base, id: item.id, action: done.action }, memberId);
    if (active()) renderAct(item, done.what, done.next);
  }

  // A first move: what done looks like, a few steps naming the real people
  // found, and the open question. Saved to Your steps only when the member
  // chooses to; nothing is sent to anyone.
  function renderFirstMove(item, origin, memberId) {
    const objective = String(item.objective || origin.text || '').trim();
    const team = origin.team || { members: [], gaps: [], organizations: [] };
    const plan = item.plan || CI().teamPlan(objective, team);
    const fromGemini = !!item.plan;
    const from = session.view;
    session.view = 'first-move';
    session.back = from === 'reframe' || !session.approach ? renderReframe : () => renderDiscover(session.approach);
    const panel = frame(3, 'Your first move', `
      <p class="dsc-lead">For “${esc(origin.text || objective)}”</p>
      ${objective && objective !== origin.text ? `<p class="dsc-note">Start with: ${esc(objective)}</p>` : ''}
      ${fromGemini ? '<p class="dsc-fine"><span class="dsc-ai-tag">Idea from Gemini</span> A suggestion to adjust, not a fact about anyone.</p>' : ''}
      <h2 class="dsc-h2">Steps you could finish this week</h2>
      <ol class="dsc-start-steps">${plan.steps.map(step => `<li>${esc(step)}</li>`).join('')}</ol>
      <h2 class="dsc-h2">You’ll know it worked when</h2>
      <p class="dsc-note">${esc(plan.success)}</p>
      <h2 class="dsc-h2">Still to find out</h2>
      <p class="dsc-note">${esc(plan.question)}</p>
      <button type="button" class="dsc-primary" data-dsc-save-move>Save it to Your steps</button>
      <p class="dsc-fine">Nothing is sent to anyone. You can say how it went later.</p>
      <div class="dsc-row"><button type="button" class="dsc-link" data-dsc-more>Look at another way in</button></div>`, { back: true });
    panel.querySelector('[data-dsc-more]').addEventListener('click', renderReframe);
    panel.querySelector('[data-dsc-save-move]').addEventListener('click', () => {
      // The plan itself is kept with the step (on this device, like every
      // step), so Your steps can show it again; Gemini's stays labelled.
      const kept = { steps: plan.steps.map(step => String(step).slice(0, 200)).slice(0, 6), success: String(plan.success || '').slice(0, 240), question: String(plan.question || '').slice(0, 240), gemini: fromGemini };
      recordStep({ aspiration: origin.text, kind: 'start', id: `start:${Date.now()}`, title: objective, entityId: null, org: null, url: null, action: 'Planned a first move', plan: kept }, memberId);
      if (session !== origin) return;
      renderAct({ kind: 'start', title: objective }, 'Your first move is saved.', `It’s in Your steps ${stepsPlace()}, so you can say how it went.`);
    });
  }

  function renderAct(item, what, next) {
    const from = session.view;
    session.view = 'act';
    session.back = from === 'reframe' || !session.approach ? renderReframe : () => renderDiscover(session.approach);
    const panel = frame(4, 'Done: you took a real step', `
      <div class="dsc-done-card"><span class="dsc-kind">${esc(item.kind === 'pathway' ? 'Charleston opportunity' : item.kind === 'project' ? 'Project' : item.kind === 'start' ? 'First move' : 'Opportunity')}</span><strong>${esc(item.title)}</strong>${item.org ? `<span>${esc(item.org)}</span>` : ''}</div>
      <p class="dsc-lead">${esc(what)}</p>
      <p class="dsc-note">${esc(next)}</p>
      <button type="button" class="dsc-primary" data-dsc-home>Back to Home</button>
      <div class="dsc-row"><button type="button" class="dsc-link" data-dsc-more>Look at another way in</button></div>`, { back: true });
    panel.querySelector('[data-dsc-home]').addEventListener('click', () => { close(); window.AppNav?.go?.('home'); });
    panel.querySelector('[data-dsc-more]').addEventListener('click', renderReframe);
  }

  const lighterPath = () => !!document.documentElement?.classList?.contains?.('xp-v033');

  async function open(text = '') {
    if (!profile()?.id) { window.openLoginModal?.(); return; }
    mount();
    session = { text: String(text || '').trim(), pathways: [], data: undefined };
    const current = session;
    root.querySelector('.dsc-panel').innerHTML = '<p class="dsc-note" role="status">Loading…</p>';
    current.pathways = await loadPathways();
    if (session !== current) return;
    if (current.text) {
      current.reflection = reflect(current.text, profile()?.skills);
      // Lighter path (hybrid decision, pilot): an idea typed on Home goes
      // straight to what could happen. "Here's what I heard" stays one tap
      // away (Back, or "Change what I heard"), never a step in the way.
      // Gemini starts here as it would on Reflect: only with the member's yes.
      if (lighterPath()) { startAI(); renderReframe(); } else renderReflect();
    } else renderListen();
  }

  // Discover belongs to the page it was opened from: leaving it (any
  // navigation) or signing out closes it, as task assistance does.
  window.addEventListener('app-destination-changed', () => close());
  window.addEventListener('user-logged-out', () => close());

  window.Discover = { open, close, readSteps, updateStep, removeStep };
  window.DiscoverTesting = { stillCurrent, reflect, keyTerms, currentPathways, pathwayMatches, projectMatches, opportunityMatches, peopleMatches, approaches, THEMES };
})();
