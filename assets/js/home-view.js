// Home is about you: the question (what would you like to make possible?),
// then one line on what’s waiting, Your steps, Your projects and Your activity. Each shows only when it has something, so a
// new member sees the question alone.
//
// Two parts live elsewhere, still painted from here (same data, same
// permissions, same handlers):
//   - Waiting on you itself (invitations, outcomes to confirm, requests): at
//     the top of Inbox, counted in the Inbox badge; Home only counts them.
//   - Participation and collaboration settings: in You.
// Both are built with Home and kept connected (off-stage until shown), so
// the collaboration lookup the box uses keeps working.
(function () {
  'use strict';
  if (window.HomeView) return;

  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[ch]));
  const isDesktop = () => window.innerWidth >= 1024;
  const digest = () => window.StartDailyDigest || {};

  let host = null;
  // Built with Home, then moved into Inbox and You when those open.
  let workEl = null;
  // Participation and collaboration settings start in Your work; You may
  // move them to its Account section, so keep the element, not its place.
  let entrySettings = null;
  // The participation pilot's own element: Settings (settings-modal.js) shows
  // it while open, so it is found through this reference, not its place.
  let pilotEl = null;
  const settingsEl = () => entrySettings || workEl?.querySelector('.home-entry-settings') || null;
  // A project's avatar letter: the first word that names something, so a
  // title typed as a sentence ("I want to design…") doesn't show "I".
  const FILLER = new Set(['i', 'im', "i'm", 'i’m', 'we', 'were', "we're", 'we’re', 'my', 'our', 'a', 'an', 'the', 'to', 'want', 'wants', 'would', 'like', 'need', 'needs', 'lets', "let's", 'let’s', 'please', 'help', 'me', 'us', 'trying', 'try', 'going', 'gonna', 'hope', 'hoping', 'plan', 'planning']);
  function projectInitial(title) {
    const words = String(title || '').trim().split(/\s+/).map(w => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}’']+$/gu, '')).filter(Boolean);
    const word = words.find(w => !FILLER.has(w.toLowerCase())) || words[0] || '?';
    return (word.match(/[\p{L}\p{N}]/u) || ['?'])[0].toUpperCase();
  }
  let waitingEl = null;
  let request = 0;
  // unread: the live count (as the Inbox badge shows it); the report's own
  // count can be minutes old, so it is only used until the first update.
  const state = { memberId: null, accountId: null, mine: null, attention: null, personId: null, unread: null,
    // Brief items shown under Waiting on you (not repeated in Your work), and
    // how many attention rows are inbound requests rather than collaboration
    // steps (only those keep their existing effect on the next step).
    attentionItemIds: new Set(), inboundAttention: 0 };

  const profile = () => window.currentUserProfile || window.CHProfile?.state?.profile || null;
  // Session-only explicit enrollment; no inferred age or location.
  let pilotEnrollment = null;
  function pilotEligible(enabled, enrollment, memberId) {
    return enabled === true && !!memberId && enrollment?.memberId === memberId &&
      enrollment.adultConfirmed === true && enrollment.scope === 'charleston-sc' &&
      enrollment.consentVersion === 1;
  }
  const pilotActive = () => pilotEligible(window.HPEParticipationPilot, pilotEnrollment, profile()?.id) &&
    pilotEnrollment.accountId === profile()?.user_id;
  function enrollPilot(consent) {
    const memberId = profile()?.id;
    const candidate = {memberId, accountId:profile()?.user_id, adultConfirmed:consent?.adultConfirmed, scope:consent?.scope, consentVersion:consent?.consentVersion};
    if (!pilotEligible(window.HPEParticipationPilot,candidate,memberId)) return false;
    pilotEnrollment = candidate;
    if (host) calmly(paintSuggestions);
    return true;
  }
  function withdrawPilot() {
    pilotEnrollment = null;
    externalGeneration += 1;
    externalInventory = [];
    externalLoadedAt = 0;
    externalLoading = false;
    externalDismissed.clear();
    if (host) calmly(paintSuggestions);
  }
  const displayName = (p) => String(p?.name || p?.full_name || p?.username || '').trim();
  const part = (name) => host?.querySelector(`[data-home="${name}"]`) ||
    workEl?.querySelector(`[data-home="${name}"]`) || waitingEl?.querySelector(`[data-home="${name}"]`) || null;
  const showing = () => ['home', 'you', 'inbox'].includes(document.body.dataset.destination) && !!host && document.contains(host);

  // ---------------------------------------------------------------- tasks

  function taskScore(task, now = Date.now()) {
    let score = task.status === 'in_progress' ? 40 : 0;
    const priority = String(task.priority || '').toLowerCase();
    score += priority === 'high' || priority === 'urgent' ? 24 : priority === 'medium' ? 12 : 0;
    if (task.due_date) {
      const due = new Date(task.due_date).getTime();
      if (Number.isFinite(due)) {
        if (due < now) score += 35;
        else if (due - now <= 48 * 60 * 60 * 1000) score += 18;
      }
    }
    // When equally urgent, resume the task that has been waiting longest.
    const created = new Date(task.created_at || 0).getTime();
    return { score, created: Number.isFinite(created) ? created : 0 };
  }

  function chooseNextTask(tasks, now = Date.now()) {
    return (tasks || []).slice().sort((a, b) => {
      const as = taskScore(a, now);
      const bs = taskScore(b, now);
      return bs.score - as.score || as.created - bs.created || String(a.id).localeCompare(String(b.id));
    })[0] || null;
  }

  // The member's own projects (created, or joined and accepted), however
  // old, and the people they are connected to (accepted connections, as
  // Network lists them).
  async function loadMine(memberId) {
    const client = window.supabase;
    if (!client || !memberId) return { projects: [], connections: [] };
    const columns = 'id, title, status, creator_id, description, created_at';
    const [createdResult, membershipsResult, linksResult] = await Promise.all([
      client.from('projects').select(columns).eq('creator_id', memberId),
      client.from('project_members').select('project_id, role').eq('user_id', memberId),
      client.from('connections').select('from_user_id, to_user_id').or(`from_user_id.eq.${memberId},to_user_id.eq.${memberId}`).eq('status', 'accepted'),
    ]);
    if (createdResult.error || membershipsResult.error) throw (createdResult.error || membershipsResult.error);
    const created = createdResult.data || [];
    const createdIds = new Set(created.map(project => String(project.id)));
    const joinedIds = [...new Set((membershipsResult.data || [])
      .filter(row => row.role !== 'pending' && !createdIds.has(String(row.project_id)))
      .map(row => row.project_id))];
    let joined = [];
    if (joinedIds.length) {
      const joinedResult = await client.from('projects').select(columns).in('id', joinedIds);
      if (joinedResult.error) throw joinedResult.error;
      joined = joinedResult.data || [];
    }
    // Archived projects are not ones to continue; Explore leaves them out too.
    const projects = [...created.map(project => ({ ...project, started: true })), ...joined]
      .filter(project => project.status !== 'archived')
      .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
    // Connections are a convenience here; if they can't be read, Home still
    // shows the projects and Network still has them.
    let connections = [];
    const peerIds = linksResult.error ? [] : [...new Set((linksResult.data || [])
      .map(row => (String(row.from_user_id) === String(memberId) ? row.to_user_id : row.from_user_id))
      .filter(id => id && String(id) !== String(memberId)))];
    if (peerIds.length) {
      const people = await client.from('community').select('id, name').in('id', peerIds);
      connections = people.error ? [] : (people.data || []).map(person => ({ id: person.id, name: person.name || 'Member' }))
        .sort((a, b) => a.name.localeCompare(b.name));
    }
    return { projects, connections };
  }

  // ---------------------------------------------------------------- sections

  function setSection(name, html) {
    const el = part(name);
    if (!el) return;
    el.hidden = !html;
    el.innerHTML = html || '';
    if (MORE_PARTS.includes(name)) syncMore();
  }
  const MORE_PARTS = ['mine', 'happening'];
  function syncMore() {
    const more = part('more');
    if (more) more.hidden = MORE_PARTS.every(name => part(name)?.hidden !== false);
  }

  // Adapt to actual participation, not a guessed first-visit timestamp.
  // Move existing nodes so draft text, results and handlers survive the change.
  function arrangeHome() {
    if (!host) return;
    const participating = state.mine && state.mine !== 'error' &&
      (state.mine.projects.length > 0 || state.mine.connections.length > 0);
    const view = host.querySelector('.home-view');
    if (view) view.dataset.homeMode = participating ? 'participating' : 'discover';
  }


  // The collaboration steps another member is waiting on (an invitation
  // received, an outcome proposed for you to confirm), from the brief. They
  // open that collaboration with the existing controls (#443); nothing is
  // decided here, and the server still checks every action.
  function collaborationRows() {
    if (typeof window.HPOECollaboration?.openCollaboration !== 'function') return [];
    return (digest().collaborationAttention?.() || []).map(item => ({
      key: item.key, count: 1, message: () => item.text, action: item.action, collaboration: item,
    }));
  }

  function paintAttention() {
    const inbound = (digest().inboundAttention?.(state.attention || {}) || []).filter(row => row.key !== 'unread_messages');
    const collaboration = collaborationRows();
    // Waiting on you sits at the top of Inbox, above the messages, so unread
    // messages are not repeated here. What a collaborator is waiting on
    // first, then requests and offers.
    // Someone met at an event last: nobody is waiting on these, so they come
    // after what others are waiting on.
    const met = (digest().metFollowUps?.() || []).map(row => ({ met: row }));
    const rows = [...collaboration, ...inbound, ...met];
    state.inboundAttention = rows.length - collaboration.length;
    state.attentionItemIds = new Set(collaboration.map(row => row.collaboration.itemId));
    const attentionRow = row => row.met
      ? `<li class="home-row"><span>${esc(row.met.text)}</span><div class="home-pick-actions"><button type="button" class="home-action" data-met-connect="${esc(row.met.id)}">Connect</button><button type="button" class="home-dismiss" data-met-skip="${esc(row.met.id)}" aria-label="Not now: ${esc(row.met.name)}">Not now</button></div></li>`
      : row.collaboration
      ? `<li class="home-row"><span>${esc(row.message(row.count))}</span><button type="button" class="home-action" data-attention-collaboration="${esc(row.key)}">${esc(row.action)}</button></li>`
      : `<li class="home-row"><span>${esc(row.message(row.count))}</span><button type="button" class="home-action" data-attention="${esc(row.handler)}">${esc(row.action)}</button></li>`;
    setSection('attention', rows.length ? `<h2 class="home-heading" id="home-attention-title">Waiting on you</h2>
      <ul class="home-rows">${rows.slice(0, 3).map(attentionRow).join('')}</ul>${rows.length > 3 ? `<details class="home-more-list"><summary>${rows.length - 3} more</summary><ul class="home-rows">${rows.slice(3).map(attentionRow).join('')}</ul></details>` : ''}` : '');
    // Home says how many, in one line; they are answered in Inbox.
    setSection('waitline', rows.length ? `<p class="home-waitline-text">${rows.length === 1 ? '1 thing is' : `${rows.length} things are`} waiting on you</p>
      <button type="button" class="home-action" data-open-inbox>Open Inbox</button>` : '');
    part('waitline')?.querySelector('[data-open-inbox]')?.addEventListener('click', () => window.AppNav?.go?.('inbox'));
    // The Inbox badge counts these with unread messages.
    window.AppNav?.setWaiting?.(rows.length);
    part('attention')?.querySelectorAll('[data-attention]').forEach(button => button.addEventListener('click', (event) => {
      const handler = event.currentTarget.dataset.attention;
      if (handler === 'openMessaging') window.AppNav?.go?.('inbox');
      else window.EnhancedStartUI?.handleAction?.(handler, event);
    }));
    part('attention')?.querySelectorAll('[data-met-connect]').forEach(button => button.addEventListener('click', async (event) => {
      const target = event.currentTarget;
      target.disabled = true;
      const result = await digest().connectMet?.(target.dataset.metConnect);
      if (result?.success) {
        window.showToast?.('Request sent. You’ll see their reply in Inbox.', 'success');
        paintAttention();
      } else {
        target.disabled = false;
      }
    }));
    part('attention')?.querySelectorAll('[data-met-skip]').forEach(button => button.addEventListener('click', (event) => {
      digest().setAsideSuggestion?.(event.currentTarget.dataset.metSkip);
      paintAttention();
    }));
    part('attention')?.querySelectorAll('[data-attention-collaboration]').forEach(button => button.addEventListener('click', (event) => {
      const row = collaboration.find(item => item.key === event.currentTarget.dataset.attentionCollaboration);
      if (row) window.HPOECollaboration?.openCollaboration?.(row.collaboration.collaborationId, { focus: row.collaboration.focus });
    }));
    paintPicked();
    paintHappening();
    paintSignals();
    arrangeHome();
  }

  // The terms themselves, from the same shapes.
  function listedTerms(value) {
    if (Array.isArray(value)) return value.flatMap(listedTerms);
    const text = String(value ?? '').trim();
    if (!text) return [];
    try {
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed)) return parsed.flatMap(listedTerms);
    } catch (_) { /* a plain or comma-separated string */ }
    return text.split(',').map(term => term.trim()).filter(Boolean);
  }

  // Skills and interests arrive as an array, a JSON array string or a
  // comma-separated string; blank entries are not listed terms.
  function listed(value) {
    if (Array.isArray(value)) return value.some(listed);
    const text = String(value ?? '').trim();
    if (!text) return false;
    try {
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed)) return parsed.some(listed);
    } catch (_) { /* comma-separated */ }
    return text.split(',').some(term => term.trim());
  }

  // An invitation, not a setup step: shown only to members who have listed
  // no interests and no skills (what it asks for, and what people and
  // projects are matched on). A bio or photo is never required, and it sits
  // below what there is to discover, so it never stands in the way.
  const wantsCuriosityPrompt = (p) => !!p && !listed(p.interests) && !listed(p.skills);

  // "Not now" on the invitation lasts for the day, on this device.
  const promptKey = (p) => `ie:home-curious-later:${p?.id}:${new Date().toISOString().slice(0, 10)}`;
  function promptSetAside(p) {
    try { return localStorage.getItem(promptKey(p)) === '1'; } catch (_) { return false; }
  }

  function paintProfilePrompt() {
    const p = profile();
    setSection('profile', wantsCuriosityPrompt(p) && !promptSetAside(p) ? `<div><h2 class="home-heading" id="home-curious-title">What are you curious about?</h2>
      <p>Add a few interests and Home will suggest people and projects for you. It’s optional, and you can skip it.</p></div>
      <div class="home-pick-actions"><button type="button" class="home-action" data-home-action="edit-profile">Share your interests</button><button type="button" class="home-dismiss" data-home-action="later">Not now</button></div>` : '');
    const el = part('profile');
    el?.querySelector('[data-home-action="edit-profile"]')?.addEventListener('click', () => window.openProfileEditor?.());
    el?.querySelector('[data-home-action="later"]')?.addEventListener('click', () => {
      try { localStorage.setItem(promptKey(p), '1'); } catch (_) { /* optional */ }
      setSection('profile', '');
    });
  }

  // ------------------------------------------------- discovery and Explore

  // Explore's own tabs and search, so Home never becomes a second Explore.
  function exploreTab(resource) {
    window.AppNav?.go?.('explore');
    document.querySelector(`#udc-resource-tabs .udc-resource-tab[data-resource="${resource}"]`)?.click();
  }


  function openSkill(label) {
    exploreTab('themes');
    window.openNodePanel?.({ id: `skill:${label}`, type: 'skill', name: label, skillName: label, isSkillLens: true });
  }

  function open(item) {
    const opened = digest().selectReflectionEntity?.(item.type, item.entityId, item.name);
    if (!opened) window.openNodePanel?.({ id: item.entityId, type: item.type, name: item.name });
  }

  const shortDate = (value) => {
    const date = new Date(value);
    return Number.isFinite(date.getTime()) ? date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '';
  };

  // Pilot: reuse the existing next-step slot, never add a second card.
  // Explicit opt-in is session-local; no new tracking or persistence.
  function preferParticipation(enabled, hasInvitation, hasPerson) {
    return enabled === true && hasInvitation ? 'join' : hasPerson ? 'meet' : hasInvitation ? 'join' : null;
  }

  // One next step: inbound attention, otherwise one person or reasoned invitation.
  function paintPicked() {
    const meet = part('meet'), join = part('join'), picked = part('picked');
    if (!picked) return;
    const hasMeet = !!meet?.innerHTML;
    const hasInvitation = !!join?.innerHTML;
    const selected = preferParticipation(pilotActive(), hasInvitation, hasMeet);
    if (meet) meet.hidden = selected !== 'meet';
    if (join) join.hidden = selected !== 'join';
    // Inbound requests keep their existing priority over a recommendation;
    // a collaboration step in attention does not hide it.
    picked.hidden = (part('attention')?.hidden === false && state.inboundAttention > 0) || !selected;
  }

  function paintMeet() {
    const suggestions = digest().homeSuggestions?.() || { status: 'unavailable', person: null };
    const el = part('meet');
    if (!el) return;
    if (suggestions.status === 'loading') {
      state.personId = null;
      setSection('meet', '<p class="home-muted" role="status">Looking for people who share your interests…</p>');
      paintPicked();
      return;
    }
    const person = suggestions.person;
    if (!person) { state.personId = null; setSection('meet', ''); paintPicked(); return; }
    // The card keeps its own state (a request sent); redraw it only for
    // someone new.
    if (state.personId === person.id && el.querySelector('.network-reflection-concierge')) { paintPicked(); return; }
    state.personId = person.id;
    setSection('meet', '<div class="home-meet-card"></div>');
    digest().renderIntroduction?.(el.querySelector('.home-meet-card'), person, () => {
      state.personId = null;
      setSection('meet', '');
      paintPicked();
      paintHappening();
    });
    paintPicked();
  }

  // Invitations only: never a project the member already created or joined.
  // External inventory is supplied by a reviewed publisher, never by inferred matches.
  function externalPick(rows, dismissed, now = Date.now(), topics = [], scope = null) {
    if (!Array.isArray(rows)) return null;
    const wanted = new Set((Array.isArray(topics) ? topics : []).filter(t => typeof t === 'string').map(t => t.trim().toLowerCase()).filter(Boolean));
    let best = null, bestScore = -1;
    for (const row of rows) {
      if (!row || row.status !== 'published' || typeof row.title !== 'string' || !row.title.trim() ||
          typeof row.organization !== 'string' || !row.organization.trim() || typeof row.sourceUrl !== 'string') continue;
      if (scope && (row.geographicRelevance !== scope || row.eligibility !== 'adult_public' || !['contribution','learning','social'].includes(row.participationType))) continue;
      const reviewed = Date.parse(row.reviewedAt), expires = Date.parse(row.deadline);
      if (!Number.isFinite(reviewed) || reviewed > now || now - reviewed >= 7 * 86400000 ||
          !Number.isFinite(expires) || expires <= now) continue;
      let url;
      try { url = new URL(row.sourceUrl); } catch (_) { continue; }
      if (url.protocol !== 'https:' || url.username || url.password) continue;
      if (row.pathwayId != null && (typeof row.pathwayId !== 'string' || !/^[a-z0-9][a-z0-9-]{0,79}$/.test(row.pathwayId))) continue;
      const dismissalKey = row.pathwayId ? JSON.stringify([url.href, row.pathwayId]) : url.href;
      if (dismissed.has(dismissalKey)) continue;
      const matched = [...new Set((Array.isArray(row.topics) ? row.topics : []).filter(t => typeof t === 'string').map(t => t.trim().toLowerCase()).filter(t => wanted.has(t)))];
      if (matched.length > bestScore) { bestScore = matched.length; best = { title: row.title, organization: row.organization, url: url.href, ...(row.pathwayId ? { dismissalKey } : {}) }; }
    }
    return best;
  }

  const externalDismissed = new Set();
  let externalMember = null;
  let externalInventory = [];
  let externalLoadedAt = 0;
  let externalLoading = false;
  let externalGeneration = 0;

  // Reviewed Charleston pathways were shown to every signed-in member (owner
  // decision, 2026-11-30); retired 2026-12-07 unless HPEExternalPathways is
  // switched back on. Expiry and review rules are unchanged.
  const pathwaysOn = () => window.HPEExternalPathways === true && !!profile()?.id;

  async function refreshExternalInventory() {
    if (!pathwaysOn() || !state.memberId || externalLoading ||
        Date.now() - externalLoadedAt < 300000) return;
    externalLoading = true;
    const generation = externalGeneration;
    try {
      const response = await fetch('./data/hpe-published-opportunities.json', { credentials: 'omit', cache: 'no-store' });
      if (!response.ok) throw new Error('Inventory unavailable');
      const data = await response.json();
      if (generation !== externalGeneration) return;
      externalInventory = data?.schemaVersion === 1 && Array.isArray(data.opportunities) ? data.opportunities : [];
    } catch (_) {
      if (generation !== externalGeneration) return;
      externalInventory = [];
    } finally {
      if (generation === externalGeneration) {
        externalLoading = false;
        externalLoadedAt = Date.now();
        if (host) calmly(paintSuggestions);
      }
    }
  }


  function paintJoin() {
    const ownProjectIds = state.mine && state.mine !== 'error' ? state.mine.projects.map(project => project.id) : [];
    const suggestions = digest().homeSuggestions?.({ ownProjectIds }) || { joinIn: [] };
    const items = (suggestions.joinIn || []).slice(0, 1);
    const member = profile()?.id;
    if (externalMember !== member) { externalDismissed.clear(); externalMember = member; }
    const external = member && pathwaysOn() && suggestions.status !== 'loading' && !items.length
      ? externalPick(externalInventory, externalDismissed, Date.now(), listedTerms(profile()?.interests), 'charleston-sc') : null;
    if (external) {
      setSection('join', `<ul class="home-picks"><li class="home-pick"><span class="home-kind">Charleston opportunity</span><strong>${esc(external.title)}</strong><p class="home-muted">${esc(external.organization)} · They confirm openings and eligibility</p><div class="home-pick-actions"><a class="home-action" href="${esc(external.url)}" target="_blank" rel="noopener noreferrer">Sign up on their site (new tab)</a><button type="button" class="home-dismiss" data-external-skip>Not now</button></div></li></ul>`);
      part('join')?.querySelector('a')?.addEventListener('click', event => {
        const current = pathwaysOn() && externalPick(externalInventory, externalDismissed,
          Date.now(), listedTerms(profile()?.interests), 'charleston-sc');
        if (current?.url === external.url && current?.dismissalKey === external.dismissalKey) return;
        event.preventDefault();
        paintJoin();
      });
      part('join')?.querySelector('[data-external-skip]')?.addEventListener('click', () => {
        externalDismissed.add(external.dismissalKey || external.url);
        paintJoin();
        paintHappening();
      });
      paintPicked();
      return;
    }
    const kind = (type) => ({ project: 'Project you could join', opportunity: 'Opportunity' }[type] || '');
    setSection('join', items.length ? `<ul class="home-picks">${items.map((item, index) => {
      const reasons = String(item.reason || '').split(' · ').filter(Boolean);
      const closes = item.type === 'opportunity' && item.until ? `<li class="home-chip-date">Closes ${esc(shortDate(item.until))}</li>` : '';
      return `<li class="home-pick"><span class="home-kind">${esc(kind(item.type))}</span><strong>${esc(item.name)}</strong>
        <ul class="home-reasons" aria-label="Why this fits">${reasons.map(text => `<li>${esc(text)}</li>`).join('')}${closes}</ul>
        <div class="home-pick-actions"><button type="button" class="home-action" data-join="${index}">View details</button><button type="button" class="home-dismiss" data-skip="${index}">Not now</button></div></li>`;
    }).join('')}</ul>` : '');
    const el = part('join');
    el?.querySelectorAll('[data-join]').forEach(button => button.addEventListener('click', () => open(items[Number(button.dataset.join)])));
    el?.querySelectorAll('[data-skip]').forEach(button => button.addEventListener('click', () => {
      digest().setAsideSuggestion?.(items[Number(button.dataset.skip)]?.id);
      paintJoin();
      paintHappening();
    }));
    paintPicked();
  }

  // The line under a card that says why it fits: the needs the member lists
  // ("You list Python"), from the item's own listed needs and the member's
  // listed skills, the same for a community card and a match. With no such
  // need, a match keeps the brief's own reason (for example, people the
  // member is connected to); a community card says nothing.
  function whyItFits(needs, reason, skills) {
    const mine = new Set((skills || []).map(term => String(term).toLowerCase()));
    const hits = (needs || []).filter(need => mine.has(String(need).toLowerCase()));
    return hits.length ? `You list ${hits.join(', ')}` : String(reason || '').split(' · ')[0];
  }

  // What Ways to get involved lists (at most 3: up to 2 projects, then
  // opportunities). The member's matches (joinIn: up to two, a project and an
  // opportunity) are each shown exactly once on Home. The one visible as Your
  // next step (visiblePick) is left out here; any match not on screen there
  // (the next step shows a person, or is hidden while something needs
  // attention, or shows only one) comes first here, so the list's limit never
  // drops it. Own projects and anything set aside with "Not now" never reach
  // joinIn or the community list (start-daily-digest.js homeSuggestions).
  function waysToGetInvolved({ joinIn = [], visiblePick = null, community = {} }) {
    const communityProjects = community.projects || [];
    const communityOpportunities = community.opportunities || [];
    // Accept both Home's normalized match shape and the source shape emitted
    // by the daily-brief engine. The latter identifies entities through
    // category + primary_refs, and carries headline/invitation_reason.
    const matches = joinIn.map(item => {
      const ref = item.primary_refs?.[0] || {};
      return {
        ...item,
        type: item.type || item.category || ref.nodeType,
        entityId: item.entityId || ref.nodeId || item.id,
        name: item.name || ref.label || item.headline || '',
        reason: item.reason || item.invitation_reason || '',
      };
    });
    const matchIds = new Set(matches.map(item => String(item.entityId)));
    const inCommunity = (type, id) => (type === 'project' ? communityProjects : communityOpportunities).find(item => String(item.id) === id);
    // A match the community list doesn't hold is shown from the match itself.
    const fromMatch = (item) => item.type === 'project'
      ? { id: item.entityId, title: item.name, about: '', needs: item.needs || [], people: 0, reason: item.reason }
      : { id: item.entityId, title: item.name, about: '', organization: null, deadline: item.until || item.deadline || null, kind: null, needs: item.needs || [], reason: item.reason };
    const pickedId = visiblePick ? String(visiblePick.entityId || visiblePick.primary_refs?.[0]?.nodeId || visiblePick.id) : null;
    const chosen = matches.filter(item => !(pickedId && String(item.entityId) === pickedId))
      .map(item => {
        const listed = inCommunity(item.type, String(item.entityId));
        return { type: item.type, row: listed ? { ...listed, reason: item.reason } : fromMatch(item) };
      });
    for (const row of communityProjects) {
      if (chosen.length >= 3 || chosen.filter(entry => entry.type === 'project').length >= 2) break;
      if (!matchIds.has(String(row.id))) chosen.push({ type: 'project', row });
    }
    for (const row of communityOpportunities) {
      if (chosen.length >= 3) break;
      if (!matchIds.has(String(row.id))) chosen.push({ type: 'opportunity', row });
    }
    return {
      projects: chosen.filter(entry => entry.type === 'project').map(entry => entry.row),
      opportunities: chosen.filter(entry => entry.type === 'opportunity').map(entry => entry.row),
    };
  }

  // Happening in the community: what is open to everyone, from the brief's
  // non-personalized summary. A short preview; Explore has the rest.
  function paintHappening() {
    const ownProjectIds = state.mine && state.mine !== 'error' ? state.mine.projects.map(project => project.id) : [];
    const suggestions = digest().homeSuggestions?.({ ownProjectIds }) || {};
    const community = suggestions.community;
    if (suggestions.status !== 'ready' || !community) { setSection('happening', ''); return; }
    const joinIn = suggestions.joinIn || [];
    const visiblePick = part('picked')?.hidden === false && part('join')?.hidden === false ? joinIn[0] || null : null;
    const { projects, opportunities } = waysToGetInvolved({ joinIn, visiblePick, community });
    // Skills open a way to people when Home has no one to introduce.
    const skills = []; // Skill browsing belongs in Explore, not another Home list.
    const empty = !projects.length && !opportunities.length && !skills.length;
    if (empty) { setSection('happening', ''); return; }
    // A newcomer (nothing picked for them, no projects yet) starts here.
    const newcomer = part('picked')?.hidden !== false && !!state.mine && state.mine !== 'error' && !state.mine.projects.length;
    // Each one is a short invitation, the whole card one tap: what it is,
    // what it says about itself, what it needs or who runs it, and which of
    // that the member lists. Only what the rows hold; a sparse one is just
    // its kind and title.
    const memberSkills = listedTerms(profile()?.skills);
    const youList = (needs, reason) => whyItFits(needs, reason, memberSkills);
    const card = (attrs, kind, title, about, meta, match) => `<li><button type="button" class="home-invite" ${attrs}>
      <span class="home-invite-kind">${esc(kind)}</span>
      <strong class="home-invite-title">${esc(title)}</strong>
      ${about ? `<span class="home-invite-about">${esc(about)}</span>` : ''}
      ${meta ? `<span class="home-invite-meta">${esc(meta)}</span>` : ''}
      ${match ? `<span class="home-invite-match">${esc(match)}</span>` : ''}
      <span class="home-invite-action">View details <span aria-hidden="true">→</span></span>
    </button></li>`;
    const projectCard = (project, index) => card(`data-project="${index}"`,
      ['Project', project.people > 1 ? `${project.people} people` : ''].filter(Boolean).join(' · '),
      project.title, project.about, project.needs.length ? `Needs ${project.needs.join(', ')}` : '', youList(project.needs, project.reason));
    const opportunityCard = (opp, index) => card(`data-opportunity="${index}"`,
      ['Opportunity', opp.kind ? opp.kind.charAt(0).toUpperCase() + opp.kind.slice(1) : ''].filter(Boolean).join(' · '),
      opp.title, opp.about, [opp.organization, opp.deadline ? `Closes ${shortDate(opp.deadline)}` : ''].filter(Boolean).join(' · '), youList(opp.needs, opp.reason));
    void newcomer;
    setSection('happening', `<span id="home-happening-title" class="home-sr">Ways to get involved</span>
      ${projects.length ? `<h3 class="home-subheading">Projects looking for people</h3><ul class="home-invites">${projects.map(projectCard).join('')}</ul>` : ''}
      ${opportunities.length ? `<h3 class="home-subheading">Open opportunities</h3><ul class="home-invites">${opportunities.map(opportunityCard).join('')}</ul>` : ''}
      ${skills.length ? `<h3 class="home-subheading">Find people by what they do</h3><ul class="home-topics">${skills.map((skill, index) => `<li><button type="button" class="home-topic" data-skill="${index}">${esc(skill.label)}</button></li>`).join('')}</ul>
        <button type="button" class="home-action" data-home-action="topics">See all skills</button>` : ''}`);
    const el = part('happening');
    el?.querySelectorAll('[data-project]').forEach(button => button.addEventListener('click', () => {
      const project = projects[Number(button.dataset.project)];
      open({ type: 'project', entityId: project.id, name: project.title });
    }));
    el?.querySelectorAll('[data-opportunity]').forEach(button => button.addEventListener('click', () => {
      const opp = opportunities[Number(button.dataset.opportunity)];
      open({ type: 'opportunity', entityId: opp.id, name: opp.title });
    }));
    el?.querySelectorAll('[data-skill]').forEach(button => button.addEventListener('click', () => openSkill(skills[Number(button.dataset.skill)].label)));
    el?.querySelector('[data-home-action="topics"]')?.addEventListener('click', () => exploreTab('themes'));
  }

  // Two current project rows, with the rest available on demand. All existing
  // project access remains; no activity or task status is invented.
  function paintMine() {
    const mine = state.mine;
    arrangeHome();
    if (mine === 'error') {
      setSection('mine', '<h2 class="home-heading" id="home-mine-title">Your projects</h2><p class="home-muted">Your projects couldn’t be loaded.</p><button type="button" class="home-link" data-home-action="retry">Try again</button>');
      part('mine')?.querySelector('[data-home-action="retry"]')?.addEventListener('click', () => refreshMine());
      return;
    }
    if (!mine) { setSection('mine', ''); return; }
    const chevron = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';
    const row = (attrs, lead, title, meta) => `<li><button type="button" class="home-mine-row" ${attrs}>${lead}<span class="home-mine-text"><strong>${esc(title)}</strong>${meta ? `<span>${esc(meta)}</span>` : ''}</span>${chevron}</button></li>`;
    const shown = mine.projects.slice(0, 2);
    const more = mine.projects.slice(2);
    const projectRow = project => row(`data-project-id="${esc(project.id)}"`, `<span class="home-mine-icon" aria-hidden="true">${esc(projectInitial(project.title))}</span>`,
      project.title || 'Untitled project', '');
    if (!mine.projects.length) { setSection('mine', ''); return; }
    const projects = shown.map(projectRow).join('');
    setSection('mine', `<h2 class="home-heading" id="home-mine-title">Your projects (${mine.projects.length})</h2>
      <ul class="home-mine-list">${projects}</ul>
      ${more.length ? `<details class="home-more-list"><summary><span>View all ${mine.projects.length} projects</span><span class="home-more-cta" aria-hidden="true">${chevron}</span></summary><ul class="home-mine-list">${more.map(projectRow).join('')}</ul></details>` : ''}`);
    const el = part('mine');
    el?.querySelector('[data-mine="people"]')?.addEventListener('click', () => window.AppNav?.openNetwork?.());
    el?.querySelector('[data-mine="find-people"]')?.addEventListener('click', () => exploreTab('people'));
    el?.querySelector('[data-mine="find-projects"]')?.addEventListener('click', () => exploreTab('projects'));
    el?.querySelectorAll('[data-project-id]').forEach(button => button.addEventListener('click', () => window.viewProjectDetails?.(button.dataset.projectId)));
  }

  // ---------------------------------------------------------------- an idea
  // "Have an idea?": the idea's distinctive words (task assistance's list of
  // generic words, assistance-interventions.js, is left out) matched against what
  // members list and what projects describe. Simple word matching, shown as
  // such, never a ranking or recommendation. Explore's rules apply: no one
  // hidden from discovery, never the member; anyone not connected is "First
  // L." and matched only on the first three skills their limited profile
  // shows; interests and full names only for connections (and admins).
  const DONE_PROJECT = new Set(['archived', 'completed', 'cancelled', 'canceled', 'deleted']);
  // Plurals fold to the singular ("maps" → "map"), but a short word keeps its
  // s, so a skill like GIS still matches.
  const ideaWord = (word) => {
    const w = String(word || '').toLowerCase().replace(/'s$/, '');
    return w.length > 3 && /[^s]s$/.test(w) ? w.slice(0, -1) : w;
  };
  const wordsOf = (text) => (String(text || '').toLowerCase().match(/[a-z0-9]+(?:'[a-z]+)?/g) || []).map(ideaWord);

  function ideaTerms(text) {
    const generic = window.AssistanceEngine?.isGenericWord || (() => false);
    return [...new Set(wordsOf(text).filter(word => word.length >= 2 && !['of','in','on','to','by','at','as','an','or','be','is','it','we','me','my','do','so','if','no','up','us'].includes(word) && !/^\d+$/.test(word) && !generic(word) && !generic(`${word}s`)))];
  }

  function limitedName(raw) {
    const parts = String(raw || 'Community member').trim().split(/\s+/).filter(Boolean);
    if (parts.length < 2) return parts[0] || 'Community member';
    return `${parts[0]} ${parts[parts.length - 1][0]}.`;
  }

  // Expand idea words only for listed capabilities. This lets a concrete
  // search such as "gardening" find someone who lists "horticulture" while
  // preserving the profile's exact skill wording in the match explanation.
  const IDEA_CAPABILITY_ALIASES = [
    ['gardening', 'horticulture', 'agriculture', 'urban agriculture', 'garden design', 'food growing'],
    ['community organizing', 'community organization', 'community outreach', 'community engagement'],
    ['project management', 'project coordination', 'coordination', 'logistics'],
    ['software development', 'software engineering', 'programming', 'coding', 'javascript', 'python'],
    ['teaching', 'facilitation', 'mentoring', 'instruction'],
    ['research', 'writing', 'editing', 'copy editing'],
    ['translation', 'community outreach', 'community organizing'],
  ];

  function capabilityHitsFor(terms, entries) {
    const query = new Set(terms);
    return entries.filter(entry => {
      const listed = String(entry || '').trim().toLowerCase();
      if (wordsOf(entry).some(word => query.has(word))) return true;
      return IDEA_CAPABILITY_ALIASES.some(group => {
        const queryMatches = group.some(alias => {
          const words = wordsOf(alias);
          return words.length && words.every(word => query.has(word));
        });
        return queryMatches && group.includes(listed);
      });
    });
  }

  function matchIdea({ idea, me, myAuth, connected = new Set(), isAdmin = false, people = [], projects = [], organizations = [], opportunities = [] }) {
    const terms = ideaTerms(idea);
    if (!terms.length) return { terms, people: [], projects: [], skills: [], organizations: [], opportunities: [] };
    const hits = (entries) => entries.filter(entry => terms.some(term => wordsOf(entry).includes(term)));
    const seen = new Set();
    const matchedPeople = [];
    for (const person of people) {
      if (!person?.id || person.is_hidden === true) continue;
      if ((me && String(person.id) === String(me)) || (myAuth && String(person.user_id) === String(myAuth))) continue;
      const identity = String(person.user_id ?? person.id);
      if (seen.has(identity)) continue;
      const full = isAdmin || connected.has(String(person.id));
      const skills = listedTerms(person.skills);
      const skillHits = capabilityHitsFor(terms, full ? skills : skills.slice(0, 3));
      const interestHits = full ? hits(listedTerms(person.interests)) : [];
      const nameHit = hits([full ? person.name : limitedName(person.name)]).length > 0;
      if (!skillHits.length && !interestHits.length && !nameHit) continue;
      seen.add(identity);
      matchedPeople.push({
        id: person.id,
        name: full ? String(person.name || 'Community member').trim() : limitedName(person.name),
        connected: connected.has(String(person.id)),
        reason: [nameHit ? 'Name matches' : '', skillHits.length ? `Lists ${skillHits.join(', ')}` : '', interestHits.length ? `Interested in ${interestHits.join(', ')}` : ''].filter(Boolean).join(' · '),
        strength: skillHits.length + interestHits.length,
      });
    }
    const matchedProjects = [];
    for (const project of projects) {
      if (!project?.id || !project.title || DONE_PROJECT.has(String(project.status || '').toLowerCase())) continue;
      const needHits = hits(listedTerms(project.required_skills));
      const about = new Set(wordsOf(`${project.title} ${project.description || ''}`));
      const aboutHits = terms.filter(term => about.has(term));
      if (!needHits.length && aboutHits.length < Math.min(2, terms.length)) continue;
      matchedProjects.push({
        id: project.id,
        title: project.title,
        reason: needHits.length ? `Needs ${needHits.join(', ')}` : `Mentions ${aboutHits.join(', ')}`,
        strength: needHits.length + aboutHits.length,
      });
    }
    const order = (key) => (a, b) => b.strength - a.strength || String(a[key]).localeCompare(String(b[key]));
    const skills = [...new Set(people.filter(p => p.id && !p.is_hidden && String(p.id) !== String(me) && (!myAuth || String(p.user_id) !== String(myAuth))).flatMap(p => listedTerms(p.skills).slice(0, isAdmin || connected.has(String(p.id)) ? undefined : 3)))].filter(skill => hits([skill]).length).sort().slice(0, 3);
    const matchRows = (rows, name) => rows.filter(row => hits([row[name], row.description || '']).length).slice(0, 3);
    return { terms, people: matchedPeople.sort(order('name')).slice(0, 5), projects: matchedProjects.sort(order('title')).slice(0, 3), skills,
      organizations: matchRows(organizations, 'name'),
      opportunities: matchRows(opportunities.filter(o => o.status === 'open' && o.is_public === true && (!o.application_deadline || new Date(o.application_deadline).getTime() > Date.now())), 'title') };

  }

  function focusIdeaResults(matches, focus = 'all') {
    if (focus === 'people') return { ...matches, projects: [], skills: [], organizations: [], opportunities: [] };
    if (focus === 'resources') return { ...matches, people: [], projects: [], skills: [] };
    return matches;
  }

  async function findForIdea(idea, focus = 'all') {
    const client = window.supabase;
    const me = profile();
    if (!client || !me?.id) throw new Error('Not signed in');
    const peopleFocus = focus === 'people';
    const resourcesFocus = focus === 'resources';
    const skipped = { data: [], error: null };
    const [peopleResult, projectsResult, linksResult, orgResult, oppResult] = await Promise.all([
      !resourcesFocus ? client.from('community').select('id, user_id, name, skills, interests').or('is_hidden.is.null,is_hidden.eq.false').limit(1000) : skipped,
      focus === 'all' ? client.from('projects').select('id, title, description, required_skills, status, creator_id').limit(500) : skipped,
      peopleFocus || focus === 'all' ? client.from('connections').select('from_user_id, to_user_id').or(`from_user_id.eq.${me.id},to_user_id.eq.${me.id}`).eq('status', 'accepted') : skipped,
      !peopleFocus ? client.from('organizations').select('id, name, description').limit(500) : skipped,
      !peopleFocus ? client.from('opportunities').select('id, title, description, status, is_public, application_deadline').eq('status','open').eq('is_public',true).or(`application_deadline.is.null,application_deadline.gt.${new Date().toISOString()}`).limit(500) : skipped,
    ]);
    if (peopleResult.error || projectsResult.error || orgResult.error || oppResult.error) throw (peopleResult.error || projectsResult.error || orgResult.error || oppResult.error);
    const connected = new Set((linksResult.data || []).map(row => String(String(row.from_user_id) === String(me.id) ? row.to_user_id : row.from_user_id)));
    const matches = matchIdea({
      idea, me: me.id, myAuth: me.user_id, connected,
      isAdmin: typeof window.isAdminUser === 'function' && window.isAdminUser(),
      people: peopleResult.data || [], projects: projectsResult.data || [], organizations: orgResult.data || [], opportunities: oppResult.data || [],
    });
    return focusIdeaResults(matches, focus);
  }

  function paintIdeaResults(idea, result, learning = false) {
    const slot = part('goal')?.querySelector('.home-idea-results');
    if (!slot) return;
    const chevron = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';
    const initial = (name) => String(name || '?').trim().charAt(0).toUpperCase() || '?';
    const row = (attrs, lead, title, meta) => `<li><button type="button" class="home-mine-row" ${attrs}>${lead}<span class="home-mine-text"><strong>${esc(title)}</strong>${meta ? `<span>${esc(meta)}</span>` : ''}</span>${chevron}</button></li>`;
    const explore = '<div class="home-idea-more"><button type="button" class="home-link" data-idea-explore="people">Explore the community</button></div>';
    if (result === 'error') {
      slot.innerHTML = '<p class="home-muted">That search couldn’t be done right now. Try again in a moment.</p>';
    } else if (!result.terms.length) {
      slot.innerHTML = `<p class="home-muted">Add a word or two about what it involves, like a skill or a topic, so it can be matched.</p>`;
    } else if (!result.people.length && !result.projects.length && !result.skills.length && !result.organizations.length && !result.opportunities.length) {
      slot.innerHTML = `<p class="home-muted">No matches for “${esc(idea)}”. Try a name, skill, or keyword.</p>${explore}`;
    } else {
      slot.innerHTML = `<p class="home-muted">Matches for “${esc(idea)}”</p>${learning ? '<p class="home-muted">These are topic matches. Ask whether beginners are welcome or learning support is available.</p>' : ''}
        ${result.people.length ? `<h3 class="home-subheading">People</h3><ul class="home-mine-list">${result.people.map(person => row(`data-idea-person="${esc(person.id)}" data-name="${esc(person.name)}"`, `<span class="home-mine-icon home-idea-face" aria-hidden="true">${esc(initial(person.name))}</span>`, person.name, [person.reason, person.connected ? 'Connected' : ''].filter(Boolean).join(' · '))).join('')}</ul>` : ''}
        ${result.projects.length ? `<h3 class="home-subheading">Projects</h3><ul class="home-mine-list">${result.projects.map(project => row(`data-idea-project="${esc(project.id)}"`, `<span class="home-mine-icon" aria-hidden="true">${esc(initial(project.title))}</span>`, project.title, project.reason)).join('')}</ul>` : ''}`;
    }
    if (result && result !== 'error') {
      for (const [heading, rows, attr, name] of [
        ['Skills', (result.skills || []).map(name=>({id:name,name})), 'skill', 'name'],
        ['Organizations', result.organizations || [], 'organization', 'name'],
        ['Opportunities', result.opportunities || [], 'opportunity', 'title'],
      ]) {
        if (!rows.length) continue;
        slot.insertAdjacentHTML('beforeend', `<h3 class="home-subheading">${heading}</h3><ul class="home-mine-list">${rows.map(item=>row(`data-search-kind="${attr}" data-search-id="${esc(item.id)}"`, '', item[name], '')).join('')}</ul>`);
      }
    }
    if (window.Discover?.open && result !== 'error') {
      slot.insertAdjacentHTML('afterbegin', `<p class="home-idea-discover"><button type="button" class="home-link" data-idea-discover>Discover ways to act on “${esc(idea)}”</button></p>`);
      slot.querySelector('[data-idea-discover]').addEventListener('click', () => window.Discover.open(idea));
    }
    slot.querySelectorAll('[data-search-kind]').forEach(button=>button.addEventListener('click',()=> {
      if(button.dataset.searchKind==='skill') openSkill(button.dataset.searchId);
      else open({type:button.dataset.searchKind,entityId:button.dataset.searchId});
    }));
    slot.querySelectorAll('[data-idea-person]').forEach(button => button.addEventListener('click', () => window.openNodePanel?.({ id: button.dataset.ideaPerson, type: 'person', name: button.dataset.name })));
    slot.querySelectorAll('[data-idea-project]').forEach(button => button.addEventListener('click', () => open({type:'project',entityId:button.dataset.ideaProject})));
    slot.querySelectorAll('[data-idea-explore]').forEach(button => button.addEventListener('click', () => exploreTab(button.dataset.ideaExplore)));
    slot.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  // Built once per Home: typing here survives every other update.
  // Explicit learning intent uses the existing search, not a new profile field.
  // No inferred aspirations, persistence, or new telemetry.
  function learningQuery(text) {
    const match = String(text || '').trim().match(/^(?:i want to learn|i would like to learn|help me learn|learn)\s+(.+)$/i);
    return match ? match[1].trim() : null;
  }

  // Persistent mode is separately gated until the migration is deployed.
  let pilotStorageGeneration = 0;
  let pilotStorageBusy = false;
  let pilotStorageLoaded = false;
  let pilotStorageError = false;
  async function pilotStorage(action) {
    if (window.HPEPersistentConsent !== true || window.HPEParticipationPilot !== true || pilotStorageBusy) return;
    const member = profile()?.id, account = profile()?.user_id, client = window.supabase;
    if (!member) return;
    const generation = pilotStorageGeneration;
    const current = () => generation === pilotStorageGeneration && profile()?.id === member && profile()?.user_id === account && window.HPEPersistentConsent === true && window.HPEParticipationPilot === true;
    pilotStorageBusy = true;
    pilotStorageError = false;
    try {
      if (!account || !client) throw new Error('Profile identity unavailable');
      const auth = await client.auth.getUser();
      if (!current()) return;
      if (auth.error || !auth.data?.user?.id) throw new Error('Authentication unavailable');
      const uid = auth.data.user.id;
      // Verify the authenticated account owns the currently displayed profile.
      if (account !== uid) throw new Error('Profile identity unavailable');
      const table = client.from('hpe_participation_consent');
      const result = action === 'join'
        ? await table.upsert({user_id:uid,consent_version:1,adult_confirmed:true,scope:'charleston-sc'}, {onConflict:'user_id',ignoreDuplicates:true})
        : action === 'leave'
          ? await table.delete().eq('user_id',uid)
          : await table.select('consent_version,adult_confirmed,scope').eq('user_id',uid).maybeSingle();
      if (!current()) return;
      if (result.error) throw result.error;
      if (action === 'leave' || (action === 'load' && !result.data)) withdrawPilot();
      else enrollPilot(action === 'join' ? {adultConfirmed:true,scope:'charleston-sc',consentVersion:1}
        : {adultConfirmed:result.data.adult_confirmed,scope:result.data.scope,consentVersion:result.data.consent_version});
      pilotStorageLoaded = true;
    } catch {
      if (current()) pilotStorageError = true;
    } finally {
      if (current()) {
        pilotStorageBusy = false;
        const slot = pilotEl?.querySelector('[data-pilot-control]');
        const restoreFocus = slot?.contains(document.activeElement) ||
          document.activeElement === document.body && action !== 'load';
        if (slot) delete slot.dataset.mode;
        paintPilotControl();
        if (restoreFocus) slot?.querySelector('[data-pilot-leave],summary,button')?.focus();
      }
    }
  }
  async function paintResearchControl(slot) {
    const generation = pilotStorageGeneration, member = profile()?.id;
    const client = window.supabase;
    const current = () => slot.isConnected && generation === pilotStorageGeneration &&
      profile()?.id === member && pilotActive() && window.HPEPersistentConsent === true;
    const status = document.createElement('p');
    status.setAttribute('role','status');
    slot.append(status);
    status.textContent = 'Checking optional research enrollment…';
    try {
      const auth = await client.auth.getUser();
      if (!current()) return;
      const uid = auth.data?.user?.id;
      if (auth.error || !uid || profile()?.user_id !== uid) throw new Error('Identity unavailable');
      const [windowResult, consentResult, responseResult] = await Promise.all([
        client.from('hpe_research_window').select('starts_at,ends_at,response_until').eq('id',1).maybeSingle(),
        client.from('hpe_research_consent').select('consent_version').eq('user_id',uid).maybeSingle(),
        client.from('hpe_outcome_response').select('response').eq('user_id',uid).maybeSingle()
      ]);
      if (!current()) return;
      if ([windowResult,consentResult,responseResult].some(r=>r.error)) throw new Error('Research unavailable');
      const w = windowResult.data, consent = consentResult.data, now = Date.now();
      status.textContent = consent ? 'Optional research enrollment active.' : 'Research participation is optional.';
      const button = (label, action) => {
        const el = document.createElement('button');
        el.type = 'button'; el.className = 'home-link'; el.textContent = label;
        el.onclick = async () => {
          if (!current()) return;
          for (const control of slot.querySelectorAll('button,select')) control.disabled = true;
          try {
            const fresh = await client.auth.getUser();
            if (!current()) return;
            if (fresh.error || fresh.data?.user?.id !== uid) throw new Error('Identity changed');
            const result = await action();
            if (!current()) return;
            if (result.error) throw result.error;
            slot.replaceChildren();
            await paintResearchControl(slot);
          } catch {
            if (current()) { status.textContent = 'Unable to save. Please retry.'; for (const control of slot.querySelectorAll('button,select')) control.disabled = false; }
          }
        };
        slot.append(el);
      };
      if (!consent && w && now < Date.parse(w.starts_at)) {
        const explanation = document.createElement('p');
        explanation.textContent = 'Optional study: report whether you made a meaningful contribution during the study window. Your response is private, not used for recommendations, and can be deleted by withdrawing. Declining does not affect access.';
        slot.append(explanation);
        button('Agree and join research',()=>client.from('hpe_research_consent').insert({user_id:uid,consent_version:1}));
      }
      if (consent) {
        button('Withdraw research and delete response',()=>client.from('hpe_research_consent').delete().eq('user_id',uid));
        if (w && now >= Date.parse(w.ends_at) && now < Date.parse(w.response_until)) {
          const label = document.createElement('label');
          label.textContent = 'During '+new Date(w.starts_at).toISOString().slice(0,10)+' through '+new Date(w.ends_at).toISOString().slice(0,10)+' (UTC, end exclusive), did you make a contribution you personally consider meaningful? ';
          const select = document.createElement('select');
          for (const [value,text] of [['','Choose a response'],['yes','Yes'],['no','No'],['prefer_not_to_answer','Prefer not to answer']]) {
            const option = document.createElement('option'); option.value=value; option.textContent=text; select.append(option);
          }
          select.value = responseResult.data?.response || '';
          label.append(select); slot.append(label);
          button('Save private response',()=> {
            if (!select.value) throw new Error('Choose a response');
            const table = client.from('hpe_outcome_response');
            return responseResult.data ? table.update({response:select.value}).eq('user_id',uid) : table.insert({user_id:uid,response:select.value});
          });
        }
      }
    } catch {
      if (current()) status.textContent = 'Research controls unavailable. Participation is unaffected.';
    }
  }

  function paintPilotControl() {
    const slot = pilotEl?.querySelector('[data-pilot-control]');
    if (!slot) return;
    const enabled = window.HPEParticipationPilot === true && !!profile()?.id;
    slot.hidden = !enabled;
    const settings = slot.closest('[data-participation-settings]');
    if (settings) settings.hidden = !enabled;
    const persistent = window.HPEPersistentConsent === true;
    const mode = !enabled ? 'off' : persistent && !pilotStorageLoaded ? 'loading' : pilotActive() ? 'joined' : 'invite';
    if (slot.dataset.mode === mode) return;
    slot.dataset.mode = mode;
    if (!enabled) { slot.innerHTML = ''; return; }
    if (mode === 'loading') {
      slot.textContent = pilotStorageError ? 'Unable to load pilot enrollment.' : 'Checking pilot enrollment…';
      if (pilotStorageError) { const retry = document.createElement('button'); retry.textContent = 'Retry'; retry.type = 'button'; retry.onclick = () => pilotStorage('load'); slot.append(retry); }
      return;
    }
    slot.innerHTML = mode === 'joined'
      ? '<p class="home-muted">Participation pilot active for this session.</p><button type="button" class="home-link" data-pilot-leave>Leave pilot</button>'
      : '<details><summary>Try the local participation pilot (optional)</summary><p>Get suggestions for contributing, learning or connecting in the Charleston area. Your existing interests may help match suggestions. Enrollment lasts for this session; leaving restores the usual experience. Joining is not required to use the community.</p><label><input type="checkbox" data-pilot-confirm> I am 18 or older, want Charleston-area suggestions, and agree to try this pilot.</label><p><button type="button" class="home-action" data-pilot-join disabled>Join pilot</button></p></details>';
    if (persistent) {
      slot.innerHTML = slot.innerHTML.replace('active for this session','active').replace('Enrollment lasts for this session; leaving restores the usual experience.','Enrollment is saved to your account; leaving deletes pilot consent and associated research responses.');
      if (pilotStorageError) { const notice = document.createElement('p'); notice.setAttribute('role','status'); notice.textContent = 'Unable to save your change. Please retry.'; slot.append(notice); }
    }
    if (persistent && mode === 'joined' && window.HPEResearchPilot === true) {
      const research = document.createElement('details');
      const summary = document.createElement('summary');
      summary.textContent = 'Optional research';
      const body = document.createElement('div');
      research.append(summary,body); slot.append(research);
      research.addEventListener('toggle',()=> {
        if (research.open && !body.hasChildNodes()) paintResearchControl(body);
      });
    }
    const confirm = slot.querySelector('[data-pilot-confirm]');
    const join = slot.querySelector('[data-pilot-join]');
    confirm?.addEventListener('change', () => { join.disabled = !confirm.checked; });
    join?.addEventListener('click', () => {
      if (!confirm.checked) return;
      if (persistent) { join.disabled = true; pilotStorage('join'); return; }
      if (enrollPilot({adultConfirmed:true,scope:'charleston-sc',consentVersion:1})) {
        paintPilotControl();
        slot.querySelector('[data-pilot-leave]')?.focus();
      }
    });
    slot.querySelector('[data-pilot-leave]')?.addEventListener('click', () => {
      if (persistent) { slot.querySelector('[data-pilot-leave]').disabled = true; pilotStorage('leave'); return; }
      withdrawPilot();
      paintPilotControl();
      slot.querySelector('summary')?.focus();
    });
  }

  function mountGoal() {
    const el = part('goal');
    if (!el || el.dataset.mounted === 'true') return;
    el.dataset.mounted = 'true';
    el.innerHTML = `<h2 class="home-heading" id="home-idea-title">What would you like to make possible?</h2>
      <p class="home-entry-description">Find people and a practical way to get started.</p>
      <form class="home-idea-form" aria-labelledby="home-idea-title">
        <label class="home-sr" for="home-idea-input">What would you like to make possible?</label>
        <input id="home-idea-input" name="idea" maxlength="280" autocomplete="off" enterkeyhint="go" placeholder="Describe your idea…">
        <button type="submit">Discover</button>
      </form>
      <div class="home-idea-results" aria-live="polite"></div>`;
    // Participation and collaboration settings are in You (Your work); the
    // collaboration panel still answers the box's lookup from there.
    const settings = settingsEl();
    const collaboration = window.HPOECollaborationPilot === true && profile()?.user_id && window.supabase && settings
      ? window.HPOECollaboration?.mount(settings, window.supabase, profile().user_id, profile, () => {}, idea => {
        window.AppNav?.go?.('home');
        el.querySelector('#home-idea-input').value = idea;
        el.querySelector('form').requestSubmit();
      })
      : null;
    let searchRequest = 0;
    el.querySelector('#home-idea-input').addEventListener('input', () => {
      searchRequest += 1;
      el.querySelector('.home-idea-results').innerHTML = '';
    });
    // Discover is the main path. "Search for …"/"find …", or a name or a
    // keyword or two, keep the existing search (and the collaboration lookup).
    let searchMode = false;
    el.querySelector('form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const input = event.currentTarget.querySelector('input');
      const idea = input.value.trim();
      // A name or a keyword or two is a search; a sentence is something to
      // discover. Results of a search offer Discover too.
      const keyword = idea && idea.split(/\s+/).length <= 2 && !/^(?:i|we|help|how|what|start|learn)\b/i.test(idea);
      const explicit = searchMode || keyword || /^(?:search for|find)\s+/i.test(idea);
      searchMode = false;
      // Collaboration pilot members keep their collaboration lookup first
      // (it falls through to Discover when it has nothing to offer).
      const discoverNow = !explicit && window.Discover?.open && !(collaboration && idea);
      if (discoverNow) { window.Discover.open(idea); return; }
      if (!idea) return;
      const search = ++searchRequest;
      const memberId = state.memberId;
      input.blur();
      const slot = el.querySelector('.home-idea-results');
      slot.innerHTML = '<p class="home-muted" role="status">Looking…</p>';
      const memberAccount = profile()?.user_id;
      const current = () => search === searchRequest && el.isConnected && part('goal') === el &&
        state.memberId === memberId && profile()?.user_id === memberAccount && input.value.trim() === idea;
      const explicitSearch = idea.match(/^(?:search for|find)\s+(.+)/i);
      const learning = pilotActive() ? learningQuery(idea) : null;
      const searchCommunity = async (suggestedQuery, focus = 'all') => {
        if (!current()) return;
        const focusLabel = focus === 'people' ? 'people' : focus === 'resources' ? 'organizations and opportunities' : 'community';
        slot.innerHTML = `<p class="home-muted" role="status">Searching ${focusLabel}…</p>`;
        let result;
        try { result = await findForIdea(suggestedQuery || learning || explicitSearch?.[1] || idea, focus); }
        catch (error) { console.warn('[Home] idea search unavailable:', error?.message || error); result = 'error'; }
        // "Find …" shows what was searched for, without the word find.
        if (current()) paintIdeaResults(suggestedQuery || explicitSearch?.[1] || idea, result, !!learning);
      };
      if (!learning && !explicitSearch && collaboration) {
        try {
          if (await collaboration.explore(idea, slot, current, searchCommunity)) {
            if (current() && window.Discover?.open && !slot.querySelector('[data-idea-discover]')) {
              slot.insertAdjacentHTML('afterbegin', `<p class="home-idea-discover"><button type="button" class="home-link" data-idea-discover>Discover ways to act on “${esc(idea)}”</button></p>`);
              slot.querySelector('[data-idea-discover]').addEventListener('click', () => window.Discover.open(idea));
            }
            return;
          }
        } catch (error) { console.warn('[Home] collaboration lookup unavailable:', error?.message || error); }
        if (!explicit && window.Discover?.open && current()) { slot.innerHTML = ''; window.Discover.open(idea); return; }
      }
      await searchCommunity();
    });
  }

  // A section appearing or growing above the field the member is typing in
  // would push it down. Updates that arrive meanwhile (unread counts, the
  // report, tasks, suggestions) wait until they leave the field.
  function typingInHome() {
    const el = document.activeElement;
    return !!host && host.contains(el) && /^(INPUT|TEXTAREA|SELECT)$/.test(el?.tagName || '');
  }
  const waiting = new Set();
  function calmly(paint) {
    if (!typingInHome()) { paint(); return; }
    const armed = waiting.size > 0;
    waiting.add(paint);
    if (armed) return;
    const target = host;
    function later() {
      window.setTimeout(() => {
        if (typingInHome()) return;
        target.removeEventListener('focusout', later, true);
        target.removeEventListener('blur', later, true);
        const paints = [...waiting];
        waiting.clear();
        if (host !== target) return;
        paints.forEach(fn => fn());
      }, 0);
    }
    target.addEventListener('focusout', later, true);
    target.addEventListener('blur', later, true);
  }

  // Your steps: what the member chose in Discover, and whether it happened.
  // Kept on this device under their member id; "It happened" is their own
  // report and is labelled that way, never shown as verified.
  const STEP_STATUS = { started: 'Waiting to hear how it went', done: 'You said it happened', not_yet: 'Not yet', didnt: 'Didn’t work out' };
  // Continue: back to the real thing the step is about, each a working
  // in-app page: a project (its project page), an Innovation Engine
  // opportunity (its detail panel, with the interest control) or a member
  // (their profile). A reviewed Charleston pathway (step kind "pathway") has
  // no in-app page and a first move is never opened from Home, so those rows
  // get no Continue; they keep the follow-up choices and Build on this.
  function continueLabel(step) {
    if (step.kind === 'project' && step.entityId) return 'Open the project';
    if (step.kind === 'opportunity' && step.entityId) return 'See the opportunity';
    if (step.kind === 'person' && step.entityId) return 'View profile';
    return '';
  }
  function continueStep(step) {
    if (step.kind === 'project') window.viewProjectDetails?.(step.entityId);
    else if (step.kind === 'opportunity' || step.kind === 'person') window.openNodePanel?.({ id: step.entityId, type: step.kind, name: step.title });
  }
  // A first move saved from Discover keeps its plan; it opens again here.
  function planHTML(step) {
    const plan = step.kind === 'start' ? step.plan : null;
    const steps = Array.isArray(plan?.steps) ? plan.steps.filter(item => typeof item === 'string' && item.trim()) : [];
    if (!steps.length) return '';
    return `<details class="home-step-plan"><summary>Your first move</summary>
      ${plan.gemini ? '<p class="home-muted">Idea from Gemini: a suggestion to adjust, not a fact about anyone.</p>' : ''}
      <ol>${steps.map(item => `<li>${esc(item)}</li>`).join('')}</ol>
      ${plan.success ? `<p><strong>You’ll know it worked when</strong> ${esc(plan.success)}</p>` : ''}
      ${plan.question ? `<p><strong>Still to find out</strong> ${esc(plan.question)}</p>` : ''}</details>`;
  }
  // Steps saved before Dec 9 say what the app did; show what the member did.
  const STEP_ACTIONS = { 'Opened the project form': 'Started a project' };
  const stepAction = action => STEP_ACTIONS[action] || action;
  function paintSteps() {
    const el = part('steps');
    if (!el) return;
    const steps = (window.Discover?.readSteps?.(profile()?.id) || []).slice(0, 5);
    if (!steps.length) { setSection('steps', ''); return; }
    const previousOpen = el.querySelector('.home-step-history')?.open === true;
    const expandedPlans = new Set([...el.querySelectorAll('.home-step-plan[open]')].map(plan => plan.closest('[data-step]')?.dataset.step));
    const current = steps.find(step => step.status !== 'done' && step.status !== 'didnt');
    const remaining = steps.filter(step => step !== current);
    const stepHTML = step => `<li class="home-step" data-step="${esc(step.id)}">
        <strong>${esc(step.title)}</strong>
        <span class="home-muted">${esc([step.org, `${stepAction(step.action)} ${shortDate(step.at)}`].filter(Boolean).join(' · '))}</span>
        <span class="home-step-status">${esc(STEP_STATUS[step.status] || '')}</span>
        ${planHTML(step)}
        <div class="home-pick-actions">${continueLabel(step) && step.status !== 'done' && step.status !== 'didnt' ? `<button type="button" class="home-action home-step-continue" data-step-continue>${esc(continueLabel(step))}</button>` : ''}${step.status === 'done'
          ? '<button type="button" class="home-action" data-step-build>Build on this</button>'
          : step.status === 'didnt'
            ? '<button type="button" class="home-action" data-step-build>Find another way</button>'
            : '<button type="button" class="home-dismiss" data-step-status="done">It happened</button><button type="button" class="home-dismiss" data-step-status="not_yet">Not yet</button><button type="button" class="home-dismiss" data-step-status="didnt">Didn’t work out</button>'}
          <button type="button" class="home-dismiss" data-step-remove aria-label="Remove ${esc(step.title)} from your steps">Remove</button></div>
      </li>`;
    setSection('steps', `<h2 class="home-heading" id="home-steps-title">Your steps</h2>
      <p class="home-signals-note">Saved on this device, seen only by you. Outcomes are self-reported.</p>
      ${current ? `<ul class="home-steps-list">${stepHTML(current)}</ul>` : ''}
      ${remaining.length ? `<details class="home-more-list home-step-history" ${previousOpen ? 'open' : ''}><summary>${current ? 'Other saved steps' : 'Saved steps'} (${remaining.length})</summary><ul class="home-steps-list">${remaining.map(stepHTML).join('')}</ul></details>` : ''}`);
    el.querySelectorAll('[data-step]').forEach(row => {
      if (expandedPlans.has(row.dataset.step)) {
        const plan = row.querySelector('.home-step-plan');
        if (plan) plan.open = true;
      }
      const step = steps.find(item => item.id === row.dataset.step);
      row.querySelectorAll('[data-step-status]').forEach(button => button.addEventListener('click', () => window.Discover.updateStep(step.id, button.dataset.stepStatus)));
      row.querySelector('[data-step-remove]')?.addEventListener('click', () => window.Discover.removeStep(step.id));
      // Discover is Home's flow and opens over Home. From You (a page above
      // it, z-index 9000) it would open underneath and look like nothing
      // happened, so go to Home first, as Collaboration settings does.
      row.querySelector('[data-step-build]')?.addEventListener('click', () => {
        window.AppNav?.go?.('home');
        window.Discover.open(step.aspiration || '');
      });
      row.querySelector('[data-step-continue]')?.addEventListener('click', () => continueStep(step));
    });
  }
  window.addEventListener('discover-steps-changed', () => { if (host) calmly(paintSteps); });

  function paintSuggestions() {
    if (!host) return;
    paintSteps();
    paintHappening();
    paintSignals();
  }

  // Your evolving picture: the member's own evidence sections (collaborations,
  // Capability Memory, requests and offers, finished work), rendered by the
  // same code as the Next steps panel from the same brief. Home reads nothing
  // new; provenance stays attached to each item and empty sections stay hidden.
  // It follows Your steps so a member can see both what they're doing and what
  // their own records currently show.
  function paintSignals() {
    const el = part('signals');
    const slot = el?.querySelector('[data-home-signals]');
    if (!el || !slot) return;
    const active = el.querySelector('[data-home-active-collaboration]');
    const disclosure = el.querySelector('.home-activity-disclosure');
    if (active) active.textContent = '';
    const count = digest().renderHomeSignals?.(slot, { skipIds: state.attentionItemIds }) || 0;
    // Keep real next actions in plain sight; only the record of activity is
    // collapsed. Move the rendered section, preserving its existing handlers.
    const collaboration = slot.querySelector('[data-brief-section="collaboration"]');
    if (active && collaboration?.querySelector('.ie-brief-action')) active.append(collaboration);
    if (active) active.hidden = !active.childElementCount;
    if (disclosure) disclosure.hidden = !slot.childElementCount;
    el.hidden = count === 0;
    syncMore();
  }

  // ---------------------------------------------------------------- frame

  function build(target, desktop) {
    const name = displayName(profile());
    const avatar = window.profilePhotoUrl?.(profile());
    target.innerHTML = `<div class="home-view" data-layout="${desktop ? 'desktop' : 'phone'}">
      ${desktop ? '' : `<header class="home-header"><div class="home-avatar" aria-hidden="true">${avatar ? `<img src="${esc(avatar)}" alt="">` : esc((name || 'M').slice(0, 1).toUpperCase())}</div><h1 id="mobile-you-title"><span class="home-hello">Welcome,</span><span class="home-name">${esc(name || 'community member')}</span></h1></header>`}
      <div class="home-grid">
        <section class="home-section home-idea" data-home="goal" aria-labelledby="home-idea-title"></section>
        <section class="home-section home-waitline" data-home="waitline" aria-label="Waiting on you" hidden></section>
        <section class="home-section home-steps" data-home="steps" aria-labelledby="home-steps-title" hidden></section>
        <section class="home-section home-mine" data-home="mine" aria-labelledby="home-mine-title" hidden></section>
        <section class="home-section home-signals" data-home="signals" aria-label="Your activity" hidden>
          <div data-home-active-collaboration hidden></div>
          <details class="home-activity-disclosure">
            <summary class="home-heading" id="home-signals-title">Your activity</summary>
            <p class="home-signals-note">Your private record of collaborations, contributions and outcomes.</p>
            <div data-home-signals></div>
          </details>
        </section>
      </div>
      <div class="home-offstage" hidden></div>
    </div>`;
    // Home is about you: the question, then one line on what's waiting (answered
    // in Inbox), Your steps, Your projects and Your evolving picture, each shown only
    // when it has something, so a new member still sees the question alone.
    // Secondary saved steps and activity are disclosed on request.
    // Waiting on you itself (shown in Inbox) and the participation settings
    // (shown in You) stay connected off-stage until those screens open.
    const offstage = target.querySelector('.home-offstage');
    waitingEl = document.createElement('div');
    waitingEl.className = 'home-view home-moved home-waiting';
    waitingEl.innerHTML = `<section class="home-section home-attention" data-home="attention" aria-labelledby="home-attention-title" hidden></section>`;
    workEl = document.createElement('div');
    workEl.className = 'home-view home-moved home-work';
    workEl.innerHTML = `<div class="home-entry-settings">
        <details data-participation-settings hidden><summary>Participation settings</summary><div data-pilot-control hidden></div></details>
      </div>`;
    offstage.append(waitingEl, workEl);
    entrySettings = workEl.querySelector('.home-entry-settings');
    pilotEl = entrySettings.querySelector('[data-participation-settings]');
  }

  // Inbox and You call these when they open; the parts move, keeping their
  // state and handlers.
  function attachWaiting(slot) {
    if (!slot) return;
    if (!host) show();
    if (waitingEl && waitingEl.parentElement !== slot) slot.append(waitingEl);
  }
  function attachWork(slot) {
    if (!slot) return;
    if (!host) show();
    if (workEl && workEl.parentElement !== slot) slot.append(workEl);
    // You re-renders its profile; settings it had moved under Account go
    // with the old page, so bring them back to Your work (You moves them again).
    if (workEl && entrySettings && !entrySettings.isConnected) workEl.append(entrySettings);
  }

  async function refreshMine() {
    const token = ++request;
    const memberId = state.memberId;
    try {
      const mine = await loadMine(memberId);
      if (token !== request || memberId !== state.memberId) return;
      state.mine = mine;
    } catch (error) {
      if (token !== request || memberId !== state.memberId) return;
      console.warn('[Home] projects unavailable:', error?.message || error);
      state.mine = 'error';
    }
    calmly(paintMine);
    calmly(paintJoin);
    calmly(paintHappening);
  }

  // force: re-read after a change (an answered request), not the cached data.
  async function refreshAttention(force = false) {
    const memberId = state.memberId;
    try {
      const data = await window.getStartSequenceData?.(force === true);
      if (memberId !== state.memberId) return;
      state.attention = data || null;
    } catch (_) {
      if (memberId !== state.memberId) return;
      state.attention = null;
    }
    calmly(paintAttention);
  }

  function clear() {
    pilotStorageGeneration += 1;
    pilotStorageBusy = false;
    pilotStorageLoaded = false;
    pilotStorageError = false;
    pilotEnrollment = null;
    request += 1;
    externalGeneration += 1;
    externalInventory = [];
    externalLoadedAt = 0;
    externalLoading = false;
    externalDismissed.clear();
    externalMember = null;
    if (host) host.innerHTML = '';
    waitingEl?.remove();
    workEl?.remove();
    // The settings may live in You's Account section; they belong to this member.
    entrySettings?.remove();
    pilotEl?.remove();
    waitingEl = null;
    workEl = null;
    entrySettings = null;
    pilotEl = null;
    window.AppNav?.setWaiting?.(0);
    host = null;
    state.memberId = null;
    state.accountId = null;
    state.mine = null;
    state.attention = null;
    state.personId = null;
    state.unread = null;
    state.attentionItemIds = new Set();
    state.inboundAttention = 0;
    waiting.clear();
  }

  // Shows Home in the element for the current width (and empties the other,
  // so the goal field is never on the page twice).
  function show() {
    const p = profile();
    const desktop = isDesktop();
    const target = document.getElementById(desktop ? 'cd-home' : 'mobile-you-content');
    if (!target || !p?.id) return;
    if (state.memberId && (String(state.memberId) !== String(p.id) || state.accountId !== p.user_id)) clear();
    if (host !== target || !target.querySelector('.home-view')) {
      if (host && host !== target) host.innerHTML = '';
      const inbox = waitingEl?.parentElement, you = workEl?.parentElement;
      waitingEl?.remove();
      workEl?.remove();
      // You may have moved the settings under Account; the rebuild makes new ones.
      entrySettings?.remove();
      pilotEl?.remove();
      entrySettings = null;
      pilotEl = null;
      host = target;
      state.personId = null;
      build(target, desktop);
      mountGoal();
      // Rebuilt for another width while Inbox or You held the old parts.
      if (inbox && !inbox.classList.contains('home-offstage')) inbox.append(waitingEl);
      if (you && !you.classList.contains('home-offstage')) you.append(workEl);
    }
    state.memberId = p.id;
    state.accountId = p.user_id;
    const avatarNode = target.querySelector('.home-avatar');
    if (avatarNode) {
      const photo = window.profilePhotoUrl?.(p);
      avatarNode.innerHTML = photo ? `<img src="${esc(photo)}" alt="">` : esc((displayName(p) || 'M').slice(0, 1).toUpperCase());
    }
    paintPilotControl();
    if (!pilotStorageLoaded && !pilotStorageError) pilotStorage('load');
    paintProfilePrompt();
    paintAttention();
    paintMine();
    paintSuggestions();
    refreshMine();
    refreshAttention();
    // The external pathway list fed Home's "ways to get involved", which is
    // no longer on Home (Discover reads the same file itself).
  }

  // "Write your own objective" (focused assistance) opens goal help here.
  function focusGoal() {
    document.getElementById('home-idea-input')?.focus();
  }

  // chooseNextTask: the rule a project's own overview uses for its next step
  // (node-panel.js); Home itself no longer picks a task.
  window.HomeView = { show, clear, focusGoal, chooseNextTask, enrollPilot, withdrawPilot, attachWaiting, attachWork, refreshAttention: () => refreshAttention(true) };
  // Inbox shows Waiting on you above the messages.
  window.addEventListener('app-destination-changed', (event) => {
    if (event.detail?.destination !== 'inbox') return;
    const content = document.querySelector('#messages-modal .modal-content');
    if (!content) return;
    // One block above the conversations holds everything that needs a reply
    // (inbox-replies.js adds connection requests and People you met to it).
    let top = content.querySelector(':scope > .inbox-top');
    if (!top) {
      top = document.createElement('div');
      top.className = 'inbox-top';
      content.insertBefore(top, document.getElementById('messages-container'));
    }
    let slot = top.querySelector(':scope > .inbox-waiting');
    if (!slot) {
      slot = document.createElement('div');
      slot.className = 'inbox-waiting';
      top.prepend(slot);
    }
    attachWaiting(slot);
  });
  window.HomeViewTesting = { paintSignals: () => paintSignals(), taskScore, chooseNextTask, loadMine, wantsCuriosityPrompt, matchIdea, focusIdeaResults, preferParticipation, learningQuery, externalPick, pilotEligible, waysToGetInvolved, whyItFits };

  // The brief carries the collaboration steps in Waiting on you too.
  window.addEventListener('daily-brief-updated', () => { if (host) { calmly(paintSuggestions); calmly(paintAttention); } });
  window.addEventListener('total-unread-messages-updated', (event) => {
    state.unread = Math.max(0, parseInt(event.detail?.count, 10) || 0);
    if (host) calmly(paintAttention);
  });
  // The profile can arrive after Home was entered (desktop's first load):
  // show it then, not only once it is already on the page.
  window.addEventListener('profile-loaded', () => { if (document.body.dataset.destination === 'home') show(); });
  window.addEventListener('user-logged-out', clear);
  // What was done in focused assistance or a project shows on return.
  ['mobile-assistance-closed', 'project-task-updated', 'capability-outcome-recorded'].forEach(type => window.addEventListener(type, () => {
    if (!showing()) return;
    refreshMine();
  }));
  // The project creator dispatches this event on document after its insert
  // succeeds; listen at the same target so Home's ongoing-project list updates.
  if (typeof document !== 'undefined') document.addEventListener?.('project-created', () => {
    if (!showing()) return;
    refreshMine();
  });
})();
