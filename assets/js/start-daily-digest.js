// ============================================================================
// START SEQUENCE — DAILY DIGEST  (v2: Intelligence Engine + Mobile Split)
// ============================================================================
// Wires the Daily Intelligence Engine (generateDailyBrief) into the existing
// sequential digest UI.  Renders the brief ABOVE the network overview section.
// On mobile (≤768 px) activates a split-screen layout:
//   top  = Synapse graph   (#ie-split-synapse)
//   bottom = Intelligence  (#ie-split-intelligence — digest + brief)
// Desktop layout is completely unchanged.
// ============================================================================

console.log('%c📰 START Daily Digest - Loading (v2)', 'color:#0f8; font-weight:bold;');

// ============================================================================
// ENGINE LOADER — dynamic import so this stays a classic (non-module) script
// while still loading the ES-module engine.
// _SCRIPT_BASE is captured synchronously while document.currentScript is valid.
// ============================================================================
const _SCRIPT_BASE = (() => {
  try {
    const src = document.currentScript && document.currentScript.src || '';
    return src.replace(/\/[^/?#]+(\?[^#]*)?(#.*)?$/, '/');
  } catch (_) { return ''; }
})();

let _briefEnginePromise = null;
let _lastDailyBrief = null;
let _conciergeSaved = false;
let _conciergeDismissed = new Set();
let _conciergeRelatedIds = new Set();
let _conciergeRelatedLoadedFor = null;
// Bumped on sign-out: a brief or Reflection render still running for the
// previous member writes nothing.
let _accountGeneration = 0;
let _reflectionRenderId = 0;

// Home (home-view.js) follows the brief: 'loading', 'ready' or 'unavailable'.
let _briefStatus = 'loading';
function _setBriefStatus(status) {
  _briefStatus = status;
  window.dispatchEvent(new CustomEvent('daily-brief-updated', { detail: { status } }));
}

// A brief is shown only to the member it was generated for.
function _briefIsCurrent(brief) {
  const memberId = window.currentUserProfile?.id;
  return !!brief && memberId != null && String(brief.user?.community_id) === String(memberId);
}

function _conciergeStorageKey(profile) {
  const id = profile?.id || profile?.user_id || window.currentUserProfile?.id || 'anonymous';
  return `ie:collaboration-concierge:${id}:${new Date().toISOString().slice(0, 10)}`;
}

function _loadConciergeState(profile) {
  _conciergeSaved = false;
  _conciergeDismissed = new Set();
  try {
    const raw = localStorage.getItem(_conciergeStorageKey(profile));
    const state = raw ? JSON.parse(raw) : {};
    _conciergeSaved = !!state.saved;
    _conciergeDismissed = new Set(Array.isArray(state.dismissed) ? state.dismissed.map(String) : []);
  } catch (_) { /* local storage is optional */ }
}

// One Move is a new introduction: never someone with a request waiting in
// either direction or an existing connection. Keep this state scoped to the
// current community profile and reuse it for the Daily Brief and the desktop
// Reflection card so the two surfaces cannot disagree.
async function _loadConciergeRelatedConnections(profile) {
  const communityId = profile?.id || profile?.community_id;
  const client = window.supabase;
  if (!client || !communityId) {
    _conciergeRelatedIds = new Set();
    _conciergeRelatedLoadedFor = null;
    return _conciergeRelatedIds;
  }
  if (_conciergeRelatedLoadedFor === String(communityId)) return _conciergeRelatedIds;
  try {
    const { data, error } = await client
      .from('connections')
      .select('from_user_id, to_user_id')
      .in('status', ['pending', 'accepted'])
      .or(`from_user_id.eq.${communityId},to_user_id.eq.${communityId}`);
    if (error) throw error;
    _conciergeRelatedIds = new Set((data || [])
      .map(row => String(String(row.from_user_id) === String(communityId) ? row.to_user_id : row.from_user_id)));
    _conciergeRelatedLoadedFor = String(communityId);
  } catch (error) {
    // Suggestions remain available if the optional status check cannot load;
    // the brief already leaves these people out, and the send action performs
    // its own authoritative duplicate check.
    _conciergeRelatedIds = new Set();
    _conciergeRelatedLoadedFor = String(communityId);
    console.info('[NetworkReflection] Connection status filter unavailable:', error?.message || error);
  }
  return _conciergeRelatedIds;
}

function _saveConciergeState(profile) {
  try {
    localStorage.setItem(_conciergeStorageKey(profile), JSON.stringify({
      saved: _conciergeSaved,
      dismissed: [..._conciergeDismissed].slice(-20),
    }));
  } catch (_) { /* local storage is optional */ }
}

function _conciergeCandidates(brief) {
  const sections = [
    ...(brief?.sections?.people_worth_knowing || []).map(item => ({ item, type: 'person', priority: 3 })),
    ...(brief?.sections?.opportunities_for_you || []).map(item => ({ item, type: 'opportunity', priority: 2 })),
    ...(brief?.sections?.signals_moving || []).map(item => ({ item, type: null, priority: 1 })),
  ];
  return sections
    // People the member already knows are never offered as an introduction.
    .filter(({ item, type }) => !(type === 'person' && item.relationship))
    .map(({ item, type, priority }) => {
      const refs = item.primary_refs || [];
      const ref = type
        ? refs.find(value => String(value?.nodeType || '').toLowerCase() === type)
        : refs.find(value => ['project', 'opportunity'].includes(String(value?.nodeType || '').toLowerCase()));
      const resolvedType = type || String(ref?.nodeType || '').toLowerCase();
      return ref?.nodeId ? {
        id: `${resolvedType}:${ref.nodeId}`,
        entityId: String(ref.nodeId),
        type: resolvedType,
        name: ref.label || item.headline || 'Something worth exploring',
        reason: item.subhead || 'This is a useful next step based on your activity.',
        reasons: resolvedType === 'person' && Array.isArray(item.reasons) ? item.reasons : null,
        score: Number(item.score) || 0,
        priority,
      } : null;
    })
    .filter(Boolean)
    .sort((a, b) => (b.score - a.score) || (b.priority - a.priority))
    // One suggestion per thing: an opportunity can come both "for you" and as
    // a recent signal; the strongest reason is kept.
    .filter((item, index, all) => all.findIndex(other => other.id === item.id) === index);
}

function _getConciergeCandidate(brief, profile) {
  if (!_briefIsCurrent(brief)) return null;
  _loadConciergeState(profile);
  const selfId = String(profile?.id ?? '');
  return _conciergeCandidates(brief).find(item => (
    !_conciergeDismissed.has(item.id)
    && (item.type !== 'person' || (item.entityId !== selfId && !_conciergeRelatedIds.has(String(item.entityId))))
  )) || null;
}

/**
 * Load (and cache) the intelligence engine ES module.
 * Returns promise resolving to { generateDailyBrief, getWhy }.
 */
async function _loadBriefEngine() {
  if (!_briefEnginePromise) {
    const url = _SCRIPT_BASE + 'intelligence/daily-brief-engine.js?v=met-follow-up-20261210-functional-reduction';
    _briefEnginePromise = import(url).catch(err => {
      _briefEnginePromise = null;   // allow retry
      throw err;
    });
  }
  return _briefEnginePromise;
}

// ============================================================================
// SAFE TEXT ESCAPE — used whenever user-supplied strings go into innerHTML
// ============================================================================
function _esc(str) {
  if (str == null) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// ============================================================================
// MOBILE SPLIT — module-level state (one instance per page lifetime)
// ============================================================================

/** Returns true when the viewport is in the mobile split range. */
const isMobileSplit = () => false; // DISABLED: Always use full-screen graph with bottom nav on mobile

let _splitBuilt = false;
let _splitOrig  = { synapseParent: null, synapseSibling: null,
                    digestParent: null,  digestSibling: null,
                    leftNav: null, leftNavParent: null, leftNavSibling: null,
                    rightNav: null, rightNavParent: null, rightNavSibling: null };

/** Inject split styles into <head> once — no external CSS file. */
function _injectSplitStyles() {
  if (document.getElementById('ie-mobile-split-styles')) return;
  const s = document.createElement('style');
  s.id = 'ie-mobile-split-styles';
  s.textContent = `
    #ie-mobile-split {
      position: fixed;
      inset: 0;
      display: flex;
      flex-direction: column;
      background: #05070b;
      z-index: 9999;
    }
    #ie-split-synapse {
      position: relative;
      flex: 0 0 45vh;
      min-height: 240px;
      border-bottom: 1px solid rgba(255,255,255,0.08);
      overflow: hidden;
    }
    #ie-split-intelligence {
      flex: 1 1 auto;
      overflow: auto;
      padding: 12px;
      padding-bottom: env(safe-area-inset-bottom);
    }
  `;
  document.head.appendChild(s);
}

/**
 * Build the mobile split layout.
 * Moves #synapse-main-view  → #ie-split-synapse   (top 45 vh).
 * Moves #start-options-container → #ie-split-intelligence (scrollable bottom).
 * Stores original parent + nextSibling for restoration.
 * Never throws — missing synapse is handled gracefully.
 */
function _buildSplit() {
  if (_splitBuilt || document.getElementById('ie-mobile-split')) return;

  const synapse = document.getElementById('synapse-main-view');
  // #start-options-container only exists in the modal flow; the notification-
  // panel path builds the split without it and injects its own content.
  const digest  = document.getElementById('start-options-container');

  _injectSplitStyles();

  const split   = document.createElement('div');
  split.id = 'ie-mobile-split';

  const topPane = document.createElement('div');
  topPane.id = 'ie-split-synapse';

  const botPane = document.createElement('div');
  botPane.id = 'ie-split-intelligence';

  // Only add the synapse top-pane when the graph element actually exists;
  // an empty 45 vh pane would waste most of the screen on pages without it.
  if (synapse) split.appendChild(topPane);
  split.appendChild(botPane);
  document.body.appendChild(split);

  // Move digest container — only when it exists (modal flow).
  if (digest) {
    _splitOrig.digestParent  = digest.parentNode;
    _splitOrig.digestSibling = digest.nextSibling || null;
    botPane.appendChild(digest);
  }

  // Move synapse graph (may not exist on every page)
  if (synapse) {
    _splitOrig.synapseParent  = synapse.parentNode;
    _splitOrig.synapseSibling = synapse.nextSibling || null;
    topPane.appendChild(synapse);

    // Signal synapse to repaint at new dimensions
    window.dispatchEvent(new Event('resize'));
    [window.__synapseResize, window.Synapse && window.Synapse.resize,
     window.CH && window.CH.resizeGraph]
      .forEach(fn => { if (typeof fn === 'function') { try { fn(); } catch (_) {} } });

    // Move HUD nav bars into the top pane so they stay visible above the
    // z-index:9999 split overlay.  #ie-split-synapse is position:relative so
    // the elements' position:absolute anchors to the pane, not the viewport.
    var rightNavEl = document.getElementById('btn-start-nav') &&
                     document.getElementById('btn-start-nav').parentNode;
    var leftNavEl  = document.getElementById('user-profile-combined') &&
                     document.getElementById('user-profile-combined').parentNode;
    if (rightNavEl) {
      _splitOrig.rightNav        = rightNavEl;
      _splitOrig.rightNavParent  = rightNavEl.parentNode;
      _splitOrig.rightNavSibling = rightNavEl.nextSibling || null;
      topPane.appendChild(rightNavEl);
    }
    if (leftNavEl) {
      _splitOrig.leftNav        = leftNavEl;
      _splitOrig.leftNavParent  = leftNavEl.parentNode;
      _splitOrig.leftNavSibling = leftNavEl.nextSibling || null;
      topPane.appendChild(leftNavEl);
    }
  }

  // Hide the (now-empty) modal chrome so it doesn't float over the split
  const modal    = document.getElementById('start-modal');
  const backdrop = document.getElementById('start-modal-backdrop');
  if (modal)    modal.style.display    = 'none';
  if (backdrop) backdrop.style.display = 'none';

  _splitBuilt = true;
}

/**
 * Tear down the split and restore all nodes to their original parents.
 * Safe to call even when split was never built.
 */
let _destroyingInProgress = false; // Guard against infinite recursion
function _destroySplit() {
  if (!_splitBuilt || _destroyingInProgress) return;
  _destroyingInProgress = true;

  const split = document.getElementById('ie-mobile-split');
  if (!split) { 
    _splitBuilt = false; 
    _destroyingInProgress = false;
    return; 
  }

  // If the Command Dashboard was moved into the split pane, restore it first
  // so it isn't destroyed when split.remove() runs.
  if (typeof window.UnifiedNotifications?._restoreMobileDashboard === 'function') {
    window.UnifiedNotifications._restoreMobileDashboard();
  }

  // Restore digest container
  const digest = document.getElementById('start-options-container');
  if (digest && _splitOrig.digestParent) {
    _splitOrig.digestParent.insertBefore(digest, _splitOrig.digestSibling);
  }

  // Restore synapse
  const synapse = document.getElementById('synapse-main-view');
  if (synapse && _splitOrig.synapseParent) {
    _splitOrig.synapseParent.insertBefore(synapse, _splitOrig.synapseSibling);
    window.dispatchEvent(new Event('resize'));
    [window.__synapseResize, window.Synapse && window.Synapse.resize,
     window.CH && window.CH.resizeGraph]
      .forEach(fn => { if (typeof fn === 'function') { try { fn(); } catch (_) {} } });
  }

  // Restore HUD nav bars — must happen BEFORE split.remove() so elements are
  // still in the DOM when we re-insert them into their original parents.
  if (_splitOrig.rightNav && _splitOrig.rightNavParent) {
    _splitOrig.rightNavParent.insertBefore(_splitOrig.rightNav, _splitOrig.rightNavSibling);
  }
  if (_splitOrig.leftNav && _splitOrig.leftNavParent) {
    _splitOrig.leftNavParent.insertBefore(_splitOrig.leftNav, _splitOrig.leftNavSibling);
  }

  split.remove();

  // Restore modal chrome visibility — _buildSplit() hid these; without
  // restoring them the modal is invisible the next time it is opened.
  const modal    = document.getElementById('start-modal');
  const backdrop = document.getElementById('start-modal-backdrop');
  if (modal)    modal.style.display    = '';
  if (backdrop) backdrop.style.display = '';

  // Remove the injected split stylesheet so it doesn't accumulate or
  // conflict if the split is rebuilt after a resize cycle.
  const splitStyle = document.getElementById('ie-mobile-split-styles');
  if (splitStyle) splitStyle.remove();

  _splitOrig  = { synapseParent: null, synapseSibling: null,
                  digestParent: null,  digestSibling: null,
                  leftNav: null, leftNavParent: null, leftNavSibling: null,
                  rightNav: null, rightNavParent: null, rightNavSibling: null };
  _splitBuilt = false;
  _destroyingInProgress = false; // Release guard
}

// Resize listener — enter/leave mobile, never leaks duplicate nodes
;(function _setupResizeHandler() {
  let _prev = isMobileSplit();
  window.addEventListener('resize', function () {
    const curr = isMobileSplit();
    if (curr && !_prev && !_splitBuilt) {
      // Entered mobile while digest is visible
      if (document.getElementById('start-options-container')) _buildSplit();
    } else if (!curr && _prev) {
      // Left mobile — restore
      _destroySplit();
    }
    _prev = curr;
  });
}());

// ============================================================================
// BRIEF DOM RENDERER
// All user-supplied text goes through textContent — never innerHTML injection.
// ============================================================================

/**
 * Lazy-render the Why? explanation into `container` on first click.
 * Fetches getWhy(why_key) from the already-loaded engine module.
 */
async function _renderWhyExpansion(container, why_key) {
  try {
    const { getWhy } = await _loadBriefEngine();
    container.textContent = '';   // clear loading indicator
    const payload = getWhy(why_key);

    if (!payload) {
      const msg = document.createElement('div');
      msg.style.cssText = 'color:rgba(255,255,255,0.38);font-size:0.78rem;padding:0.3rem 0;';
      msg.textContent   = 'Explanation not available.';
      container.appendChild(msg);
      return;
    }

    const box = document.createElement('div');
    box.style.cssText = [
      'background:rgba(0,14,32,0.88)',
      'border:1px solid rgba(0,224,255,0.14)',
      'border-radius:6px',
      'padding:0.65rem 0.75rem',
      'margin-top:0.45rem',
      'font-size:0.78rem',
      'line-height:1.48',
    ].join(';');

    // Factors list
    if (payload.factors && payload.factors.length) {
      const fTitle = document.createElement('div');
      fTitle.style.cssText = 'color:#00e0ff;font-weight:600;margin-bottom:0.22rem;';
      fTitle.textContent   = 'Factors:';
      box.appendChild(fTitle);

      const ul = document.createElement('ul');
      ul.style.cssText = 'color:rgba(255,255,255,0.68);margin:0 0 0.4rem 1.1rem;padding:0;';
      payload.factors.forEach(function (f) {
        const li = document.createElement('li');
        li.textContent = f;    // user-generated string — textContent only
        ul.appendChild(li);
      });
      box.appendChild(ul);
    }

    // Keywords
    if (payload.keywords && payload.keywords.length) {
      const kw = document.createElement('div');
      kw.style.cssText = 'color:rgba(255,255,255,0.66);margin-bottom:0.22rem;';
      kw.textContent   = 'Keywords: ' + payload.keywords.join(', ');
      box.appendChild(kw);
    }

    // Graph paths
    if (payload.paths && payload.paths.length) {
      const p = document.createElement('div');
      p.style.cssText = [
        'color:rgba(0,224,255,0.52)',
        'font-family:monospace',
        'font-size:0.72rem',
        'margin-bottom:0.22rem',
        'word-break:break-all',
      ].join(';');
      p.textContent = payload.paths.join(' | ');
      box.appendChild(p);
    }

    // Sub-scores
    if (payload.scores) {
      var entries = Object.entries(payload.scores)
        .filter(function (kv) { return kv[1] !== null && kv[1] !== undefined; })
        .map(function (kv) {
          var v = kv[1];
          return kv[0] + ': ' + (typeof v === 'number' ? (v * 100).toFixed(0) + '%' : v);
        }).join(' · ');
      if (entries) {
        const sc = document.createElement('div');
        sc.style.cssText = 'color:rgba(255,255,255,0.32);font-size:0.72rem;';
        sc.textContent   = entries;
        box.appendChild(sc);
      }
    }

    container.appendChild(box);
  } catch (_err) {
    const msg = document.createElement('div');
    msg.style.cssText = 'color:rgba(255,90,90,0.55);font-size:0.78rem;';
    msg.textContent   = 'Could not load explanation.';
    container.appendChild(msg);
  }
}

/**
 * Build a single ReportItem card.
 * Headline/subhead use textContent; structural chrome uses inline styles only.
 */
// The evidence sections: the member's own records, shown on Home and in the
// Next steps panel. Titles match the panel's.
const EVIDENCE_SECTIONS = [
  { key: 'collaboration',       title: 'Your collaborations',      icon: '🧩' },
  { key: 'capability_evidence', title: 'Capability Memory',        icon: '🧭' },
  { key: 'needs_and_offers',    title: 'Your requests and offers', icon: '🤝' },
  { key: 'completed_work',      title: 'Work you finished',        icon: '✅' },
];

/**
 * A short label for where a brief item comes from, derived only from its
 * evidence record (assets/js/intelligence/evidence-adapter.js):
 *   tone 'self'      — the member's own report or statement
 *   tone 'shared'    — shared by another member (a playbook), or recorded by
 *                      a project team; not verified
 *   tone 'confirmed' — confirmed by both members, or verified by the
 *                      playbook's author
 * Items without an evidence record (recommendations, invitations) get none,
 * except an invitation, which says so.
 */
// HPOE collaboration stages (daily-brief-engine.js _buildCollaboration):
// the label follows the stage, so the first action being confirmed is never
// read as an outcome being confirmed, and a proposed outcome never as a
// confirmed one.
const _COLLABORATION_STAGE_LABELS = {
  invitation:      { tone: 'self', text: 'Invitation · not yet accepted' },
  start:           { tone: 'self', text: 'Agreed · not started' },
  confirm:         { tone: 'self', text: 'Started · not yet confirmed by both' },
  waiting:         { tone: 'self', text: 'Started · not yet confirmed by both' },
  outcome:         { tone: 'confirmed', text: 'First action confirmed by both · no outcome yet' },
  outcome_confirm: { tone: 'self', text: 'Outcome proposed · not confirmed by both' },
  outcome_waiting: { tone: 'self', text: 'Outcome proposed · not confirmed by both' },
  reuse:           { tone: 'confirmed', text: 'Outcome confirmed by both of you' },
  reuse_waiting:   { tone: 'confirmed', text: 'Outcome confirmed by both of you' },
};
function _collaborationStageLabel(item) {
  if (item.stage === 'confirmed') {
    const outcome = (item.supporting_evidence || []).find(record => record?.kind === 'collaboration_outcome');
    if (outcome?.provenance?.confirmed === true) {
      return { tone: 'confirmed', text: outcome.provenance.bothReportedReuse === true ? 'Outcome confirmed and reused by both of you' : 'Outcome confirmed by both of you' };
    }
    return { tone: 'confirmed', text: 'First action confirmed by both of you' };
  }
  return _COLLABORATION_STAGE_LABELS[item.stage] || null;
}

function _briefEvidenceLabel(item) {
  const category = String(item?.category || '');
  if (category.startsWith('collaboration_') && item.stage) return _collaborationStageLabel(item);
  if (category === 'collaboration_invitation') return { tone: 'self', text: 'Invitation · not yet accepted' };
  const evidence = item?.evidence;
  if (!evidence || !evidence.level) return null;
  const level = evidence.level;
  switch (evidence.kind) {
    case 'capability_method':
      return { tone: 'shared', text: 'Shared playbook · about the method, not about you' };
    case 'capability_attempt': {
      // Evidence strength does not encode where the attempt is: use its
      // recorded outcome and verification status.
      const outcome = evidence.provenance?.outcomeStatus || 'planned';
      const verification = evidence.provenance?.verificationStatus || 'self_reported';
      if (verification === 'verified' && outcome === 'succeeded') return { tone: 'confirmed', text: 'Verified by the playbook\'s author' };
      if (verification === 'rejected') return { tone: 'self', text: 'Self-reported result · not confirmed by the playbook\'s author' };
      if (outcome === 'succeeded') return { tone: 'self', text: 'Self-reported result · not verified' };
      if (outcome === 'not_succeeded') return { tone: 'self', text: 'Self-reported result · did not work out' };
      if (outcome === 'in_progress') return { tone: 'self', text: 'Self-reported · in progress' };
      return { tone: 'self', text: 'Self-reported · planned' };
    }
    case 'stated_need':
      return { tone: 'self', text: 'Your request · matches are listed skills, not verified' };
    case 'stated_offer':
      return { tone: 'self', text: 'Your offer · matches are listed needs, not commitments' };
    case 'completed_task':
      return { tone: 'shared', text: 'Marked done by your project team · not verified' };
    case 'collaboration':
      if (level === 'verified_contribution') return { tone: 'confirmed', text: 'Confirmed by both of you' };
      if (level === 'attempted') return { tone: 'self', text: 'Started · not yet confirmed by both' };
      return { tone: 'self', text: 'Agreed · not started' };
    case 'event_presence':
      return { tone: 'self', text: 'Attendance only' };
    default:
      return null;
  }
}

function _renderBriefItem(item) {
  const card = document.createElement('div');
  card.style.cssText = [
    'background:rgba(0,0,0,0.32)',
    'border:1px solid rgba(255,255,255,0.07)',
    'border-radius:8px',
    'padding:0.68rem 0.82rem',
    'margin-bottom:0.42rem',
    'transition:border-color 0.15s,background 0.15s',
  ].join(';');

  // Headline (user text — textContent)
  const hl = document.createElement('div');
  hl.style.cssText = 'color:rgba(255,255,255,0.87);font-size:0.87rem;line-height:1.45;';
  hl.textContent   = item.headline;
  card.appendChild(hl);

  // Optional subhead
  if (item.subhead) {
    const sub = document.createElement('div');
    sub.style.cssText = 'color:rgba(255,255,255,0.66);font-size:0.77rem;margin-top:0.18rem;';
    sub.textContent   = item.subhead;
    card.appendChild(sub);
  }

  // Where this comes from: self-reported, shared or confirmed. Never implies
  // more than the record does (see evidence-adapter.js).
  const source = _briefEvidenceLabel(item);
  if (source) {
    const badge = document.createElement('span');
    badge.className = 'ie-brief-source ie-brief-source-' + source.tone;
    badge.textContent = source.text;
    badge.style.cssText = 'display:inline-block;margin-top:0.32rem;margin-right:0.35rem;padding:0.05rem 0.42rem;border-radius:999px;font-size:0.66rem;font-weight:600;letter-spacing:0.01em;border:1px solid ' +
      (source.tone === 'confirmed' ? 'rgba(0,255,136,0.45);color:#74ffb2' : source.tone === 'shared' ? 'rgba(0,224,255,0.35);color:#8beeff' : 'rgba(255,255,255,0.22);color:rgba(255,255,255,0.66)') + ';';
    card.appendChild(badge);
  }

  const ref = Array.isArray(item.primary_refs) && item.primary_refs[0];
  if (ref && ['person', 'project', 'theme', 'organization', 'opportunity'].includes(ref.nodeType) && ref.nodeId) {
    const viewButton = document.createElement('button');
    viewButton.type = 'button';
    viewButton.textContent = 'View';
    viewButton.style.cssText = 'background:none;border:1px solid rgba(0,224,255,0.22);border-radius:4px;color:rgba(0,224,255,0.7);font-size:0.72rem;padding:0.17rem 0.44rem;cursor:pointer;margin-top:0.38rem;margin-right:0.35rem;';
    viewButton.addEventListener('click', function (event) {
      event.stopPropagation();
      selectReflectionEntity(ref.nodeType, ref.nodeId, ref.label);
    });
    card.appendChild(viewButton);
  }

  // One next step for a collaboration: opens that collaboration on Home,
  // where the existing consent-checked controls take the action.
  if (item.action && item.action.type === 'hpoe_open' && item.action.collaborationId &&
      typeof window.HPOECollaboration?.openCollaboration === 'function') {
    const actionButton = document.createElement('button');
    actionButton.type = 'button';
    actionButton.className = 'ie-brief-action';
    actionButton.textContent = String(item.action.label || 'Open collaboration');
    actionButton.style.cssText = 'background:rgba(0,224,255,0.12);border:1px solid rgba(0,224,255,0.45);border-radius:4px;color:#00e0ff;font-size:0.72rem;padding:0.17rem 0.5rem;cursor:pointer;margin-top:0.38rem;margin-right:0.35rem;';
    actionButton.addEventListener('click', function (event) {
      event.stopPropagation();
      window.HPOECollaboration.openCollaboration(item.action.collaborationId, { focus: item.action.focus || null });
    });
    card.appendChild(actionButton);
  }

  // Why? toggle — lazy-loads explanation on first click.
  // Clicking anywhere on the card (or the button) toggles the pane.
  if (item.why_key) {
    card.style.cursor = 'pointer';
    card.addEventListener('mouseenter', function () {
      card.style.background    = 'rgba(0,224,255,0.06)';
      card.style.borderColor   = 'rgba(0,224,255,0.25)';
    });
    card.addEventListener('mouseleave', function () {
      card.style.background    = 'rgba(0,0,0,0.32)';
      card.style.borderColor   = 'rgba(255,255,255,0.07)';
    });

    const whyBtn = document.createElement('button');
    whyBtn.style.cssText = [
      'background:none',
      'border:1px solid rgba(0,224,255,0.28)',
      'border-radius:4px',
      'color:rgba(0,224,255,0.68)',
      'font-size:0.72rem',
      'padding:0.17rem 0.44rem',
      'cursor:pointer',
      'margin-top:0.38rem',
      'transition:border-color 0.15s',
    ].join(';');
    whyBtn.textContent = 'Why?';

    const whyPane = document.createElement('div');
    whyPane.style.display = 'none';
    var loaded = false;

    function toggleWhy(e) {
      if (e) e.stopPropagation();
      var open = whyPane.style.display !== 'none';
      if (open) {
        whyPane.style.display = 'none';
        whyBtn.textContent    = 'Why?';
      } else {
        if (!loaded) {
          loaded = true;
          whyPane.textContent = '⏳ Loading…';   // cleared by _renderWhyExpansion
          _renderWhyExpansion(whyPane, item.why_key);
        }
        whyPane.style.display = 'block';
        whyBtn.textContent    = 'Hide';
      }
    }

    whyBtn.addEventListener('click', toggleWhy);
    card.addEventListener('click', function (e) {
      // Only trigger if the click wasn't on the button itself
      if (e.target !== whyBtn && !whyBtn.contains(e.target)) toggleWhy(e);
    });

    card.appendChild(whyBtn);
    card.appendChild(whyPane);
  }

  return card;
}

/**
 * Build one named section (up to 3 items).
 * Returns null when items array is empty (caller skips appending).
 */
function _renderBriefSection(meta, items, excludePersonId = null) {
  var top3 = items.slice(0, 3).filter(item => {
    if (!excludePersonId || meta.key !== 'people_worth_knowing') return true;
    const ref = (item.primary_refs || []).find(value => String(value?.nodeType || '').toLowerCase() === 'person');
    return !(ref && String(ref.nodeId) === String(excludePersonId));
  });
  if (top3.length === 0) return null;

  const section = document.createElement('div');
  section.style.cssText = 'margin-bottom:0.88rem;';

  const label = document.createElement('div');
  label.style.cssText = [
    'color:rgba(255,255,255,0.66)',
    'font-size:0.71rem',
    'font-weight:600',
    'text-transform:uppercase',
    'letter-spacing:0.06em',
    'margin-bottom:0.38rem',
  ].join(';');
  label.textContent = meta.icon + ' ' + meta.title;
  section.appendChild(label);

  top3.forEach(function (item) {
    section.appendChild(_renderBriefItem(item));
  });

  return section;
}

/**
 * Assemble the complete Daily Brief DOM block from a Brief object.
 * Returns an HTMLElement — safe to appendChild anywhere.
 */
function renderDailyBriefBlock(brief, excludePersonId = null) {
  var SECTIONS = [
    { key: 'opportunities_for_you', title: 'For You',              icon: '🎯' },
    { key: 'people_worth_knowing',  title: 'People to meet',         icon: '👥' },
    { key: 'signals_moving',        title: 'Recently Active',       icon: '⚡' },
    { key: 'your_pattern',          title: 'Your Pattern (this device)', icon: '📊' },
    // Labelled by evidence level (self-reported vs verified); see
    // assets/js/intelligence/evidence-adapter.js.
    { key: 'capability_evidence',   title: 'Capability Memory',     icon: '🧭' },
    { key: 'needs_and_offers',      title: 'Your requests and offers', icon: '🤝' },
    { key: 'completed_work',        title: 'Work you finished',     icon: '✅' },
    { key: 'collaboration',         title: 'Your collaborations',   icon: '🧩' },
  ];

  const wrapper = document.createElement('div');
  wrapper.className    = 'ie-daily-brief';
  wrapper.style.cssText = [
    'background:rgba(0,8,22,0.70)',
    'border:1px solid rgba(0,224,255,0.17)',
    'border-radius:12px',
    'padding:0.95rem 1.05rem 0.55rem',
    'margin-bottom:1.2rem',
  ].join(';');

  // ── Header ────────────────────────────────────────────────────
  const hdr = document.createElement('div');
  hdr.className = 'ie-daily-brief-header';
  hdr.style.cssText = 'display:flex;align-items:center;gap:0.48rem;margin-bottom:0.82rem;';

  const hdrIcon = document.createElement('span');
  hdrIcon.textContent  = '🧠';
  hdrIcon.style.fontSize = '1.08rem';

  const hdrTitle = document.createElement('span');
  hdrTitle.style.cssText = 'color:#00e0ff;font-size:0.93rem;font-weight:700;';
  hdrTitle.textContent   = 'Intelligence Signals';

  hdr.appendChild(hdrIcon);
  hdr.appendChild(hdrTitle);

  // Network awake score (right-aligned)
  var awake = (brief.meta && brief.meta.networkAwakeScore) || 0;
  if (awake > 0) {
    const awakeEl = document.createElement('span');
    awakeEl.style.cssText = 'color:rgba(0,255,136,0.65);font-size:0.71rem;margin-left:auto;';
    awakeEl.textContent   = Math.round(awake * 100) + '% recently active';
    hdr.appendChild(awakeEl);
  }

  wrapper.appendChild(hdr);

  // ── Sections ──────────────────────────────────────────────────
  var rendered = 0;
  SECTIONS.forEach(function (meta) {
    var items = (brief.sections && brief.sections[meta.key]) || [];
    var sec   = _renderBriefSection(meta, items, excludePersonId);
    if (sec) { wrapper.appendChild(sec); rendered++; }
  });

  return rendered ? wrapper : null;
}

// ============================================================================
// MAIN CLASS
// ============================================================================

class StartDailyDigest {
  constructor() {
    this.userData    = null;
    this.currentStep = 0;
    this.steps       = [];
    this.container   = null;
  }

  // ──────────────────────────────────────────────────────────────
  // render() — entry point called by start-ui-enhanced.js
  // Returns HTML string; schedules async post-render work.
  // ──────────────────────────────────────────────────────────────
  async render(data) {
    this.userData = data;
    this.steps    = await this.buildSteps(data);
    this.currentStep = 0;

    // setTimeout(0) ensures _postRender runs AFTER the caller sets
    // container.innerHTML — so the DOM is ready when we access it.
    setTimeout(() => { this._postRender(); }, 0);

    return `
      <div class="sequential-digest-container">
        ${this.renderProgressBar()}
        <div id="step-content" class="step-content">
          ${await this.renderCurrentStep()}
        </div>
        ${this.renderNavigation()}
      </div>
    `;
  }

  /**
   * Runs after HTML is in DOM.
   * 1. Build mobile split if on a narrow viewport.
   * 2. Generate + inject the Daily Intelligence Brief.
   */
  async _postRender() {
    try {
      if (isMobileSplit() && !_splitBuilt) _buildSplit();
      await this._generateAndRenderBrief();
    } catch (_err) {
      // _generateAndRenderBrief has its own error handling; this is a belt-
      // and-suspenders catch so _postRender itself never propagates.
    }
  }

  /**
   * Resolve auth → call generateDailyBrief → inject block into #ie-brief-root.
   * Every error path renders a graceful non-fatal message.
   */
  async _generateAndRenderBrief(rootOverride) {
    const root = rootOverride || document.getElementById('ie-brief-root');
    if (!root) return;
    // Only the latest render into this element, for the member still signed
    // in, may write to it.
    const renderId = (root.__briefRenderId || 0) + 1;
    root.__briefRenderId = renderId;
    const account = _accountGeneration;
    const stale = () => root.__briefRenderId !== renderId || account !== _accountGeneration;

    // Loading indicator
    root.textContent = '';
    const loading = document.createElement('div');
    loading.style.cssText = 'color:rgba(255,255,255,0.32);font-size:0.81rem;padding:0.35rem 0;';
    loading.textContent   = '⚡ Generating Daily Intelligence Brief…';
    root.appendChild(loading);

    try {
      const { generateDailyBrief } = await _loadBriefEngine();
      if (stale()) return;

      // Get auth user — prefer event detail, fall back to supabase.auth.getUser()
      var uid = null;
      if (window.supabase) {
        try {
          var authRes = await window.supabase.auth.getUser();
          uid = authRes && authRes.data && authRes.data.user && authRes.data.user.id || null;
        } catch (_) { /* supabase not ready */ }
      }
      if (stale()) return;

      if (!uid) {
        root.textContent = '';
        const msg = document.createElement('div');
        msg.style.cssText = 'color:rgba(255,255,255,0.38);font-size:0.84rem;padding:0.28rem 0;';
        msg.textContent   = 'Log in to unlock your Daily Brief.';
        root.appendChild(msg);
        return;
      }

      var brief;
      try {
        brief = await generateDailyBrief({ userAuthId: uid, debug: false });
      } catch (engineErr) {
        if (stale()) return;
        _lastDailyBrief = null;
        _setBriefStatus('unavailable');
        root.textContent = '';
        const el = document.createElement('div');
        el.style.cssText = 'color:rgba(255,255,255,0.38);font-size:0.84rem;padding:0.28rem 0;';
        var msg = engineErr && engineErr.message || '';
        if (msg.indexOf('community profile') !== -1 || msg.indexOf('No community') !== -1) {
          el.textContent = 'Complete your profile to unlock your Daily Brief.';
        } else {
          el.textContent = '⚠ Daily Brief unavailable — the rest of your digest is ready.';
          console.warn('[DailyBrief] Engine error:', msg);
        }
        root.appendChild(el);
        return;
      }

      if (stale()) return;
      if (!_briefIsCurrent(brief)) {
        // Not for the member now signed in: show nothing rather than theirs.
        root.textContent = '';
        return;
      }
      _lastDailyBrief = brief;
      await _loadConciergeRelatedConnections(window.currentUserProfile);
      if (stale()) return;
      _setBriefStatus('ready');
      const concierge = _getConciergeCandidate(brief, window.currentUserProfile);
      root.textContent = '';
      const renderedBrief = renderDailyBriefBlock(brief, concierge?.id || null);
      if (renderedBrief) root.appendChild(renderedBrief);

    } catch (err) {
      if (stale()) return;
      _lastDailyBrief = null;
      _setBriefStatus('unavailable');
      console.warn('[DailyBrief] Unexpected error:', err);
      root.textContent = '';
      const el = document.createElement('div');
      el.style.cssText = 'color:rgba(255,107,107,0.5);font-size:0.79rem;padding:0.18rem 0;';
      el.textContent   = '⚠ Daily Brief unavailable. The rest of your digest is ready.';
      root.appendChild(el);
    }
  }

  // ──────────────────────────────────────────────────────────────
  // Step builder  (Overview → Completion)
  // ──────────────────────────────────────────────────────────────
  async buildSteps(data) {
    return [
      {
        id: 'overview',
        title: 'Overview',
        icon: '👋',
        render: () => this.renderOverviewStep(data),
      },
      {
        id: 'completion',
        title: 'Complete',
        icon: '🎉',
        render: () => this.renderCompletionStep(),
      },
    ];
  }

  // ──────────────────────────────────────────────────────────────
  // Progress bar
  // ──────────────────────────────────────────────────────────────
  renderProgressBar() {
    const progress = ((this.currentStep + 1) / this.steps.length) * 100;
    return `
      <div style="margin-bottom:2rem;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.5rem;">
          <div style="color:rgba(255,255,255,0.6);font-size:0.9rem;">
            Step ${this.currentStep + 1} of ${this.steps.length}
          </div>
          <div style="color:#00e0ff;font-size:0.9rem;font-weight:600;">
            ${Math.round(progress)}% Complete
          </div>
        </div>
        <div style="width:100%;height:8px;background:rgba(255,255,255,0.1);border-radius:4px;overflow:hidden;">
          <div style="width:${progress}%;height:100%;
            background:linear-gradient(90deg,#00e0ff,#00ff88);
            transition:width 0.5s ease;border-radius:4px;"></div>
        </div>
      </div>
    `;
  }

  async renderCurrentStep() {
    if (this.currentStep >= this.steps.length) return this.renderCompletionStep();
    return await this.steps[this.currentStep].render();
  }

  // ──────────────────────────────────────────────────────────────
  // STEP 1 — Overview
  // #ie-brief-root sits at the very top of the content area so the
  // Daily Brief renders ABOVE the network stats / suggestions.
  // Existing suggestion-fetching logic is not altered here.
  // ──────────────────────────────────────────────────────────────
  async renderOverviewStep(data) {
    const profile        = data.profile        || {};
    const momentum       = data.momentum       || {};
    const streak         = momentum.streak     || {};
    const immediate      = data.immediate_actions || {};
    const unreadMessages = (immediate.unread_messages && immediate.unread_messages.count) || 0;

    const hour     = new Date().getHours();
    const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';

    let counts = { connections: 0, themes: 0, projects: 0, opportunities: 0 };
    try { counts = await this.fetchActualCounts(); }
    catch (err) { console.warn('Failed to fetch counts:', err); }

    return `
      <div style="padding:2rem;">

        <!-- ══ DAILY INTELLIGENCE BRIEF placeholder ══════════════════
             Filled asynchronously by _generateAndRenderBrief() after
             this HTML is injected into the DOM.  Sits above all other
             content so the brief renders ABOVE the suggestions block. -->
        <div id="ie-brief-root" style="margin-bottom:0.25rem;min-height:0;"></div>

        <!-- Greeting -->
        <div style="text-align:center;margin-bottom:2rem;">
          <div style="font-size:3.5rem;margin-bottom:0.75rem;animation:fadeInScale 0.6s ease;">
            ${this.getGreetingEmoji()}
          </div>
          <h2 style="color:#00e0ff;margin:0 0 1rem 0;font-size:1.8rem;animation:fadeIn 0.8s ease;">
            ${greeting}, ${_esc(profile.name || 'there')}!
          </h2>
          ${streak.current > 0 ? `
            <div style="display:inline-flex;align-items:center;gap:0.5rem;
              background:linear-gradient(135deg,rgba(255,100,0,0.2),rgba(255,150,0,0.1));
              border:2px solid rgba(255,100,0,0.4);border-radius:12px;
              padding:0.75rem 1.5rem;animation:fadeIn 1s ease;">
              <span style="font-size:1.5rem;">🔥</span>
              <span style="color:#fff;font-weight:700;font-size:1.2rem;">${streak.current}-day streak!</span>
            </div>
          ` : ''}
        </div>

        <!-- Network at a Glance -->
        <div style="margin-bottom:2rem;">
          <h3 style="color:#00e0ff;margin:0 0 1rem 0;font-size:1.3rem;text-align:center;">
            Your Network at a Glance
          </h3>
          <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:1rem;margin-bottom:1rem;">
            ${this.renderStatCard('Connections',   counts.connections,   'users',    '#00e0ff', 'viewConnections')}
            ${this.renderStatCard('Projects',      counts.projects,      'rocket',   '#a855f7', 'viewProjects')}
            ${this.renderStatCard('Themes',        counts.themes,        'bullseye', '#ffaa00', 'viewThemes')}
            ${this.renderStatCard('Opportunities', counts.opportunities, 'briefcase','#00ff88', 'viewOpportunities')}
          </div>
        </div>

        <!-- Unread Messages -->
        ${unreadMessages > 0 ? `
          <div style="
            background:linear-gradient(135deg,rgba(255,170,0,0.2),rgba(255,136,0,0.1));
            border:2px solid rgba(255,170,0,0.4);border-radius:12px;
            padding:1.25rem;margin-bottom:1rem;
            display:flex;align-items:center;justify-content:space-between;
            cursor:pointer;transition:all 0.3s;"
            onclick="window.StartDailyDigest.openMessaging()"
            onmouseenter="this.style.background='linear-gradient(135deg,rgba(255,170,0,0.3),rgba(255,136,0,0.2))';this.style.transform='translateY(-2px)';"
            onmouseleave="this.style.background='linear-gradient(135deg,rgba(255,170,0,0.2),rgba(255,136,0,0.1))';this.style.transform='translateY(0)';">
            <div style="display:flex;align-items:center;gap:1rem;">
              <div style="font-size:2rem;">💬</div>
              <div>
                <div style="color:#ffaa00;font-weight:700;font-size:1.1rem;">
                  Unread Messages: ${unreadMessages}
                </div>
                <div style="color:rgba(255,255,255,0.7);font-size:0.9rem;">Click to view</div>
              </div>
            </div>
            <i class="fas fa-chevron-right" style="color:#ffaa00;font-size:1.2rem;"></i>
          </div>
        ` : ''}
      </div>
    `;
  }

  // ──────────────────────────────────────────────────────────────
  // STEP 2 — Completion
  // ──────────────────────────────────────────────────────────────
  renderCompletionStep() {
    return `
      <div style="padding:3rem 2rem;text-align:center;">
        <div style="font-size:4rem;margin-bottom:1rem;animation:bounceIn 0.8s ease;">🎉</div>
        <h3 style="color:#00ff88;margin:0 0 0.5rem 0;font-size:1.8rem;">You're All Caught Up!</h3>
        <p style="color:rgba(255,255,255,0.7);margin:0 0 2rem 0;font-size:1.05rem;line-height:1.6;">
          This digest summarises your network activity, intelligence signals, and growth opportunities.
        </p>
        <div style="display:flex;gap:1rem;justify-content:center;flex-wrap:wrap;">
          <button onclick="window.StartDailyDigest.previousStep()" style="
            background:rgba(255,255,255,0.1);border:1px solid rgba(255,255,255,0.3);
            border-radius:12px;color:rgba(255,255,255,0.8);padding:1rem 2rem;
            font-weight:600;font-size:1rem;cursor:pointer;transition:all 0.3s;"
            onmouseenter="this.style.background='rgba(255,255,255,0.15)';"
            onmouseleave="this.style.background='rgba(255,255,255,0.1)';">
            ← Back
          </button>
          <button onclick="window.StartDailyDigest.closeAndExplore()" style="
            background:linear-gradient(135deg,#00e0ff,#00ff88);border:none;
            border-radius:12px;color:#000;padding:1rem 2rem;
            font-weight:700;font-size:1rem;cursor:pointer;transition:all 0.3s;
            box-shadow:0 4px 15px rgba(0,224,255,0.4);"
            onmouseenter="this.style.transform='translateY(-2px)';this.style.boxShadow='0 6px 20px rgba(0,224,255,0.6)';"
            onmouseleave="this.style.transform='translateY(0)';this.style.boxShadow='0 4px 15px rgba(0,224,255,0.4)';">
            Let's Go! →
          </button>
        </div>
      </div>
    `;
  }

  // ──────────────────────────────────────────────────────────────
  // Navigation bar
  // ──────────────────────────────────────────────────────────────
  renderNavigation() {
    const isFirst = this.currentStep === 0;
    const isLast  = this.currentStep >= this.steps.length - 1;
    return `
      <div style="display:flex;justify-content:space-between;align-items:center;
        margin-top:2rem;padding-top:1.5rem;border-top:1px solid rgba(255,255,255,0.1);">
        <button id="prev-step-btn" onclick="window.StartDailyDigest.previousStep()" style="
          background:${isFirst ? 'rgba(255,255,255,0.05)' : 'rgba(255,255,255,0.1)'};
          border:1px solid rgba(255,255,255,0.2);border-radius:8px;
          color:${isFirst ? 'rgba(255,255,255,0.3)' : 'rgba(255,255,255,0.8)'};
          padding:0.75rem 1.5rem;font-weight:600;
          cursor:${isFirst ? 'not-allowed' : 'pointer'};
          transition:all 0.2s;display:flex;align-items:center;gap:0.5rem;"
          ${isFirst ? 'disabled' : ''}>
          ← Back
        </button>
        <div style="display:flex;gap:0.5rem;">
          ${this.steps.map((_, i) => `
            <div style="width:8px;height:8px;border-radius:50%;
              background:${i === this.currentStep ? '#00e0ff' : 'rgba(255,255,255,0.2)'};
              transition:all 0.3s;"></div>
          `).join('')}
        </div>
        <button id="next-step-btn" onclick="window.StartDailyDigest.nextStep()" style="
          background:linear-gradient(135deg,#00e0ff,#00ff88);border:none;
          border-radius:8px;color:#000;padding:0.75rem 1.5rem;
          font-weight:700;cursor:pointer;transition:all 0.2s;
          display:flex;align-items:center;gap:0.5rem;">
          ${isLast ? 'Finish' : 'Next'} →
        </button>
      </div>
    `;
  }

  // ──────────────────────────────────────────────────────────────
  // Navigation methods
  // ──────────────────────────────────────────────────────────────
  async nextStep() {
    this.currentStep++;
    await this.updateStepContent();
  }

  async previousStep() {
    if (this.currentStep > 0) {
      this.currentStep--;
      await this.updateStepContent();
    }
  }

  async updateStepContent() {
    const container = document.querySelector('.sequential-digest-container');
    if (!container) return;

    const progressBar = container.firstElementChild;
    const stepContent = document.getElementById('step-content');
    const navigation  = container.lastElementChild;

    // Guard: stepContent can be null if the DOM was replaced between steps
    if (!stepContent) return;

    stepContent.style.opacity   = '0';
    stepContent.style.transform = 'translateY(20px)';

    setTimeout(async () => {
      progressBar.outerHTML = this.renderProgressBar();
      stepContent.innerHTML = await this.renderCurrentStep();
      navigation.outerHTML  = this.renderNavigation();

      setTimeout(() => {
        stepContent.style.opacity   = '1';
        stepContent.style.transform = 'translateY(0)';
      }, 50);

      // Re-run brief injection when the user navigates back to Overview
      const step = this.steps[this.currentStep];
      if (step && step.id === 'overview') {
        await this._generateAndRenderBrief();
      }
    }, 300);
  }

  // ──────────────────────────────────────────────────────────────
  // Utilities
  // ──────────────────────────────────────────────────────────────
  getGreetingEmoji() {
    const h = new Date().getHours();
    return h < 12 ? '🌅' : h < 18 ? '☀️' : '🌙';
  }

  renderStatCard(label, value, icon, color, handler) {
    const clickAttr = handler
      ? `onclick="window.StartDailyDigest.${handler}()" style="cursor:pointer;"`
      : '';
    const hoverAttr = handler ? `
      onmouseenter="this.style.transform='translateY(-2px)';this.style.borderColor='${color}';"
      onmouseleave="this.style.transform='translateY(0)';this.style.borderColor='${color}40';"
    ` : '';
    return `
      <div ${clickAttr} ${hoverAttr} style="
        background:rgba(0,0,0,0.3);border:2px solid ${color}40;
        border-radius:12px;padding:1.5rem;text-align:center;transition:all 0.2s;">
        <i class="fas fa-${icon}" style="color:${color};font-size:2rem;margin-bottom:0.75rem;display:block;"></i>
        <div style="color:#fff;font-size:2rem;font-weight:700;margin-bottom:0.5rem;">${value}</div>
        <div style="color:rgba(255,255,255,0.7);font-size:0.95rem;">${label}</div>
      </div>
    `;
  }

  async fetchActualCounts() {
    if (!window.supabase) return { connections: 0, themes: 0, projects: 0, opportunities: 0 };

    const { data: { user } } = await window.supabase.auth.getUser();
    if (!user) return { connections: 0, themes: 0, projects: 0, opportunities: 0 };

    const { data: profile } = await window.supabase
      .from('community').select('id').eq('user_id', user.id).single();
    if (!profile) return { connections: 0, themes: 0, projects: 0, opportunities: 0 };

    const id = profile.id;
    const [c, t, p, o] = await Promise.all([
      window.supabase.from('connections')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'accepted')
        .or(`from_user_id.eq.${id},to_user_id.eq.${id}`),
      window.supabase.from('theme_participants')
        .select('theme_id', { count: 'exact', head: true })
        .eq('community_id', id),
      window.supabase.from('project_members')
        .select('project_id', { count: 'exact', head: true })
        .eq('user_id', id),
      window.supabase.from('projects')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'open'),
    ]);

    return {
      connections:   c.count || 0,
      themes:        t.count || 0,
      projects:      p.count || 0,
      opportunities: o.count || 0,
    };
  }

  // ──────────────────────────────────────────────────────────────
  // Action handlers (called from inline onclick in rendered HTML)
  // ──────────────────────────────────────────────────────────────
  openMessaging() {
    if (window.EnhancedStartUI) window.EnhancedStartUI.close();
    setTimeout(() => {
      if (window.EnhancedStartUI) {
        window.EnhancedStartUI.handleAction('openMessaging',
          { preventDefault: function () {}, stopPropagation: function () {} });
      }
    }, 300);
  }

  viewConnections() {
    if (window.EnhancedStartUI) window.EnhancedStartUI.close();
    setTimeout(() => { if (window.filterByNodeType) window.filterByNodeType('person'); }, 300);
  }

  viewThemes() {
    if (window.EnhancedStartUI) window.EnhancedStartUI.close();
    setTimeout(() => {
      if (window.showView) window.showView('synapse');
      setTimeout(() => {
        if (window.filterSynapseByCategory) window.filterSynapseByCategory('themes');
      }, 500);
    }, 300);
  }

  viewProjects() {
    if (window.EnhancedStartUI) window.EnhancedStartUI.close();
    setTimeout(() => { if (window.filterByNodeType) window.filterByNodeType('project'); }, 300);
  }

  viewOpportunities() {
    if (window.EnhancedStartUI) window.EnhancedStartUI.close();
    setTimeout(() => {
      if (window.showView) window.showView('opportunities');
      else if (window.filterByNodeType) window.filterByNodeType('project');
    }, 300);
  }

  /** Close the digest, tearing down any mobile split first. */
  closeAndExplore() {
    _destroySplit();
    if (window.EnhancedStartUI) window.EnhancedStartUI.close();
  }

  showToast(message, type) {
    type = type || 'info';
    const colors = { info: '#00e0ff', success: '#00ff88', warning: '#ffaa00', error: '#ff6b6b' };
    const color  = colors[type] || colors.info;
    const toast  = document.createElement('div');
    toast.style.cssText = `
      position:fixed;bottom:2rem;right:2rem;
      background:${color};
      color:${(type === 'info' || type === 'warning') ? '#000' : '#fff'};
      padding:1rem 1.5rem;border-radius:12px;font-weight:600;
      z-index:100001;box-shadow:0 8px 25px rgba(0,0,0,0.5);
      animation:slideIn 0.3s ease;
    `;
    toast.textContent = message;
    document.body.appendChild(toast);
    setTimeout(function () {
      toast.style.animation = 'slideOut 0.3s ease';
      setTimeout(function () { if (toast.parentNode) toast.remove(); }, 300);
    }, 3000);
  }
}

// ============================================================================
// GLOBAL INSTANCE
// ============================================================================

window.StartDailyDigest = new StartDailyDigest();

// Public helper — render the brief into any caller-supplied element.
// Used by the notification panel so the brief appears inline without
// needing to open the full START modal.
window.StartDailyDigest.generateBriefInto = function (el) {
  return window.StartDailyDigest._generateAndRenderBrief(el);
};

async function _loadReflectionActiveProjectCount(data) {
  const communityId = data?.profile?.id;
  if (!window.supabase || !window.ProjectSemantics || !communityId) {
    return data?.network_insights?.active_projects?.count || 0;
  }

  const membershipsResult = await window.supabase
    .from('project_members')
    .select('project_id, role, left_at')
    .eq('user_id', communityId)
    .is('left_at', null);
  if (membershipsResult.error) throw membershipsResult.error;

  const memberProjectIds = Array.from(
    window.ProjectSemantics.acceptedProjectIds(membershipsResult.data)
  );
  let projectsQuery = window.supabase
    .from('projects')
    .select('id, status, creator_id');
  projectsQuery = memberProjectIds.length > 0
    ? projectsQuery.or(`creator_id.eq.${communityId},id.in.(${memberProjectIds.join(',')})`)
    : projectsQuery.eq('creator_id', communityId);
  const projectsResult = await projectsQuery;
  if (projectsResult.error) throw projectsResult.error;

  return window.ProjectSemantics.activeProjectsForUser(
    projectsResult.data,
    membershipsResult.data,
    communityId
  ).length;
}

// The RPC payload reports connections as the denormalised community.connection_count
// column, which is not kept in step with the connections table -- so it reads 0 for
// people who plainly have accepted connections everywhere else in this interface.
// Count the accepted connections directly, and only fall back to the RPC figure when
// there is no client to ask.
//
// This must count DISTINCT peers, not raw connection rows: an accepted relationship
// can be represented by rows in both directions (A->B and B->A), so a COUNT(*) over
// rows double-counts those peers. The left sidebar's "Connected" stat
// (command-dashboard.js) already dedupes peer ids the same way -- counting rows here
// instead is exactly what made the two surfaces disagree for the same account.
async function _loadReflectionConnectionCount(data) {
  const communityId = data?.profile?.id;
  const fallback = data?.network_insights?.connections?.total || 0;
  if (!window.supabase || !communityId) return fallback;

  const result = await window.supabase
    .from('connections')
    .select('from_user_id, to_user_id')
    .eq('status', 'accepted')
    .or(`from_user_id.eq.${communityId},to_user_id.eq.${communityId}`);
  if (result.error) throw result.error;

  const peerIds = new Set((result.data || []).map(row =>
    row.from_user_id === communityId ? row.to_user_id : row.from_user_id
  ));
  return peerIds.size;
}

// The RPC also gates open_opportunities on an expires_at window that the rest of
// the app does not apply, so this summary can show 0 while the same opportunities
// are listed elsewhere. Count open opportunities the way the opportunity engine
// does (status = 'open'), falling back to the RPC figure when offline.
async function _loadReflectionOpportunityCount(data) {
  const fallback = data?.opportunities?.open_opportunities?.count || 0;
  if (!window.supabase) return fallback;

  const result = await window.supabase
    .from('opportunities')
    .select('id', { count: 'exact', head: true })
    .eq('status', 'open');
  if (result.error) throw result.error;
  return result.count || 0;
}

let _reflectionNetworkSummaryRenderId = 0;

async function _renderReflectionNetworkSummary(data) {
  const root = document.getElementById('network-reflection-summary');
  if (!root) return;
  const renderId = ++_reflectionNetworkSummaryRenderId;

  const network = data?.network_insights || {};
  const opportunities = data?.opportunities || {};
  let activeProjectCount = network.active_projects?.count || 0;
  let connectionCount = network.connections?.total || 0;
  let openOpportunityCount = opportunities.open_opportunities?.count || 0;
  try {
    activeProjectCount = await _loadReflectionActiveProjectCount(data);
  } catch (error) {
    console.warn('[NetworkReflection] Canonical active-project count unavailable:', error?.message || error);
  }
  try {
    connectionCount = await _loadReflectionConnectionCount(data);
  } catch (error) {
    console.warn('[NetworkReflection] Canonical connection count unavailable:', error?.message || error);
  }
  try {
    openOpportunityCount = await _loadReflectionOpportunityCount(data);
  } catch (error) {
    console.warn('[NetworkReflection] Canonical opportunity count unavailable:', error?.message || error);
  }
  if (renderId !== _reflectionNetworkSummaryRenderId
      || root !== document.getElementById('network-reflection-summary')) return;

  const stats = [
    ['Connections', connectionCount],
    ['Active projects', activeProjectCount],
    ['Opportunities', openOpportunityCount],
  ];
  const grid = document.createElement('div');
  grid.className = 'network-reflection-summary-grid';
  stats.forEach(function ([label, value]) {
    const card = document.createElement('div');
    card.className = 'network-reflection-stat';
    const count = document.createElement('strong');
    count.textContent = String(value);
    const name = document.createElement('span');
    name.textContent = label;
    card.append(count, name);
    grid.appendChild(card);
  });
  const growth = network.growth || {};
  const growthParts = [
    growth.new_connections ? `${growth.new_connections} new connection${growth.new_connections === 1 ? '' : 's'}` : '',
    growth.new_projects ? `${growth.new_projects} new project${growth.new_projects === 1 ? '' : 's'}` : '',
    growth.new_themes ? `${growth.new_themes} new theme${growth.new_themes === 1 ? '' : 's'}` : '',
  ].filter(Boolean);
  let growthEl = null;
  if (growthParts.length) {
    growthEl = document.createElement('div');
    growthEl.className = 'network-reflection-growth';
    growthEl.textContent = `${growthParts.join(' · ')} this month`;
  }
  root.replaceChildren(...[grid, growthEl].filter(Boolean));
}

// Attention rows the reader has already acted on this visit, keyed by each
// row's own `key`, so the "start here" focus can move on to the next thing
// instead of pinning the same row forever.  Reset on page reload; a row also
// just disappears once fresh data drops its count to 0.
const _clearedAttention = new Set();
let _lastReflectionData = null;

// "Needs attention" is only what someone is waiting on the reader for: a
// reply, a request to connect, an offer to review. What the reader sent and
// is waiting to hear back on is not their work to do, so it is not listed
// (Inbox still shows those conversations); projects matching their skills are
// an opening, shown calmly under Moves.
function _reflectionAttentionActions(immediate) {
  const countOf = value => Number(value?.count ?? value ?? 0);
  return [
    {
      key: 'pending_requests',
      count: countOf(immediate.pending_requests),
      message: n => `${n} ${n === 1 ? 'person wants' : 'people want'} to connect with you`,
      action: 'See who',
      handler: 'openConnectionRequests',
    },
    {
      key: 'unread_messages',
      count: countOf(immediate.unread_messages),
      message: n => `${n === 1 ? 'Someone is' : `${n} people are`} waiting on your reply`,
      action: 'Reply',
      handler: 'openMessaging',
    },
    {
      key: 'bids_to_review',
      count: countOf(immediate.bids_to_review),
      message: n => `${n} ${n === 1 ? 'person offered' : 'people offered'} to help on your projects`,
      action: 'Review offers',
      handler: 'openProjectBids',
    },
  ].filter(item => item.count > 0);
}

function _renderReflectionAttention(data) {
  const root = document.getElementById('network-reflection-attention');
  const section = root?.closest('.network-reflection-section');
  if (!root) return;
  _lastReflectionData = data;
  root.textContent = '';
  const actions = _reflectionAttentionActions(data?.immediate_actions || {});
  if (!actions.length) {
    if (section) section.hidden = true;
    return;
  }
  if (section) section.hidden = false;

  // Rows already acted on this visit sink to the bottom so the next
  // unactioned row reads as the focus.
  actions.sort((a, b) => Number(_clearedAttention.has(a.key)) - Number(_clearedAttention.has(b.key)));
  const focus = actions.find(item => !_clearedAttention.has(item.key)) || null;

  const lead = document.createElement('p');
  lead.className = 'network-reflection-attention-lead';
  lead.textContent = focus
    ? 'Start with the people waiting on you.'
    : "You've worked through everything here. Nice.";
  root.appendChild(lead);

  const list = document.createElement('div');
  list.className = 'network-reflection-attention-list';
  actions.forEach(item => list.appendChild(_buildAttentionRow(item, item === focus)));
  root.appendChild(list);
}

function _buildAttentionRow(item, isFocus) {
  const done = _clearedAttention.has(item.key);
  const row = document.createElement('div');
  row.className = 'network-reflection-attention-row network-reflection-attention-row--now';
  if (isFocus) row.classList.add('network-reflection-attention-row--focus');
  if (done) row.classList.add('network-reflection-attention-row--done');

  const label = document.createElement('div');
  label.className = 'network-reflection-attention-label';
  const dot = document.createElement('span');
  dot.className = 'network-reflection-attention-dot';
  const message = document.createElement('strong');
  message.textContent = typeof item.message === 'function'
    ? item.message(item.count)
    : `${item.count} ${item.message}`;
  label.append(dot, message);
  if (isFocus) {
    const tag = document.createElement('span');
    tag.className = 'network-reflection-attention-focus-tag';
    tag.textContent = 'Start here';
    label.appendChild(tag);
  }

  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = done ? 'Reopen' : item.action;
  button.addEventListener('click', event => {
    try {
      window.EnhancedStartUI?.handleAction?.(item.handler, event);
    } finally {
      // Acting on a row advances the "start here" focus to the next item
      // instead of leaving the same one highlighted as the only priority.
      if (_clearedAttention.has(item.key)) {
        _clearedAttention.delete(item.key);
      } else {
        _clearedAttention.add(item.key);
      }
      _renderReflectionAttention(_lastReflectionData);
    }
  });
  row.append(label, button);
  return row;
}

function _isAttentionHandler(handler) {
  return new Set([
    'openConnectionRequests',
    'openMessaging',
    'openProjectBids',
  ]).has(handler);
}

function _renderReflectionNextMoves(data) {
  const root = document.getElementById('network-reflection-next-moves');
  const section = root?.closest('.network-reflection-section');
  if (!root) return;
  root.textContent = '';

  const insights = window.StartSequenceFormatter?.generateInsights?.(data) || [];
  const actionable = insights
    .filter(item => item?.action && item?.handler)
    // Projects matching the member's skills are personal, not generic browsing.
    .filter(item => item.handler === 'openSkillMatchedProjects' || !_isGenericReflectionNavigation(item.action))
    .filter(item => !_isAttentionHandler(item.handler))
    .slice(0, 3);
  if (!actionable.length) {
    if (section) section.hidden = true;
    return;
  }
  if (section) section.hidden = false;

  const list = document.createElement('div');
  list.className = 'network-reflection-moves';
  actionable.forEach(function (item) {
    const card = document.createElement('div');
    card.className = 'network-reflection-move';
    const message = document.createElement('strong');
    message.textContent = item.message;
    card.appendChild(message);
    if (item.detail) {
      const detail = document.createElement('span');
      detail.textContent = item.detail;
      card.appendChild(detail);
    }
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = item.action;
    button.dataset.insightData = JSON.stringify(item.data || {});
    button.addEventListener('click', function (event) {
      window.EnhancedStartUI?.handleAction?.(item.handler, event);
    });
    card.appendChild(button);
    list.appendChild(card);
  });
  root.appendChild(list);
}

function _isGenericReflectionNavigation(action) {
  const normalized = String(action || '').trim().toLowerCase().replace(/\s+/g, ' ');
  return /^(browse|view|find|explore)\s+(the\s+)?(network|people|projects|themes|orgs|organizations|opportunities|opps)$/.test(normalized);
}

function selectReflectionEntity(type, id, label) {
  try {
    id = decodeURIComponent(String(id));
    label = label == null ? label : decodeURIComponent(String(label));
  } catch (_) { /* values may already be decoded */ }
  if (!type || !id || !window.ExplorerCoordinator) return false;
  if (type === 'person') {
    window.ExplorerCoordinator.selectPerson({ id, label });
    return true;
  }
  if (type === 'opportunity') {
    window.ExplorerCoordinator.selectOpportunity({ id, label });
    return true;
  }
  if (['project', 'theme', 'organization'].includes(type)) {
    window.ExplorerCoordinator.selectContext(type, { id, label });
    return true;
  }
  return false;
}

window.StartDailyDigest = window.StartDailyDigest || {};
window.StartDailyDigest.selectReflectionEntity = selectReflectionEntity;

// Once per page load, when the canonical Reflection has actually rendered.
// (The visit watermark that used to be written here needed columns that were
// never added to production; every page load made a failed request. Removed
// 2026-12-07; see docs/known-issues/reflection-watermark-400.md on #441.)
let _reflectionViewedLoggedFor = null;
function _recordReflectionViewed(profile) {
  const communityId = profile?.id;
  if (!communityId || _reflectionViewedLoggedFor === String(communityId)) return;
  _reflectionViewedLoggedFor = String(communityId);
  window.Telemetry?.logEvent('reflection_viewed', { entityType: 'person', entityId: communityId, dedupeKey: communityId });
}

async function _renderReflectionSupportContent(renderId = _reflectionRenderId) {
  const account = _accountGeneration;
  const stale = () => renderId !== _reflectionRenderId || account !== _accountGeneration;
  const focus = document.getElementById('network-reflection-focus');
  if (focus) {
    await _loadConciergeRelatedConnections(window.currentUserProfile);
    if (stale()) return;
    const concierge = _getConciergeCandidate(_lastDailyBrief, window.currentUserProfile);
    const focusTitle = focus.closest('.network-reflection-section')?.querySelector('h2');
    if (concierge) {
      if (focusTitle) focusTitle.textContent = 'Try this together';
      _renderCollaborationConcierge(focus, concierge);
    } else if (window.MentorGuide?.renderFocusInto) {
      if (focusTitle) focusTitle.textContent = 'Start here';
      // Rendered off the page, so a render for a member who has since signed
      // out never lands.
      const card = document.createElement('div');
      try {
        await window.MentorGuide.renderFocusInto(card);
      } catch (_) {
        card.textContent = '';
      }
      if (stale()) return;
      if (card.className) focus.className = card.className;
      focus.replaceChildren(...card.childNodes);
    } else {
      if (focusTitle) focusTitle.textContent = 'Start here';
      focus.textContent = '';
    }
    const focusSection = focus.closest('.network-reflection-section');
    if (focusSection) focusSection.hidden = !focus.textContent.trim();
  }

  if (typeof window.getStartSequenceData !== 'function') return;
  try {
    let data = await window.getStartSequenceData(false);
    if (stale()) return;
    // A report cached for another member is fetched again for this one.
    const memberId = window.currentUserProfile?.id;
    if (data?.profile?.id && memberId != null && String(data.profile.id) !== String(memberId)) {
      data = await window.getStartSequenceData(true);
      if (stale()) return;
    }
    _renderReflectionAttention(data);
    await _renderReflectionNetworkSummary(data);
    _renderReflectionNextMoves(data);
  } catch (error) {
    if (stale()) return;
    console.warn('[NetworkReflection] Summary data unavailable:', error?.message || error);
    const summary = document.getElementById('network-reflection-summary');
    if (summary && !summary.textContent.trim()) {
      summary.innerHTML = '<div class="network-reflection-error"><span>We couldn’t load your network yet.</span><button type="button" class="network-reflection-retry">Try again</button></div>';
      summary.querySelector('.network-reflection-retry')?.addEventListener('click', () => {
        summary.innerHTML = '<div class="network-reflection-loading">Trying again…</div>';
        window.StartDailyDigest.renderNetworkReflection(window.currentUserProfile || null);
      }, { once: true });
    }
  }
}

// options: eyebrow (null for none), next() for the candidate shown after
// "Not now", onEmpty() when there is none. Home passes its own (home-view.js).
// One labelled reason for an introduction, in the member's terms, from the
// brief's own evidence (never more than it says).
function _introductionReason(reason) {
  const detail = String(reason?.detail || '').trim();
  switch (reason?.category) {
    case 'shared_theme': return detail ? `Shared interest: ${detail}` : 'Shared interest';
    case 'shared_skill': return detail ? `Shared skill${detail.includes(',') ? 's' : ''}: ${detail}` : 'Shared skill';
    case 'shared_organization': return detail ? `Both in ${detail}` : 'Same organization';
    case 'shared_nearify_event': return detail || 'At the same event';
    default: return detail || String(reason?.label || '').trim() || null;
  }
}

function _renderCollaborationConcierge(root, candidate, options = {}) {
  const {
    eyebrow: eyebrowText = 'ONE MOVE',
    // 'home': initials, the reasons as labelled chips, and the outcome line
    // only once a request is sent (Home's compact card).
    layout = null,
    next: nextCandidate = () => _getConciergeCandidate(_lastDailyBrief, window.currentUserProfile),
    onEmpty = () => { if (root.closest('.network-reflection-section')) root.closest('.network-reflection-section').hidden = true; },
  } = options;
  const advance = () => {
    _conciergeDismissed.add(candidate.id);
    _saveConciergeState(window.currentUserProfile);
    const next = nextCandidate();
    if (next) _renderCollaborationConcierge(root, next, options);
    else onEmpty();
  };
  root.textContent = '';
  const card = document.createElement('div');
  card.className = 'network-reflection-concierge';

  if (eyebrowText) {
    const eyebrow = document.createElement('span');
    eyebrow.className = 'network-reflection-concierge-eyebrow';
    eyebrow.textContent = eyebrowText;
    card.appendChild(eyebrow);
  }

  const title = document.createElement('strong');
  title.className = 'network-reflection-concierge-title';
  title.textContent = candidate.type === 'person'
    ? `Meet ${candidate.name}`
    : candidate.type === 'project' ? `Explore ${candidate.name}` : `Consider ${candidate.name}`;
  const chips = layout === 'home' ? (candidate.reasons || []).map(_introductionReason).filter(Boolean) : [];
  if (layout === 'home' && candidate.type === 'person') {
    // Initials only: Home never shows a photo here.
    const who = document.createElement('div');
    who.className = 'network-reflection-concierge-who';
    const initials = document.createElement('span');
    initials.className = 'network-reflection-concierge-initials';
    initials.setAttribute('aria-hidden', 'true');
    initials.textContent = String(candidate.name || '').split(/\s+/).map(word => word.match(/[\p{L}\p{N}]/u)?.[0]).filter(Boolean).slice(0, 2).join('').toUpperCase() || '?';
    who.appendChild(initials);
    who.appendChild(title);
    card.appendChild(who);
  } else {
    card.appendChild(title);
  }

  if (chips.length) {
    const list = document.createElement('ul');
    list.className = 'network-reflection-concierge-reasons';
    list.setAttribute('aria-label', 'Why this fits');
    chips.forEach(text => {
      const chip = document.createElement('li');
      chip.textContent = text;
      list.appendChild(chip);
    });
    card.appendChild(list);
  } else {
    const reason = document.createElement('p');
    reason.className = 'network-reflection-concierge-reason';
    reason.textContent = `Why this fits: ${candidate.reason}`;
    card.appendChild(reason);
  }

  const prompt = document.createElement('p');
  prompt.className = 'network-reflection-concierge-prompt';
  prompt.textContent = candidate.type === 'person'
    ? 'Try asking: “What are you working on that you’d like to move forward?”'
    : candidate.type === 'project' ? 'See where your skills could help move it forward.' : 'See what this could make possible for you.';
  card.appendChild(prompt);

  const outcome = document.createElement('span');
  outcome.className = 'network-reflection-concierge-outcome';
  outcome.textContent = candidate.type === 'person'
    ? 'If they accept, your conversation will appear in Inbox.'
    : 'Innovation Engine chose this from your profile and recent activity.';
  if (layout === 'home') outcome.hidden = true;
  card.appendChild(outcome);

  const actions = document.createElement('div');
  actions.className = 'network-reflection-concierge-actions';
  const invite = document.createElement('button');
  invite.type = 'button';
  invite.className = 'network-reflection-concierge-primary';
  invite.textContent = candidate.type === 'person' ? 'Connect' : 'Open';
  invite.addEventListener('click', async () => {
    if (candidate.type !== 'person') {
      if (typeof window.openNodePanel === 'function') {
        window.openNodePanel({ id: candidate.entityId, type: candidate.type, name: candidate.name });
      } else {
        selectReflectionEntity(candidate.type, candidate.entityId, candidate.name);
      }
      return;
    }
    if (typeof window.CollaborationConcierge?.sendInvite !== 'function' && typeof window.sendConnectionRequest !== 'function') {
      window.showToast?.('Connection requests are still loading.', 'info');
      return;
    }
    invite.disabled = true;
    const result = window.CollaborationConcierge?.sendInvite
      ? await window.CollaborationConcierge.sendInvite(candidate.entityId, candidate.name, candidate.reason)
      : await window.sendConnectionRequest(candidate.entityId, candidate.name, 'collaborator');
    if (result?.success) {
      _conciergeRelatedIds.add(String(candidate.entityId));
      _conciergeSaved = true;
      _saveConciergeState(window.currentUserProfile);
      invite.textContent = 'Request sent';
      outcome.textContent = 'Request sent — you’ll see their reply in Inbox.';
      outcome.hidden = false;
    } else {
      invite.disabled = false;
    }
  });
  actions.appendChild(invite);

  const skip = document.createElement('button');
  skip.type = 'button';
  skip.className = 'network-reflection-concierge-link';
  skip.textContent = 'Not now';
  skip.addEventListener('click', advance);
  card.appendChild(actions);

  const profile = document.createElement('button');
  profile.type = 'button';
  profile.className = 'network-reflection-concierge-profile';
  profile.textContent = candidate.type === 'person' ? 'View profile' : 'See details';
  profile.addEventListener('click', () => {
    if (candidate.type === 'person') selectReflectionEntity('person', candidate.entityId, candidate.name);
    else advance();
  });
  if (layout === 'home') actions.prepend(profile);
  else actions.appendChild(profile);
  actions.appendChild(skip);
  root.appendChild(card);
}

// The same Daily Brief implementation now owns the persistent Synapse
// Reflection rail. Entity panels layer over this surface and reveal it again
// when closed; no second insight state is created.
window.StartDailyDigest.renderNetworkReflection = function (profile) {
  // The reflection rail contains member-specific data. The static front door
  // also loads this file, so wait for an authenticated profile instead of
  // starting a request that can only fail while signed out. profile-loaded
  // will render it once the member is available.
  const memberProfile = profile || window.currentUserProfile;
  if (!memberProfile?.id) {
    _reflectionRenderId += 1;
    return Promise.resolve();
  }

  const renderId = ++_reflectionRenderId;
  const root = document.getElementById('network-reflection-brief');
  const briefPromise = root
    ? window.StartDailyDigest._generateAndRenderBrief(root)
    : Promise.resolve();
  return briefPromise.then(() => _renderReflectionSupportContent(renderId)).then(result => {
    if (renderId !== _reflectionRenderId) return result;
    _recordReflectionViewed(memberProfile);
    return result;
  });
};

// Ways to join in: projects and opportunities the brief found for this
// member, each with its own reason (never recent activity alone). Projects
// the member has since created or joined (ownProjectIds, from Home's own
// list) and opportunities whose deadline has passed are left out.
function _homeInvitations(brief, ownProjectIds) {
  const own = new Set([...(ownProjectIds || [])].map(String));
  const now = Date.now();
  return [
    ...(brief?.sections?.projects_for_you || []).map(item => ({ item, type: 'project' })),
    ...(brief?.sections?.opportunities_for_you || []).map(item => ({ item, type: 'opportunity' })),
  ].map(({ item, type }) => {
    const ref = (item.primary_refs || []).find(value => String(value?.nodeType || '').toLowerCase() === type);
    if (!ref?.nodeId || !item.invitation_reason) return null;
    if (type === 'project' && own.has(String(ref.nodeId))) return null;
    const until = item.available_until ? new Date(item.available_until).getTime() : NaN;
    if (Number.isFinite(until) && until <= now) return null;
    return {
      id: `${type}:${ref.nodeId}`,
      entityId: String(ref.nodeId),
      type,
      name: ref.label || 'Something worth exploring',
      reason: item.invitation_reason,
      needs: Array.isArray(item.needs) ? item.needs.map(String) : [],
      until: item.available_until || null,
      score: Number(item.score) || 0,
    };
  })
    .filter(Boolean)
    .sort((a, b) => b.score - a.score)
    .filter((item, index, all) => all.findIndex(other => other.id === item.id) === index);
}

// Up to two ways to join in: a project first, then an opportunity; when one
// kind has nothing, the next strongest of the other.
function _pickJoinIn(items) {
  const picked = [items.find(item => item.type === 'project'), items.find(item => item.type === 'opportunity')].filter(Boolean);
  for (const item of items) if (picked.length < 2 && !picked.includes(item)) picked.push(item);
  return picked;
}

// What is open in the community (the brief's non-personalized summary),
// without anything the member set aside today ("Not now" holds across
// Home's sections) or their own projects. The member's matches (joinIn) are
// not removed here: Home decides what is actually on screen, and shows each
// match once, as the next step or in Ways to get involved (home-view.js).
function _homeCommunity(brief, { ownProjectIds }) {
  const community = brief?.community || {};
  const own = new Set([...(ownProjectIds || [])].map(String));
  const open = id => !_conciergeDismissed.has(id);
  return {
    projects: (community.projects || []).filter(item => open(`project:${item.id}`) && !own.has(String(item.id))),
    opportunities: (community.opportunities || []).filter(item => open(`opportunity:${item.id}`)),
    skills: community.skills || [],
  };
}

// What Home shows from the brief: one person to meet (a new introduction),
// up to two ways to join in, never anything the member set aside today, and
// what is open in the community for everyone.
function _homeSuggestions({ ownProjectIds } = {}) {
  const brief = _lastDailyBrief;
  if (!_briefIsCurrent(brief)) {
    return { status: _briefStatus === 'unavailable' ? 'unavailable' : 'loading', person: null, joinIn: [], community: null };
  }
  const profile = window.currentUserProfile;
  _loadConciergeState(profile);
  const selfId = String(profile?.id ?? '');
  const person = _conciergeCandidates(brief).find(item => (
    item.type === 'person'
    && !_conciergeDismissed.has(item.id)
    && item.entityId !== selfId && !_conciergeRelatedIds.has(String(item.entityId))
  )) || null;
  const joinIn = _pickJoinIn(_homeInvitations(brief, ownProjectIds).filter(item => !_conciergeDismissed.has(item.id)));
  return {
    status: 'ready',
    person,
    joinIn,
    community: _homeCommunity(brief, { ownProjectIds }),
  };
}

// "Not now" on a way to join in: set aside for today, like an introduction.
function _setAsideSuggestion(id) {
  if (!id) return;
  _loadConciergeState(window.currentUserProfile);
  _conciergeDismissed.add(String(id));
  _saveConciergeState(window.currentUserProfile);
}

window.StartDailyDigest.homeSuggestions = _homeSuggestions;

// Inbox, Waiting on you: someone the member met at a Nearify event in the
// last week (People you met's rule, applied by the server), as one row with
// Connect and Not now. Built from the brief's People Worth Knowing items that
// carry a met_at_event reason; existing connections, requests already sent
// and people set aside are left out. At most two rows.
const MET_FOLLOW_UPS = 2;

function _metFollowUps() {
  const brief = _lastDailyBrief;
  if (!_briefIsCurrent(brief)) return [];
  const profile = window.currentUserProfile;
  _loadConciergeState(profile);
  const selfId = String(profile?.id ?? '');
  return (brief.sections?.people_worth_knowing || [])
    .filter(item => !item.relationship && Array.isArray(item.reasons) && item.reasons.some(r => r?.category === 'met_at_event'))
    .map(item => {
      const ref = (item.primary_refs || []).find(value => String(value?.nodeType || '').toLowerCase() === 'person');
      if (!ref?.nodeId) return null;
      const name = ref.label || item.headline || 'Someone';
      const met = item.reasons.find(r => r.category === 'met_at_event');
      const eventName = met?.evidence?.provenance?.eventName || null;
      const asked = item.reasons.find(r => r.category === 'answers_your_request');
      const text = `You met ${name}${eventName ? ` at ${eventName}` : ' at a recent event'}.`
        + (asked?.detail ? ` ${asked.detail.replace(/^Lists /, 'They list ')}.` : '');
      return { id: `person:${ref.nodeId}`, entityId: String(ref.nodeId), name, text, reason: met?.detail || 'You met at an event' };
    })
    .filter(row => row && row.entityId !== selfId && !_conciergeDismissed.has(row.id) && !_conciergeRelatedIds.has(row.entityId))
    .slice(0, MET_FOLLOW_UPS);
}

// Connect from a met row: an ordinary connection request, as the Home card
// sends it. The row then leaves Waiting on you.
async function _connectMet(id) {
  const row = _metFollowUps().find(item => item.id === id);
  if (!row) return { success: false };
  if (typeof window.CollaborationConcierge?.sendInvite !== 'function' && typeof window.sendConnectionRequest !== 'function') {
    window.showToast?.('Connection requests are still loading.', 'info');
    return { success: false };
  }
  const result = window.CollaborationConcierge?.sendInvite
    ? await window.CollaborationConcierge.sendInvite(row.entityId, row.name, row.reason)
    : await window.sendConnectionRequest(row.entityId, row.name, 'collaborator');
  if (result?.success) {
    _conciergeRelatedIds.add(row.entityId);
    _saveConciergeState(window.currentUserProfile);
  }
  return result || { success: false };
}

window.StartDailyDigest.metFollowUps = _metFollowUps;
window.StartDailyDigest.connectMet = _connectMet;

/**
 * Home: the member's evidence sections (collaborations, Capability Memory,
 * requests and offers, finished work) from the brief already generated for
 * the Next steps panel. Nothing is fetched or recomputed here, so Home shows
 * exactly what the brief allows; empty sections are left out. Returns the
 * number of sections rendered (0 when the brief is not ready or is for
 * another account).
 */
window.StartDailyDigest.renderHomeSignals = function (root, options) {
  if (!root) return 0;
  root.textContent = '';
  const brief = _lastDailyBrief;
  if (!_briefIsCurrent(brief)) return 0;
  // Items Home already shows under Needs your attention are not repeated.
  const skip = new Set(Array.from(options?.skipIds || [], String));
  let rendered = 0;
  EVIDENCE_SECTIONS.forEach(function (meta) {
    const items = ((brief.sections && brief.sections[meta.key]) || []).filter(item => !skip.has(String(item?.id)));
    const section = _renderBriefSection(meta, items);
    if (section) {
      section.classList?.add('ie-home-signal-section');
      section.dataset && (section.dataset.briefSection = meta.key);
      root.appendChild(section);
      rendered++;
    }
  });
  return rendered;
};
// Home shows only one of the member's own actionable collaborations. The
// complete list is in You, including waiting and confirmed records. "Open"
// says what the button does: starting is recorded on the page it opens. Inbound invitations and confirmation requests stay
// in Inbox; never duplicate them here.
window.StartDailyDigest.homeNextCollaboration = function () {
  const brief = _lastDailyBrief;
  if (!_briefIsCurrent(brief)) return null;
  const items = brief.sections?.collaboration || [];
  const item = items.find(value => value?.action?.type === 'hpoe_open' &&
    value.action.collaborationId && !_ATTENTION_COLLABORATION_STAGES.has(value.stage));
  if (!item) return null;
  return {
    title: String(item.collaboration_title || 'Collaboration'),
    peer: String(item.collaboration_peer || ''),
    stage: item.stage,
    id: String(item.action.collaborationId),
    focus: item.action.focus || null,
    label: ({ start: 'Open', confirm: 'Open', outcome: 'Record outcome', reuse: 'Report reuse' })[item.stage] || item.action.label,
  };
};
// Needs your attention: the two collaboration steps another member is
// waiting on, from the brief's collaboration section (pair-private, built by
// _buildCollaboration from the member's own HPOE rows): an invitation they
// received, and an outcome their collaborator proposed for them to confirm.
// Every other stage is the member's own next step and stays where it is.
// Only items with an action (the member is eligible to act) are returned;
// the action opens that collaboration through the existing #443 controls.
const _ATTENTION_COLLABORATION_STAGES = new Set(['invitation', 'outcome_confirm']);
window.StartDailyDigest.collaborationAttention = function () {
  const brief = _lastDailyBrief;
  if (!_briefIsCurrent(brief)) return [];
  return ((brief.sections && brief.sections.collaboration) || [])
    .filter(item => item && _ATTENTION_COLLABORATION_STAGES.has(item.stage) &&
      item.action && item.action.type === 'hpoe_open' && item.action.collaborationId)
    .map(item => ({
      key: 'collaboration:' + item.id,
      itemId: String(item.id),
      stage: item.stage,
      collaborationId: String(item.action.collaborationId),
      focus: item.action.focus || null,
      text: String(item.headline || ''),
      action: String(item.action.label || 'Open collaboration'),
    }));
};
window.StartDailyDigest.setAsideSuggestion = _setAsideSuggestion;
window.StartDailyDigest.inboundAttention = data => _reflectionAttentionActions(data?.immediate_actions || {});
window.StartDailyDigest.renderIntroduction = function (root, candidate, onEmpty) {
  _renderCollaborationConcierge(root, candidate, {
    eyebrow: 'Someone to meet',
    layout: 'home',
    next: () => _homeSuggestions().person,
    onEmpty,
  });
};

window.addEventListener('profile-loaded', function (event) {
  window.StartDailyDigest.renderNetworkReflection(event?.detail?.profile);
});

// Sign-out: nothing of the previous member's brief, suggestions or attention
// stays in memory or on the page, and renders still running for them stop.
window.addEventListener('user-logged-out', function () {
  _accountGeneration += 1;
  _reflectionRenderId += 1;
  _lastDailyBrief = null;
  _lastReflectionData = null;
  _clearedAttention.clear();
  _conciergeSaved = false;
  _conciergeDismissed = new Set();
  _conciergeRelatedIds = new Set();
  _conciergeRelatedLoadedFor = null;
  _setBriefStatus('loading');
  ['network-reflection-brief', 'ie-brief-root', 'network-reflection-focus', 'network-reflection-attention',
    'network-reflection-summary', 'network-reflection-next-moves'].forEach(function (id) {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = '';
    const section = el.closest?.('.network-reflection-section');
    if (section && id !== 'network-reflection-brief' && id !== 'network-reflection-summary') section.hidden = true;
  });
});

window.addEventListener('load', function () {
  const profile = window.currentUserProfile || null;
  window.StartDailyDigest.renderNetworkReflection(profile);
}, { once: true });

// Expose mobile-split helpers so unified-notification-system.js can build
// the full-screen split from the bell-button path on mobile.
window.StartDailyDigest._buildSplit   = _buildSplit;
window.StartDailyDigest._destroySplit = _destroySplit;
window.StartDailyDigest.isMobileSplit = isMobileSplit;

// Wrap window.closeStartModal (set by the inline <script> in index.html at
// ~line 2107) so the mobile split is torn down whenever the modal closes.
// We defer until load so the original definition is guaranteed to exist.
window.addEventListener('load', function () {
  var _origClose = window.closeStartModal;
  window.closeStartModal = function () {
    _destroySplit();
    if (typeof _origClose === 'function') _origClose.call(this);
  };
}, { once: true });

// ============================================================================
// CSS ANIMATIONS (injected once, idempotent)
// ============================================================================
if (!document.getElementById('start-daily-digest-styles')) {
  const styleEl = document.createElement('style');
  styleEl.id = 'start-daily-digest-styles';
  styleEl.textContent = `
    .step-content {
      transition: opacity 0.3s ease, transform 0.3s ease;
    }
    @keyframes fadeIn {
      from { opacity: 0; transform: translateY(10px); }
      to   { opacity: 1; transform: translateY(0); }
    }
    @keyframes fadeInScale {
      from { opacity: 0; transform: scale(0.8); }
      to   { opacity: 1; transform: scale(1); }
    }
    @keyframes bounceIn {
      0%   { opacity: 0; transform: scale(0.3); }
      50%  { transform: scale(1.05); }
      70%  { transform: scale(0.9); }
      100% { opacity: 1; transform: scale(1); }
    }
    @keyframes slideIn {
      from { transform: translateX(400px); opacity: 0; }
      to   { transform: translateX(0);     opacity: 1; }
    }
    @keyframes slideOut {
      from { transform: translateX(0);     opacity: 1; }
      to   { transform: translateX(400px); opacity: 0; }
    }
    @keyframes zoomIn {
      from { opacity: 0; transform: scale(0.5); }
      to   { opacity: 1; transform: scale(1); }
    }
    @keyframes fadeOut {
      from { opacity: 1; }
      to   { opacity: 0; }
    }
  `;
  document.head.appendChild(styleEl);
}

// ============================================================================
// DEBUG HOOKS (window-exposed, no secrets emitted)
// ============================================================================

/** Manually trigger brief generation and log the raw result. */
window.__debugGenerateDailyBrief = async function () {
  try {
    const { generateDailyBrief } = await _loadBriefEngine();
    const authRes = await window.supabase.auth.getUser();
    const uid     = authRes && authRes.data && authRes.data.user && authRes.data.user.id;
    const brief   = await generateDailyBrief({ userAuthId: uid, debug: true });
    console.log('[DailyBrief Debug]', brief);
    return brief;
  } catch (err) {
    console.error('[DailyBrief Debug] Error:', err);
  }
};

/** Inspect mobile split state. */
window.__debugMobileSplit = function () {
  return {
    isMobile:   isMobileSplit(),
    hasSplit:   !!document.getElementById('ie-mobile-split'),
    splitBuilt: _splitBuilt,
  };
};

console.log('✅ START Daily Digest ready (v2: Intelligence Engine + Mobile Split)');
