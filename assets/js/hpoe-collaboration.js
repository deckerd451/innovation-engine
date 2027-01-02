// A small set of reviewable proposal templates. The member's input stays in
// the tab. Only a template ID and an explicitly chosen recipient are sent.
(function (root) {
  'use strict';

  const recipes = Object.freeze({
    garden: {
      topic: /\b(community garden|food garden|grow food)\b/i,
      title: 'Explore a small community garden',
      roles: [['gardening', 'horticulture', 'agriculture'], ['community organizing', 'project management', 'logistics']],
      roleLabels: ['Gardening', 'Project coordination'],
      resources: ['An approved site', 'Water access', 'Basic supplies'],
      steps: ['Sketch a one-bed trial and list what it would need.', 'Ask a gardener and a site representative to review the sketch.', 'Confirm permission, water, upkeep and any costs before planting.'],
      solo: 'Spend 10 minutes sketching one garden bed and writing down a question to ask a potential site owner.',
      prompt: 'community garden',
      searchResource: 'garden',
      missing: 'Confirm permission to use a site, access to water, and who would maintain it.',
      first: 'Agree on a 20-minute planning conversation. Sketch a one-bed trial and identify a site contact.',
      followUp: 'If you have a sketch, use it to ask the site contact about permission and water access.'
    },
    workshop: {
      topic: /\b(coding workshop|coding class|coding mentorship|learn to code)\b/i,
      title: 'Explore a beginner coding session',
      roles: [['software development', 'programming', 'javascript', 'python'], ['teaching', 'facilitation', 'mentoring']],
      roleLabels: ['Coding', 'Teaching or facilitation'],
      resources: ['An accessible meeting format', 'A way to run one beginner exercise'],
      steps: ['Draft one exercise with a clear finish.', 'Ask a facilitator and a developer to try it.', 'Check learner interest and access to equipment before scheduling.'],
      solo: 'Write one thing a beginner should be able to do at the end of a 20-minute session.',
      prompt: 'coding workshop',
      searchResource: 'coding workshop',
      missing: 'Confirm the learners’ interests, an accessible meeting format, and any equipment needs.',
      first: 'Agree on one beginner exercise and try it together before inviting learners.',
      followUp: 'If the trial produced a usable exercise, revise one confusing instruction and ask one interested learner to try it.'
    },
    'resource-guide': {
      topic: /\b(community resource guide|local resource guide|neighborhood resource guide)\b/i,
      title: 'Explore a neighborhood resource guide',
      roles: [['research', 'writing', 'editing'], ['community outreach', 'community organizing', 'translation']],
      roleLabels: ['Research or editing', 'Community outreach'],
      resources: ['One official resource listing', 'A way to contact its provider'],
      steps: ['Choose one topic and make a one-entry sample.', 'Ask someone who knows the neighborhood to review it.', 'Check eligibility and contact details with the provider before sharing it.'],
      solo: 'Write down one question the guide should answer and one detail you would need to verify.',
      prompt: 'local resource guide',
      searchResource: 'community resources',
      missing: 'Confirm which organizations want to participate and who would keep information current.',
      first: 'Pick one public resource and check its contact and eligibility information with the provider.',
      followUp: 'If the entry was verified, use it as a starting point for a second entry and verify that entry with its provider.'
    }
  });

  function skills(value) {
    const entries = Array.isArray(value) ? value : typeof value === 'string' ? value.split(/[,;\n]/) : [];
    return new Set(entries.filter(entry => typeof entry === 'string').map(entry => entry.trim().toLowerCase()).filter(Boolean));
  }

  const capabilityAliases = Object.freeze([
    ['gardening', 'horticulture', 'agriculture', 'urban agriculture', 'garden design', 'food growing'],
    ['community organizing', 'community organization', 'community outreach', 'community engagement'],
    ['project management', 'project coordination', 'coordination', 'logistics'],
    ['software development', 'software engineering', 'programming', 'coding', 'javascript', 'python'],
    ['teaching', 'facilitation', 'mentoring', 'instruction'],
    ['research', 'writing', 'editing', 'copy editing'],
    ['translation', 'community outreach', 'community organizing']
  ]);

  function matchedCapability(personSkills, roleTerms) {
    const exact = roleTerms.find(term => personSkills.has(term));
    if (exact) return exact;
    const aliases = capabilityAliases.find(group => group.some(term => roleTerms.includes(term)) &&
      group.some(term => personSkills.has(term)));
    return aliases?.find(term => personSkills.has(term)) || null;
  }

  function relevantRecipes(intent) {
    if (typeof intent !== 'string' || /\b(?:no|not|never|avoid|without|don['’]t)\b/i.test(intent)) return [];
    return Object.entries(recipes).filter(([, recipe]) => recipe.topic.test(intent));
  }

  let externalInventory = null;
  async function loadExternalResources() {
    // External pathways are retired unless switched back on (index.html).
    if (root.HPEExternalPathways !== true) return [];
    if (externalInventory) return externalInventory;
    try {
      const response = await fetch('./data/hpe-published-opportunities.json', { credentials: 'omit', cache: 'no-store' });
      if (!response.ok) return [];
      const data = await response.json();
      externalInventory = data?.schemaVersion === 1 && Array.isArray(data.opportunities) ? data.opportunities : [];
    } catch (_) {
      externalInventory = [];
    }
    return externalInventory;
  }

  function externalResources(recipe, rows, now = Date.now()) {
    const query = recipe.searchResource.toLowerCase();
    const aliases = query === 'garden' ? new Set(['garden', 'gardening', 'community garden'])
      : query === 'coding workshop' ? new Set(['coding', 'software', 'education'])
      : new Set(['community resources', 'local resources', 'community']);
    return (Array.isArray(rows) ? rows : []).filter(row => {
      if (!row || row.status !== 'published' || typeof row.title !== 'string' || !row.title.trim() ||
          typeof row.organization !== 'string' || !row.organization.trim() || typeof row.sourceUrl !== 'string' ||
          typeof row.availability !== 'string' || !row.availability.trim() ||
          row.geographicRelevance !== 'charleston-sc' || row.eligibility !== 'adult_public' ||
          !['contribution', 'learning', 'social'].includes(row.participationType) ||
          typeof row.pathwayId !== 'string' || !/^[a-z0-9][a-z0-9-]{0,79}$/.test(row.pathwayId)) return false;
      const reviewed = Date.parse(row.reviewedAt), expires = Date.parse(row.deadline);
      if (!Number.isFinite(reviewed) || reviewed > now || now - reviewed > 7 * 86400000 ||
          !Number.isFinite(expires) || expires <= now) return false;
      let url;
      try { url = new URL(row.sourceUrl); } catch (_) { return false; }
      if (url.protocol !== 'https:' || url.username || url.password) return false;
      return Array.isArray(row.topics) && row.topics.some(topic => typeof topic === 'string' && aliases.has(topic.trim().toLowerCase()));
    }).slice(0, 3).map(row => ({ title: row.title, organization: row.organization, url: new URL(row.sourceUrl).href }));
  }

  function propose(intent, ownSkills, candidates) {
    const relevant = relevantRecipes(intent);
    if (relevant.length !== 1) return null;
    const own = skills(ownSkills);
    for (const [key, recipe] of relevant) {
      for (const peer of candidates) {
        const theirSkills = skills(peer.skills);
        for (const [ours, theirs] of [recipe.roles, [...recipe.roles].reverse()]) {
          const ownMatch = ours.map(skill => matchedCapability(own, [skill])).find(Boolean);
          const peerMatch = theirs.map(skill => matchedCapability(theirSkills, [skill])).find(skill => skill && !matchedCapability(own, [skill]));
          if (ownMatch && peerMatch) return { key, recipe, peer, ownMatch, peerMatch };
        }
      }
    }
    return null;
  }

  function starterPlan(idea, ownSkills, candidates = [], compose) {
    const relevant = relevantRecipes(idea);
    if (relevant.length !== 1) return null;
    const [key, recipe] = relevant[0];
    const own = skills(ownSkills);
    const peers = candidates.map(peer => skills(peer.skills));
    const coverage = recipe.roles.map((terms, i) => ({
      label: recipe.roleLabels[i],
      query: terms[0],
      own: !!matchedCapability(own, terms),
      connection: peers.some(peer => !!matchedCapability(peer, terms))
    }));
    const unresolved = coverage.filter(role => !role.own && !role.connection);
    // The optional composer receives only information already authorized for
    // this session. No site, contact, supplies or availability are inferred.
    const composition = compose?.({
      objective: {
        id: key, description: recipe.title, kind: 'project', shared: true,
        capabilityGaps: recipe.roleLabels, resources: recipe.resources
      },
      participants: [
        { id: 'self', shared: true, capabilities: coverage.filter(role => role.own).map(role => role.label) },
        ...candidates.map((peer, i) => ({
          id: peer.profile_id, shared: true,
          capabilities: recipe.roles.flatMap((terms, j) =>
            matchedCapability(peers[i], terms) ? [recipe.roleLabels[j]] : [])
        }))
      ],
      resources: []
    }, { enabled: true });
    return {
      key, recipe, coverage, unresolved,
      resources: composition?.missing.resources ?? recipe.resources,
      first: recipe.solo
    };
  }

  function scopedTransferReferences(targetId, transfers, now = Date.now()) {
    return transfers.filter(transfer => transfer.direction === 'incoming' &&
      transfer.target_scope === targetId && transfer.source_confirmed === true &&
      Date.parse(transfer.expires_at) > now)
      .map(transfer => ({
        id: transfer.transfer_id, objectiveId: targetId, kind: transfer.outcome_kind,
        confirmed: true, expiresAt: transfer.expires_at
      }));
  }

  function composeFollowOn(recipeKey, ownSkills, candidates, compose, references = [], objectiveId = recipeKey) {
    const recipe = recipes[recipeKey];
    if (!recipe || typeof compose !== 'function') return null;
    const offered = value => {
      const listed = skills(value);
      return recipe.roles.flatMap((terms, index) => matchedCapability(listed, terms) ? [recipe.roleLabels[index]] : []);
    };
    return compose({
      objective: { id: objectiveId, kind: 'project', description: recipe.title, shared: true,
        capabilityGaps: recipe.roleLabels, resources: recipe.resources },
      participants: [{ id: 'self', shared: true, capabilities: offered(ownSkills) },
        ...candidates.map(peer => ({ id: peer.profile_id, shared: true, capabilities: offered(peer.skills) }))],
      authorizedReferences: references
    }, { enabled: true });
  }

  function composeScopedDiscovery(scope, snapshot, candidates, compose, now = Date.now()) {
    const approved = Date.parse(snapshot?.approved_at);
    const expiry = Date.parse(snapshot?.expires_at);
    if (!scope || snapshot?.scope_id !== scope || !snapshot.input || !(approved <= now && expiry > now) || typeof compose !== 'function') return null;
    const input = snapshot.input;
    const normalize = value => value.trim().toLowerCase();
    const terms = values => values.map(normalize);
    const evidence = (kind, id, availableUntil) => ({
      id, kind: normalize(kind), evidenceRef: 'pair-attestation:' + snapshot.revision,
      shared: true, available: true, verifiedAt: snapshot.approved_at, availableUntil
    });
    return compose({
      objective: { id: scope, kind: 'aspiration', shared: true, description: input.aspiration,
        capabilityGaps: terms(input.capabilities), resources: terms(input.resources),
        constraints: input.constraints, outputs: terms(input.outputs) },
      participants: [
        ...(snapshot.participant_capabilities || []).map(person => ({
          id: person.own ? 'self' : 'partner', shared: true, capabilities: [...skills(person.skills)]
        })),
        ...candidates.map(peer => ({ id: peer.profile_id, shared: true, capabilities: [...skills(peer.skills)] }))
      ],
      resources: input.availableResources.map((kind, index) => evidence(kind, 'attested-' + index, snapshot.expires_at)),
      outcomes: (snapshot.scoped_outcomes || []).filter(resource => Date.parse(resource.expiresAt) > now).map(resource => ({
        ...evidence(resource.kind, resource.transferId, new Date(Math.min(expiry, Date.parse(resource.expiresAt))).toISOString()),
        type: resource.outcomeKind, confirmed: true, reuseAuthorized: true, authorizedObjectives: [scope]
      })),
      developmentSteps: input.steps.map((step, index) => ({
        ...step, id: 'step-' + index, objectiveId: scope, shared: true, produces: normalize(step.produces),
        requires: terms(step.requires), capabilities: terms(step.capabilities)
      }))
    }, { enabled: true, now });
  }

  function outcomeFollowUp(defaultAction, outcome) {
    if (outcome?.confirmed !== true) return defaultAction;
    if (outcome.kind === 'asset') {
      return outcome.joint_reuse === true
        ? 'Together, write down what made the asset useful and one condition someone should check before reusing it.'
        : 'Together, try the confirmed asset on one new task and note what needs adapting.';
    }
    if (outcome.kind === 'capability') {
      return outcome.joint_reuse === true
        ? 'Together, describe how you applied the capability and draft one exercise someone could use to practice it.'
        : 'Together, apply the confirmed capability to one new task and agree on what would show it helped.';
    }
    return defaultAction;
  }

  function mount(container, client, accountId, getProfile, onAvailability = () => {}, revisit = () => {}, work = null) {
    const current = () => container.isConnected && root.HPOECollaborationPilot === true &&
      getProfile()?.user_id === accountId;
    const savedKey = 'hpoe-starter:' + accountId;
    function savedIdea() {
      try {
        const key = root.localStorage.getItem(savedKey);
        return Object.hasOwn(recipes, key) ? key : null;
      } catch { return null; }
    }
    function saveIdea(key) {
      if (key) root.localStorage.setItem(savedKey, key);
      else root.localStorage.removeItem(savedKey);
    }
    // Three places, one job each: a collaboration opens on a page of its own
    // (over the screen the member is on), You lists them one line each, and
    // Settings holds joining, leaving and everything that isn't a collaboration.
    const details = document.createElement('details');
    const label = document.createElement('summary');
    label.textContent = 'Joining, leaving and local support';
    const body = document.createElement('div');
    const status = document.createElement('p');
    status.setAttribute('role', 'status');
    const content = document.createElement('div');
    const support = document.createElement('a');
    support.href = 'https://www.tuw.org/211';
    support.target = '_blank';
    support.rel = 'noopener noreferrer';
    support.className = 'home-link';
    support.textContent = 'Find local support through 211 (new tab)';
    body.append(status, content, support);
    details.className = 'home-collaboration';
    details.append(label, body);
    details.hidden = true;
    container.append(details);
    let eligible = false;
    let enrolled = false;
    let availabilityKnown = false;

    // One page per session: a page left by an earlier mount (another account
    // or a rebuilt Home) goes with it.
    closePage();
    const page = document.createElement('dialog');
    page.className = 'collab-page';
    const pageTitle = document.createElement('h2');
    pageTitle.id = 'collab-page-title';
    pageTitle.tabIndex = -1;
    page.setAttribute('aria-labelledby', pageTitle.id);
    const closeButton = document.createElement('button');
    closeButton.type = 'button';
    closeButton.className = 'collab-close';
    closeButton.setAttribute('aria-label', 'Close');
    closeButton.textContent = '×';
    const pagePeer = document.createElement('p');
    pagePeer.className = 'collab-peer';
    const pageStatus = document.createElement('p');
    pageStatus.className = 'collab-status';
    pageStatus.setAttribute('role', 'status');
    const pageBody = document.createElement('div');
    pageBody.className = 'collab-body';
    page.append(closeButton, pageTitle, pagePeer, pageStatus, pageBody);
    closeButton.addEventListener('click', () => hidePage());
    // A tap on the backdrop closes it, as Settings does.
    page.addEventListener('click', event => { if (event.target === page) hidePage(); });
    // The app's own shortcuts listen on the document and would take Escape (and
    // act on the screen underneath), so keys pressed here stay here.
    page.tabIndex = -1;
    page.addEventListener('keydown', event => {
      event.stopPropagation();
      if (event.key !== 'Escape') return;
      event.preventDefault();
      hidePage();
    });
    // This event comes after the page has closed; if it was reopened meanwhile,
    // the new page is not this event's to reset.
    page.addEventListener('close', () => {
      if (page.open) return;
      openId = null;
      pageRequest += 1;
      restoreFocus();
    });
    let openId = null;
    let pageRequest = 0;
    let opener = null;
    // The controls of the open collaboration's outcome form (see renderPage).
    let outcomeControls = null;

    function showPage() {
      if (!page.parentElement) document.body.append(page);
      if (page.open) return;
      if (typeof page.showModal === 'function') page.showModal();
      else page.open = true;
    }
    // refocus: false when another screen is about to open and take focus.
    function hidePage({ refocus = true } = {}) {
      if (!refocus) opener = null;
      openId = null;
      pageRequest += 1;
      if (!page.open) return;
      if (typeof page.close === 'function') page.close();
      else page.open = false;
    }
    function restoreFocus() {
      const from = opener;
      opener = null;
      if (!from) return;
      // Home and the list are redrawn after a change, so the button may be new.
      const back = from.isConnected ? from
        : from.className ? document.querySelector('.' + from.className)
          : [...list.querySelectorAll('[data-open-collaboration]')].find(el => el.dataset.openCollaboration === from.dataset.openCollaboration) || list.querySelector('h2');
      back?.focus?.();
    }

    async function updateAvailability() {
      const result = await client.rpc('hpoe_status', { p_actor: accountId });
      if (!current() || result.error) return false;
      const state = result.data?.[0];
      eligible = state?.eligible === true;
      enrolled = state?.enrolled === true;
      availabilityKnown = true;
      details.hidden = !eligible && !enrolled;
      onAvailability(eligible && enrolled);
      return true;
    }
    let refreshDiscovery;
    let openDiscoveryScope;
    let openDiscoveryPanel;
    const onFocus = () => {
      if (!current()) {
        root.removeEventListener('focus', onFocus);
        root.removeEventListener('profile-loaded', onFocus);
        return;
      }
      updateAvailability().then(() => refreshDiscovery?.()).catch(() => {});
    };
    root.addEventListener('focus', onFocus);

    // Open one collaboration (from Home, Inbox or the list in You) on its own
    // page, over the current screen. Nothing is done for members collaboration
    // is hidden from.
    function openCase(id, focus = null, from = null) {
      if (!current() || !availabilityKnown || details.hidden || !id) return false;
      // Safari doesn't focus a tapped button, so the button is passed along.
      if (!page.open) opener = from || document.activeElement;
      showPage();
      renderPage(String(id), { focus: ['propose', 'confirm', 'reuse'].includes(focus) ? focus : null });
      return true;
    }
    const onOpenRequest = event => {
      if (!current()) {
        root.removeEventListener('hpoe-open-collaboration', onOpenRequest);
        return;
      }
      if (openCase(event?.detail?.id, event?.detail?.focus, event?.detail?.opener)) root.__hpoePendingOpen = null;
    };
    root.addEventListener('hpoe-open-collaboration', onOpenRequest);
    updateAvailability().then(() => {
      if (!current()) return; // a later mount's request isn't this one's to take
      const request = root.__hpoePendingOpen;
      root.__hpoePendingOpen = null;
      // Only a press the member is still waiting on; never one from earlier.
      if (request && Date.now() - request.at < 20000) openCase(request.id, request.focus, request.opener);
    }).catch(() => {});

    let busy = false;
    const pageSize = 20;
    function paragraph(text, target = content, className = '') {
      const element = document.createElement('p');
      element.textContent = text;
      if (className) element.className = className;
      target.append(element);
      return element;
    }

    function button(title, action, target = content, feedback = status) {
      const element = document.createElement('button');
      element.type = 'button';
      element.className = 'home-link';
      element.textContent = title;
      element.addEventListener('click', async () => {
        if (!current() || busy) return;
        const session = pageRequest;
        busy = true;
        element.disabled = true;
        feedback.textContent = '';
        try {
          const auth = await client.auth.getUser();
          if (!current()) return;
          if (auth.error || auth.data?.user?.id !== accountId) throw Error('Account changed');
          await action();
        } catch {
          // Not on another collaboration opened meanwhile.
          if (current() && (feedback !== pageStatus || session === pageRequest)) feedback.textContent = 'Could not complete that action. Please try again.';
        } finally {
          busy = false;
          element.disabled = false;
        }
      });
      target.append(element);
      return element;
    }

    // Something that can't be undone says so and asks again, in place.
    function dangerButton(title, question, confirmTitle, action, target = content, feedback = status) {
      const box = document.createElement('div');
      box.className = 'collab-danger';
      const ask = document.createElement('button');
      ask.type = 'button';
      ask.className = 'collab-danger-action';
      ask.textContent = title;
      const confirm = document.createElement('div');
      confirm.hidden = true;
      paragraph(question, confirm);
      const settle = () => { confirm.hidden = true; ask.hidden = false; };
      button(confirmTitle, action, confirm, feedback).className = 'collab-danger-action';
      const keep = document.createElement('button');
      keep.type = 'button';
      keep.className = 'home-link';
      keep.textContent = 'Cancel';
      keep.addEventListener('click', () => { settle(); ask.focus(); });
      confirm.append(keep);
      ask.addEventListener('click', () => { confirm.hidden = false; ask.hidden = true; keep.focus(); });
      box.append(ask, confirm);
      target.append(box);
    }

    // A change to one collaboration: its page shows where it stands now, and
    // Home's next step, Inbox and the list in You follow.
    // id: the collaboration changed, which may no longer be the one open.
    async function write(collaborationId, query, done = '') {
      const id = String(collaborationId);
      const result = await query;
      if (result.error) throw result.error;
      if (!current()) return;
      await updateAvailability();
      root.StartDailyDigest?.renderNetworkReflection?.(root.currentUserProfile);
      refreshList();
      if (openId === id) await renderPage(id, { done });
    }
    // Joining or leaving, from Settings.
    async function writeMembership(query) {
      const result = await query;
      if (result.error) throw result.error;
      if (!current()) return;
      await updateAvailability();
      root.StartDailyDigest?.renderNetworkReflection?.(root.currentUserProfile);
      refreshList();
      await refresh();
      if (current() && !details.hidden) label.focus();
    }

    async function readCollaborations(offset) {
      const result = await client.rpc('hpoe_my_collaborations', { p_actor: accountId, p_offset: offset });
      if (result.error) throw result.error;
      const rows = result.data || [];
      return { rows: rows.slice(0, pageSize), more: rows.length > pageSize };
    }
    async function findCollaboration(id) {
      for (let offset = 0; current(); offset += pageSize) {
        const { rows, more } = await readCollaborations(offset);
        const row = rows.find(item => String(item.id) === id);
        if (row || !more) return row || null;
      }
      return null;
    }
    // Names of accepted collaborators, as Home shows them. The server gives no
    // profile for an invitation, so an inviter is never named.
    async function peerNames(rows) {
      const ids = [...new Set(rows.map(row => row.peer_profile_id).filter(Boolean).map(String))];
      if (!ids.length) return new Map();
      try {
        const result = await client.from('community').select('id, name').in('id', ids);
        return new Map((result.data || []).filter(peer => peer.name).map(peer => [String(peer.id), peer.name]));
      } catch { return new Map(); }
    }

    // Draws the page, or says why not. Whatever a page left behind is still
    // waiting for, its answer or its failure, never reaches the next page.
    async function renderPage(id, options = {}) {
      const token = ++pageRequest;
      const stale = () => token !== pageRequest || !current();
      try {
        await drawPage(id, options, stale);
      } catch {
        if (!stale()) pageStatus.textContent = [options.done, 'This collaboration is unavailable. Close and reopen to retry.'].filter(Boolean).join(' ');
      }
    }
    async function drawPage(id, { focus = null, done = '' }, stale) {
      if (openId !== id) {
        pageTitle.textContent = 'Collaboration';
        pagePeer.textContent = '';
        pageBody.replaceChildren();
        pageStatus.textContent = 'Opening…';
      }
      openId = id;
      const row = await findCollaboration(id);
      if (stale()) return;
      if (!row || !recipes[row.recipe]) {
        pageTitle.textContent = 'Collaboration';
        pagePeer.textContent = '';
        pageBody.replaceChildren();
        outcomeControls = null;
        pageStatus.textContent = done || 'That collaboration is no longer in your list.';
        pageTitle.focus();
        return;
      }
      const names = await peerNames([row]);
      if (stale()) return;
      let outcome;
      let outcomesRead = false;
      if (root.HPOEReusableOutcomes === true && row.jointly_confirmed) {
        const result = await client.rpc('hpoe_my_reusable_outcomes', { p_collaborations: [row.id] });
        if (stale()) return;
        if (!result.error) {
          outcomesRead = true;
          outcome = (result.data || []).find(item => String(item.collaboration_id) === id);
        }
      }
      // "Did meeting at <event> lead to this?" for a confirmed collaboration.
      // Before 20261210c is applied the call fails and nothing is asked.
      let origin;
      if (row.jointly_confirmed) {
        const result = await client.rpc('hpoe_meeting_origin', { p_actor: accountId });
        if (stale()) return;
        if (!result.error && Array.isArray(result.data)) origin = result.data.find(item => String(item.collaboration_id) === id);
      }
      pageBody.replaceChildren();
      outcomeControls = null;
      pageStatus.textContent = done;
      renderCase(row, names.get(String(row.peer_profile_id)) || '', outcome, outcomesRead, origin);
      // The step that was asked for: the outcome form's description
      // ('propose'), its Confirm ('confirm') or Report reuse ('reuse'). If it
      // is gone (someone else acted, it was withdrawn), say so.
      const step = focus && outcomeControls ? outcomeControls[focus] : null;
      if (step) {
        outcomeControls.disclosure.open = true;
        step.scrollIntoView?.({ block: 'nearest' });
        step.focus();
        return;
      }
      if (focus) pageStatus.textContent = 'That step is no longer available. The collaboration shows where it stands now.';
      pageTitle.focus();
    }

    // Leave the page for another screen; if that screen can't open, come back.
    async function leaveFor(collaborationId, open) {
      const id = String(collaborationId);
      if (openId !== id) return; // closed, or another opened, while this waited
      hidePage({ refocus: false });
      try {
        await open();
      } catch (error) {
        if (current() && !page.open) { showPage(); openId = id; }
        throw error;
      }
    }

    function renderCase(row, peer, outcome, canRecordOutcome, origin) {
      const recipe = recipes[row.recipe];
      const { incoming, jointly_confirmed: settled, own_confirmed: ownConfirmed } = row;
      const other = peer || 'the other member';
      pageTitle.textContent = recipe.title;
      pageTitle.dataset.hpoeCollaboration = String(row.id);
      pagePeer.textContent = peer ? 'With ' + peer : '';
      const say = (text, className) => paragraph(text, pageBody, className);
      const act = (title, action, target = pageBody) => button(title, action, target, pageStatus);
      const primary = (title, action) => { act(title, action).className = 'home-action'; };
      const advance = (action, done) => write(row.id, client.rpc('hpoe_advance', { p_actor: accountId, p_id: row.id, p_action: action }), done);
      const active = row.phase === 'accepted' || row.phase === 'started';
      const more = document.createElement('details');
      more.className = 'collab-more';
      const moreLabel = document.createElement('summary');
      moreLabel.textContent = 'More';
      more.append(moreLabel);

      if (row.phase === 'invited') {
        say(incoming ? 'A connection invited you to explore this idea. Accepting shares your interest and opens the option to contact the other member. You can leave at any time.' : 'Invitation sent. You can withdraw it while you wait.');
        if (incoming) {
          if (eligible) primary('Accept invitation', () => advance('accept', 'You accepted.'));
          act('Decline', () => advance('decline', 'You declined.'));
        }
      }
      if (active) {
        if (!settled) {
          say('First step', 'collab-kicker');
          say(recipe.first, 'collab-step');
          say(recipe.missing, 'home-muted');
        }
        if (eligible && row.phase === 'accepted') {
          primary('We’ve started', () => advance('start', 'Started. ' + (peer || 'Your collaborator') + ' will see this too.'));
        } else if (eligible && row.phase === 'started' && !settled && !ownConfirmed) {
          primary('We did the first step', () => advance('confirm', 'You confirmed the first step.'));
          say('It counts once you both confirm.', 'home-muted');
        } else if (ownConfirmed) {
          say(settled ? 'You both confirmed the first step.' : 'You confirmed the first step. Waiting for ' + other + ' to confirm too.');
        }
        const followUp = outcomeFollowUp(recipe.followUp, outcome);
        const project = (title, target) => act(title, () => {
          if (typeof root.showEnhancedProjectCreation !== 'function') throw Error('Project creation unavailable');
          return leaveFor(row.id, () => root.showEnhancedProjectCreation({
            title: recipe.title,
            requiredSkills: recipe.roleLabels,
            description: settled
              ? 'Possible next step: ' + followUp + '\n' + recipe.missing
              : 'Proposed first action: ' + recipe.first + '\n' + recipe.missing
          }));
        }, target);
        if (eligible && settled) {
          say('Possible next step', 'collab-kicker');
          say(followUp, 'collab-step');
          if (row.peer_profile_id) project('Draft the next step', pageBody);
        }
        if (row.peer_profile_id) act('Open your conversation', () => {
          if (typeof root.openMessageForUser !== 'function') throw Error('Messaging unavailable');
          return leaveFor(row.id, () => root.openMessageForUser(row.peer_profile_id));
        });
        // Asked once both confirmed, if they met at a Nearify event before
        // this began (the server decides). Private to this member; it only
        // records their own view of how the collaboration came about.
        if (settled && origin) {
          if (origin.own_answer === true || origin.own_answer === false) {
            say(origin.own_answer ? `You said meeting at ${origin.event_name} led to this.` : `You said meeting at ${origin.event_name} didn’t lead to this.`);
          } else {
            say(`You two met at ${origin.event_name}. Did meeting there lead to this collaboration? Only you see your answer.`);
            const answer = ledTo => write(row.id, client.rpc('hpoe_answer_meeting_origin', { p_actor: accountId, p_id: row.id, p_led_to: ledTo }));
            act('Yes, it did', () => answer(true));
            act('No', () => answer(false));
          }
        }
        if (settled && canRecordOutcome) renderOutcome(row, outcome, pageBody);
        if (eligible && !settled && row.phase === 'started' && row.peer_profile_id) project('Turn this into a project', more);
        if (root.HPOEOutcomeTransfer === true) renderOutcomeTransfer(row, outcome, more);
        if (root.HPOESharedDiscovery === true && enrolled && root.HPOECompose?.compose) renderScopedDiscovery(row, more);
      }
      if (row.phase === 'declined') say('The invitation was declined.');
      if (!eligible) say('New collaboration actions are paused for this account.', 'home-muted');
      pageBody.append(more);
      dangerButton('Remove for both members',
        'This deletes the collaboration for both of you, including anything recorded in it. It can’t be undone.',
        'Yes, remove it', () => advance('remove', 'The collaboration was removed for both of you.'), more, pageStatus);
    }

    // ---- You: every collaboration on one line, each opening its page --------
    const list = document.createElement('section');
    list.className = 'home-section collab-list';
    list.setAttribute('aria-labelledby', 'collab-list-title');
    list.hidden = true;
    work?.prepend(list);
    let listWanted = false;
    let listRequest = 0;
    function stateOf(row) {
      if (row.phase === 'invited') return row.incoming ? 'Invitation to answer' : 'Waiting for an answer';
      if (row.phase === 'accepted') return 'Not started yet';
      if (row.phase === 'started') return row.jointly_confirmed ? 'First step done' : row.own_confirmed ? 'Waiting for them to confirm' : 'Started';
      return 'Declined';
    }
    async function refreshList() {
      if (!work || !listWanted) return;
      const token = ++listRequest;
      const stale = () => token !== listRequest || !current();
      try {
        if (!availabilityKnown) await updateAvailability();
        if (stale()) return;
        const first = enrolled ? await readCollaborations(0) : { rows: [], more: false };
        const names = await peerNames(first.rows);
        if (stale()) return;
        const heading = document.createElement('h2');
        heading.className = 'home-heading';
        heading.id = 'collab-list-title';
        heading.tabIndex = -1;
        heading.textContent = 'Your collaborations';
        const items = document.createElement('ul');
        const addRows = (rows, people) => {
          for (const row of rows) {
            if (!recipes[row.recipe]) continue;
            const open = document.createElement('button');
            open.type = 'button';
            open.dataset.openCollaboration = String(row.id);
            const name = document.createElement('strong');
            name.textContent = recipes[row.recipe].title;
            const detail = document.createElement('span');
            const peer = people.get(String(row.peer_profile_id));
            detail.textContent = [peer ? 'With ' + peer : '', stateOf(row)].filter(Boolean).join(' · ');
            open.append(name, detail);
            open.addEventListener('click', () => openCase(row.id, null, open));
            const item = document.createElement('li');
            item.append(open);
            items.append(item);
          }
        };
        addRows(first.rows, names);
        list.replaceChildren(heading, items);
        const feedback = document.createElement('p');
        feedback.setAttribute('role', 'status');
        if (first.more) {
          let offset = pageSize;
          const moreRows = button('More collaborations', async () => {
            const next = await readCollaborations(offset);
            const people = await peerNames(next.rows);
            if (stale()) return;
            const at = items.children.length;
            addRows(next.rows, people);
            offset += pageSize;
            if (!next.more) moreRows.remove();
            items.children[at]?.querySelector('button')?.focus();
          }, list, feedback);
        }
        const saved = eligible && savedIdea();
        if (saved) {
          const idea = document.createElement('p');
          idea.className = 'collab-saved';
          idea.textContent = 'Saved idea: ' + recipes[saved].title;
          list.append(idea);
          button('Revisit', () => revisit(recipes[saved].prompt), idea, feedback);
          button('Forget', async () => { saveIdea(null); await refreshList(); }, idea, feedback);
        }
        list.append(feedback);
        list.hidden = !items.children.length && !saved;
      } catch { /* You keeps what it last showed. */ }
    }
    function showList() {
      listWanted = true;
      refreshList();
    }

    function renderFollowOnPlanner(row, outcome, body, feedback) {
      const recipe = document.createElement('select');
      for (const [key, option] of Object.entries(recipes)) {
        if (key !== row.recipe) recipe.add(new Option(option.title, key));
      }
      const label = document.createElement('label');
      label.textContent = 'New follow-on objective ';
      label.append(recipe);
      const proposal = document.createElement('div');
      recipe.addEventListener('change', () => proposal.replaceChildren());
      body.append(label);
      button('Plan a distinct follow-on collaboration', async () => {
        const key = recipe.value;
        const result = await client.rpc('hpoe_candidates', { p_actor: accountId });
        if (!current() || !proposal.isConnected || key !== recipe.value) return;
        if (result.error) throw Error('Collaborators unavailable');
        const candidates = result.data.filter(peer => peer.profile_id !== row.peer_profile_id);
        let candidate;
        let plan;
        for (const peer of candidates) {
          const possible = composeFollowOn(key, getProfile()?.skills, [peer], root.HPOECompose?.compose);
          if (possible?.team.length === 2 && !possible.missing.capabilities.length) {
            candidate = peer;
            plan = possible;
            break;
          }
        }
        proposal.replaceChildren();
        if (!plan) {
          feedback.textContent = 'No eligible connection formed a complementary pair for this objective.';
          return;
        }
        const own = plan.team.find(person => person.id === 'self');
        const peer = plan.team.find(person => person.id === candidate.profile_id);
        const explanation = document.createElement('p');
        explanation.textContent = 'You could contribute ' + own.capabilities.join(', ') + '. ' +
          (candidate.name || 'Your connection') + ' lists ' + peer.capabilities.join(', ') +
          '. First action: ' + recipes[key].first +
          ' Still to verify: ' + plan.missing.resources.join(', ') +
          '. The invitation shares the objective only. Reuse requires separate authorization after acceptance.';
        proposal.append(explanation);
        button('Send this follow-on invitation', () => write(row.id, client.rpc('hpoe_invite_follow_on', {
          p_source: row.id, p_proposal: outcome.proposal_id, p_profile_id: peer.id, p_recipe: key
        })), proposal, feedback);
      }, body, feedback);
      body.append(proposal);
    }

    function renderOutcomeTransfer(row, outcome, view) {
      const disclosure = document.createElement('details');
      const summary = document.createElement('summary');
      summary.textContent = 'Reuse across collaborations';
      const body = document.createElement('div');
      disclosure.append(summary, body);
      view.append(disclosure);

      const scope = (recipe, date) => {
        const title = recipes[recipe]?.title || 'Follow-on collaboration';
        const created = new Date(date);
        return Number.isFinite(created.getTime()) ? title + ' · ' + created.toLocaleString() : title;
      };
      disclosure.addEventListener('toggle', async () => {
        if (!disclosure.open || !current()) return;
        const feedback = document.createElement('p');
        feedback.setAttribute('role', 'status');
        feedback.textContent = 'Checking reuse permissions…';
        body.replaceChildren(feedback);
        try {
          const [transfers, targets] = await Promise.all([
            client.rpc('hpoe_my_outcome_transfers', { p_collaboration: row.id }),
            eligible && outcome?.confirmed
              ? client.rpc('hpoe_outcome_transfer_targets', { p_source: row.id }) : { data: [] }
          ]);
          if (!current() || !body.isConnected || !disclosure.open || !feedback.isConnected) return;
          if (transfers.error || targets.error) throw Error('Reuse permissions unavailable');
          const copy = (text, parent = body) => {
            const line = document.createElement('p');
            line.textContent = text;
            parent.append(line);
          };
          feedback.textContent = '';
          if (!transfers.data.length && !targets.data.length) copy('No authorized reuse is available for this collaboration.');
          const references = scopedTransferReferences(row.id, transfers.data);
          if (references.length) {
            const plan = composeFollowOn(row.recipe, getProfile()?.skills, [], root.HPOECompose?.compose, references, row.id);
            copy('Review each authorized prior outcome for this objective. Confirm practical availability before relying on it.');
            if (plan?.authorizedReferences.length && plan.missing.capabilities.length) {
              copy('Capabilities still to check: ' + plan.missing.capabilities.join(', ') + '.');
            }
          }
          for (const transfer of transfers.data) {
            const outgoing = transfer.direction === 'outgoing';
            const active = Date.parse(transfer.expires_at) > Date.now();
            const change = action => write(row.id, client.rpc('hpoe_change_outcome_transfer', {
              p_transfer: transfer.transfer_id, p_action: action
            }));
            const title = outgoing ? 'Reuse in ' + scope(transfer.target_recipe, transfer.target_created_at)
              : (transfer.outcome_kind === 'asset' ? 'Authorized asset: ' : 'Authorized capability: ') + transfer.description;
            const grant = document.createElement('section');
            grant.setAttribute('aria-label', title);
            const heading = document.createElement('h4');
            heading.textContent = title;
            grant.append(heading);
            body.append(grant);
            if (outgoing) {
              const waitingForAcceptance = transfer.target_accepted === false;
              copy(!active ? 'Permission expired.' : transfer.source_confirmed
                ? 'Both source collaborators authorized reuse.' : waitingForAcceptance
                  ? 'Waiting for the follow-on invitation to be accepted.'
                  : 'Waiting for the other source collaborator to authorize reuse.', grant);
              if (eligible && active && !waitingForAcceptance && !transfer.source_confirmed && !transfer.own_proposal) {
                button('Authorize reuse in this collaboration', () => change('confirm'), grant, feedback);
              }
            } else {
              if (transfer.joint_reuse) copy('Both members reported using this outcome here.', grant);
              else if (transfer.own_reuse) copy('You reported using this outcome here.', grant);
              else if (eligible && row.jointly_confirmed) button('Report reuse in this collaboration', () => change('report_reuse'), grant, feedback);
            }
            button('Withdraw this reuse permission', () => change('withdraw'), grant, feedback);
          }
          if (targets.data.length) {
            copy('Choose an accepted follow-on collaboration. Both source collaborators must authorize sharing with its members. Permission expires after 30 days and can be withdrawn.');
            const label = document.createElement('label');
            label.textContent = 'Follow-on collaboration ';
            const select = document.createElement('select');
            select.add(new Option('Choose a collaboration', ''));
            for (const target of targets.data) select.add(new Option(scope(target.recipe, target.created_at), target.target_id));
            label.append(select);
            body.append(label);
            button('Propose reuse for the selected collaboration', () => {
              if (!select.value) {
                feedback.textContent = 'Choose a follow-on collaboration.';
                select.focus();
                return;
              }
              return write(row.id, client.rpc('hpoe_propose_outcome_transfer', {
                p_source: row.id, p_proposal: outcome.proposal_id, p_target: select.value
              }));
            }, body, feedback);
          }
          if (eligible && outcome?.confirmed && root.HPOECompose?.compose) renderFollowOnPlanner(row, outcome, body, feedback);
        } catch {
          if (current() && feedback.isConnected) feedback.textContent = 'Reuse permissions are unavailable.';
        }
      });
    }

    function renderOutcome(row, outcome, view) {
      const disclosure = document.createElement('details');
      const summary = document.createElement('summary');
      summary.textContent = 'What came out of this collaboration?';
      disclosure.append(summary);
      view.append(disclosure);
      const addText = text => {
        const line = document.createElement('p');
        line.textContent = text;
        disclosure.append(line);
      };
      const change = (action, fields = {}) => write(row.id, client.rpc('hpoe_change_reusable_outcome', {
        p_collaboration: row.id, p_action: action, ...fields
      }));
      const feedback = document.createElement('p');
      feedback.setAttribute('role', 'status');
      // The controls Home and Inbox can open this form on (see renderPage).
      const controls = { disclosure, propose: null, confirm: null, reuse: null };
      outcomeControls = controls;
      if (outcome) {
        addText((outcome.kind === 'asset' ? 'Reusable asset: ' : 'Capability practiced: ') + outcome.description);
        addText(outcome.confirmed ? 'Both members confirmed this and agreed to reuse it together.'
          : 'One member reported this and proposed reusing it together.');
        if (eligible && !outcome.confirmed && !outcome.own_proposal) {
          controls.confirm = button('Confirm outcome and agree to reuse together', () =>
            change('confirm', { p_proposal: outcome.proposal_id }), disclosure, feedback);
        }
        if (outcome.confirmed) {
          if (outcome.joint_reuse) addText('Both members reported using this outcome in a follow-up action.');
          else if (outcome.own_reuse) addText('You reported using this outcome in a follow-up action.');
          else if (eligible) controls.reuse = button('Report that we reused this outcome', () =>
            change('report_reuse', { p_proposal: outcome.proposal_id }), disclosure, feedback);
        }
        button('Withdraw this outcome', () => change('withdraw'), disclosure, feedback);
      } else if (eligible) {
        addText('Only the two of you can see this report. Propose only an outcome you agree to reuse together. Leave out personal or sensitive information.');
        const kindLabel = document.createElement('label');
        kindLabel.textContent = 'Outcome type ';
        const kind = document.createElement('select');
        for (const [value, label] of [['asset', 'Reusable asset'], ['capability', 'Capability practiced']]) {
          kind.add(new Option(label, value));
        }
        kindLabel.append(kind);
        const descriptionLabel = document.createElement('label');
        descriptionLabel.textContent = 'Short description ';
        const description = document.createElement('input');
        description.required = true;
        description.maxLength = 180;
        descriptionLabel.append(description);
        disclosure.append(kindLabel, descriptionLabel);
        controls.propose = description;
        button('Propose for shared reuse', () => {
          if (!description.value.trim()) {
            feedback.textContent = 'Enter a short description of the outcome.';
            description.focus();
            return;
          }
          return change('propose', { p_kind: kind.value, p_description: description.value.trim() });
        }, disclosure, feedback);
      }
      disclosure.append(feedback);
    }

    function renderScopedDiscovery(row, parent) {
      root.addEventListener('profile-loaded', onFocus);
      const panel = document.createElement('details');
      const summary = document.createElement('summary');
      summary.textContent = 'Shared development plan';
      const view = document.createElement('div');
      const feedback = document.createElement('p');
      feedback.setAttribute('role', 'status');
      panel.append(summary, view, feedback);
      parent.append(panel);
      let lastRead = 0;
      let reading = false;
      let editing = false;
      const open = () => current() && page.open && panel.isConnected && panel.open;
      const copy = (text, target = view) => {
        const line = document.createElement('p');
        line.textContent = text;
        target.append(line);
      };
      const change = async (action, snapshot, fields = {}) => {
        const result = await client.rpc('hpoe_change_discovery_input', {
          p_collaboration: row.id, p_action: action, p_revision: snapshot?.revision || null, ...fields
        });
        if (result.error) throw Error('Shared plan action failed');
        editing = false;
        await load(true);
      };
      async function load(force = false) {
        if (!open() || reading || (!force && (editing || Date.now() - lastRead < 1000))) return;
        reading = true;
        lastRead = Date.now();
        try {
          const result = await client.rpc('hpoe_get_discovery_input', { p_collaboration: row.id });
          if (!open()) return;
          if (result.error) throw Error('Shared plan unavailable');
          const snapshot = result.data?.[0];
          let plan = null;
          let candidates = [];
          if (snapshot?.approved_at && eligible && enrolled) {
            const peers = await client.rpc('hpoe_candidates', { p_actor: accountId });
            if (!open()) return;
            candidates = peers.data || [];
            plan = composeScopedDiscovery(row.id, snapshot, candidates, root.HPOECompose.compose);
          }
          view.replaceChildren();
          feedback.textContent = '';
          if (!snapshot) {
            copy('Share a proposed sequence with this collaborator. You both review it before the planner uses it.');
            if (eligible && enrolled) button('Write a shared plan', () => edit(snapshot), view, feedback);
            return;
          }
          if (!snapshot.input) {
            copy('The stored plan is unavailable. You can still withdraw it without removing the collaboration.');
            if (eligible && enrolled) button('Write a new shared plan', () => edit(null), view, feedback);
            button('Withdraw the shared plan', () => change('withdraw', snapshot), view, feedback);
            return;
          }
          const staged = snapshot.input;
          copy(staged.aspiration);
          copy('Outputs to try: ' + staged.outputs.join(', ') + '.');
          copy('Capabilities and resources to check: ' + [...staged.capabilities, ...staged.resources].join(', ') + '.');
          if (staged.availableResources.length) copy('Resources proposed as available: ' + staged.availableResources.join(', ') + '.');
          if (snapshot.scoped_outcomes?.length) copy('Authorized prior evidence to check: ' + snapshot.scoped_outcomes.map(item => item.kind).join(', ') + '.');
          for (const step of staged.steps) {
            const estimates = [step.minutes === undefined ? null : step.minutes + ' minutes',
              step.cost === undefined ? null : 'cost estimate ' + step.cost].filter(Boolean);
            copy(step.action + ' → ' + step.produces + ' (needs ' +
              [...step.requires, ...step.capabilities].join(', ') +
              (estimates.length ? '; ' + estimates.join(', ') : '') + ').');
          }
          const limits = Object.entries(staged.constraints).map(([key, value]) =>
            ({ maxMinutes: 'Minutes', maxCost: 'Cost', maxParticipants: 'Participants' }[key]) + ': ' + value);
          if (limits.length) copy('Limits: ' + limits.join(', ') + '.');
          if (plan) {
            copy(plan.firstAction.action + ': ' + plan.firstAction.item);
            if (plan.development?.steps.length) copy('Proposed sequence: ' + plan.development.steps.map(step => step.action).join(' → '));
            if (plan.development?.missingOutputs.length) copy('Still unresolved: ' + plan.development.missingOutputs.join(', ') + '.');
            for (const member of plan.team) {
              const name = member.id === 'self' ? 'You' : member.id === 'partner' ? 'Current collaborator'
                : candidates.find(peer => peer.profile_id === member.id)?.name || 'An eligible connection';
              if (member.capabilities.length) copy(name + ' lists ' + member.capabilities.join(', ') + '.');
            }
            copy('Confirm resource availability and participant interest before acting.');
          } else if (snapshot.approved_at) copy('No bounded plan could be composed from the current inputs.');
          else copy('Waiting for the other member to approve this exact plan.');

          if (eligible && enrolled && !snapshot.approved_at && !snapshot.own_input) {
            button('Approve this plan revision', () => change('approve', snapshot), view, feedback);
          }
          if (eligible && enrolled && snapshot.own_input) button('Edit the shared plan', () => edit(snapshot), view, feedback);
          button('Withdraw the shared plan', () => change('withdraw', snapshot), view, feedback);
        } catch {
          if (open()) {
            view.replaceChildren();
            feedback.textContent = 'Shared planning is unavailable.';
          }
        } finally {
          reading = false;
        }
      }

      async function edit(snapshot) {
        editing = true;
        view.replaceChildren();
        const input = snapshot?.input || {};
        const field = (labelText, value = '', parent = view, type = 'text') => {
          const label = document.createElement('label');
          label.textContent = labelText + ' ';
          const control = document.createElement('input');
          control.type = type;
          if (type === 'number') { control.min = '0'; control.step = 'any'; }
          else control.maxLength = 240;
          control.value = value;
          label.append(control);
          parent.append(label, document.createElement('br'));
          return control;
        };
        const split = value => [...new Set(value.split(',').map(term => term.trim()).filter(Boolean))];
        const aspiration = field('Shared idea', input.aspiration);
        const outputs = field('Outputs to try, separated by commas', input.outputs?.join(', '));
        const capabilities = field('Required capabilities, separated by commas', input.capabilities?.join(', '));
        const resources = field('Resources to check, separated by commas', input.resources?.join(', '));
        const available = field('Resources you can attest are available', input.availableResources?.join(', '));
        const maxMinutes = field('Time limit in minutes', input.constraints?.maxMinutes, view, 'number');
        const maxCost = field('Cost limit in your agreed currency', input.constraints?.maxCost, view, 'number');
        const maxPeople = field('Maximum team size (1 to 4)', input.constraints?.maxParticipants, view, 'number');
        const steps = [];
        const stepList = document.createElement('div');
        view.append(stepList);
        const appendStep = (step = {}) => {
          const group = document.createElement('fieldset');
          const heading = document.createElement('legend');
          heading.textContent = 'Proposed action ' + (steps.length + 1);
          group.append(heading);
          const fields = {
            action: field('Action', step.action, group),
            produces: field('Proposed output', step.produces, group),
            requires: field('Resources needed', step.requires?.join(', '), group),
            capabilities: field('Capabilities needed', step.capabilities?.join(', '), group),
            minutes: field('Estimated minutes', step.minutes, group, 'number'),
            cost: field('Estimated cost', step.cost, group, 'number')
          };
          steps.push(fields);
          stepList.append(group);
        };
        (input.steps?.length ? input.steps : [{}]).forEach(appendStep);
        const addStep = document.createElement('button');
        addStep.type = 'button';
        addStep.textContent = 'Add a proposed action';
        addStep.addEventListener('click', () => {
          appendStep();
          if (steps.length >= 4) addStep.disabled = true;
          steps.at(-1).action.focus();
        });
        addStep.disabled = steps.length >= 4;
        view.append(addStep);
        const outcomeFields = [];
        if (root.HPOEOutcomeTransfer === true) {
          const transfers = await client.rpc('hpoe_my_outcome_transfers', { p_collaboration: row.id });
          if (!open() || !editing) return;
          const incoming = (transfers.data || []).filter(item => item.direction === 'incoming' &&
            item.source_confirmed && item.target_scope === row.id).slice(0, 12);
          for (const item of incoming) {
            const alias = snapshot?.scoped_outcomes?.find(resource => resource.transferId === item.transfer_id)?.kind;
            outcomeFields.push({ transferId: item.transfer_id,
              input: field('Resource label for prior evidence: ' + item.description, alias) });
          }
        }
        copy('Share only details you and this collaborator may use. Commas separate lists. A new revision needs fresh approval.');
        const numeric = fields => Object.fromEntries(Object.entries(fields)
          .filter(([, field]) => field.value !== '').map(([key, field]) => [key, Number(field.value)]));
        button('Publish for review', () => change('publish', snapshot, {
          p_expires: new Date(Date.now() + 7 * 86400000).toISOString(),
          p_input: {
            aspiration: aspiration.value.trim(), outputs: split(outputs.value),
            capabilities: split(capabilities.value), resources: split(resources.value),
            availableResources: split(available.value),
            constraints: numeric({ maxMinutes, maxCost, maxParticipants: maxPeople }),
            steps: steps.filter(fields => fields.action.value.trim()).map(fields => ({
              action: fields.action.value.trim(), produces: fields.produces.value.trim(),
              requires: split(fields.requires.value), capabilities: split(fields.capabilities.value),
              ...numeric({ minutes: fields.minutes, cost: fields.cost })
            })),
            outcomeResources: outcomeFields.filter(field => field.input.value.trim()).map(field => ({
              kind: field.input.value.trim(), transferId: field.transferId
            }))
          }
        }), view, feedback);
        button('Cancel editing', () => { editing = false; return load(true); }, view, feedback);
        aspiration.focus();
      }

      panel.addEventListener('toggle', () => {
        if (!open()) {
          editing = false;
          if (openDiscoveryPanel === panel) {
            openDiscoveryPanel = undefined;
            refreshDiscovery = undefined;
            if (panel.isConnected) openDiscoveryScope = undefined;
          }
          return;
        }
        if (openDiscoveryPanel && openDiscoveryPanel !== panel) openDiscoveryPanel.open = false;
        openDiscoveryPanel = panel;
        openDiscoveryScope = row.id;
        refreshDiscovery = () => load();
        load(true);
      });
      if (page.open && openDiscoveryScope === row.id) { parent.open = true; panel.open = true; }
    }

    function renderAspirationPlanner() {
      const disclosure = document.createElement('details');
      const summary = document.createElement('summary');
      summary.textContent = 'Plan a new idea';
      disclosure.append(summary);
      content.append(disclosure);
      const field = (labelText, maxLength) => {
        const label = document.createElement('label');
        label.textContent = labelText + ' ';
        const input = document.createElement('input');
        input.maxLength = maxLength;
        label.append(input);
        disclosure.append(label);
        return input;
      };
      const goal = field('What would you like to do?', 180);
      const capabilities = field('Capabilities you think it needs, separated by commas', 240);
      const resources = field('Resources to check, separated by commas (optional)', 240);
      const output = document.createElement('div');
      output.setAttribute('role', 'status');
      const list = value => [...new Set(value.toLowerCase().split(',').map(term => term.trim()).filter(Boolean))].slice(0, 12);
      button('Find a first step', async () => {
        const description = goal.value.trim();
        const gaps = list(capabilities.value);
        const resourceNeeds = list(resources.value);
        output.replaceChildren();
        if (!description || !gaps.length) {
          output.textContent = 'Enter an idea and at least one capability to check.';
          (description ? capabilities : goal).focus();
          return;
        }
        if (!await updateAvailability() || !eligible || !enrolled || !current()) return;
        const result = await client.rpc('hpoe_candidates', { p_actor: accountId });
        if (!current() || !output.isConnected) return;
        if (result.error) throw Error('Planning candidates unavailable');
        if (description !== goal.value.trim() || gaps.join(',') !== list(capabilities.value).join(',') ||
            resourceNeeds.join(',') !== list(resources.value).join(',')) return;
        const candidates = result.data || [];
        const plan = root.HPOECompose.compose({
          objective: { id: 'local-aspiration', kind: 'aspiration', shared: true, description,
            capabilityGaps: gaps, resources: resourceNeeds },
          participants: [
            { id: 'self', shared: true, capabilities: [...skills(getProfile()?.skills)] },
            ...candidates.map(peer => ({ id: peer.profile_id, shared: true, capabilities: [...skills(peer.skills)] }))
          ]
        }, { enabled: true });
        const line = text => {
          const p = document.createElement('p');
          p.textContent = text;
          output.append(p);
        };
        line(plan.firstAction.action + ': ' + plan.firstAction.item);
        if (plan.team.length) {
          for (const member of plan.team) {
            const name = member.id === 'self' ? 'You' : candidates.find(peer => peer.profile_id === member.id)?.name || 'An eligible connection';
            line(name + ' lists ' + member.capabilities.join(', ') + '.');
          }
          line('Check interest and availability before making plans.');
        }
        if (plan.missing.capabilities.length) line('Capabilities to find: ' + plan.missing.capabilities.join(', ') + '.');
        if (plan.missing.resources.length) line('Resources to verify: ' + plan.missing.resources.join(', ') + '.');
      }, disclosure, output);
      disclosure.append(output);
      for (const input of [goal, capabilities, resources]) {
        input.addEventListener('input', () => output.replaceChildren());
      }
    }

    // Settings: joining, leaving, planning and local support. Collaborations
    // themselves are in You.
    async function refresh() {
      if (!current()) return;
      status.textContent = 'Checking collaboration options…';
      const opt = await client.from('hpoe_opt_in').select('user_id').eq('user_id', accountId).maybeSingle();
      if (!current()) return;
      if (opt.error) throw opt.error;
      content.replaceChildren();
      status.textContent = '';
      if (!opt.data) {
        paragraph('Opt in to explore ideas with connections who also opt in. Your listed skills can help suggest a collaborator. Joining is optional and your draft stays in this tab. Leaving deletes shared collaboration records for both members.');
        if (eligible) button('Opt in to collaboration', () => writeMembership(client.from('hpoe_opt_in').insert({ user_id: accountId })));
        return;
      }
      if (!eligible) {
        paragraph('New collaboration actions are paused for this account.');
        leaveButton();
        return;
      }
      if (root.HPOEStructuredDiscovery === true && enrolled && root.HPOECompose?.compose) {
        renderAspirationPlanner();
      }
      paragraph('Type an idea on Home to explore a community garden, coding workshop, or local resource guide.');
      if (enrolled && root.HPOESyntheticPilot === true) {
        paragraph('AI experiment: fictional participants only. No member details are sent. Results are hypothetical, not verified opportunities.');
        const output = document.createElement('div');
        output.setAttribute('role', 'status');
        button('Generate a fictional development chain', async () => {
          if (!await updateAvailability() || !eligible || !enrolled || !current()) return;
          output.textContent = 'Generating a fictional example…';
          const result = await client.functions.invoke('hpoe-synthesize', { body: { operation: 'synthetic' } });
          if (!current() || !eligible || !enrolled || !output.isConnected) return;
          output.replaceChildren();
          if (result.error) {
            output.textContent = 'AI generation is unavailable or today’s limit has been reached. Existing collaboration tools remain available.';
            return;
          }
          const p = result.data?.proposal;
          const fields = [['title', 'Example'], ['firstAction', 'First action'], ['capability', 'Capability to practice'], ['outputAsset', 'Reusable output'], ['nextOpportunity', 'Next opportunity'], ['constraints', 'Constraints']];
          if (result.data?.synthetic !== true || result.data?.verified !== false || !p ||
              !fields.every(([key]) => typeof p[key] === 'string') ||
              p.outputAsset !== p.nextInputAsset || p.capability !== p.nextUsesCapability) {
            output.textContent = 'The AI response could not be validated.';
            return;
          }
          for (const [key, name] of fields) {
            const line = document.createElement('p');
            line.textContent = name + ': ' + p[key];
            output.append(line);
          }
        });
        content.append(output);
      }

      leaveButton();
    }

    async function leave() {
      const result = await client.from('hpoe_opt_in').delete().eq('user_id', accountId);
      if (result.error) throw result.error;
      try { saveIdea(null); } catch { /* Withdrawal still took effect on the server. */ }
      hidePage();
      await writeMembership(result);
    }
    function leaveButton() {
      dangerButton('Leave collaborations and delete my records',
        'This deletes your shared collaboration records, for you and for the people you were working with. It can’t be undone.',
        'Yes, leave and delete', leave);
    }
    function openSettings() {
      root.SettingsModal?.open?.();
      details.open = true; // the toggle handler refreshes
      label.focus();
    }

    async function explore(idea, slot, stillCurrent, searchInstead) {
      const relevant = relevantRecipes(idea);
      if (relevant.length !== 1 || !current()) return false;
      const recipe = relevant[0][1];
      const available = await updateAvailability();
      if (!stillCurrent() || !current()) return false;
      const canCollaborate = available && eligible;
      const [result, externalRows] = await Promise.all([
        canCollaborate && enrolled ? client.rpc('hpoe_candidates', { p_actor: accountId }) : Promise.resolve({}),
        loadExternalResources()
      ]);
      if (!current() || !stillCurrent()) return true;
      const candidates = result.error ? [] : (result.data || []);
      const match = propose(idea, getProfile()?.skills, candidates);
      const card = document.createElement('article');
      card.className = 'home-possibility';
      const copy = (tag, value, className = '') => {
        const node = document.createElement(tag);
        node.className = className;
        node.textContent = value;
        card.append(node);
        return node;
      };
      if (match) {
        copy('p', 'Collaboration proposal', 'home-possibility-label');
        copy('h3', match.recipe.title);
        copy('p', 'You list ' + match.ownMatch + '. ' + (match.peer.name || 'Your connection') +
          ' lists ' + match.peerMatch + '.');
        copy('p', match.recipe.missing, 'home-muted');
        copy('p', match.recipe.first);
        const feedback = document.createElement('p');
        feedback.className = 'home-muted';
        feedback.setAttribute('role', 'status');
        const invite = button('Invite ' + (match.peer.name || 'your connection') + ' to explore', async () => {
          if (!stillCurrent()) return;
          const sent = await client.rpc('hpoe_invite', {
            p_actor: accountId, p_profile_id: match.peer.profile_id, p_recipe: match.key
          });
          if (sent.error) throw sent.error;
          if (!current() || !stillCurrent()) return;
          card.replaceChildren();
          copy('p', 'Invitation sent. You can withdraw it under Your collaborations, in You.');
          const settingsButton = button('See your collaborations', async () => {
            root.AppNav?.go?.('you');
            listWanted = true;
            await refreshList();
            list.querySelector('h2')?.focus();
          }, card);
          settingsButton.focus();
          await updateAvailability();
          refreshList();
        }, card, feedback);
        card.append(feedback);
        invite.className = 'home-action';
      } else {
        const compose = canCollaborate && enrolled && root.HPOECompositionalPilot === true
          ? root.HPOECompose?.compose : undefined;
        const plan = starterPlan(idea, getProfile()?.skills, candidates, compose);
        const feedback = copy('p', '', 'home-muted');
        feedback.setAttribute('role', 'status');
        renderStarter(card, copy, plan, stillCurrent, searchInstead, feedback, externalResources(recipe, externalRows), canCollaborate);
      }
      if (match) addSearchAlternative(card, searchInstead);
      slot.replaceChildren(card);
      return true;
    }

    function renderStarter(card, copy, plan, stillCurrent, searchInstead, feedback, external, canCollaborate) {
      const { recipe, coverage, unresolved, resources, first } = plan;
      copy('p', 'Starter plan', 'home-possibility-label');
      copy('h3', recipe.title);
      copy('p', 'Start with a small step you can take yourself. No collaborator or resource is confirmed.');
      copy('h4', 'First action');
      copy('p', first);
      const planDetails = document.createElement('details');
      const summary = document.createElement('summary');
      summary.textContent = 'See the plan and what’s needed';
      planDetails.append(summary);
      const needs = document.createElement('ul');
      for (const text of [
        ...coverage.map(role => role.label + ': ' + (role.own ? 'listed on your profile' :
          role.connection ? 'listed by an eligible connection, availability unknown' : 'still needed')),
        'Resources to verify: ' + resources.join(', ') + '.',
        ...recipe.steps
      ]) {
        const item = document.createElement('li');
        item.textContent = text;
        needs.append(item);
      }
      planDetails.append(needs);
      card.append(planDetails);
      for (const role of unresolved) {
        addSearchAlternative(planDetails, () => searchInstead(role.query, 'people'), 'Find people with ' + role.label.toLowerCase() + ' skills');
      }
      addSearchAlternative(planDetails, () => searchInstead(recipe.searchResource, 'resources'), 'Find relevant organizations and opportunities');
      if (external.length) {
        const externalHeading = document.createElement('h4');
        externalHeading.textContent = 'Reviewed community starting point';
        planDetails.append(externalHeading);
        for (const item of external) {
          const link = document.createElement('a');
          link.className = 'home-link';
          link.href = item.url;
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          link.textContent = item.title + ' — ' + item.organization + ' (provider details; confirm availability)';
          planDetails.append(link);
        }
      } else {
        const noExternal = document.createElement('p');
        noExternal.className = 'home-muted';
        noExternal.textContent = 'No recently reviewed external listing matched this idea. Check the provider directly before making plans.';
        planDetails.append(noExternal);
      }
      if (canCollaborate && !enrolled) button('Open collaboration settings', openSettings, planDetails, feedback);
      const draft = button('Open editable project draft', () => {
        if (!stillCurrent() || typeof root.showEnhancedProjectCreation !== 'function') throw Error('Draft form unavailable');
        return root.showEnhancedProjectCreation({
          title: recipe.title,
          requiredSkills: recipe.roleLabels,
          description: [
            'Proposed first action: ' + first,
            'Objective: ' + recipe.title,
            ...coverage.map(role => role.label + ': ' + (role.own ? 'listed on your profile' : role.connection ? 'listed by an eligible connection; availability unconfirmed' : 'still needed')),
            'Roles to confirm: ' + recipe.roleLabels.join(', '),
            'Resources to verify: ' + resources.join(', '),
            ...recipe.steps
          ].join('\n')
        });
      }, card, feedback);
      draft.className = 'home-action';
      if (canCollaborate) button('Save idea for later', async () => {
        if (!stillCurrent()) return;
        saveIdea(plan.key);
        feedback.textContent = 'Saved in this browser. Revisit it under Your collaborations, in You.';
        refreshList();
      }, card, feedback);
      card.append(feedback);
    }

    function addSearchAlternative(target, action, title = 'Search existing listings') {
      const search = document.createElement('button');
      search.type = 'button';
      search.className = 'home-link';
      search.textContent = title;
      search.addEventListener('click', () => action());
      target.append(search);
    }

    details.addEventListener('toggle', () => {
      if (!details.open || !current() || busy) return;
      busy = true;
      updateAvailability().then(() => refresh()).catch(() => {
        if (current()) status.textContent = 'Collaboration options are unavailable. Close and reopen to retry.';
      }).finally(() => { busy = false; });
    });
    return { explore, showList };
  }

  // Read-only: the display title of a collaboration recipe (used by the Daily Brief).
  function recipeTitle(key) {
    return Object.prototype.hasOwnProperty.call(recipes, key) ? recipes[key].title : null;
  }

  // Close the open collaboration (sign-out, another account, a rebuilt Home).
  function closePage() {
    root.document?.querySelectorAll?.('.collab-page').forEach(page => page.remove());
  }

  // Home and Inbox -> one collaboration, on its own page over that screen. The
  // action itself is taken with the existing controls (hpoe_advance,
  // hpoe_change_reusable_outcome), under the same consent checks. If Home has
  // not mounted collaboration yet, it opens once it does.
  // options.focus: 'propose' | 'confirm' | 'reuse' opens the outcome form on
  // that control (otherwise the collaboration's title). options.opener: the
  // button pressed, which gets focus back when the page closes.
  function openCollaboration(id, options = {}) {
    if (id == null || id === '') return false;
    const request = { id: String(id), focus: options?.focus || null, opener: options?.opener || null, at: Date.now() };
    root.__hpoePendingOpen = request;
    try {
      root.dispatchEvent?.(new CustomEvent('hpoe-open-collaboration', { detail: request }));
    } catch { /* the panel picks up the pending id when it mounts */ }
    return true;
  }

  const engine = Object.freeze({ propose, starterPlan, externalResources, outcomeFollowUp, scopedTransferReferences, composeFollowOn, composeScopedDiscovery, recipeTitle, openCollaboration, closePage, mount });
  if (typeof module !== 'undefined' && module.exports) module.exports = engine;
  else root.HPOECollaboration = engine;
})(globalThis);
