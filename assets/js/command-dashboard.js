/**
 * ================================================================
 * COMMAND DASHBOARD — Unified Tier Control Surface (Desktop)
 * ================================================================
 *
 * Exposed as: window.CommandDashboard
 *
 * SECTIONS:
 *   1. Unified Tier Controller   — switches tier, updates graph + dashboard
 *   2. Asset Summary             — tier-aware stats from in-memory graph data
 *   3. Intelligence Cards        — delegates to window.generateDailyBrief()
 *   4. Your Resources            — people/projects/skills with "Show in Graph"
 *
 * DATA SOURCES (no new DB schema, reuse window.supabase patterns):
 *   - window.synapseCore.nodes / links  (already loaded by synapse)
 *   - window.generateDailyBrief()       (existing intelligence engine)
 *
 * TIER MAPPING:
 *   Tier 1 → personal (direct connections, 1-hop)
 *   Tier 2 → extended (2-hop network, bridges)
 *   Tier 3 → ecosystem (full network)
 * ================================================================
 */

window.CommandDashboard = (() => {
  'use strict';

  /* ── Tier metadata ─────────────────────────────────────────── */
  const TIER_META = {
    1: {
      label: 'You',
      desc:  'Direct connections only. This is your network.',
      statsLabel: 'Your Network',
      // The Skills tab keeps its original 'themes' key (data-resource).
      resourcesLabel: {
        people:        'Your People',
        // Explore opens here: these lists are the community's, with the
        // member's own projects first and marked "Yours".
        projects:      'Projects',
        themes:        'Skills in the community',
        organizations: 'Organizations',
        opportunities: 'Opportunities',
      },
      briefSections: ['your_pattern', 'opportunities_for_you'],
    },
    2: {
      label: 'Nearby',
      desc:  'People and projects connected to your network.',
      statsLabel: 'Nearby Network',
      resourcesLabel: {
        people:        'Nearby People',
        projects:      'Nearby Projects',
        themes:        'Skills in the community',
        organizations: 'Organizations',
        opportunities: 'Nearby Opportunities',
      },
      briefSections: ['people_worth_knowing', 'signals_moving', 'opportunities_for_you'],
    },
    3: {
      label: 'Everyone',
      desc:  'The wider community. Discover patterns and possibilities.',
      statsLabel: 'Everyone',
      resourcesLabel: {
        people:        'Everyone',
        projects:      'All Projects',
        themes:        'Skills in the community',
        organizations: 'All Organizations',
        opportunities: 'All Opportunities',
      },
      briefSections: ['people_worth_knowing', 'opportunities_for_you', 'signals_moving'],
    },
  };

  const STUB_ORGANIZATIONS = [
    { id: 'org-stub-1', name: 'CharlestonHacks',    isStub: true },
    { id: 'org-stub-2', name: 'Charleston Tech',    isStub: true },
    { id: 'org-stub-3', name: 'SC Launch',          isStub: true },
    { id: 'org-stub-4', name: 'Coastal Innovation', isStub: true },
  ];

  /* ── Brief engine loader (mirrors start-daily-digest.js approach) ── */
  const _CD_SCRIPT_BASE = (() => {
    try {
      // Walk backwards through <script> tags to find this file's URL
      const scripts = document.querySelectorAll('script[src*="command-dashboard"]');
      const src = scripts.length ? scripts[scripts.length - 1].src : '';
      return src.replace(/\/[^/?#]+(\?[^#]*)?(#.*)?$/, '/');
    } catch (_) { return ''; }
  })();
  let _briefEnginePromise = null;

  function _loadBriefEngine() {
    if (typeof window.generateDailyBrief === 'function') {
      // Already loaded by start-daily-digest.js — wrap in resolved promise
      return Promise.resolve({ generateDailyBrief: window.generateDailyBrief });
    }
    if (!_briefEnginePromise) {
      const url = _CD_SCRIPT_BASE + 'intelligence/daily-brief-engine.js?v=met-follow-up-20261210-functional-reduction';
      _briefEnginePromise = import(url).catch(err => {
        _briefEnginePromise = null;
        throw err;
      });
    }
    return _briefEnginePromise;
  }

  /* ── Internal state ─────────────────────────────────────────── */
  // Start with the member's own network. Broader ecosystem context remains
  // available through the existing tier controls and reflection surface.
  let _currentTier = 1;
  let _userId = null;           // community.id
  let _authUserId = null;       // auth.users.id (for generateDailyBrief)
  let _activeResourceTab = 'people';
  let _addFormOpen = false;     // inline add-resource form visibility
  let _organizationCreateInFlight = false;
  let _briefCache = null;       // cache brief to avoid refetching on tab switches
  let _briefGenerating = false;
  let _enrichedDataLoadVersion = 0; // latest refresh wins when requests overlap
  // Keep People loading/error states separate for Explore directory vs Network relationships.
  let _peopleDataStatus = { explore: 'idle', network: 'idle' };
  // New state for unified dashboard UX
  let _profile = null;          // community profile for identity layer
  let _unreadMessages = 0;      // unread messages from notification system
  // Supabase-enriched sets (loaded async after init; null = not yet loaded)
  let _enrichedData = {
    acceptedPeerIds: null,       // Set<string> — accepted-only connection peer IDs
    acceptedConnections: null,   // Array<{id, name}> — accepted connection peers with names
    pendingConnections: null,    // Array<{id, name}> — pending connection peers
    directory: null,             // Array<{id, name, skills, interests}> — discoverable members (Explore → People)
    activeProjectIds: null,      // Set<string> — projects with status active/open/etc.
    // Direct Supabase data for dashboard (projects/orgs/opps no longer in graph)
    projects: null,              // Array — all projects from Supabase
    myProjectIds: null,          // Set<string> — projects the user is a member of
    organizations: null,         // Array — all organizations from Supabase
    myOrgIds: null,              // Set<string> — orgs the user belongs to
    myOrgPendingIds: null,       // Set<string> — join requests awaiting review
    opportunities: null,         // Array — all opportunities from Supabase
    skills: null,                // Array<{id, label, count}> — skills discoverable members list (Explore → Skills)
  };

  /* ── Element shortcuts ──────────────────────────────────────── */
  const $id = id => document.getElementById(id);
  const $all = sel => document.querySelectorAll(sel);
  // People means relationships in Network and the community directory
  // everywhere else (Explore).
  const _peopleView = () => (document.body.dataset.destination === 'network' ? 'network' : 'explore');

  function _removeLegacySynapseIntelligenceLaunchers() {
    ['cd-notif-btn', 'btn-notif-mobile', 'cd-report-btn'].forEach(id => {
      document.getElementById(id)?.remove();
    });
    document.querySelector('#command-dashboard > .cd-panel-footer')?.remove();
  }

  // Mixed-cache safety: an older application shell can outlive a deployment
  // while this versioned controller updates. Remove the obsolete Synapse-only
  // launch controls from that stale DOM before any handlers can be attached.
  _removeLegacySynapseIntelligenceLaunchers();

  /* ================================================================
     INITIALIZATION
     ================================================================ */

  /**
   * initialize({ userId, authUserId })
   * Call after profile-loaded on desktop.
   * userId   = community.id (used for graph queries)
   * authUserId = auth.users.id (used for generateDailyBrief)
   */
  async function initialize({ userId, authUserId, profile }) {
    _removeLegacySynapseIntelligenceLaunchers();
    _userId = userId;
    _authUserId = authUserId;

    // Render identity immediately if profile was passed
    if (profile) _renderIdentity(profile);

    // Wire all interactive controls
    _wireTierButtons();
    _wireResourceTabs();
    _wireAddButton();
    _wireExploreToggle();
    _wireAvatarClick();
    _wireAdminBtn();
    _wireBellBtn();
    // The main navigation (app-nav.js) chooses Home or Network; until it has,
    // the dashboard shows Home.
    if (!window.AppNav?.current?.()) setWorkspaceView('today');
    _wireReflectionControls();
    _wireReflectionStepper();

    if (window.ExplorerCoordinator) {
      window.ExplorerCoordinator.setActiveMode(_activeResourceTab);
      window.ExplorerCoordinator.subscribe(() => {
        _applyExplorerSelectionState();
      });
    }

    // Re-render identity if profile reloads (auth refresh / profile edit)
    window.addEventListener('profile-loaded', (e) => {
      const p = e?.detail?.profile;
      if (p) _renderIdentity(p);
    });

    // Start with the member's direct network so the first screen feels
    // personal and actionable rather than like a directory.
    await _renderAll(1);

    // Enrich status with accepted-connection + active-project data from Supabase.
    // Non-blocking: re-renders compact status once data arrives.
    _loadEnrichedData();

    // Re-render status when the graph finishes loading (counts and
    // graph-based fallback depend on graph nodes/edges being available).
    window.addEventListener('unified-network-ready', () => {
      _renderCompactStatus(_currentTier);
    }, { once: true });

    // People means the directory in Explore and relationships in Network:
    // moving between them redraws the list and its count.
    window.addEventListener('app-destination-changed', () => {
      _renderCompactStatus(_currentTier);
      if (_activeResourceTab === 'people') _renderResources(_currentTier);
    });

    console.log('[CommandDashboard] Initialized for userId:', userId);
  }

  function setWorkspaceView(view) {
    const nextView = view === 'network' ? 'network' : 'today';
    document.body.classList.toggle('buildspace-view-today', nextView === 'today');
    document.body.classList.toggle('buildspace-view-network', nextView === 'network');
    try { sessionStorage.setItem('buildspace-view', nextView); } catch (_) {}
    window.dispatchEvent(new Event('resize'));
    if (nextView === 'network') {
      // The graph was hidden in Today, so center it after the browser has
      // committed the visible layout and supplied a real SVG viewport.
      setTimeout(() => window.unifiedNetworkIntegration?.api?.centerOnCurrentUser?.(), 80);
    }
  }


  /* ================================================================
     WIRING
     ================================================================ */

  function _wireTierButtons() {
    $all('.udc-tier-btn').forEach(btn => {
      btn.addEventListener('click', async () => {
        const tier = parseInt(btn.dataset.tier, 10);
        if (tier !== _currentTier) {
          await switchTier(tier);
        }
      });
    });
  }

  // Three ways to act first. The remaining categories are still real tabs,
  // revealed by the same control at every width. A selected secondary tab
  // stays visible when the disclosure is closed (including deep links).
  let _moreCategories = false;
  function _syncResourceTabs() {
    const more = $id('ie-more-categories');
    if (more) {
      more.setAttribute('aria-expanded', String(_moreCategories));
      more.textContent = _moreCategories ? 'Less' : 'More';
      more.setAttribute('aria-label', _moreCategories ? 'Fewer categories' : 'More categories');
    }
    $all('.udc-resource-tab').forEach(tab => {
      const selected = tab.dataset.resource === _activeResourceTab;
      tab.classList.toggle('active', selected);
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
      if (tab.hasAttribute('data-secondary-category')) {
        tab.hidden = !_moreCategories && !selected;
      }
    });
    $id('udc-resource-list')?.setAttribute('aria-labelledby', `explore-tab-${_activeResourceTab}`);
  }

  function _wireResourceTabs() {
    _syncResourceTabs();
    $id('ie-more-categories')?.addEventListener('click', () => {
      _moreCategories = !_moreCategories;
      _syncResourceTabs();
    });
    window.addEventListener('user-logged-out', () => {
      _moreCategories = false;
      _syncResourceTabs();
    });
    $all('.udc-resource-tab').forEach(tab => {
      tab.addEventListener('click', () => {
        const resource = tab.dataset.resource;
        _setExploreExpanded(true);
        if (resource === _activeResourceTab) return;

        _activeResourceTab = resource;
        window.ExplorerCoordinator?.setActiveMode?.(resource);
        _syncResourceTabs();

        // Close add form when switching tabs
        _closeAddForm();
        _updateAddButtonVisibility(resource);

        _renderResources(_currentTier);
      });
      tab.addEventListener('keydown', event => {
        if (!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
        const tabs = [...$all('.udc-resource-tab')].filter(el => el.getClientRects().length);
        const index = tabs.indexOf(tab);
        const next = event.key === 'Home' ? tabs[0] : event.key === 'End' ? tabs.at(-1)
          : tabs[(index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
        event.preventDefault(); next?.focus(); next?.click();
      });
    });
  }

  /* ================================================================
     IDENTITY LAYER
     ================================================================ */

  function _displayName(profile) {
    return String(profile?.name || profile?.full_name || profile?.username || '').trim();
  }

  function _renderIdentity(profile) {
    if (!profile) return;
    _profile = profile;

    // Show admin button if user is an admin
    const adminBtn = $id('cd-admin-btn');
    if (adminBtn && typeof window.isAdminUser === 'function' && window.isAdminUser()) {
      adminBtn.style.display = '';
    }

    // Avatar: image or initials
    const img      = $id('cd-avatar-img');
    const initials = $id('cd-avatar-initials');
    if (img && profile.image_url) {
      img.src = profile.image_url;
      img.alt = '';
      img.style.display = '';
      if (initials) initials.style.display = 'none';
    } else if (initials) {
      const name  = _displayName(profile);
      const parts = name.trim().split(/\s+/);
      const abbr  = parts.length >= 2
        ? (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
        : name.slice(0, 2).toUpperCase();
      initials.textContent = abbr || '?';
      initials.style.display = '';
      if (img) img.style.display = 'none';
    }

    const profileButton = $id('cd-avatar');
    const monogram = initials && initials.style.display !== 'none' ? ` — ${initials.textContent}` : '';
    profileButton?.setAttribute('aria-label', `View your profile: ${_displayName(profile)}${monogram}`);

    // Home's heading greets the member by name (You is the profile tab).
    const nameEl = $id('cd-user-name');
    if (nameEl) nameEl.textContent = _displayName(profile) ? `Welcome, ${_displayName(profile)}` : 'Welcome';

    // Level badge with title
    const levelEl = $id('cd-level-badge');
    if (levelEl) {
      const level = profile.level || window.DailyEngagement?.state?.level || 1;
      const LEVEL_TITLES = [
        'Newcomer', 'Explorer', 'Contributor', 'Collaborator', 'Connector',
        'Catalyst', 'Architect', 'Champion', 'Innovator', 'Founder',
      ];
      const title = LEVEL_TITLES[Math.max(0, level - 1)] || 'Newcomer';
      levelEl.textContent = `Lv ${level} · ${title}`;
    }

    // Streak (only show if > 0)
    const streakEl    = $id('cd-streak');
    const streakCount = $id('cd-streak-count');
    const streak = profile.login_streak || window.DailyEngagement?.state?.streak || 0;
    if (streakEl) {
      streakEl.style.display = streak > 0 ? '' : 'none';
      if (streakCount) streakCount.textContent = streak;
    }

    // XP bar width
    const xpBar = $id('cd-xp-bar');
    if (xpBar) {
      const xp      = profile.xp || window.DailyEngagement?.state?.xp || 0;
      const xpToNext = window.DailyEngagement?.state?.xpToNextLevel || 100;
      const pct = Math.min(100, Math.round((xp / xpToNext) * 100));
      xpBar.style.width = pct + '%';
    }

    // Profile completeness bar
    const completenessEl  = $id('cd-profile-completeness');
    const completenessPct = $id('cd-completeness-pct');
    const completenessBar = $id('cd-completeness-bar');
    if (completenessEl && completenessBar) {
      const fields = [
        profile.full_name || profile.username,
        profile.bio,
        profile.image_url,
        profile.skills && (Array.isArray(profile.skills) ? profile.skills.length : String(profile.skills).trim()),
        profile.interests && (Array.isArray(profile.interests) ? profile.interests.length : String(profile.interests).trim()),
        profile.headline,
      ];
      const filled = fields.filter(Boolean).length;
      const pct = Math.round((filled / fields.length) * 100);
      if (pct < 100) {
        completenessEl.style.display = '';
        completenessBar.style.width = pct + '%';
        if (completenessPct) completenessPct.textContent = pct + '%';
      } else {
        completenessEl.style.display = 'none';
      }
    }

    // Time-of-day greeting
    const greetingEl = $id('cd-greeting');
    if (greetingEl) {
      const hour = new Date().getHours();
      const firstName = (profile.full_name || profile.username || '').split(' ')[0];
      let greeting;
      if (hour < 12)      greeting = `Good morning${firstName ? ', ' + firstName : ''}`;
      else if (hour < 17) greeting = `Good afternoon${firstName ? ', ' + firstName : ''}`;
      else                greeting = `Good evening${firstName ? ', ' + firstName : ''}`;
      greetingEl.textContent = greeting;
    }
  }

  /* ================================================================
     TIER SWITCHING
     ================================================================ */

  /**
   * switchTier(tier: 1 | 2 | 3)
   * Updates tier buttons, description, GraphController, and dashboard content.
   */
  async function switchTier(tier) {
    if (!TIER_META[tier]) return;
    _currentTier = tier;

    // Update active tier button
    $all('.udc-tier-btn').forEach(btn => {
      btn.classList.toggle('active', parseInt(btn.dataset.tier, 10) === tier);
    });

    // Update tier description text
    const descEl = $id('udc-tier-description');
    if (descEl) descEl.textContent = TIER_META[tier].desc;

    // Notify GraphController (updates graph opacity / centering)
    if (window.GraphController) {
      window.GraphController.setTier(tier);
    }

    // Invalidate brief cache when tier changes (sections differ)
    _briefCache = null;

    // Re-render all dashboard sections for new tier
    await _renderAll(tier);
  }

  /* ================================================================
     RENDER ORCHESTRATION
     ================================================================ */

  async function _renderAll(tier) {
    // Compact status and resources are fast (in-memory); start immediately
    _renderCompactStatus(tier);
    _renderResources(tier);

    // Home's sections (#cd-home) are home-view.js, the same at every width.
    // Network intelligence is rendered by the persistent right-rail
    // Network Reflection surface.
  }

  /* ================================================================
     DATA ADAPTER
     Reads from unified network graphDataStore when active,
     falls back to legacy window.synapseCore.
     ================================================================ */

  function _getGraphData() {
    const store = window.graphDataStore;
    if (store && typeof store.getAllNodes === 'function') {
      const nodes = store.getAllNodes();
      if (nodes.length > 0) {
        const edges = store.getAllEdges();
        const links = edges.map(e => ({
          source: e.source?.id ?? e.source,
          target: e.target?.id ?? e.target,
          type: e.type,
          status: e.status,
          strength: e.strength,
        }));
        return { nodes, links };
      }
    }
    const core = window.synapseCore;
    return {
      nodes: core?.nodes || [],
      links: core?.links || [],
    };
  }

  /**
   * De-duplicate a list of records by canonical id, keeping the first
   * occurrence and preserving the relative order of everything else.
   * Guards against the `connections` table containing more than one row
   * for the same pair of people (e.g. accepted rows in both directions),
   * which otherwise surfaces the same person twice in the Explore list.
   */
  function _dedupeById(items, keyFn = item => item.id) {
    const seen = new Set();
    const out = [];
    for (const item of items) {
      const key = keyFn(item);
      if (key == null || seen.has(key)) continue;
      seen.add(key);
      out.push(item);
    }
    return out;
  }

  /**
   * Explore -> Opps visibility contract, verified against the two other
   * canonical opportunity-browse implementations in this codebase
   * (assets/js/intelligence/daily-brief-engine.js's Reflection fetch and
   * assets/js/organizations/opportunities.js's getOpportunities(), used by
   * opportunities.html's public browse/search page) — both independently
   * require status === 'open', is_public === true (excluding both false
   * and null when the field exists), and an application_deadline that is
   * either absent or still in the future. This is enforced at the DB query
   * in _loadEnrichedData() below; this function re-checks the same
   * contract client-side for rows that enter _enrichedData.opportunities
   * outside that filtered query (the post-create optimistic merge), so a
   * row can never become visible in Explore without satisfying it.
   */
  function _isEligibleExploreOpportunity(opp) {
    if (!opp) return false;
    if (opp.status !== 'open') return false;
    if (Object.prototype.hasOwnProperty.call(opp, 'is_public') && opp.is_public !== true) return false;
    if (opp.application_deadline) {
      const deadline = new Date(opp.application_deadline);
      if (!Number.isNaN(deadline.getTime()) && deadline.getTime() <= Date.now()) return false;
    }
    return true;
  }

  /**
   * Handle the result of the "+" Explore opportunity insert
   * (`.insert(oppData).select().single()`). Extracted so it can be
   * exercised directly by tests without going through the DOM add-form.
   *
   * On success, merges the real canonical row (from the DB, not a
   * fabricated optimistic object) into _enrichedData.opportunities so the
   * Explore list reflects it immediately, then triggers the canonical
   * refetch. _loadEnrichedData() replaces the array wholesale and logs +
   * swallows its own errors, so a failed refetch can never duplicate state
   * and always leaves the locally-merged record in place.
   */
  function _applyOpportunityInsertResult({ data, error } = {}) {
    if (error) {
      console.error('[CommandDashboard] Failed to post opportunity:', error);
      return;
    }
    if (data) {
      if (!_isEligibleExploreOpportunity(data)) {
        // Creation succeeded, but the row isn't eligible for the public
        // Explore list (e.g. status/is_public weren't the eligible values)
        // — surface that distinction rather than merging it in silently or
        // logging it as if the refresh itself had failed.
        console.warn('[CommandDashboard] Opportunity created but not eligible for Explore (status/is_public):', data.id);
      } else {
        _enrichedData.opportunities = _dedupeById([data, ...(_enrichedData.opportunities || [])]);
        _renderResources(_currentTier);
      }
    } else {
      console.warn('[CommandDashboard] Opportunity insert succeeded but returned no row; relying on refetch.');
    }
    _loadEnrichedData();
  }

  /** Merge a persisted organization into Explore before the full refetch. */
  function _applyOrganizationCreateResult(organization) {
    if (!organization?.id) return false;
    _enrichedData.organizations = _dedupeById([
      organization,
      ...(_enrichedData.organizations || []),
    ]);
    if (!_enrichedData.myOrgIds) _enrichedData.myOrgIds = new Set();
    _enrichedData.myOrgIds.add(organization.id);
    _renderResources(_currentTier);
    _loadEnrichedData();
    return true;
  }

  /* ================================================================
     SUPABASE ENRICHMENT
     Loads accepted-connection peers and active project IDs once, then
     re-renders stats so counts reflect DB truth rather than raw graph edges.
     ================================================================ */

  async function _loadEnrichedData() {
    const loadVersion = ++_enrichedDataLoadVersion;
    const isCurrentLoad = () => loadVersion === _enrichedDataLoadVersion;
    if (!window.supabase || !_userId) {
      _peopleDataStatus = { explore: 'error', network: 'error' };
      _renderCompactStatus(_currentTier);
      _renderResources(_currentTier);
      return;
    }
    // Show a real in-flight state for both People sources while they refresh.
    _peopleDataStatus.explore = 'loading';
    _peopleDataStatus.network = 'loading';
    _renderCompactStatus(_currentTier);
    if (_activeResourceTab === 'people') _renderResources(_currentTier);
    try {
      const [connResult, pendingResult, projResult, myProjResult, orgResult, myOrgResult, oppResult, directoryResult] = await Promise.all([
        // Accepted connections only (both directions)
        window.supabase
          .from('connections')
          .select('from_user_id, to_user_id')
          .or(`from_user_id.eq.${_userId},to_user_id.eq.${_userId}`)
          .eq('status', 'accepted'),
        // Pending connections (both directions)
        window.supabase
          .from('connections')
          .select('from_user_id, to_user_id')
          .or(`from_user_id.eq.${_userId},to_user_id.eq.${_userId}`)
          .eq('status', 'pending'),
        // All projects (with basic info for Explore tab)
        window.supabase
          .from('projects')
          .select('id, title, description, status, creator_id, theme_id'),
        // Projects the current user is a member of
        window.supabase
          .from('project_members')
          .select('project_id, role')
          .eq('user_id', _userId),
        // All organizations
        window.supabase
          .from('organizations')
          .select('id, name, description, created_at')
          .order('created_at', { ascending: false }),
        // Orgs the current user belongs to
        window.supabase
          .from('organization_members')
          .select('organization_id, status')
          .eq('community_id', _userId),
        // Opportunities (table may not exist — handle gracefully).
        // created_at is selected so the Explore preview can be ordered by
        // recency — otherwise a newly created opportunity can be truncated
        // out of the capped preview list by an arbitrary fetch order.
        // Visibility is enforced here at the DB query — same contract as
        // organizations/opportunities.js's getOpportunities() (used by
        // opportunities.html's public browse/search) and the Reflection
        // engine's isEligiblePublicOpportunity(): status must be 'open',
        // is_public must be strictly true (this comparison excludes both
        // false and NULL rows at the database level), and the opportunity
        // must not be past its application deadline.
        window.supabase
          .from('opportunities')
          .select('id, title, description, status, organization_id, created_at')
          .eq('status', 'open')
          .eq('is_public', true)
          .or(`application_deadline.is.null,application_deadline.gt.${new Date().toISOString()}`)
          .then(res => res)
          .catch(() => ({ data: null, error: { message: 'table may not exist' } })),
        // Explore → People: everyone discoverable. Members hidden from
        // discovery never appear or count, as on every discovery surface.
        window.supabase
          .from('community')
          .select('id, user_id, name, skills, interests')
          .or('is_hidden.is.null,is_hidden.eq.false')
          .limit(500)
          .then(res => res)
          .catch(() => ({ data: null, error: { message: 'directory unavailable' } })),
      ]);
      if (!isCurrentLoad()) return;

      if (connResult.error) _peopleDataStatus.network = 'error';
      if (pendingResult.error) _peopleDataStatus.network = 'error';
      if (directoryResult?.error) _peopleDataStatus.explore = 'error';

      if (connResult.data && !connResult.error) {
        // Multiple connection rows can reference the same peer (e.g. an
        // accepted row exists in both directions), so dedupe peer ids by
        // canonical community id before they enter enriched state.
        const acceptedPeerIds = [...new Set(connResult.data.map(c =>
          c.from_user_id === _userId ? c.to_user_id : c.from_user_id
        ))];
        _enrichedData.acceptedPeerIds = new Set(acceptedPeerIds);

        // Resolve names for accepted peers so the people list doesn't
        // depend on graph nodes being loaded.
        if (acceptedPeerIds.length > 0) {
          const { data: acceptedPeers, error: acceptedPeersError } = await window.supabase
            .from('community')
            .select('id, name, skills')
            .in('id', acceptedPeerIds);
          if (!isCurrentLoad()) return;
          if (acceptedPeersError) _peopleDataStatus.network = 'error';
          const nameMap = new Map((acceptedPeers || []).map(p => [p.id, p]));
          _enrichedData.acceptedConnections = acceptedPeerIds.map(id => ({
            id,
            name: nameMap.get(id)?.name || 'Unknown',
            skills: nameMap.get(id)?.skills || []
          }));
        } else {
          _enrichedData.acceptedConnections = [];
        }
      } else if (!connResult.error) {
        _enrichedData.acceptedPeerIds = new Set();
        _enrichedData.acceptedConnections = [];
      }

      if (directoryResult?.data && !directoryResult.error) {
        // Never the member themselves (a duplicate row for them included).
        const selfAuth = _profile?.user_id != null ? String(_profile.user_id) : null;
        _enrichedData.directory = directoryResult.data
          .filter(p => p?.id && String(p.id) !== String(_userId) && !(selfAuth && String(p.user_id) === selfAuth))
          .map(p => ({ id: p.id, name: p.name || 'Member', skills: p.skills || [], interests: p.interests || [],
            // Linked to a sign-in, so able to answer a request. Used for
            // order only; never shown.
            reachable: p.user_id != null && String(p.user_id) !== '' }));
      } else if (!directoryResult?.error) {
        _enrichedData.directory = [];
      }

      if (pendingResult.data && pendingResult.data.length > 0 && !pendingResult.error) {
        const peerIds = [...new Set(pendingResult.data.map(c =>
          c.from_user_id === _userId ? c.to_user_id : c.from_user_id
        ))];
        const { data: peers, error: pendingPeersError } = await window.supabase
          .from('community')
          .select('id, name, skills')
          .in('id', peerIds);
        if (!isCurrentLoad()) return;
        if (pendingPeersError) _peopleDataStatus.network = 'error';
        const nameMap = new Map((peers || []).map(p => [p.id, p]));
        _enrichedData.pendingConnections = peerIds.map(peerId => (
          { id: peerId, name: nameMap.get(peerId)?.name || 'Unknown', skills: nameMap.get(peerId)?.skills || [] }
        ));
      } else if (!pendingResult.error) {
        _enrichedData.pendingConnections = [];
      }

      // Mark each People source ready only after its own queries, including
      // the follow-up member-name lookups, have completed.
      if (!directoryResult?.error) _peopleDataStatus.explore = 'ready';
      if (!connResult.error && !pendingResult.error && _peopleDataStatus.network !== 'error') {
        _peopleDataStatus.network = 'ready';
      }

      if (projResult.data) {
        _enrichedData.projects = projResult.data;
        _enrichedData.activeProjectIds = new Set(
          projResult.data.filter(window.ProjectSemantics.isActive).map(p => p.id)
        );
        console.log(`[Projects] command list now has ${projResult.data.length} items`);
        console.log(`[Projects] titles: [${projResult.data.map(p => p.title).join(', ')}]`);

        // Efficient, single-query unfinished-task counts for the Projects
        // list badges. Never one query per project (avoids N+1).
        if (window.ProjectTasks && typeof window.ProjectTasks.fetchOpenCounts === 'function') {
          const acceptedMemberProjectIds = (myProjResult.data || [])
            .filter(m => m.role !== 'pending')
            .map(m => m.project_id);
          const creatorProjectIds = projResult.data
            .filter(p => p.creator_id === _userId)
            .map(p => p.id);
          const authorizedTaskProjectIds = [...new Set([...creatorProjectIds, ...acceptedMemberProjectIds])];
          window.ProjectTasks.fetchOpenCounts(authorizedTaskProjectIds)
            .then(counts => { _enrichedData.openTaskCounts = counts; _renderResources(_currentTier); })
            .catch(() => { _enrichedData.openTaskCounts = new Map(); });
        }
      }

      if (myProjResult.data) {
        _enrichedData.myProjectIds = window.ProjectSemantics.acceptedProjectIds(myProjResult.data);
      }

      if (orgResult.data) {
        _enrichedData.organizations = orgResult.data;
      }

      if (myOrgResult.data) {
        _enrichedData.myOrgIds = new Set(myOrgResult.data.filter(o => o.status !== 'pending').map(o => o.organization_id));
        _enrichedData.myOrgPendingIds = new Set(myOrgResult.data.filter(o => o.status === 'pending').map(o => o.organization_id));
      }

      if (oppResult.data) {
        _enrichedData.opportunities = oppResult.data;
      }

      // Explore → Skills: what discoverable members list
      await _loadSkills();
      if (!isCurrentLoad()) return;

      // Re-render compact status and resources now that we have accurate data
      _renderCompactStatus(_currentTier);
      _renderResources(_currentTier);
    } catch (err) {
      if (!isCurrentLoad()) return;
      console.warn('[CommandDashboard] enriched data load failed:', err.message);
      if (_peopleDataStatus.explore === 'loading') _peopleDataStatus.explore = 'error';
      if (_peopleDataStatus.network === 'loading') _peopleDataStatus.network = 'error';
      _renderCompactStatus(_currentTier);
      _renderResources(_currentTier);
    }
  }

  /**
   * Explore → Skills: the skills members list on their profiles (themes and
   * theme circles were replaced by skills). Each skill counts the distinct
   * discoverable members who list it, never the member themselves and never
   * a second row for one person, so the count matches the people the skill
   * opens (node-panel.js renderSkillLensPanel). Sorted by count, then name.
   */
  async function _loadSkills() {
    if (!window.supabase) return;
    try {
      // Members hidden from discovery never count toward a skill, as on
      // every other discovery surface (search, matching, the brief).
      const { data: people, error } = await window.supabase
        .from('community')
        .select('id, user_id, skills')
        .or('is_hidden.is.null,is_hidden.eq.false');
      if (error) {
        console.warn('[Skills] community.skills query failed:', error.message);
        return;
      }
      const selfAuth = _profile?.user_id != null ? String(_profile.user_id) : null;
      const members = new Map(); // key → Set of member identities
      const labels = new Map();
      (people || []).forEach(p => {
        if (!p?.id || String(p.id) === String(_userId) || (selfAuth && String(p.user_id) === selfAuth)) return;
        const identity = String(p.user_id ?? p.id);
        const items = Array.isArray(p.skills)
          ? p.skills
          : (typeof p.skills === 'string' && p.skills.trim()) ? p.skills.split(',') : [];
        items.forEach(s => {
          const skill = String(s || '').trim();
          if (!skill) return;
          const key = skill.toLowerCase();
          if (!members.has(key)) { members.set(key, new Set()); labels.set(key, skill); }
          members.get(key).add(identity);
        });
      });
      // Every real skill, including one-person skills, so a skill a member
      // follows from Home is always here.
      _enrichedData.skills = [...members.entries()]
        .map(([key, ids]) => ({ id: key, label: labels.get(key), count: ids.size }))
        .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
    } catch (e) {
      console.warn('[Skills] community.skills fetch error:', e.message);
    }
  }

  /* ================================================================
     SECTION 1: ASSET SUMMARY (tier-aware stats)
     ================================================================ */

  /* ================================================================
     COMPACT STATUS PILLS — 4-slot fixed layout
     ================================================================ */

  function _renderCompactStatus(tier) {
    const { nodes, links } = _getGraphData();
    const userId = _userId;
    const edgeSrc = l => l.source?.id ?? l.source;
    const edgeTgt = l => l.target?.id ?? l.target;

    // Connections: prefer Supabase-confirmed accepted peer count.
    // acceptedPeerIds is authoritative — no need to cross-check against
    // graph nodes (graph may not be loaded yet).
    const _acceptedIds = _enrichedData.acceptedPeerIds;
    let connections;
    if (_acceptedIds) {
      connections = _acceptedIds.size;
    } else {
      // Fallback: count direct person-type neighbors from graph edges
      const directIds = new Set();
      links.forEach(l => {
        if (edgeSrc(l) === userId) directIds.add(edgeTgt(l));
        if (edgeTgt(l) === userId) directIds.add(edgeSrc(l));
      });
      connections = [...directIds].filter(id => {
        const n = nodes.find(n => n.id === id);
        return n && n.type === 'person';
      }).length;
    }

    // Projects: from Supabase (no longer in graph)
    const projects = _visibleProjects(tier).length;

    // Opportunities: from Supabase (no longer in graph)
    const opps = _enrichedData.opportunities ? _enrichedData.opportunities.length : 0;

    // Organizations: the list shows the directory in every tier (each row
    // says whether you're connected), so the count does too.
    const organizations = _enrichedData.organizations ? _enrichedData.organizations.length : 0;

    const setResourceCount = (resource, value, label) => {
      const el = document.querySelector(`[data-count-for="${resource}"]`);
      if (!el) return;
      const count = value == null ? '—' : (Number.isFinite(Number(value)) ? Number(value) : '—');
      el.textContent = String(count);
      el.setAttribute('aria-label', value == null ? `${label} count unavailable` : `${count} ${label}`);
    };

    const peopleView = _peopleView();
    if (_peopleDataStatus[peopleView] === 'ready') {
      if (peopleView === 'explore') setResourceCount('people', _enrichedData.directory?.length ?? 0, 'members');
      else setResourceCount('people', (_enrichedData.acceptedConnections || []).length, 'connected people');
    } else {
      setResourceCount('people', null, peopleView === 'explore' ? 'members' : 'connected people');
    }
    setResourceCount('projects', projects, 'projects');
    setResourceCount('organizations', organizations, 'organizations');
    setResourceCount('opportunities', opps, 'opportunities');
  }

  function _computeStats(tier) {
    const { nodes, links } = _getGraphData();
    const userId = _userId;

    // Helper: edge endpoints
    const edgeSrc = l => l.source?.id ?? l.source;
    const edgeTgt = l => l.target?.id ?? l.target;

    // Direct neighbor IDs
    const directIds = new Set();
    links.forEach(l => {
      if (edgeSrc(l) === userId) directIds.add(edgeTgt(l));
      if (edgeTgt(l) === userId) directIds.add(edgeSrc(l));
    });

    // Prefer Supabase-confirmed accepted peers; fall back to raw graph edges
    const _acceptedIds = _enrichedData.acceptedPeerIds;
    const directConnections = (_acceptedIds
      ? [..._acceptedIds]
      : [...directIds]
    ).filter(id => {
      const node = nodes.find(n => n.id === id);
      return node && node.type === 'person';
    }).length;

    if (tier === 1) {
      // Projects from Supabase
      const myProjectCount = _ownProjects().length;

      // "Weak ties" = pending connections or 2nd-hop persons not already direct
      const twohopIds = new Set();
      [...directIds].forEach(did => {
        links.forEach(l => {
          const s = edgeSrc(l), t = edgeTgt(l);
          if (s === did && !directIds.has(t) && t !== userId) twohopIds.add(t);
          if (t === did && !directIds.has(s) && s !== userId) twohopIds.add(s);
        });
      });
      const weakTies = [...twohopIds].filter(id => {
        const n = nodes.find(n => n.id === id);
        return n && n.type === 'person';
      }).length;

      return [
        {
          icon: 'fa-users',
          label: 'Direct Connections',
          value: directConnections,
          action: 'focus-direct',
          tooltip: 'Your accepted connections',
        },
        {
          icon: 'fa-link',
          label: 'Nearby People',
          value: weakTies,
          action: 'focus-weak',
          tooltip: 'People 2 hops from you',
        },
        {
          icon: 'fa-bolt',
          label: 'Your Projects',
          value: myProjectCount || '–',
          action: 'focus-projects',
          tooltip: 'Projects you created or belong to',
        },
      ];
    }

    if (tier === 2) {
      // 2-hop people count
      const twohopPeople = new Set();
      [...directIds].forEach(did => {
        links.forEach(l => {
          const s = edgeSrc(l), t = edgeTgt(l);
          if (s === did && !directIds.has(t) && t !== userId) twohopPeople.add(t);
          if (t === did && !directIds.has(s) && s !== userId) twohopPeople.add(s);
        });
      });
      const extended = [...twohopPeople].filter(id => {
        const n = nodes.find(n => n.id === id);
        return n && n.type === 'person';
      }).length;

      // Bridge-like nodes: connected to multiple clusters (approximation)
      const bridgeCandidates = [...directIds].filter(id => {
        const n = nodes.find(n => n.id === id);
        if (!n || n.type !== 'person') return false;
        const neighborCount = links.filter(l => {
          const s = edgeSrc(l), t = edgeTgt(l);
          return (s === id || t === id) && s !== userId && t !== userId;
        }).length;
        return neighborCount >= 2;
      }).length;

      // Active projects from Supabase
      const activeProjectCount = _enrichedData.activeProjectIds ? _enrichedData.activeProjectIds.size : 0;

      return [
        {
          icon: 'fa-project-diagram',
          label: 'Extended Network',
          value: extended + directConnections,
          action: 'focus-extended',
          tooltip: 'People within 2 hops',
        },
        {
          icon: 'fa-random',
          label: 'Bridge Positions',
          value: bridgeCandidates,
          action: 'focus-bridges',
          tooltip: 'Connections with broad reach',
        },
        {
          icon: 'fa-search',
          label: 'Active Projects',
          value: activeProjectCount,
          action: 'focus-adj-projects',
          tooltip: 'Active projects in the ecosystem',
        },
      ];
    }

    // Tier 3: ecosystem-wide stats
    const allPeople = nodes.filter(n => n.type === 'person').length;
    const allProjects = _enrichedData.activeProjectIds ? _enrichedData.activeProjectIds.size : 0;

    return [
      {
        icon: 'fa-sitemap',
        label: 'Total People',
        value: allPeople,
        action: 'show-all-people',
        tooltip: 'All community members',
      },
      {
        icon: 'fa-fire',
        label: 'Active Projects',
        value: allProjects,
        action: 'show-all-projects',
        tooltip: 'Active & open projects in ecosystem',
      },
      {
        icon: 'fa-star',
        label: 'Your Connections',
        value: directConnections,
        action: 'focus-direct',
        tooltip: 'Your direct network size',
      },
    ];
  }

  function _onStatClick(action) {
    if (!window.GraphController) return;

    const { nodes, links } = _getGraphData();
    const userId = _userId;
    const edgeSrc = l => l.source?.id ?? l.source;
    const edgeTgt = l => l.target?.id ?? l.target;

    // Direct neighbor IDs (reused across cases)
    const directIds = new Set();
    links.forEach(l => {
      if (edgeSrc(l) === userId) directIds.add(edgeTgt(l));
      if (edgeTgt(l) === userId) directIds.add(edgeSrc(l));
    });

    switch (action) {
      case 'focus-direct': {
        // Use Supabase-confirmed accepted peers when available
        const acceptedPeers = _enrichedData.acceptedPeerIds;
        const ids = acceptedPeers
          ? new Set([userId, ...acceptedPeers])
          : new Set([userId, ...directIds]);
        window.GraphController.highlightNodes([...ids]);
        break;
      }

      case 'focus-weak': {
        // Highlight 2-hop people only (friends of friends, not already direct)
        const twohopIds = new Set();
        [...directIds].forEach(did => {
          links.forEach(l => {
            const s = edgeSrc(l), t = edgeTgt(l);
            if (s === did && !directIds.has(t) && t !== userId) twohopIds.add(t);
            if (t === did && !directIds.has(s) && s !== userId) twohopIds.add(s);
          });
        });
        const weakPeopleIds = [...twohopIds].filter(id => {
          const n = nodes.find(n => n.id === id);
          return n && n.type === 'person';
        });
        window.GraphController.highlightNodes(weakPeopleIds);
        break;
      }

      case 'focus-extended': {
        // Highlight full 2-hop people set (direct + 2nd-hop person nodes)
        const allTwohopIds = new Set(directIds);
        [...directIds].forEach(did => {
          links.forEach(l => {
            const s = edgeSrc(l), t = edgeTgt(l);
            if (s === did && t !== userId) allTwohopIds.add(t);
            if (t === did && s !== userId) allTwohopIds.add(s);
          });
        });
        const extendedPeopleIds = [...allTwohopIds].filter(id => {
          const n = nodes.find(n => n.id === id);
          return n && n.type === 'person';
        });
        window.GraphController.highlightNodes(extendedPeopleIds);
        break;
      }

      case 'focus-bridges': {
        // Highlight bridge candidates: direct person connections with ≥2 external neighbors
        const bridgeIds = [...directIds].filter(id => {
          const n = nodes.find(n => n.id === id);
          if (!n || n.type !== 'person') return false;
          const externalNeighborCount = links.filter(l => {
            const s = edgeSrc(l), t = edgeTgt(l);
            return (s === id || t === id) && s !== userId && t !== userId;
          }).length;
          return externalNeighborCount >= 2;
        });
        window.GraphController.highlightNodes(bridgeIds);
        _switchResourceTab('people');
        break;
      }

      case 'focus-adj-projects': {
        // Projects are sidebar/context entities, not graph nodes.
        _switchResourceTab('projects');
        break;
      }

      case 'show-all-people': {
        // Highlight all person nodes + switch to People tab
        const allPeopleIds = nodes
          .filter(n => n.type === 'person' && n.id !== userId)
          .map(n => n.id);
        window.GraphController.highlightNodes(allPeopleIds);
        _switchResourceTab('people');
        break;
      }

      case 'show-all-projects': {
        // Projects are represented in Explore; keep the people-only graph intact.
        _switchResourceTab('projects');
        break;
      }

      case 'focus-projects': {
        // Project status opens the authoritative project list.
        _switchResourceTab('projects');
        break;
      }

      default:
        window.GraphController.resetToTierDefault();
    }
  }

  /**
   * _switchResourceTab(resourceType)
   * Programmatically activate a resource tab (people / projects / skills;
   * the Skills tab keeps its original 'themes' key).
   * Mirrors the click handler in _wireResourceTabs().
   */
  function _switchResourceTab(resourceType) {
    window.ExplorerCoordinator?.setActiveMode?.(resourceType);
    if (resourceType === _activeResourceTab) { _syncResourceTabs(); return; }
    _activeResourceTab = resourceType;
    _syncResourceTabs();
    _closeAddForm();
    _updateAddButtonVisibility(resourceType);
    _renderResources(_currentTier);
  }

  /* ================================================================
     SECTION 2B: NETWORK INSIGHTS
     Intelligence card rendered into the collapsible Insights section.
     Priority: opportunity > signal > explore (messages handled separately).
     ================================================================ */

  function _renderInsightsPlaceholder() {
    const primary = $id('cd-insights-primary');
    if (!primary) return;
    primary.innerHTML = `
      <div class="cd-focus-loading">
        <div class="cd-focus-pulse"></div>
        <span>Reading your network...</span>
      </div>
    `;
    const secondary = $id('cd-insights-secondary');
    if (secondary) secondary.style.display = 'none';
  }

  function _computeInsightPriority(brief) {
    const sections = brief?.sections || {};

    // Priority 1: high-scoring opportunity from brief
    const opps = sections['opportunities_for_you'] || [];
    if (opps.length > 0) {
      const top = opps[0];
      return _mapInsightItem(top, {
        type: 'opportunity',
        headline: top.headline || 'New opportunity in your network',
        subhead: top.subhead || '',
      });
    }

    // Priority 2: coordination signal
    const signals = sections['signals_moving'] || [];
    if (signals.length > 0) {
      const top = signals[0];
      return _mapInsightItem(top, {
        type: 'signal',
        headline: top.headline || 'Network movement detected',
        subhead: top.subhead || '',
      });
    }

    // Priority 3: network pattern / reconnect nudge
    const patterns = sections['your_pattern'] || [];
    if (patterns.length > 0) {
      const top = patterns[0];
      return _mapInsightItem(top, {
        type: 'explore',
        headline: top.headline || 'Your network has something for you',
        subhead: top.subhead || '',
      });
    }

    // Default fallback
    return {
      type: 'explore',
      headline: 'Explore your network',
      subhead: 'Discover connections and opportunities',
      ref: null,
      whyKey: null,
      whyText: '',
      isFallback: true,
    };
  }

  function _normalizeInsightRef(ref) {
    const typeMap = {
      person: 'person', project: 'project', theme: 'theme',
      org: 'organization', organization: 'organization', opportunity: 'opportunity',
    };
    const type = typeMap[String(ref?.nodeType || '').toLowerCase()];
    const id = ref?.nodeId;
    return type && id ? { type, id: String(id), label: ref.label || null } : null;
  }

  function _insightWhyText(whyKey, fallback = '') {
    const why = window.__explainability?.getWhy?.(whyKey);
    return why?.factors?.find(Boolean) || fallback || '';
  }

  function _mapInsightItem(item, overrides = {}) {
    const primaryRefs = Array.isArray(item?.primary_refs) ? item.primary_refs : [];
    const ref = primaryRefs.map(_normalizeInsightRef).find(Boolean) || null;
    const whyKey = item?.why_key || null;
    return {
      ...overrides,
      ref,
      primaryRefs,
      whyKey,
      whyText: _insightWhyText(whyKey, overrides.subhead || item?.subhead || ''),
      isFallback: false,
    };
  }

  function _isInsightActionable({ ref, action } = {}) {
    return !!(ref || action);
  }

  async function _renderInsights(tier) {
    const primary   = $id('cd-insights-primary');
    const secondary = $id('cd-insights-secondary');
    if (!primary) return;

    // Fetch brief if not yet cached
    if (!_briefCache && _authUserId && !_briefGenerating) {
      try {
        _briefGenerating = true;
        const { generateDailyBrief } = await _loadBriefEngine();
        _briefCache = await generateDailyBrief({ userAuthId: _authUserId, maxItems: 5 });
        _briefGenerating = false;
      } catch (err) {
        console.warn('[CommandDashboard] generateDailyBrief failed, using fallback:', err.message);
        _briefGenerating = false;
      }
    }

    const insight = _computeInsightPriority(_briefCache);

    // Render primary CTA based on priority
    const LABEL_MAP = {
      opportunity: { label: 'Opportunity',    cta: 'Explore',         action: null },
      signal:      { label: 'Network Signal', cta: 'View Signal',     action: null },
      explore:     { label: 'Today',          cta: 'Explore',         action: 'focus-direct' },
    };
    const meta = LABEL_MAP[insight.type] || LABEL_MAP.explore;
    const primaryAction = { ref: insight.ref, action: insight.isFallback ? meta.action : null };
    primary.dataset.whyKey = insight.whyKey || '';

    primary.innerHTML = `
      <div class="cd-focus-primary-label">${meta.label}</div>
      <div class="cd-focus-primary-text">${_escapeHtml(insight.headline)}</div>
      ${insight.whyText ? `<div class="cd-focus-primary-subtext">${_escapeHtml(insight.whyText)}</div>` : ''}
      ${_isInsightActionable(primaryAction) ? `<button class="cd-focus-cta"
        data-ref-id="${_escapeHtml(insight.ref?.id || '')}"
        data-ref-type="${_escapeHtml(insight.ref?.type || '')}"
        data-ref-label="${_escapeHtml(insight.ref?.label || '')}"
        data-why-key="${_escapeHtml(insight.whyKey || '')}"
        data-action="${primaryAction.action || ''}">${meta.cta}</button>` : ''}
    `;

    const ctaBtn = primary.querySelector('.cd-focus-cta');
    if (ctaBtn) {
      ctaBtn.addEventListener('click', () => _handleFocusCta(ctaBtn));
    }

    // Secondary items: 1–2 additional insights from the brief
    if (secondary && _briefCache) {
      const sectionKeys = TIER_META[tier]?.briefSections || [];
      const briefSections = _briefCache.sections || {};
      const secondaryItems = sectionKeys
        .flatMap(key => {
          const items = briefSections[key] || [];
          return items.slice(1).map(item => _mapInsightItem(item, {
            text: item.headline || item.subhead || 'Network insight',
            cta: _ctaForSection(key),
          }));
        })
        .slice(0, 2);

      if (secondaryItems.length > 0) {
        secondary.style.display = '';
        secondary.innerHTML = secondaryItems.map(item => `
          <div class="cd-focus-secondary-item"
            data-ref-id="${_escapeHtml(item.ref?.id || '')}"
            data-ref-type="${_escapeHtml(item.ref?.type || '')}"
            data-ref-label="${_escapeHtml(item.ref?.label || '')}"
            data-why-key="${_escapeHtml(item.whyKey || '')}">
            <span>${_escapeHtml(item.text)}${item.whyText ? `<small>${_escapeHtml(item.whyText)}</small>` : ''}</span>
            ${_isInsightActionable(item) ? `<button class="cd-focus-cta">${_escapeHtml(item.cta)}</button>` : ''}
          </div>
        `).join('');
        secondary.querySelectorAll('.cd-focus-secondary-item').forEach(row => {
          const btn = row.querySelector('.cd-focus-cta');
          if (btn) btn.addEventListener('click', () => _handleFocusCta(row));
        });
      } else {
        secondary.style.display = 'none';
      }
    } else if (secondary) {
      secondary.style.display = 'none';
    }

    // Auto-open the insights section now that content is ready
    _autoOpenFirstSection();
  }

  async function _handleFocusCta(el) {
    const refId    = el.dataset.refId;
    const refType  = el.dataset.refType;
    const refLabel = el.dataset.refLabel || null;
    const action   = el.dataset.action;
    const coordinator = window.ExplorerCoordinator;

    if (refId && refType === 'person') {
      _switchResourceTab('people');
      const node = _getGraphData().nodes.find(n => String(n.id) === String(refId));
      coordinator?.selectPerson?.({ id: refId, label: refLabel || node?.name, node });
    } else if (refId && ['project', 'theme', 'organization'].includes(refType)) {
      const modes = { project: 'projects', theme: 'themes', organization: 'organizations' };
      _switchResourceTab(modes[refType]);
      await coordinator?.selectContext?.(refType, { id: refId, label: refLabel || refId });
    } else if (refId && refType === 'opportunity') {
      _switchResourceTab('opportunities');
      await coordinator?.selectOpportunity?.({ id: refId, label: refLabel });
    } else if (action) {
      _onStatClick(action);
    }
  }

  function _ctaForSection(sectionKey) {
    const labels = {
      your_pattern:              'See Pattern',
      people_worth_knowing:     'View Person',
      opportunities_for_you:    'Explore',
      signals_moving:            'View Signal',
    };
    return labels[sectionKey] || 'Show in Graph';
  }

  /* ================================================================
     SECTION 3: YOUR RESOURCES (people / projects / skills)
     ================================================================ */

  // The direct path follows the Experience Presentation on and off.
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('experience-presentation-change', () => {
      if (_activeResourceTab === 'people') _renderResources(_currentTier);
    });
  }

  function _renderResources(tier) {
    const list = $id('udc-resource-list');
    if (!list) return;

    const meta = TIER_META[tier];
    // Explore's People is the directory, not "your" people.
    const directory = _activeResourceTab === 'people' && _peopleView() === 'explore' && _enrichedData.directory;
    const tabLabel = directory ? 'People in the community' : (meta.resourcesLabel[_activeResourceTab] || _activeResourceTab);
    if (_activeResourceTab === 'people') {
      const status = _peopleDataStatus[_peopleView()];
      if (status === 'loading' || status === 'idle') {
        list.innerHTML = `<div class="udc-resource-section-label">${_escapeHtml(tabLabel)}</div><div class="udc-resource-empty" role="status">Loading people…</div>`;
        return;
      }
      if (status === 'error') {
        list.innerHTML = `<div class="udc-resource-section-label">${_escapeHtml(tabLabel)}</div><div class="udc-resource-empty" role="alert">Couldn’t load people. Check your connection and try again.<br><button type="button" class="udc-resource-retry">Retry</button></div>`;
        list.querySelector('.udc-resource-retry')?.addEventListener('click', () => _loadEnrichedData());
        return;
      }
    }
    const items = _getResourceItems(tier, _activeResourceTab);
    const directPeople = _activeResourceTab === 'people' && _directPeopleOn() && !!directory;

    if (_activeResourceTab === 'projects') {
      console.log(`[Projects UI] rendered ${items.length} items`);
      console.log(`[Projects UI] rendered titles: [${items.map(i => i.name).join(', ')}]`);
    }

    list.innerHTML = `
      <div class="udc-resource-section-label">${_escapeHtml(tabLabel)}</div>
      ${items.length > 0
        ? items.map(item => `
          <div class="udc-resource-item${item.pending ? ' pending' : ''}" data-id="${item.id}" data-stub="${item.isStub ? 'true' : 'false'}">
            <div class="udc-resource-info">
              <span class="udc-resource-name" title="${_escapeHtml(item.name)}">${_escapeHtml(item.name)}</span>
              ${item.meta ? `<span class="udc-resource-meta${_activeResourceTab === 'people' ? ' udc-resource-context' : ''}">${_escapeHtml(item.meta)}</span>` : ''}
              ${item.pending && !item.meta ? `<span class="udc-resource-meta udc-pending-label">pending request</span>` : ''}
              ${directPeople && item.why ? `<span class="udc-resource-why">${_escapeHtml(item.why)}</span>` : ''}
            </div>
            ${_activeResourceTab === 'people' && directPeople && item.relation ? _personActions(item) : item.isStub
              ? `<span class="udc-resource-stub-badge">sample</span>`
              : item.joinable
                ? `<button class="udc-resource-join-btn" data-id="${item.id}" data-name="${_escapeHtml(item.name)}" type="button" title="Request to join ${_escapeHtml(item.name)}">Join</button>`
              : `<button class="udc-resource-show-btn" data-id="${item.id}" title="${_activeResourceTab === 'people' ? 'View profile' : _activeResourceTab === 'themes' ? 'See who lists this' : 'View details'}" aria-label="${_activeResourceTab === 'people' ? 'View profile of' : 'View'} ${_escapeHtml(item.name)}">
                  ${_activeResourceTab === 'people' ? 'View profile' : _activeResourceTab === 'themes' ? 'View people' : 'View details'}
                </button>`
            }
          </div>
        `).join('')
        : `<div class="udc-resource-empty">${_emptyStateCTA(_activeResourceTab)}</div>`
      }
    `;

    _applyExplorerSelectionState();

    // Opens the node side-panel, preferring window.openNodePanel then the
    // fallback panel from unified-network-integration.js.
    function _openPanelForNode(id, type) {
      if (typeof window.openNodePanel === 'function') {
        window.openNodePanel({ id, type });
      } else if (window.unifiedNetworkIntegration?.openFallbackPanel) {
        window.unifiedNetworkIntegration.openFallbackPanel({ id });
      }
    }

    // A skill opens the people who list it, in the canonical side panel.
    function _openSkill(name) {
      window.openNodePanel?.({ id: `skill:${name}`, type: 'skill', name, skillName: name, isSkillLens: true });
    }

    // Organization rows can request membership without leaving Explore.
    list.querySelectorAll('.udc-resource-join-btn').forEach(btn => {
      btn.addEventListener('click', async event => {
        event.stopPropagation();
        const orgId = btn.dataset.id;
        const orgName = btn.dataset.name || 'this organization';
        if (!orgId || !_userId || btn.disabled) return;
        btn.disabled = true;
        btn.textContent = 'Sending…';
        try {
          if (typeof window.ComprehensiveFixes?.submitOrganizationJoinRequest === 'function') {
            await window.ComprehensiveFixes.submitOrganizationJoinRequest(orgId, _userId);
          } else {
            const { error } = await window.supabase.from('organization_members').insert({
              organization_id: orgId, community_id: _userId, role: 'member', status: 'pending'
            });
            if (error) throw error;
            window.showToast?.(`Join request sent to ${orgName}.`, 'success');
          }
          _enrichedData.myOrgPendingIds = _enrichedData.myOrgPendingIds || new Set();
          _enrichedData.myOrgPendingIds.add(orgId);
          _renderResources(_currentTier);
        } catch (error) {
          console.warn('[CommandDashboard] organization join request failed:', error?.message || error);
          btn.disabled = false;
          btn.textContent = 'Join';
          window.showToast?.('Could not send the join request. Try again.', 'error');
        }
      });
    });

    if (directPeople) _wirePersonActions(list);

    // Wire "Show in Graph" buttons — for people, focus in graph;
    // for projects/orgs, set as context lens (highlights related people)
    const TAB_TYPE = {
      projects:      'project',
      organizations: 'organization',
      opportunities: 'opportunity',
    };
    list.querySelectorAll('.udc-resource-show-btn').forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        const id = btn.dataset.id;
        if (!id) return;
        if (_activeResourceTab === 'people') {
          const name = btn.closest('.udc-resource-item')?.querySelector('.udc-resource-name')?.textContent || null;
          if (window.ExplorerCoordinator) {
            window.ExplorerCoordinator.selectPerson({ id, label: name });
          } else {
            if (window.GraphController) window.GraphController.focusNode(id);
            _openPanelForNode(id, 'person');
          }
        } else if (_activeResourceTab === 'themes') {
          // A skill opens the people who list it.
          _openSkill(btn.closest('.udc-resource-item')?.querySelector('.udc-resource-name')?.textContent || id);
        } else if (_activeResourceTab === 'projects') {
          const name = btn.closest('.udc-resource-item')?.querySelector('.udc-resource-name')?.textContent || 'Project';
          if (window.ExplorerCoordinator) window.ExplorerCoordinator.selectContext('project', { id, label: name });
          else {
            if (window.SynapseContext) window.SynapseContext.setProject(id, name);
            if (window.openNodePanel) window.openNodePanel({ id, type: 'project' });
          }
        } else if (_activeResourceTab === 'organizations') {
          const name = btn.closest('.udc-resource-item')?.querySelector('.udc-resource-name')?.textContent || 'Organization';
          if (window.ExplorerCoordinator) window.ExplorerCoordinator.selectContext('organization', { id, label: name });
          else {
            if (window.SynapseContext) window.SynapseContext.setOrg(id, name);
            if (window.openNodePanel) window.openNodePanel({ id, type: 'organization' });
          }
        } else if (_activeResourceTab === 'opportunities') {
          const name = btn.closest('.udc-resource-item')?.querySelector('.udc-resource-name')?.textContent || null;
          if (window.ExplorerCoordinator?.selectOpportunity) {
            window.ExplorerCoordinator.selectOpportunity({ id, label: name });
          } else {
            _openPanelForNode(id, 'opportunity');
          }
        } else if (window.openNodePanel) {
          window.openNodePanel({ id, type: TAB_TYPE[_activeResourceTab] || _activeResourceTab.replace(/s$/, '') });
        }
      });
    });

    // Clicking the row also triggers the same action
    list.querySelectorAll('.udc-resource-item').forEach(row => {
      row.addEventListener('click', e => {
        if (e.target.closest('.udc-resource-show-btn, .udc-person-actions, .udc-person-note')) return;
        if (row.dataset.stub === 'true') return;
        const id = row.dataset.id;
        if (!id) return;
        if (_activeResourceTab === 'people') {
          const name = row.querySelector('.udc-resource-name')?.textContent || null;
          if (window.ExplorerCoordinator) {
            window.ExplorerCoordinator.selectPerson({ id, label: name });
          } else {
            if (window.GraphController) window.GraphController.focusNode(id);
            _openPanelForNode(id, 'person');
          }
        } else if (_activeResourceTab === 'themes') {
          _openSkill(row.querySelector('.udc-resource-name')?.textContent || id);
        } else if (_activeResourceTab === 'projects') {
          const name = row.querySelector('.udc-resource-name')?.textContent || 'Project';
          if (window.ExplorerCoordinator) window.ExplorerCoordinator.selectContext('project', { id, label: name });
          else {
            if (window.SynapseContext) window.SynapseContext.setProject(id, name);
            if (window.openNodePanel) window.openNodePanel({ id, type: 'project' });
          }
        } else if (_activeResourceTab === 'organizations') {
          const name = row.querySelector('.udc-resource-name')?.textContent || 'Organization';
          if (window.ExplorerCoordinator) window.ExplorerCoordinator.selectContext('organization', { id, label: name });
          else {
            if (window.SynapseContext) window.SynapseContext.setOrg(id, name);
            if (window.openNodePanel) window.openNodePanel({ id, type: 'organization' });
          }
        } else if (_activeResourceTab === 'opportunities') {
          const name = row.querySelector('.udc-resource-name')?.textContent || null;
          if (window.ExplorerCoordinator?.selectOpportunity) {
            window.ExplorerCoordinator.selectOpportunity({ id, label: name });
          } else {
            _openPanelForNode(id, 'opportunity');
          }
        } else if (window.openNodePanel) {
          window.openNodePanel({ id, type: TAB_TYPE[_activeResourceTab] || _activeResourceTab.replace(/s$/, '') });
        }
      });
    });
  }

  function _applyExplorerSelectionState() {
    const list = $id('udc-resource-list');
    const coordinator = window.ExplorerCoordinator;
    if (!list || !coordinator) return;

    const state = coordinator.getState();
    list.querySelectorAll('.udc-resource-item').forEach(row => {
      const rowId = String(row.dataset.id || '');
      let selected = false;

      if (_activeResourceTab === 'people') {
        selected = state.selectedEntity.type === 'person' &&
          String(state.focusedPersonId || state.selectedEntity.id || '') === rowId;
      } else {
        const typeByTab = {
          projects: 'project',
          themes: 'theme',
          organizations: 'organization',
          opportunities: 'opportunity',
        };
        const type = typeByTab[_activeResourceTab];
        selected = type === 'opportunity'
          ? (state.selectedEntity.type === type && String(state.selectedEntity.id || '') === rowId) ||
            (state.contextLens?.type === type && String(state.contextLens.id || '') === rowId)
          : !!type && state.contextLens?.type === type && String(state.contextLens.id || '') === rowId;
      }

      row.classList.toggle('is-selected', selected);
      const control = row.querySelector('.udc-resource-show-btn');
      if (control) {
        const base = control.getAttribute('aria-label').replace(/ — selected$/, '');
        control.setAttribute('aria-label', base + (selected ? ' — selected' : ''));
      }
      if (selected && _activeResourceTab === 'people') {
        row.scrollIntoView({ block: 'nearest' });
      }
    });
  }

  // The projects a tier lists. Counts use this too, so a tab's number always
  // matches what its list can show.
  // Projects the user belongs to or created, excluding archived/deleted.
  function _ownProjects() {
    const myIds = _enrichedData.myProjectIds;
    return (_enrichedData.projects || []).filter(p =>
      p.status !== 'archived' &&
      ((myIds && myIds.has(p.id)) || p.creator_id === _userId)
    );
  }

  function _visibleProjects(tier) {
    const allProjects = _enrichedData.projects || [];
    const activeIds = _enrichedData.activeProjectIds;
    const active = activeIds ? allProjects.filter(p => activeIds.has(p.id)) : allProjects;
    if (tier === 1) {
      // Explore: the member's own projects, then the community's active
      // ones, so someone with no projects yet still has something to join.
      const own = _ownProjects();
      const ownIds = new Set(own.map(p => p.id));
      return [...own, ...active.filter(p => !ownIds.has(p.id))];
    }
    return active;
  }

  function _getResourceItems(tier, resourceType) {
    const { nodes, links } = _getGraphData();
    const userId = _userId;

    const edgeSrc = l => l.source?.id ?? l.source;
    const edgeTgt = l => l.target?.id ?? l.target;

    // Direct connections of current user
    const directIds = new Set();
    links.forEach(l => {
      if (edgeSrc(l) === userId) directIds.add(edgeTgt(l));
      if (edgeTgt(l) === userId) directIds.add(edgeSrc(l));
    });

    let filtered = [];

    if (resourceType === 'people' && _peopleView() === 'explore' && _enrichedData.directory) {
      // Explore → People: the community directory, beyond the member's own
      // connections. Each row says how they relate: connected, a request,
      // what you share, or what they list.
      const myTerms = new Set([
        ..._resourceTerms(_profile?.skills),
        ..._resourceTerms(_profile?.interests),
      ]);
      const connectedIds = new Set((_enrichedData.acceptedConnections || []).map(p => String(p.id)));
      const pendingIds = new Set((_enrichedData.pendingConnections || []).map(p => String(p.id)));
      // The same identity rule as search and the profile panel: a full name
      // and full profile only for accepted connections (and admins); anyone
      // else shows as "First L." with at most their first three skills.
      const isAdmin = typeof window.isAdminUser === 'function' && window.isAdminUser();
      const direct = _directPeopleOn();
      const items = _enrichedData.directory
        .map(p => {
          const id = String(p.id);
          const words = terms => terms.map(term => term.replace(/\b\w/g, letter => letter.toUpperCase())).join(', ');
          if (connectedIds.has(id)) {
            const sharedWith = [...new Set([..._resourceTerms(p.skills), ..._resourceTerms(p.interests)].filter(term => myTerms.has(term)))];
            return { id: p.id, name: p.name, meta: 'Connected', relation: 'connected', score: 1 + sharedWith.length, reachable: p.reachable,
              why: sharedWith.length ? `You both list ${_naturalList(sharedWith.slice(0, 2))}` : '' };
          }
          const name = isAdmin ? p.name : _limitedDisplayName(p.name);
          if (pendingIds.has(id)) return { id: p.id, name, pending: true, meta: 'Connection request', relation: 'pending', score: 0, reachable: p.reachable };
          const theirs = isAdmin ? [..._resourceTerms(p.skills), ..._resourceTerms(p.interests)] : _resourceTerms(p.skills).slice(0, 3);
          const shared = [...new Set(theirs.filter(term => myTerms.has(term)))];
          const listed = _resourceTerms(p.skills).slice(0, 2);
          // Declared evidence only: what both of you list, or what they list.
          const meta = direct
            ? (shared.length ? `You both list ${_naturalList(shared.slice(0, 2))}` : (listed.length ? `Lists ${_naturalList(listed)}` : ''))
            : (shared.length ? `Shares ${words(shared.slice(0, 2))}` : words(listed));
          return { id: p.id, name, meta, relation: 'none', score: shared.length ? 10 + shared.length : 0, reachable: p.reachable };
        });
      // Members who have signed in (and can answer) come first; then, with
      // the direct path, the people who share something with you.
      const reach = (a, b) => Number(b.reachable) - Number(a.reachable);
      return direct
        ? items.sort((a, b) => reach(a, b) || (b.score - a.score) || String(a.name).localeCompare(String(b.name)))
        : items.sort((a, b) => reach(a, b) || String(a.name).localeCompare(String(b.name)));

    } else if (resourceType === 'people') {
      // Network → People: the member's relationships. Accepted connections
      // first, then pending requests in yellow.
      // Use pre-resolved acceptedConnections (names from Supabase) so the list
      // doesn't depend on graph nodes being loaded.
      const myTerms = new Set([
        ..._resourceTerms(_profile?.skills),
        ..._resourceTerms(_profile?.interests),
      ]);
      const connected = (_enrichedData.acceptedConnections || [])
        .map(p => ({ id: p.id, name: p.name, meta: _connectionContext(p, myTerms) }))
        .sort((a, b) => a.name.localeCompare(b.name));
      const pending = (_enrichedData.pendingConnections || [])
        .map(p => ({ id: p.id, name: p.name, pending: true, meta: 'Connection request' }))
        .sort((a, b) => a.name.localeCompare(b.name));
      // Accepted status is authoritative: if a peer somehow appears in both
      // lists, keep the accepted (non-pending) card and drop the duplicate.
      return _dedupeById([...connected, ...pending]).slice(0, 20);

    } else if (resourceType === 'projects') {
      // Projects come from Supabase, not graph nodes
      if (!_enrichedData.projects) return [];
      filtered = _visibleProjects(tier);
      // Sort first, then slice so the newest/alphabetically-first items survive truncation
      const openCounts = _enrichedData.openTaskCounts;
      const ownIds = new Set(_ownProjects().map(p => p.id));
      return filtered
        .map(p => {
          const openCount = openCounts ? (openCounts.get(p.id) || 0) : 0;
          const own = ownIds.has(p.id);
          const metaParts = [own ? 'Yours' : '', p.status || ''];
          if (openCount > 0) metaParts.push(`${openCount} open`);
          return { id: p.id, name: p.title || 'Untitled Project', meta: metaParts.filter(Boolean).join(' · '), own };
        })
        // The member's own first, then alphabetically.
        .sort((a, b) => (Number(b.own) - Number(a.own)) || a.name.localeCompare(b.name))
        .slice(0, 20);

    } else if (resourceType === 'themes') {
      // Skills come from Supabase (_loadSkills), not graph nodes
      const skills = _enrichedData.skills;
      if (!skills || skills.length === 0) return [];
      return skills
        .slice(0, 15)
        .map(t => ({ id: t.id, name: t.label, meta: `${t.count} ${t.count === 1 ? 'member' : 'members'}` }));

    } else if (resourceType === 'organizations') {
      // Organizations come from Supabase, not graph nodes
      const allOrgs = _enrichedData.organizations;
      if (!allOrgs || allOrgs.length === 0) return STUB_ORGANIZATIONS;
      // Keep the organization directory discoverable in every tier. Users
      // who are not members can request access directly from each row.
      filtered = allOrgs;
      return filtered
        .slice(0, 10)
        .map(o => {
          const id = String(o.id);
          const member = _enrichedData.myOrgIds?.has(id);
          const pending = _enrichedData.myOrgPendingIds?.has(id);
          return {
            id,
            name: o.name || 'Unknown Org',
            meta: pending ? 'request pending' : (member ? 'connected' : 'open to join'),
            joinable: !member && !pending,
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name));

    } else if (resourceType === 'opportunities') {
      // Opportunities come from Supabase — real UUIDs only, no stubs.
      // Sort by recency BEFORE capping to 10: the fetch has no server-side
      // ORDER BY, so slicing first (as this used to) truncated on an
      // arbitrary row order and could drop a just-created opportunity
      // entirely. Newest-first also guarantees it survives the cap.
      const allOpps = _enrichedData.opportunities;
      if (!allOpps || allOpps.length === 0) return [];
      const byRecency = (o) => o.created_at ? new Date(o.created_at).getTime() : 0;
      // Re-check the visibility contract here too (fail closed): the DB
      // query already filters, but _enrichedData.opportunities can also be
      // updated by the post-create optimistic merge, so this is the single
      // point every opportunity must clear before being rendered.
      return allOpps
        .filter(_isEligibleExploreOpportunity)
        .sort((a, b) => byRecency(b) - byRecency(a))
        .slice(0, 10)
        .map(o => ({ id: o.id, name: o.title || 'Untitled Opportunity', meta: o.status || '' }));
    }

    return [];
  }

  // Message (connected) or Connect (not yet), with View profile kept as the
  // quieter way to learn more. A request is never sent from one tap: Connect
  // shows what will happen, and only "Send request" sends it.
  function _personActions(item) {
    const id = _escapeHtml(String(item.id));
    const name = _escapeHtml(item.name);
    const profile = `<button type="button" class="udc-resource-show-btn udc-person-profile" data-id="${id}" title="View profile" aria-label="View profile of ${name}">Profile</button>`;
    let primary = '';
    if (item.relation === 'connected') primary = `<button type="button" class="udc-person-message" data-id="${id}" aria-label="Message ${name}">Message</button>`;
    else if (item.relation === 'none') primary = `<button type="button" class="udc-person-connect" data-id="${id}" aria-expanded="false" aria-label="Connect with ${name}">Connect</button>`;
    // Pending: the row already says "Connection request"; nothing to repeat.
    return `<div class="udc-person-actions">${primary}${profile}</div>`;
  }

  function _wirePersonActions(list) {
    list.querySelectorAll('.udc-person-message').forEach(btn => btn.addEventListener('click', event => {
      event.stopPropagation();
      window.openMessageForUser?.(btn.dataset.id);
    }));
    list.querySelectorAll('.udc-person-connect').forEach(btn => btn.addEventListener('click', event => {
      event.stopPropagation();
      const row = btn.closest('.udc-resource-item');
      const open = row.querySelector(':scope > .udc-person-note');
      if (open) { open.remove(); btn.setAttribute('aria-expanded', 'false'); btn.focus(); return; }
      const person = row.querySelector('.udc-resource-name')?.textContent || 'them';
      const why = row.querySelector('.udc-resource-meta')?.textContent || '';
      const form = document.createElement('form');
      form.className = 'udc-person-note';
      // An optional note goes with the request (only the two of them can
      // read it, and it can't be changed once sent). The member confirms
      // exactly what is sent and who sees it.
      const noteId = `udc-person-note-${String(btn.dataset.id).replace(/[^a-zA-Z0-9_-]/g, '')}`;
      const max = window.ConnectionNotes?.MAX || 280;
      form.innerHTML = `
        <p class="udc-person-note-hint">Send ${_escapeHtml(person)} a connection request? They see your profile and can accept or decline. Once connected, you can message each other.</p>
        ${window.ConnectionNotes ? `<label class="udc-person-note-label" for="${noteId}">Add a note <span>(optional, only ${_escapeHtml(person)} sees it)</span></label>
        <textarea id="${noteId}" class="udc-person-note-text" rows="2" maxlength="${max}" placeholder="Why you’d like to connect"></textarea>` : ''}
        <div class="udc-person-note-actions"><button type="submit">Send request</button><button type="button" class="udc-person-note-cancel">Cancel</button></div>
        <p class="udc-person-note-status" role="status"></p>`;
      row.append(form);
      btn.setAttribute('aria-expanded', 'true');
      form.querySelector('button[type="submit"]').focus();
      form.addEventListener('click', e => e.stopPropagation());
      form.querySelector('.udc-person-note-cancel').addEventListener('click', () => { form.remove(); btn.setAttribute('aria-expanded', 'false'); btn.focus(); });
      form.addEventListener('submit', async e => {
        e.preventDefault();
        const send = form.querySelector('button[type="submit"]');
        const status = form.querySelector('.udc-person-note-status');
        if (send.disabled) return;
        send.disabled = true; status.textContent = 'Sending…';
        const sent = await _sendConnectionRequest(btn.dataset.id, form.querySelector('.udc-person-note-text')?.value || '');
        const result = sent.result;
        if (result === 'accepted') {
          // Connected meanwhile (another tab or device): show Message, not a request.
          if (!(_enrichedData.acceptedConnections || []).some(p => String(p.id) === String(btn.dataset.id))) {
            _enrichedData.acceptedConnections = [...(_enrichedData.acceptedConnections || []), { id: btn.dataset.id, name: person, skills: [] }];
          }
          window.showToast?.(`You’re already connected with ${person}.`, 'success');
          _renderResources(_currentTier);
          $id('udc-resource-list')?.querySelector(`.udc-resource-item[data-id="${CSS.escape(btn.dataset.id)}"] .udc-person-message`)?.focus();
        } else if (result === 'sent' || result === 'pending') {
          _enrichedData.pendingConnections = [...(_enrichedData.pendingConnections || []), { id: btn.dataset.id, name: person }];
          window.showToast?.(result === 'sent'
            ? (sent.noteDropped ? `Request sent to ${person}, without your note (notes aren’t available yet).` : `Request sent to ${person}.`)
            : `You already have a request with ${person}.`, 'success');
          _renderResources(_currentTier);
          $id('udc-resource-list')?.querySelector(`.udc-resource-item[data-id="${CSS.escape(btn.dataset.id)}"] .udc-person-profile`)?.focus();
        } else {
          send.disabled = false;
          status.textContent = 'Couldn’t send the request. Try again.';
        }
      });
    }));
  }

  // A plain pending request, as the profile panel sends. Row rules decide who
  // may insert; an existing request or connection is reported, not duplicated.
  async function _sendConnectionRequest(toId, note = '') {
    const done = (result, noteDropped = false) => ({ result, noteDropped });
    if (!window.supabase || !_userId || !toId || String(toId) === String(_userId)) return done('failed');
    try {
      const { data: existing } = await window.supabase.from('connections').select('id, status')
        .or(`and(from_user_id.eq.${_userId},to_user_id.eq.${toId}),and(from_user_id.eq.${toId},to_user_id.eq.${_userId})`)
        .in('status', ['pending', 'accepted']);
      if (existing?.some(row => row.status === 'accepted')) return done('accepted');
      if (existing?.length) return done('pending');
      const row = { from_user_id: _userId, to_user_id: toId, status: 'pending', type: 'generic' };
      const { error, noteDropped } = window.ConnectionNotes
        ? await window.ConnectionNotes.insertRequest(row, note)
        : { error: (await window.supabase.from('connections').insert(row)).error, noteDropped: false };
      if (!error) { window.Telemetry?.logEvent?.('connection_requested', { entityType: 'person', entityId: toId }); return done('sent', noteDropped); }
      return done(error.code === '23505' ? 'pending' : 'failed');
    } catch (_) { return done('failed'); }
  }

  // The direct path to people (hybrid decision, 2026-12-03): pilot members
  // with the Experience Presentation see why each person matters and contact
  // them from the row. Everyone else keeps the existing rows.
  function _directPeopleOn() {
    return !!document.documentElement?.classList?.contains?.('xp-v033');
  }

  function _naturalList(terms) {
    const t = terms.map(term => String(term).toLowerCase());
    return t.length < 2 ? (t[0] || '') : `${t.slice(0, -1).join(', ')} and ${t[t.length - 1]}`;
  }

  // "First L." for people the member is not connected to (as searchEngine.js
  // and node-panel.js show them).
  function _limitedDisplayName(rawName) {
    const parts = String(rawName || 'Community member').trim().split(/\s+/).filter(Boolean);
    if (parts.length < 2) return parts[0] || 'Community member';
    return `${parts[0]} ${parts[parts.length - 1][0]}.`;
  }

  function _resourceTerms(value) {
    const values = Array.isArray(value) ? value : (typeof value === 'string' ? value.split(',') : []);
    // Some skills were saved as a list written into one string ('["a","b"]');
    // drop the brackets and quotes so "[marketing" reads as "marketing".
    return values.map(item => String(item || '').trim().replace(/^[\[\s"']+|[\]\s"']+$/g, '').toLowerCase()).filter(Boolean);
  }

  function _connectionContext(person, myTerms) {
    const shared = _resourceTerms(person.skills).filter(skill => myTerms.has(skill));
    if (shared.length) {
      const label = shared[0].replace(/\b\w/g, letter => letter.toUpperCase());
      return `Shares ${label}`;
    }
    return 'Direct connection';
  }

  function _emptyStateCTA(type) {
    const defs = {
      people: {
        icon: 'fa-user-plus',
        msg: 'No people here yet',
        hint: 'Search the community to find someone relevant',
        cta: 'Find People',
        action: () => {
          const input = document.getElementById('global-search');
          if (input) { input.focus(); input.scrollIntoView({ behavior: 'smooth' }); }
        },
      },
      projects: {
        icon: 'fa-rocket',
        msg: 'No projects here yet',
        hint: 'Start or join one to collaborate',
        cta: 'Create Project',
        action: () => document.getElementById('udc-add-resource-btn')?.click(),
      },
      themes: {
        icon: 'fa-lightbulb',
        msg: 'No skills here yet',
        hint: 'Skills help you find relevant people and projects',
        cta: null,
        action: null,
      },
      organizations: {
        icon: 'fa-building',
        msg: 'No organizations here yet',
        hint: 'Join one to find people working toward a shared goal',
        cta: 'Create Org',
        action: () => document.getElementById('udc-add-resource-btn')?.click(),
      },
      opportunities: {
        icon: 'fa-star',
        msg: 'No opportunities here yet',
        hint: 'Discover open ways to contribute',
        cta: 'Post Opportunity',
        action: () => document.getElementById('udc-add-resource-btn')?.click(),
      },
    };
    const d = defs[type] || { icon: 'fa-inbox', msg: 'Nothing here yet', hint: '', cta: null };
    const id = `udc-empty-cta-${type}`;
    // Wire click after render
    setTimeout(() => {
      if (d.action) document.getElementById(id)?.addEventListener('click', d.action);
    }, 0);
    return `
      <div style="text-align:center; padding:1.25rem 0.5rem; color:var(--cd-text-dim);">
        <i class="fas ${d.icon}" style="font-size:1.6rem; opacity:0.35; display:block; margin-bottom:0.5rem;"></i>
        <div style="font-size:0.8rem; font-weight:600; margin-bottom:0.25rem;">${d.msg}</div>
        ${d.hint ? `<div style="font-size:0.72rem; opacity:0.6; margin-bottom:0.6rem;">${d.hint}</div>` : ''}
        ${d.cta ? `<button id="${id}" style="
          font-size:0.72rem; font-weight:600; padding:0.35rem 0.85rem;
          border-radius:6px; border:1px solid rgba(0,224,255,0.3);
          background:rgba(0,224,255,0.08); color:var(--cd-accent);
          cursor:pointer;">${d.cta}</button>` : ''}
      </div>`;
  }

  /* ================================================================
     ADD RESOURCE — inline form inside the Network Command panel
     ================================================================ */

  /** Types that support in-panel creation */
  const _ADDABLE_TYPES = new Set(['projects', 'organizations', 'opportunities']);

  /** Show/hide the add button depending on active tab */
  function _updateAddButtonVisibility(resourceType) {
    const btn = $id('udc-add-resource-btn');
    if (!btn) return;
    btn.style.display = _ADDABLE_TYPES.has(resourceType) ? 'flex' : 'none';
  }

  /** Wire the add button's click handler */
  function _wireAddButton() {
    const btn = $id('udc-add-resource-btn');
    if (!btn) return;
    btn.addEventListener('click', () => {
      if (_addFormOpen) {
        _closeAddForm();
      } else {
        _openAddForm(_activeResourceTab);
      }
    });
  }

  /** Wire the Network Insights collapsible accordion */
  function _wireInsightsToggle() {
    const toggle = $id('cd-insights-toggle');
    const body   = $id('cd-insights-body');
    if (!toggle || !body) return;
    toggle.addEventListener('click', () => {
      const expanded = toggle.getAttribute('aria-expanded') === 'true';
      toggle.setAttribute('aria-expanded', String(!expanded));
      body.hidden = expanded;
    });
  }

  function _setExploreExpanded(expanded) {
    const body = $id('cd-explore-body');
    const toggle = $id('cd-explore-toggle');
    if (!body || !toggle) return;
    const dedicated = document.body.dataset.destination === 'explore';
    toggle.disabled = dedicated;
    const next = dedicated || window.innerWidth >= 1024 ? true : Boolean(expanded);
    body.hidden = !next;
    toggle.setAttribute('aria-expanded', String(next));
    toggle.querySelector('i')?.classList.toggle('fa-chevron-up', next);
    toggle.querySelector('i')?.classList.toggle('fa-chevron-down', !next);
  }

  function _wireExploreToggle() {
    const toggle = $id('cd-explore-toggle');
    const body = $id('cd-explore-body');
    if (!toggle || !body || toggle.dataset.wired === 'true') return;
    toggle.dataset.wired = 'true';
    toggle.addEventListener('click', () => {
      _setExploreExpanded(toggle.getAttribute('aria-expanded') !== 'true');
    });
    _setExploreExpanded(window.innerWidth >= 1024);
    window.addEventListener('resize', () => _setExploreExpanded(toggle.getAttribute('aria-expanded') === 'true'), { passive: true });
  }

  /** Auto-open the Insights section once content is ready (first action surface) */
  function _autoOpenFirstSection() {
    const toggle = $id('cd-insights-toggle');
    const body   = $id('cd-insights-body');
    if (!toggle || !body) return;
    toggle.setAttribute('aria-expanded', 'true');
    body.hidden = false;
  }

  /** Wire avatar click → open profile modal (same as top-nav user circle) */
  function _wireAvatarClick() {
    const avatar = $id('cd-avatar');
    if (!avatar) return;
    avatar.addEventListener('click', () => {
      if (typeof window.openProfileModal === 'function') {
        window.openProfileModal();
      }
    });
  }

  /** Wire admin button → open admin panel (hidden until admin role confirmed) */
  function _wireAdminBtn() {
    const btn = $id('cd-admin-btn');
    if (!btn) return;
    btn.addEventListener('click', () => {
      if (typeof window.openAdminPanel === 'function') {
        window.openAdminPanel();
      }
    });
    // Show immediately if already confirmed admin
    if (typeof window.isAdminUser === 'function' && window.isAdminUser()) {
      btn.style.display = '';
    }
  }

  function _wireReflectionControls() {
    const panel = $id('network-reflection');
    const toggle = $id('network-reflection-toggle');
    const resizer = $id('network-reflection-resizer');
    if (!panel || !toggle || !resizer || panel.dataset.controlsWired === 'true') return;
    panel.dataset.controlsWired = 'true';

    function syncResizer() {
      const desktop = window.innerWidth >= 1024;
      const collapsed = document.body.classList.contains('reflection-collapsed');
      const min = collapsed ? 0 : desktop ? 280 : 150;
      const max = desktop ? 560 : Math.max(150, Math.round(window.innerHeight * .75));
      const rect = panel.getBoundingClientRect();
      const now = Math.max(min, Math.min(max, Math.round(desktop ? rect.width : rect.height)));
      resizer.setAttribute('aria-orientation', desktop ? 'vertical' : 'horizontal');
      resizer.setAttribute('aria-valuemin', String(min));
      resizer.setAttribute('aria-valuemax', String(max));
      resizer.setAttribute('aria-valuenow', String(now));
      resizer.setAttribute('aria-valuetext', `${now} pixels ${desktop ? 'wide' : 'high'}`);
      resizer.setAttribute('aria-disabled', String(collapsed));
      resizer.tabIndex = collapsed ? -1 : 0;
    }
    window.addEventListener('resize', syncResizer, {passive:true});
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(syncResizer).observe(panel);

    const setCollapsed = (collapsed) => {
      document.body.classList.toggle('reflection-collapsed', collapsed);
      toggle.setAttribute('aria-expanded', String(!collapsed));
      toggle.setAttribute('aria-label', `${collapsed ? 'Expand' : 'Collapse'} Network Reflection`);
      toggle.querySelector('i')?.classList.toggle('fa-chevron-up', collapsed);
      toggle.querySelector('i')?.classList.toggle('fa-chevron-down', !collapsed);
      syncResizer();
      try { localStorage.setItem('networkReflectionCollapsed', String(collapsed)); } catch (_) { /* storage optional */ }
    };

    try {
      const stored = localStorage.getItem('networkReflectionCollapsed');
      // On phones the reflection is a compact Today card first; members can
      // expand it when they want the full context and actions.
      setCollapsed(stored === null ? window.innerWidth < 1024 : stored === 'true');
    } catch (_) { setCollapsed(window.innerWidth < 1024); }
    toggle.addEventListener('click', () => setCollapsed(!document.body.classList.contains('reflection-collapsed')));

    const moreToggle = $id('network-reflection-more-toggle');
    const secondary = $id('network-reflection-secondary');
    if (moreToggle && secondary && moreToggle.dataset.wired !== 'true') {
      moreToggle.dataset.wired = 'true';
      moreToggle.addEventListener('click', () => {
        const expanded = moreToggle.getAttribute('aria-expanded') === 'true';
        moreToggle.setAttribute('aria-expanded', String(!expanded));
        moreToggle.classList.toggle('is-open', !expanded);
        secondary.hidden = expanded;
      });
      secondary.hidden = window.innerWidth < 1024;
    }

    const setSize = (clientX, clientY) => {
      if (window.innerWidth >= 1024) {
        const width = Math.max(280, Math.min(560, window.innerWidth - clientX));
        document.documentElement.style.setProperty('--reflection-width', `${width}px`);
        try { localStorage.setItem('networkReflectionDesktopWidth', String(width)); } catch (_) { /* storage optional */ }
      } else {
        const height = Math.max(150, Math.min(window.innerHeight * 0.75, window.innerHeight - clientY - 60));
        document.documentElement.style.setProperty('--reflection-mobile-height', `${height}px`);
        try { localStorage.setItem('networkReflectionMobileHeight', String(height)); } catch (_) { /* storage optional */ }
      }
      syncResizer();
    };

    try {
      const desktopWidth = Number(localStorage.getItem('networkReflectionDesktopWidth'));
      const mobileHeight = Number(localStorage.getItem('networkReflectionMobileHeight'));
      if (desktopWidth >= 280 && desktopWidth <= 560) document.documentElement.style.setProperty('--reflection-width', `${desktopWidth}px`);
      if (mobileHeight >= 150) document.documentElement.style.setProperty('--reflection-mobile-height', `${mobileHeight}px`);
    } catch (_) { /* storage optional */ }

    resizer.addEventListener('pointerdown', (event) => {
      if (document.body.classList.contains('reflection-collapsed')) return;
      event.preventDefault();
      resizer.setPointerCapture?.(event.pointerId);
      document.body.classList.add('reflection-resizing');
      const move = (moveEvent) => setSize(moveEvent.clientX, moveEvent.clientY);
      const end = () => {
        document.body.classList.remove('reflection-resizing');
        resizer.removeEventListener('pointermove', move);
        resizer.removeEventListener('pointerup', end);
        resizer.removeEventListener('pointercancel', end);
      };
      resizer.addEventListener('pointermove', move);
      resizer.addEventListener('pointerup', end);
      resizer.addEventListener('pointercancel', end);
    });

    resizer.addEventListener('keydown', (event) => {
      const desktop = window.innerWidth >= 1024;
      const relevantKey = desktop
        ? ['ArrowLeft', 'ArrowRight'].includes(event.key)
        : ['ArrowUp', 'ArrowDown'].includes(event.key);
      if (!relevantKey || document.body.classList.contains('reflection-collapsed')) return;
      event.preventDefault();
      const rect = panel.getBoundingClientRect();
      const step = event.shiftKey ? 40 : 16;
      if (desktop) {
        const width = rect.width + (event.key === 'ArrowLeft' ? step : -step);
        setSize(window.innerWidth - width, rect.top);
      } else {
        const height = rect.height + (event.key === 'ArrowUp' ? step : -step);
        setSize(rect.left, window.innerHeight - height - 60);
      }
    });

    const updateOrientation = () => resizer.setAttribute('aria-orientation', window.innerWidth >= 1024 ? 'vertical' : 'horizontal');
    updateOrientation();
    window.addEventListener('resize', updateOrientation);
  }

  /**
   * Wire the Network Reflection stepper — presents its objective sections
   * ("Waiting On You", "Current Focus", "Your Brief", "Your Network",
   * "Next Moves") one at a time instead of a long scroll, since each is a
   * standalone objective rather than part of one continuous read.
   * Sections still toggle their own `hidden` attribute based on whether they
   * have content (see start-daily-digest.js); a MutationObserver here just
   * recomputes which of the currently-visible sections is "current" whenever
   * that changes.
   */
  function _wireReflectionStepper() {
    const container = $id('network-reflection-steps');
    const nav = $id('network-reflection-stepper-nav');
    const prevBtn = $id('network-reflection-step-prev');
    const nextBtn = $id('network-reflection-step-next');
    const label = $id('network-reflection-step-label');
    if (!container || !nav || !prevBtn || !nextBtn || !label || container.dataset.stepperWired === 'true') return;
    container.dataset.stepperWired = 'true';
    let currentIndex = 0;

    const visibleSteps = () =>
      Array.from(container.querySelectorAll(':scope > .network-reflection-section')).filter(section =>
        !section.hidden
      );

    const update = () => {
      const steps = visibleSteps();
      container.querySelectorAll('.network-reflection-section').forEach(section => {
        section.classList.remove('network-reflection-step-active');
        section.setAttribute('aria-hidden', section.hidden ? 'true' : 'false');
      });

      if (!steps.length) {
        nav.hidden = true;
        return;
      }

      nav.hidden = true;
    };

    prevBtn.addEventListener('click', () => { currentIndex -= 1; update(); });
    nextBtn.addEventListener('click', () => { currentIndex += 1; update(); });

    new MutationObserver(update).observe(container, { attributes: true, attributeFilter: ['hidden'], subtree: true });
    update();
  }

  /** Wire the Actions button. Messages is the Inbox destination (app-nav.js). */
  function _wireBellBtn() {
    // Actions button → open unified panel (shows connection requests, bids, etc.)
    const actionsBtn = $id('cd-actions-btn');
    if (actionsBtn) {
      actionsBtn.addEventListener('click', () => {
        if (window.UnifiedNotifications?.showPanel) {
          window.UnifiedNotifications.showPanel('actions');
        }
      });
    }
  }

  /** Close the form and reset button state */
  function _closeAddForm() {
    _addFormOpen = false;
    const formEl = $id('udc-add-form');
    if (formEl) formEl.classList.add('hidden');
    const btn = $id('udc-add-resource-btn');
    if (btn) btn.classList.remove('active');
  }

  /** Open and render the form for the given resource type */
  function _openAddForm(resourceType) {
    const formEl = $id('udc-add-form');
    if (!formEl || !_ADDABLE_TYPES.has(resourceType)) return;

    _addFormOpen = true;
    const btn = $id('udc-add-resource-btn');
    if (btn) btn.classList.add('active');

    let formHTML = '';

    if (resourceType === 'projects') {
      formHTML = `
        <div class="udc-add-form-label"><i class="fas fa-lightbulb" style="margin-right:0.3em;"></i>New Project</div>
        <input type="text" id="udc-add-name" placeholder="Project name…" maxlength="60" autocomplete="off" />
        <input type="text" id="udc-add-desc" placeholder="Brief description…" maxlength="120" autocomplete="off" />
        <div class="udc-add-form-actions">
          <button type="button" class="udc-add-form-cancel" id="udc-add-cancel">Cancel</button>
          <button type="button" class="udc-add-form-submit" id="udc-add-submit">
            <i class="fas fa-plus"></i> Create
          </button>
        </div>`;
    } else if (resourceType === 'organizations') {
      formHTML = `
        <div class="udc-add-form-label"><i class="fas fa-building" style="margin-right:0.3em;"></i>New Organization</div>
        <input type="text" id="udc-add-name" placeholder="Organization name…" maxlength="60" autocomplete="off" />
        <input type="text" id="udc-add-desc" placeholder="Mission or focus…" maxlength="120" autocomplete="off" />
        <div class="udc-add-form-actions">
          <button type="button" class="udc-add-form-cancel" id="udc-add-cancel">Cancel</button>
          <button type="button" class="udc-add-form-submit" id="udc-add-submit">
            <i class="fas fa-plus"></i> Add Org
          </button>
        </div>`;
    } else if (resourceType === 'opportunities') {
      formHTML = `
        <div class="udc-add-form-label"><i class="fas fa-bolt" style="margin-right:0.3em;"></i>New Opportunity</div>
        <input type="text" id="udc-add-name" placeholder="Role or opportunity title…" maxlength="60" autocomplete="off" />
        <select id="udc-add-type">
          <option value="full-time">Full-time</option>
          <option value="part-time">Part-time</option>
          <option value="contract">Contract</option>
          <option value="internship">Internship</option>
          <option value="volunteer" selected>Volunteer</option>
        </select>
        <input type="text" id="udc-add-desc" placeholder="Brief description…" maxlength="120" autocomplete="off" />
        <div class="udc-add-form-actions">
          <button type="button" class="udc-add-form-cancel" id="udc-add-cancel">Cancel</button>
          <button type="button" class="udc-add-form-submit" id="udc-add-submit">
            <i class="fas fa-plus"></i> Post
          </button>
        </div>`;
    }

    formEl.innerHTML = formHTML;
    formEl.classList.remove('hidden');

    // Wire cancel
    const cancelBtn = $id('udc-add-cancel');
    if (cancelBtn) cancelBtn.addEventListener('click', _closeAddForm);

    // Wire submit
    const submitBtn = $id('udc-add-submit');
    if (submitBtn) {
      submitBtn.addEventListener('click', () => _handleAddSubmit(resourceType));
    }

    // Wire Enter key on inputs
    formEl.querySelectorAll('input').forEach(input => {
      input.addEventListener('keydown', e => {
        if (e.key === 'Enter') _handleAddSubmit(resourceType);
        if (e.key === 'Escape') _closeAddForm();
      });
    });

    // Auto-focus first text input
    const first = formEl.querySelector('input[type="text"]');
    if (first) setTimeout(() => first.focus(), 50);
  }

  /** Handle the submit action for the add form */
  async function _handleAddSubmit(resourceType) {
    if (resourceType === 'organizations' && _organizationCreateInFlight) return;

    const nameEl = $id('udc-add-name');
    const descEl = $id('udc-add-desc');
    const typeEl = $id('udc-add-type');

    const name = nameEl ? nameEl.value.trim() : '';
    if (!name) {
      if (nameEl) {
        nameEl.style.borderColor = 'rgba(255, 80, 80, 0.65)';
        setTimeout(() => { nameEl.style.borderColor = ''; }, 1600);
        nameEl.focus();
      }
      return;
    }

    const desc   = descEl ? descEl.value.trim() : '';
    const opType = typeEl ? typeEl.value : '';

    let completed = true;
    if (resourceType === 'projects') {
      // Delegate to the existing project creation modal if available
      if (typeof window.showEnhancedProjectCreation === 'function') {
        window.showEnhancedProjectCreation();
      } else if (typeof window.showCreateProjectForm === 'function') {
        window.showCreateProjectForm();
      } else {
        _showAddConfirmation('project', name);
      }
    } else if (resourceType === 'organizations') {
      const submitBtn = $id('udc-add-submit');
      if (!window.OrganizationManager?.createOrganization) {
        completed = false;
        window.retryPostAuthModule?.('organization-manager.js');
        const message = 'Organization creation is still loading. Please try again.';
        if (window.showToastNotification) window.showToastNotification(message, 'error');
        else alert(message);
      } else {
        _organizationCreateInFlight = true;
        if (submitBtn) submitBtn.disabled = true;
        try {
          const organization = await window.OrganizationManager.createOrganization({
            name,
            description: desc || null,
          });
          _applyOrganizationCreateResult(organization);
        } catch (error) {
          completed = false;
          console.error('[CommandDashboard] Failed to create organization:', error);
          // OrganizationManager owns the user-facing error toast so the same
          // validation/authorization message is not shown twice.
        } finally {
          _organizationCreateInFlight = false;
          if (submitBtn) submitBtn.disabled = false;
        }
      }
    } else if (resourceType === 'opportunities') {
      // Map form type values to schema opportunity type + commitment
      const typeMap = { 'full-time': 'job', 'part-time': 'job', 'contract': 'contract', 'internship': 'internship', 'volunteer': 'volunteer' };
      const commitmentMap = { 'full-time': 'full-time', 'part-time': 'part-time' };
      const oppData = {
        title: name,
        opportunity_type: typeMap[opType] || 'volunteer',
        commitment: commitmentMap[opType] || null,
        description: desc || name,
        status: 'open',
        is_public: true,
        posted_by: _userId,
        organization_id: null,
      };
      if (window.supabase && _userId) {
        // .select().single() returns the canonical inserted row (real id,
        // created_at, etc.) so the Explore list can be updated immediately
        // without waiting on a full refetch round-trip.
        window.supabase.from('opportunities').insert(oppData).select().single().then(_applyOpportunityInsertResult);
      }
      const meta = opType ? `${opType}${desc ? ' · ' + desc.slice(0, 30) : ''}` : undefined;
      _showAddConfirmation(resourceType, name, meta);
    }

    if (completed) _closeAddForm();
  }

  /** Flash a newly-added item at the top of the resource list */
  function _showAddConfirmation(type, name, meta) {
    const list = $id('udc-resource-list');
    if (!list) return;

    // Remove the "none found" placeholder if present
    const empty = list.querySelector('.udc-resource-empty');
    if (empty) empty.remove();

    const item = document.createElement('div');
    item.className = 'udc-resource-item';
    item.style.cssText = 'border-color:rgba(0,200,140,0.4);background:rgba(0,200,140,0.06);';
    item.innerHTML = `
      <div class="udc-resource-info">
        <span class="udc-resource-name">${_escapeHtml(name)}</span>
        ${meta ? `<span class="udc-resource-meta">${_escapeHtml(meta)}</span>` : ''}
      </div>
      <span style="font-size:0.6rem;color:#00c88c;flex-shrink:0;">+ Added</span>
    `;

    // Insert after the section label
    const label = list.querySelector('.udc-resource-section-label');
    if (label && label.nextSibling) {
      list.insertBefore(item, label.nextSibling);
    } else {
      list.prepend(item);
    }

    // Fade out after 4 s
    setTimeout(() => {
      item.style.transition = 'opacity 0.4s';
      item.style.opacity = '0';
      setTimeout(() => item.remove(), 450);
    }, 4000);
  }

  /* ================================================================
     UTILITIES
     ================================================================ */

  function _escapeHtml(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /* ================================================================
     PUBLIC API
     ================================================================ */
  return {
    initialize,
    setWorkspaceView,
    switchTier,
    selectResourceTab: _switchResourceTab,
    getCurrentTier: () => _currentTier,
    /** Called by the notification system to update unread message count */
    setUnreadMessages(n) {
      _unreadMessages = Math.max(0, parseInt(n, 10) || 0);
      // Drive the Inbox badge in the main navigation
      window.AppNav?.setUnread?.(_unreadMessages);
    },
    /** Called externally to push a fresh profile (e.g. after profile edit) */
    renderIdentity(profile) {
      _renderIdentity(profile);
    },
    /** Refresh Supabase-enriched data (projects, orgs, connections) and re-render */
    async refreshEnrichedData() {
      await _loadEnrichedData();
    },
    /**
     * TEST-ONLY: exercises the real Explore "people" composition + dedupe
     * path (_getResourceItems / _dedupeById) without requiring a live
     * Supabase session or full DOM initialize(). Not used by the app.
     */
    __testGetPeopleResourceItems(userId, enrichedData) {
      _userId = userId;
      Object.assign(_enrichedData, enrichedData);
      return _getResourceItems(_currentTier, 'people');
    },
    /**
     * TEST-ONLY: exercises the real Explore "opportunities" composition
     * path (_getResourceItems / recency sort + cap) without a live
     * Supabase session. Not used by the app.
     */
    __testGetOpportunityResourceItems(userId, enrichedData) {
      _userId = userId;
      Object.assign(_enrichedData, enrichedData);
      return _getResourceItems(_currentTier, 'opportunities');
    },
    /**
     * TEST-ONLY: exercises the real post-create insert-result handler
     * (_applyOpportunityInsertResult) — local merge + dedupe + refetch
     * trigger — without a live Supabase session or the DOM add-form.
     * Not used by the app.
     */
    __testApplyOpportunityInsertResult(userId, enrichedData, insertResult) {
      _userId = userId;
      Object.assign(_enrichedData, enrichedData);
      _applyOpportunityInsertResult(insertResult);
      return _enrichedData.opportunities;
    },
    /** TEST-ONLY: verifies canonical organization create results enter Explore. */
    __testApplyOrganizationCreateResult(userId, enrichedData, organization) {
      _userId = userId;
      Object.assign(_enrichedData, enrichedData);
      _applyOrganizationCreateResult(organization);
      return {
        organizations: _enrichedData.organizations,
        myOrgIds: [...(_enrichedData.myOrgIds || [])],
      };
    },
    /** TEST-ONLY: drives overlapping enriched refreshes with a fake Supabase client. */
    async __testLoadEnrichedData(userId) {
      _userId = userId;
      await _loadEnrichedData();
    },
    /** TEST-ONLY: reads the organization portion of enriched state. */
    __testGetOrganizationState() {
      return {
        organizations: _enrichedData.organizations,
        myOrgIds: [...(_enrichedData.myOrgIds || [])],
      };
    },
    /** TEST-ONLY: exercises all submission-path guards in the real handler. */
    async __testHandleAddSubmit(resourceType) {
      await _handleAddSubmit(resourceType);
    },
    /**
     * TEST-ONLY: direct access to the Explore opportunity visibility
     * contract (status/is_public/application_deadline). Not used by the app.
     */
    __testIsEligibleExploreOpportunity(opp) {
      return _isEligibleExploreOpportunity(opp);
    },
  };

})();

console.log('[CommandDashboard] Loaded — window.CommandDashboard ready');
