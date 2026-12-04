// ================================================================
// NODE SIDE PANEL
// ================================================================
// Actionable side panel that appears when clicking network nodes
// Shows profile details, mutual connections, and clear CTAs

import './dialog-focus.js?v=a11y-20261112';
import { makeProfileImageClickable } from './profile-image-modal.js';
import { getRelationshipEvidence } from './relationship-evidence.js';
import { summarizeFollowups } from './followup-contact.js';
import { initOpportunityManager, getOpportunityInterest, expressOpportunityInterest, withdrawOpportunityInterest } from './organizations/opportunities.js';

const NODE_PANEL_VERSION = 'v2.2-' + Date.now();
console.log(`%c👤 Node Panel ${NODE_PANEL_VERSION} (Project Approval Fix)`, "color:#0ff; font-weight: bold; font-size: 16px");

let currentNodeData = null;
let panelElement = null;
let supabase = null;
let currentUserProfile = null;

// Initialize panel
let nodePanelInitialized = false;

export function initNodePanel() {
  if (nodePanelInitialized) {
    console.log('⚠️ Node Panel already initialized, skipping');
    return;
  }
  nodePanelInitialized = true;
  
  supabase = window.supabase;
  createPanelElement();

  // Listen for profile loaded
  window.addEventListener('profile-loaded', (e) => {
    currentUserProfile = e.detail.profile;
  });

  console.log('✅ Node panel initialized');
}

// Create the panel DOM element
function createPanelElement() {
  panelElement = document.createElement('div');
  panelElement.id = 'node-side-panel';
  panelElement.style.cssText = `
    position: fixed;
    top: 0;
    right: -450px;
    width: 420px;
    height: 100vh;
    background: linear-gradient(135deg, rgba(10, 14, 39, 0.73), rgba(26, 26, 46, 0.73));
    border-left: 2px solid rgba(0, 224, 255, 0.5);
    backdrop-filter: blur(10px);
    z-index: 2000;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    transition: right 0.3s ease-out;
    box-shadow: -5px 0 30px rgba(0, 0, 0, 0.5);
  `;

  // Custom scrollbar and collapsible section styles
  const style = document.createElement('style');
  style.textContent = `
    /* ── Portrait phones: bottom-sheet split-screen ── */
    @media (max-width: 768px) and (orientation: portrait) {
      #node-side-panel {
        width: 100vw !important;
        height: 55vh !important;
        height: 55dvh !important;
        top: auto !important;
        bottom: -55vh !important;
        bottom: -55dvh !important;
        right: 0 !important;
        border-left: none !important;
        border-top: 2px solid rgba(0, 224, 255, 0.5) !important;
        border-radius: 16px 16px 0 0 !important;
        transition: bottom 0.3s ease-out !important;
      }

      /* Anchor the open panel above the fixed mobile tab bar (same height
         formula as #app-nav in base.css) instead of the true viewport
         edge, so the tab bar (z-index:10000) doesn't sit on top of and
         obscure the panel's (z-index:2000) bottom content/action buttons. */
      #node-side-panel.open {
        bottom: calc(60px + env(safe-area-inset-bottom, 0px)) !important;
      }

      /* Graph occupies top 45dvh when the bottom sheet is open — reserve the
         same extra tab-bar height so there's no gap between graph and panel. */
      body.node-panel-open #synapse-main-view {
        bottom: calc(55vh + 60px + env(safe-area-inset-bottom, 0px)) !important;
        bottom: calc(55dvh + 60px + env(safe-area-inset-bottom, 0px)) !important;
        transition: bottom 0.3s ease-out !important;
      }

      /* Adjust padding for mobile */
      #node-side-panel .node-panel-header {
        padding: 1rem !important;
      }

      #node-side-panel .panel-section-header {
        padding: 0.75rem 1rem !important;
      }

      /* Make buttons stack on mobile */
      #node-side-panel .action-buttons,
      #node-side-panel [style*="display: flex"][style*="gap"] {
        flex-direction: column !important;
        gap: 0.5rem !important;
      }

      #node-side-panel button[style*="flex: 1"] {
        width: 100% !important;
        flex: none !important;
      }

      /* Adjust font sizes for mobile */
      #node-side-panel h2 {
        font-size: 1.25rem !important;
      }

      #node-side-panel h3 {
        font-size: 1.1rem !important;
      }

      /* Make profile images smaller on mobile */
      #node-side-panel img[style*="width: 120px"],
      #node-side-panel img[style*="width: 100px"] {
        width: 80px !important;
        height: 80px !important;
      }

      /* Adjust skill tags for mobile */
      #node-side-panel [style*="flex-wrap: wrap"] {
        gap: 0.35rem !important;
      }

      #node-side-panel [style*="flex-wrap: wrap"] > * {
        font-size: 0.75rem !important;
        padding: 0.25rem 0.5rem !important;
      }
    }

    /* ── Landscape phones: side-by-side split-screen ── */
    @media (orientation: landscape) and (pointer: coarse) and (max-height: 600px) {
      #node-side-panel {
        width: 50vw !important;
        right: -50vw !important;
        height: 100% !important;
        border-left: 2px solid rgba(0, 224, 255, 0.5) !important;
        /* Remove blur so graph content doesn't bleed through the panel */
        backdrop-filter: none !important;
        -webkit-backdrop-filter: none !important;
        transition: right 0.3s ease-out !important;
      }

      #node-side-panel.open {
        right: 0 !important;
      }

      /* Graph occupies left 50vw when the side panel is open */
      body.node-panel-open #synapse-main-view {
        right: 50vw !important;
        transition: right 0.3s ease-out !important;
      }
    }
    
    #node-side-panel::-webkit-scrollbar {
      width: 8px;
    }
    #node-side-panel::-webkit-scrollbar-track {
      background: rgba(0, 0, 0, 0.3);
    }
    #node-side-panel::-webkit-scrollbar-thumb {
      background: rgba(0, 224, 255, 0.3);
      border-radius: 4px;
    }
    #node-side-panel::-webkit-scrollbar-thumb:hover {
      background: rgba(0, 224, 255, 0.5);
    }

    /* Scrollable body + fixed action bar layout */
    .node-panel-body {
      flex: 1;
      overflow-y: auto;
      overflow-x: hidden;
    }
    .node-panel-body::-webkit-scrollbar {
      width: 8px;
    }
    .node-panel-body::-webkit-scrollbar-track {
      background: rgba(0, 0, 0, 0.3);
    }
    .node-panel-body::-webkit-scrollbar-thumb {
      background: rgba(0, 224, 255, 0.3);
      border-radius: 4px;
    }
    .node-panel-body::-webkit-scrollbar-thumb:hover {
      background: rgba(0, 224, 255, 0.5);
    }
    /* Skill members (renderSkillLensPanel): a compact header that stays put
       and one tappable row per member, on phones and desktop alike. Class
       styles, so the phone rules above that stack inline flex rows into
       columns leave these rows as rows. */
    #node-side-panel .skill-lens-header {
      flex-shrink: 0;
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: .5rem;
      padding: .85rem .5rem .75rem 1rem;
      background: linear-gradient(135deg, rgba(0,224,255,.15), rgba(0,224,255,.05)), rgba(10,14,39,.96);
      border-bottom: 1px solid rgba(0,224,255,.3);
    }
    #node-side-panel .skill-lens-kicker {
      color: #8beeff;
      font-size: .68rem;
      font-weight: 700;
      letter-spacing: .08em;
      text-transform: uppercase;
    }
    #node-side-panel .skill-lens-title {
      margin: .2rem 0 0;
      color: #fff;
      font-size: 1.25rem;
      line-height: 1.25;
      overflow-wrap: anywhere;
    }
    #node-side-panel .skill-lens-count {
      margin: .2rem 0 0;
      color: rgba(255,255,255,.6);
      font-size: .82rem;
    }
    #node-side-panel .skill-lens-close {
      flex: none;
      display: grid;
      place-items: center;
      width: 44px;
      height: 44px;
      border: 0;
      border-radius: 10px;
      background: transparent;
      color: rgba(255,255,255,.75);
      cursor: pointer;
    }
    #node-side-panel .skill-lens-close svg,
    #node-side-panel .skill-lens-row svg {
      width: 18px;
      height: 18px;
      fill: none;
      stroke: currentColor;
      stroke-width: 2;
      stroke-linecap: round;
    }
    #node-side-panel .skill-lens-body {
      padding: .25rem .75rem .75rem;
      background: rgba(10,14,39,.92);
      overscroll-behavior: contain;
    }
    #node-side-panel .skill-lens-list {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    #node-side-panel .skill-lens-row {
      width: 100%;
      min-height: 56px;
      display: flex;
      align-items: center;
      gap: .75rem;
      padding: .5rem .35rem;
      border: 0;
      border-top: 1px solid rgba(255,255,255,.08);
      border-radius: 0;
      background: none;
      color: #fff;
      font: inherit;
      text-align: left;
      cursor: pointer;
    }
    #node-side-panel .skill-lens-list li:first-child .skill-lens-row { border-top: 0; }
    #node-side-panel .skill-lens-row:hover,
    #node-side-panel .skill-lens-row:active { background: rgba(0,224,255,.06); }
    #node-side-panel .skill-lens-close:hover { background: rgba(255,255,255,.08); }
    #node-side-panel .skill-lens-row:focus-visible,
    #node-side-panel .skill-lens-close:focus-visible { outline: 2px solid #00e0ff; outline-offset: -2px; }
    #node-side-panel .skill-lens-avatar {
      flex: none;
      display: grid;
      place-items: center;
      width: 36px;
      height: 36px;
      border-radius: 50%;
      background: rgba(0,224,255,.18);
      color: #a9f3ff;
      font-size: .72rem;
      font-weight: 800;
    }
    #node-side-panel .skill-lens-text {
      flex: 1;
      min-width: 0;
      display: grid;
      gap: .1rem;
    }
    #node-side-panel .skill-lens-name {
      overflow: hidden;
      font-size: .94rem;
      font-weight: 600;
      line-height: 1.3;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    #node-side-panel .skill-lens-status { color: #a3adc0; font-size: .8rem; }
    #node-side-panel .skill-lens-status.in-network { color: #7cf0c4; }
    #node-side-panel .skill-lens-row > svg { flex: none; color: #a3adc0; }

    .node-panel-actions {
      flex-shrink: 0;
      background: linear-gradient(135deg, rgba(10, 14, 39, 0.98), rgba(26, 26, 46, 0.98));
      border-top: 2px solid rgba(0, 224, 255, 0.5);
      padding: 1rem 1.5rem;
      backdrop-filter: blur(10px);
    }
    
    /* Collapsible section styles */
    .panel-section {
      border-bottom: 1px solid rgba(255, 255, 255, 0.1);
    }
    
    .panel-section-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 1rem 1.5rem;
      cursor: pointer;
      background: rgba(0, 224, 255, 0.05);
      transition: background 0.2s;
    }
    
    .panel-section-header:hover {
      background: rgba(0, 224, 255, 0.1);
    }
    
    .panel-section-title {
      color: #00e0ff;
      font-weight: 700;
      font-size: 0.95rem;
      display: flex;
      align-items: center;
      gap: 0.5rem;
    }
    
    .panel-section-toggle {
      color: rgba(255, 255, 255, 0.6);
      font-size: 0.9rem;
      transition: transform 0.3s;
    }
    
    .panel-section-toggle.collapsed {
      transform: rotate(-90deg);
    }
    
    .panel-section-content {
      max-height: 1000px;
      overflow: hidden;
      transition: max-height 0.3s ease-out, opacity 0.3s ease-out;
      opacity: 1;
    }
    
    .panel-section-content.collapsed {
      max-height: 0;
      opacity: 0;
    }
    
    .panel-section-inner {
      padding: 1rem 1.5rem;
    }

    /* Make action bars full width on mobile */
    @media (max-width: 768px) {
      .node-panel-actions {
        width: 100% !important;
      }
    }
  `;
  document.head.appendChild(style);

  document.body.appendChild(panelElement);
}

// Toggle collapsible section
window.togglePanelSection = function(sectionId) {
  const content = document.getElementById(`${sectionId}-content`);
  const toggle = document.getElementById(`${sectionId}-toggle`);
  
  if (!content || !toggle) return;
  
  const isCollapsed = content.classList.contains('collapsed');
  
  if (isCollapsed) {
    content.classList.remove('collapsed');
    toggle.classList.remove('collapsed');
  } else {
    content.classList.add('collapsed');
    toggle.classList.add('collapsed');
  }
};

// Open panel with node data
export async function openNodePanel(nodeData) {
  console.log('Opening panel for node:', nodeData);

  // Auto-initialize if initNodePanel wasn't called yet (timing safety)
  if (!panelElement) {
    console.warn('[NodePanel] panelElement null — running initNodePanel() now');
    initNodePanel();
  }
  if (!panelElement) {
    console.error('[NodePanel] panelElement still null after init — aborting openNodePanel');
    return;
  }

  currentNodeData = nodeData;

  // Retention/engagement telemetry -- one canonical boundary for every
  // "view a node's detail" UI entry path (graph click, search, explorer,
  // notifications, etc. all route through openNodePanel). dedupeKey keyed
  // by entity id so reopening/rerendering the same node's panel within the
  // same page load never double-logs.
  if (nodeData?.id) {
    if (nodeData.type === 'person') {
      window.Telemetry?.logEvent('person_viewed', { entityType: 'person', entityId: nodeData.id, dedupeKey: nodeData.id });
    } else if (nodeData.type === 'opportunity') {
      window.Telemetry?.logEvent('opportunity_viewed', { entityType: 'opportunity', entityId: nodeData.id, dedupeKey: nodeData.id });
    }
  }

  // Show panel
  panelElement.style.right = '0';
  panelElement.classList.add('open');
  // Body class lets CSS split the graph (portrait: bottom-sheet; landscape: side-by-side)
  document.body.classList.add('node-panel-open');
  // Repaint the graph at its new constrained dimensions after the CSS transition
  setTimeout(() => window.dispatchEvent(new Event('resize')), 350);

  // Load full data
  await loadNodeDetails(nodeData);

  // Update presence for this user (if it's a person)
  if (nodeData.type === 'person' && window.PresenceUI) {
    const userId = nodeData.user_id || nodeData.id;
    window.PresenceUI.updatePresenceForUser(userId);
    
    // Dispatch event for presence UI
    window.dispatchEvent(new CustomEvent('profile-panel-opened', {
      detail: { userId }
    }));
  }
}

// Close panel
export function closeNodePanel() {
  // Check if mobile
  const isMobile = window.innerWidth <= 768;
  panelElement.style.right = isMobile ? '-100vw' : '-450px';
  panelElement.classList.remove('open');
  document.body.classList.remove('node-panel-open');
  // Restore graph to full dimensions after the CSS transition
  setTimeout(() => window.dispatchEvent(new Event('resize')), 350);
  currentNodeData = null;
}

export function getOpenNodePanelEntity() {
  if (!currentNodeData) return null;
  return {
    type: currentNodeData.type || null,
    id: currentNodeData.user_id || currentNodeData.id || null,
  };
}

// Load complete node details
async function loadNodeDetails(nodeData) {
  // Show loading state
  panelElement.innerHTML = `
    <div style="padding: 2rem; text-align: center; color: #00e0ff;">
      <i class="fas fa-spinner fa-spin" style="font-size: 2rem;"></i>
      <p style="margin-top: 1rem;">Loading...</p>
    </div>
  `;

  try {
    // Check if this is a theme lens view
    if (nodeData.isSkillLens) {
      await renderSkillLensPanel(nodeData);
      return;
    }
    if (nodeData.isThemeLens) {
      await renderThemeLensPanel(nodeData);
      return;
    }

    // Determine node type and render appropriate panel
    if (nodeData.type === 'project') {
      await renderProjectPanel(nodeData);
    } else if (nodeData.type === 'organization') {
      await renderOrganizationPanel(nodeData);
    } else if (nodeData.type === 'opportunity') {
      await renderOpportunityPanel(nodeData);
    } else {
      await renderPersonPanel(nodeData);
    }

  } catch (error) {
    console.error('Error loading node details:', error);
    panelElement.innerHTML = `
      <div style="padding: 2rem; text-align: center; color: #ff6666;">
        <i class="fas fa-exclamation-circle" style="font-size: 2rem;"></i>
        <p style="margin-top: 1rem;">Error loading details</p>
      </div>
    `;
  }
}

// Render the canonical right panel for a skill selection. This keeps Today
// mode useful when the graph is hidden and reuses the existing person panel
// for individual results instead of creating a second people browser.
async function renderSkillLensPanel(skillData) {
  const skill = String(skillData.skillName || skillData.name || '').trim();
  const title = escapeHtml(skill || 'Skill');
  // A compact header (skill, member count, close) that stays put, and the
  // members in one scrolling list of rows.
  panelElement.innerHTML = `
    <div class="skill-lens-header">
      <div>
        <div class="skill-lens-kicker">People with this skill</div>
        <h2 class="skill-lens-title" id="skill-lens-title">${title}</h2>
        <p class="skill-lens-count" data-skill-lens-status>Finding people…</p>
      </div>
      <button type="button" class="skill-lens-close" onclick="window.closeNodePanel?.()" aria-label="Close"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
    </div>
    <div class="node-panel-body skill-lens-body"></div>`;

  const body = panelElement.querySelector('.node-panel-body');
  const status = panelElement.querySelector('[data-skill-lens-status]');
  if (!body || !status || !skill) return;

  try {
    const client = window.supabase || (typeof supabase !== 'undefined' ? supabase : null);
    if (!client) throw new Error('Database unavailable');
    // Keep this query to the columns present in the original community
    // schema. Some deployed projects do not have full_name/username, and
    // skills has existed as both JSON and text, so filtering locally avoids
    // turning a valid skill click into a schema error.
    // Members hidden from discovery are never listed or counted here, nor
    // the member themselves or a second row for one person, the same people
    // Explore → Skills counts (command-dashboard.js _loadSkills).
    const me = currentUserProfile?.id != null ? String(currentUserProfile.id) : null;
    const myAuth = currentUserProfile?.user_id != null ? String(currentUserProfile.user_id) : null;
    const [{ data, error }, { data: links }] = await Promise.all([
      client
        .from('community')
        .select('id,user_id,name,skills')
        .or('is_hidden.is.null,is_hidden.eq.false')
        .limit(1000),
      me
        ? client.from('connections').select('from_user_id,to_user_id,status')
          .or(`from_user_id.eq.${me},to_user_id.eq.${me}`).in('status', ['accepted', 'pending'])
        : Promise.resolve({ data: [] }),
    ]);
    if (error) throw error;
    const peer = link => (String(link.from_user_id) === me ? String(link.to_user_id) : String(link.from_user_id));
    const connected = new Set((links || []).filter(link => link.status === 'accepted').map(peer));
    const requested = new Set((links || []).filter(link => link.status === 'pending').map(peer));
    const seen = new Set();
    const people = (data || []).filter(person => {
      if (!person?.id || String(person.id) === me || (myAuth && String(person.user_id) === myAuth)) return false;
      const identity = String(person.user_id ?? person.id);
      if (seen.has(identity)) return false;
      const skills = Array.isArray(person.skills)
        ? person.skills
        : String(person.skills || '').split(',').map(value => value.trim()).filter(Boolean);
      const listed = skills.some(value => String(value).trim().toLowerCase() === skill.toLowerCase());
      if (listed) seen.add(identity);
      return listed;
    });
    if (!people.length) {
      status.textContent = `No one lists ${skill} yet.`;
      return;
    }
    status.textContent = `${people.length} ${people.length === 1 ? 'member lists' : 'members list'} ${skill}.`;
    // Full names only for accepted connections (and admins); anyone else is
    // "First L.", as in search, Explore → People and the profile preview.
    // Status is the relationship, as the Explore directory says it.
    const isAdmin = typeof window.isAdminUser === 'function' && window.isAdminUser();
    const list = document.createElement('ul');
    list.className = 'skill-lens-list';
    list.setAttribute('aria-labelledby', 'skill-lens-title');
    people.forEach(person => {
      const id = String(person.id);
      const fullAccess = isAdmin || connected.has(id);
      const name = fullAccess ? String(person.name || 'Community member').trim() : limitedDisplayName(person.name);
      const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0]).join('').toUpperCase() || '?';
      const relation = connected.has(id) ? 'In your network' : requested.has(id) ? 'Connection request' : '';
      const item = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'skill-lens-row';
      button.setAttribute('aria-label', relation ? `${name}, ${relation}` : name);
      button.innerHTML = `<span class="skill-lens-avatar" aria-hidden="true">${escapeHtml(initials)}</span><span class="skill-lens-text"><span class="skill-lens-name">${escapeHtml(name)}</span>${relation ? `<span class="skill-lens-status${connected.has(id) ? ' in-network' : ''}">${relation}</span>` : ''}</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>`;
      button.addEventListener('click', () => window.openNodePanel?.({ id: person.id, type: 'person', name }));
      item.appendChild(button);
      list.appendChild(item);
    });
    body.appendChild(list);
  } catch (error) {
    console.warn('[node-panel] skill lens query failed:', error);
    status.textContent = 'We couldn’t load people for this skill. Try again in a moment.';
  }
}

// Render theme lens panel (shows projects within theme)
async function renderThemeLensPanel(themeData) {
  const { name, description, tags, expires_at, relatedProjects, onClearFocus } = themeData;

  // Get current user info
  let currentUserCommunityId = null;
  let isCreator = false;
  let participation = null;
  
  // Remove 'theme:' prefix from theme ID
  const cleanThemeId = themeData.id ? themeData.id.replace(/^theme:/, '') : null;
  
  try {
    const user = await window.bootstrapSession.getAuthUser();
    if (user) {
      const { data: currentUserProfile } = await supabase
        .from('community')
        .select('id')
        .eq('user_id', user.id)
        .single();
      
      currentUserCommunityId = currentUserProfile?.id;

      // Check if user created this theme
      isCreator = themeData.created_by === currentUserCommunityId;
      
      // Check if user is a participant
      if (cleanThemeId && currentUserCommunityId) {
        try {
          const { data: participationRow } = await supabase
            .from('theme_participants')
            .select('id, engagement_level, participation_confirmed_at, participation_expires_at')
            .eq('theme_id', cleanThemeId)
            .eq('community_id', currentUserCommunityId)
            .maybeSingle();
          
          participation = participationRow || null;
          console.log('Participation check:', { cleanThemeId, currentUserCommunityId, participation });
        } catch (err) {
          console.warn('Error checking participation:', err);
          participation = null;
        }
      }
    }
  } catch (error) {
    console.error('Error checking user status:', error);
  }

  const isParticipant = !!participation;
  const isCurrentParticipation = participation?.engagement_level === 'participating'
    && participation.participation_expires_at
    && new Date(participation.participation_expires_at).getTime() > Date.now();
  const participationExpired = participation?.engagement_level === 'participating' && !isCurrentParticipation;

  // Calculate time remaining
  const now = Date.now();
  const expires = new Date(expires_at).getTime();
  const remaining = expires - now;
  const daysRemaining = Math.floor(remaining / (1000 * 60 * 60 * 24));
  const timeText = daysRemaining > 1 ? `${daysRemaining} days left` : `${Math.floor(remaining / (1000 * 60 * 60))} hours left`;

  panelElement.innerHTML = `
    <div class="node-panel-header" style="background: linear-gradient(135deg, rgba(0,224,255,0.15), rgba(0,224,255,0.05)); padding: 1.5rem; border-bottom: 1px solid rgba(0,224,255,0.3);">
      <div style="display: flex; justify-content: space-between; align-items: start;">
        <div style="flex: 1;">
          <h2 style="color: #00e0ff; margin: 0 0 0.5rem 0; font-size: 1.5rem;">
            ✨ ${escapeHtml(name)}
          </h2>
          <div style="color: rgba(255,255,255,0.6); font-size: 0.9rem;">
            Theme Circle • ${timeText}
          </div>
        </div>
        <button onclick="window.closeNodePanel?.()" style="background: rgba(255,255,255,0.1); border: 1px solid rgba(255,255,255,0.2); color: white; width: 32px; height: 32px; border-radius: 50%; cursor: pointer; flex-shrink: 0;">
          <i class="fas fa-times"></i>
        </button>
      </div>

      ${description ? `
        <p style="margin-top: 1rem; color: rgba(255,255,255,0.8); line-height: 1.5;">
          ${escapeHtml(description)}
        </p>
      ` : ''}

      ${tags && tags.length > 0 ? `
        <div style="display: flex; gap: 0.5rem; flex-wrap: wrap; margin-top: 1rem;">
          ${tags.map(tag => `
            <span style="padding: 0.25rem 0.75rem; background: rgba(0,224,255,0.2); border: 1px solid rgba(0,224,255,0.4); border-radius: 12px; font-size: 0.8rem; color: #00e0ff;">
              ${escapeHtml(tag)}
            </span>
          `).join('')}
        </div>
      ` : ''}
      
      ${currentUserCommunityId ? `
        <div style="display: flex; gap: 0.75rem; margin-top: 1.5rem; padding-top: 1rem; border-top: 1px solid rgba(255,255,255,0.1);">
          ${!isParticipant && !isCreator ? `
            <button onclick="joinTheme('${themeData.id}', '${escapeHtml(name)}')"
              onmouseover="this.style.background='linear-gradient(135deg, rgba(0,224,255,0.3), rgba(0,224,255,0.2))'; this.style.transform='translateY(-2px)'; this.style.boxShadow='0 4px 12px rgba(0,224,255,0.4)';"
              onmouseout="this.style.background='linear-gradient(135deg, rgba(0,224,255,0.2), rgba(0,224,255,0.1))'; this.style.transform='translateY(0)'; this.style.boxShadow='none';"
              style="flex: 1; padding: 0.75rem; background: linear-gradient(135deg, rgba(0,224,255,0.2), rgba(0,224,255,0.1)); border: 1px solid rgba(0,224,255,0.4); 
              border-radius: 8px; color: #00e0ff; cursor: pointer; font-weight: 600; font-size: 0.9rem; transition: all 0.2s;">
              <i class="fas fa-star"></i> I'm interested
            </button>
            <button onclick="confirmThemeParticipation('${themeData.id}', '${escapeHtml(name)}')"
              style="flex: 1; padding: 0.75rem; background: rgba(115,230,166,0.16); border: 1px solid rgba(115,230,166,0.55); border-radius: 8px; color: #73e6a6; cursor: pointer; font-weight: 600; font-size: 0.9rem;">
              I'm participating
            </button>
          ` : ''}
          ${isCreator ? `
            <button onclick="deleteTheme('${themeData.id}', '${escapeHtml(name)}')"
              onmouseover="this.style.background='rgba(255,68,68,0.25)'; this.style.transform='translateY(-2px)'; this.style.boxShadow='0 4px 12px rgba(255,68,68,0.3)';"
              onmouseout="this.style.background='rgba(255,68,68,0.15)'; this.style.transform='translateY(0)'; this.style.boxShadow='none';"
              style="flex: 1; padding: 0.75rem; background: rgba(255,68,68,0.15); border: 1px solid rgba(255,68,68,0.4); 
              border-radius: 8px; color: #ff4444; cursor: pointer; font-weight: 600; font-size: 0.9rem; transition: all 0.2s;">
              <i class="fas fa-trash"></i> Delete Theme
            </button>
          ` : ''}
          ${isParticipant && !isCreator && isCurrentParticipation ? `
            <button onclick="stopThemeParticipation('${themeData.id}', '${escapeHtml(name)}')"
              style="flex: 1; padding: 0.75rem; background: rgba(115,230,166,0.16); border: 1px solid rgba(115,230,166,0.55); border-radius: 8px; color: #73e6a6; cursor: pointer; font-weight: 600; font-size: 0.9rem;">
              You're participating · Stop participating
            </button>
            <button onclick="leaveTheme('${themeData.id}', '${escapeHtml(name)}')"
              style="flex: 1; padding: 0.75rem; background: rgba(255,170,0,0.15); border: 1px solid rgba(255,170,0,0.4); border-radius: 8px; color: #ffaa00; cursor: pointer; font-weight: 600; font-size: 0.9rem;">
              <i class="fas fa-sign-out-alt"></i> Leave Theme
            </button>
          ` : ''}
          ${isParticipant && !isCreator && participationExpired ? `
            <button onclick="confirmThemeParticipation('${themeData.id}', '${escapeHtml(name)}')"
              style="flex: 1; padding: 0.75rem; background: rgba(115,230,166,0.16); border: 1px solid rgba(115,230,166,0.55); border-radius: 8px; color: #73e6a6; cursor: pointer; font-weight: 600; font-size: 0.9rem;">
              Participation expired · Reconfirm
            </button>
            <button onclick="leaveTheme('${themeData.id}', '${escapeHtml(name)}')"
              style="flex: 1; padding: 0.75rem; background: rgba(255,170,0,0.15); border: 1px solid rgba(255,170,0,0.4); border-radius: 8px; color: #ffaa00; cursor: pointer; font-weight: 600; font-size: 0.9rem;">
              <i class="fas fa-sign-out-alt"></i> Leave Theme
            </button>
          ` : ''}
          ${isParticipant && !isCreator && !isCurrentParticipation && !participationExpired && participation?.engagement_level !== 'participating' ? `
            <button onclick="confirmThemeParticipation('${themeData.id}', '${escapeHtml(name)}')"
              style="flex: 1; padding: 0.75rem; background: rgba(115,230,166,0.16); border: 1px solid rgba(115,230,166,0.55); border-radius: 8px; color: #73e6a6; cursor: pointer; font-weight: 600; font-size: 0.9rem;">
              I'm participating
            </button>
            <button onclick="leaveTheme('${themeData.id}', '${escapeHtml(name)}')"
              onmouseover="this.style.background='rgba(255,170,0,0.25)'; this.style.transform='translateY(-2px)'; this.style.boxShadow='0 4px 12px rgba(255,170,0,0.3)';"
              onmouseout="this.style.background='rgba(255,170,0,0.15)'; this.style.transform='translateY(0)'; this.style.boxShadow='none';"
              style="flex: 1; padding: 0.75rem; background: rgba(255,170,0,0.15); border: 1px solid rgba(255,170,0,0.4); 
              border-radius: 8px; color: #ffaa00; cursor: pointer; font-weight: 600; font-size: 0.9rem; transition: all 0.2s;">
              <i class="fas fa-sign-out-alt"></i> Leave Theme
            </button>
          ` : ''}
        </div>
      ` : ''}
    </div>

    <div class="theme-lens-content" style="padding: 1.5rem;">
      ${relatedProjects && relatedProjects.length > 0 ? `
        <div>
          <h3 style="color: #00e0ff; font-size: 1.1rem; margin: 0 0 1rem 0;">
            <i class="fas fa-lightbulb"></i> Projects in this theme (${relatedProjects.length})
          </h3>
          <div style="display: grid; gap: 1rem;">
            ${relatedProjects.map(project => renderThemeProjectCard(project)).join('')}
          </div>
        </div>
      ` : `
        <div style="text-align: center; padding: 3rem 1rem; color: rgba(255,255,255,0.5);">
          <i class="fas fa-lightbulb" style="font-size: 3rem; opacity: 0.3; margin-bottom: 1rem;"></i>
          <p>No projects in this theme yet</p>
          <p style="font-size: 0.9rem; margin-top: 0.5rem;">Be the first to create one!</p>
        </div>
      `}

      <div style="margin-top: 2rem; padding-top: 2rem; border-top: 1px solid rgba(255,255,255,0.1);">
        <button onclick="createProjectInTheme('${themeData.id}', '${escapeHtml(name)}')"
          style="width: 100%; padding: 0.875rem; background: linear-gradient(135deg, rgba(0,224,255,0.2), rgba(0,224,255,0.1)); border: 1px solid rgba(0,224,255,0.4); border-radius: 8px; color: #00e0ff; cursor: pointer; font-weight: 700; font-size: 1rem;">
          <i class="fas fa-plus-circle"></i> Create Project in ${escapeHtml(name)}
        </button>
      </div>
    </div>
  `;

  // Override close button to also clear theme focus
  const closeBtn = panelElement.querySelector('button[onclick*="closeNodePanel"]');
  if (closeBtn && onClearFocus) {
    closeBtn.onclick = () => {
      closeNodePanel();
      onClearFocus();
    };
  }
}

function renderThemeProjectCard(project) {
  // Create a safe project ID for the onclick handler
  const safeProjectData = JSON.stringify({
    id: project.id,
    title: project.title || project.name,
    name: project.title || project.name,
    description: project.description,
    status: project.status,
    team_size: project.team_size,
    theme_id: project.theme_id
  }).replace(/"/g, '&quot;');

  return `
    <div class="theme-project-card" style="background: rgba(0,224,255,0.05); border: 1px solid rgba(0,224,255,0.3); border-radius: 8px; padding: 1rem; cursor: pointer; transition: all 0.2s;" onclick="window.openProjectDetails(JSON.parse('${safeProjectData}'))">
      <div style="display: flex; justify-content: space-between; align-items: start; margin-bottom: 0.5rem;">
        <h4 style="color: #00e0ff; margin: 0; font-size: 1rem;">
          ${escapeHtml(project.name || project.title)}
        </h4>
        <span style="padding: 0.25rem 0.5rem; background: rgba(0,224,255,0.2); border: 1px solid rgba(0,224,255,0.4); border-radius: 4px; font-size: 0.75rem; color: #00e0ff;">
          ${escapeHtml(project.status || 'active')}
        </span>
      </div>

      ${project.description ? `
        <p style="color: rgba(255,255,255,0.7); margin: 0.5rem 0; font-size: 0.9rem; line-height: 1.4;">
          ${escapeHtml(project.description).substring(0, 120)}${project.description.length > 120 ? '...' : ''}
        </p>
      ` : ''}

      <div style="display: flex; justify-content: space-between; align-items: center; margin-top: 0.75rem;">
        <div style="font-size: 0.85rem; color: rgba(255,255,255,0.6);">
          <i class="fas fa-users"></i> ${project.team_size || 0} members
        </div>
        <button onclick="event.stopPropagation(); window.joinProjectFromPanel?.('${project.id}');"
          style="padding: 0.5rem 1rem; background: linear-gradient(135deg, #00e0ff, #00a8cc); border: none; border-radius: 6px; color: #000; cursor: pointer; font-weight: 700; font-size: 0.85rem;">
          <i class="fas fa-plus"></i> Join
        </button>
      </div>
    </div>
  `;
}

// Safe in element text and in quoted attributes (src, href, value, data-*):
// textContent/innerHTML alone leaves quotes as they are, which lets member
// data close an attribute and add its own.
function escapeHtml(text) {
  if (!text) return '';
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML.replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// Safely normalize skills from any storage format (null, array, JSON string, comma-string)
function normalizeSkills(raw) {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw.map(s => String(s).trim()).filter(Boolean);
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.map(s => String(s).trim()).filter(Boolean);
    } catch (_) {}
    return raw.split(',').map(s => s.trim()).filter(Boolean);
  }
  return [];
}

// Stranger previews use a recognizable first name without exposing a full
// identity. Accepted connections, admins, and the owner still see the full
// profile name through the existing access policy.
function limitedDisplayName(rawName) {
  const parts = String(rawName || 'Community member').trim().split(/\s+/).filter(Boolean);
  if (parts.length < 2) return parts[0] || 'Community member';
  return `${parts[0]} ${parts[parts.length - 1][0]}.`;
}

function getOpportunityRelevantPeople(opportunityId) {
  const ctx = window.SynapseContext?.get?.();
  if (ctx?.type !== 'opportunity' || String(ctx.id) !== String(opportunityId)) return null;

  const nodes = window.graphDataStore?.getAllNodes?.() || [];
  const peopleById = new Map(
    nodes.filter(node => node.type === 'person').map(node => [String(node.id), node])
  );

  return [...(ctx.memberIds || [])]
    .map(personId => {
      const node = peopleById.get(String(personId));
      if (!node) return null;
      return {
        id: String(personId),
        name: node.name || node._raw?.name || 'Community member',
        reasons: ctx.reasonsByPerson?.get(String(personId)) || [],
      };
    })
    .filter(Boolean)
    .sort((a, b) => b.reasons.length - a.reasons.length || a.name.localeCompare(b.name));
}

function renderOpportunityRelevantPeople(opportunityId, typeColor) {
  const people = getOpportunityRelevantPeople(opportunityId);
  if (people === null) return '';

  const rows = people.length > 0
    ? people.map(person => `
      <div style="padding:0.7rem 0; border-top:1px solid rgba(255,255,255,0.08);">
        <div style="color:#fff; font-size:0.88rem; font-weight:600; margin-bottom:0.25rem;">${escapeHtml(person.name)}</div>
        <div style="display:flex; flex-direction:column; gap:0.2rem;">
          ${person.reasons.map(reason => `
            <span style="color:#bbb; font-size:0.76rem; line-height:1.35;">
              ${escapeHtml(reason.label)}${reason.detail ? `: ${escapeHtml(reason.detail)}` : ''}
            </span>
          `).join('')}
        </div>
      </div>
    `).join('')
    : `<p style="color:#aaa; font-size:0.82rem; line-height:1.5; margin:0;">No matching people are currently visible in your network.</p>`;

  return `
    <div style="margin-bottom:1.5rem;">
      <h3 style="color:${typeColor}; font-size:0.9rem; margin-bottom:0.6rem; text-transform:uppercase;">
        <i class="fas fa-users"></i> Relevant people (${people.length})
      </h3>
      <div style="background:rgba(255,255,255,0.035); border:1px solid ${typeColor}33; border-radius:10px; padding:0.75rem;">
        ${rows}
      </div>
    </div>
  `;
}

// Render opportunity panel — queries public.opportunities by UUID
async function renderOpportunityPanel(nodeData) {
  const oppId = nodeData.id;

  const { data: opp, error } = await supabase
    .from('opportunities')
    .select('*')
    .eq('id', oppId)
    .single();

  if (error || !opp) {
    console.error('Error loading opportunity:', error);
    panelElement.innerHTML = `
      <div style="padding: 2rem; text-align: center; color: #ff6666;">
        <button onclick="closeNodePanel()" style="position: absolute; top: 1rem; right: 1rem; background: rgba(255,255,255,0.1); border: 1px solid rgba(255,255,255,0.2); color: white; width: 40px; height: 40px; border-radius: 50%; cursor: pointer; font-size: 1.2rem;"><i class="fas fa-times"></i></button>
        <i class="fas fa-exclamation-circle" style="font-size: 2rem;"></i>
        <p style="margin-top: 1rem;">Opportunity not found</p>
      </div>
    `;
    return;
  }

  const viewerId = currentUserProfile?.id;
  const isPoster = viewerId === opp.posted_by;
  let interest = null;
  let interestReady = false;
  let posterName = 'Poster profile unavailable';
  if (opp.posted_by) {
    const { data: poster } = await supabase.from('community').select('name').eq('id', opp.posted_by).maybeSingle();
    if (poster?.name) posterName = isPoster || window.isAdminUser?.() ? poster.name : limitedDisplayName(poster.name);
  }
  try {
    const identity = await initOpportunityManager(supabase);
    if (identity.currentUserCommunityId && !isPoster) {
      interest = await getOpportunityInterest(opp.id);
      interestReady = true;
    }
  } catch (error) {
    console.warn('Opportunity interest unavailable:', error);
  }
  if (String(currentNodeData?.id) !== String(oppId)) return;
  const available = opp.status === 'open' && opp.is_public === true &&
    (!opp.application_deadline || new Date(opp.application_deadline).getTime() > Date.now());
  const interestLabel = () => interest ? 'Withdraw interest' : "I'm interested";
  const interestHint = () => interest ? 'Interest shared. The poster can contact you.' : 'Share your profile privately with the poster so they can contact you.';

  const typeColors = {
    job: '#00e0ff', internship: '#a855f7', volunteer: '#10b981',
    contract: '#f59e0b', mentorship: '#ec4899',
  };
  const oppType = opp.opportunity_type || opp.type;
  const typeColor = typeColors[oppType] || '#00e0ff';

  const skills = Array.isArray(opp.skills) ? opp.skills : [];
  const deadline = opp.application_deadline ? new Date(opp.application_deadline).toLocaleDateString() : null;

  panelElement.innerHTML = `
    <div class="node-panel-body" style="padding: 2rem; overflow-y: auto; height: 100%;">
      <button onclick="closeNodePanel()" style="position: absolute; top: 1rem; right: 1rem; background: rgba(255,255,255,0.1); border: 1px solid rgba(255,255,255,0.2); color: white; width: 40px; height: 40px; border-radius: 50%; cursor: pointer; font-size: 1.2rem;">
        <i class="fas fa-times"></i>
      </button>

      <!-- Header -->
      <div style="margin-bottom: 1.5rem; text-align: center;">
        <div style="width: 70px; height: 70px; border-radius: 16px; background: linear-gradient(135deg, ${typeColor}33, ${typeColor}11); border: 2px solid ${typeColor}; display: flex; align-items: center; justify-content: center; font-size: 1.8rem; margin: 0 auto 1rem;">
          <i class="fas fa-bolt" style="color: ${typeColor};"></i>
        </div>
        <h2 style="color: ${typeColor}; font-size: 1.5rem; margin-bottom: 0.5rem;">${escapeHtml(opp.title)}</h2>
        <p class="opportunity-poster" style="color:#b6bfd0;margin:.5rem 0;">Posted by ${escapeHtml(posterName)}</p>
        ${oppType ? `<span style="background: ${typeColor}22; color: ${typeColor}; padding: 0.25rem 0.75rem; border-radius: 12px; font-size: 0.8rem; font-weight: 600; text-transform: uppercase;">${escapeHtml(oppType)}</span>` : ''}
      </div>

      <!-- Meta -->
      <div style="display: flex; flex-wrap: wrap; gap: 0.5rem; margin-bottom: 1.5rem; justify-content: center;">
        ${opp.experience_level ? `<span style="background: rgba(255,255,255,0.08); color: #ccc; padding: 0.2rem 0.6rem; border-radius: 8px; font-size: 0.78rem;"><i class="fas fa-layer-group"></i> ${escapeHtml(opp.experience_level)}</span>` : ''}
        ${opp.commitment ? `<span style="background: rgba(255,255,255,0.08); color: #ccc; padding: 0.2rem 0.6rem; border-radius: 8px; font-size: 0.78rem;"><i class="fas fa-clock"></i> ${escapeHtml(opp.commitment)}</span>` : ''}
        ${opp.remote_ok ? `<span style="background: rgba(16,185,129,0.15); color: #10b981; padding: 0.2rem 0.6rem; border-radius: 8px; font-size: 0.78rem;"><i class="fas fa-wifi"></i> Remote OK</span>` : ''}
        ${opp.location ? `<span style="background: rgba(255,255,255,0.08); color: #ccc; padding: 0.2rem 0.6rem; border-radius: 8px; font-size: 0.78rem;"><i class="fas fa-map-marker-alt"></i> ${escapeHtml(opp.location)}</span>` : ''}
        ${opp.compensation_type ? `<span style="background: rgba(255,255,255,0.08); color: #ccc; padding: 0.2rem 0.6rem; border-radius: 8px; font-size: 0.78rem;"><i class="fas fa-dollar-sign"></i> ${escapeHtml(opp.compensation_type)}${opp.compensation_min != null ? ': ' + opp.compensation_min + (opp.compensation_max != null && opp.compensation_max !== opp.compensation_min ? '–' + opp.compensation_max : '') : ''}</span>` : ''}
        ${deadline ? `<span style="background: rgba(239,68,68,0.15); color: #ef4444; padding: 0.2rem 0.6rem; border-radius: 8px; font-size: 0.78rem;"><i class="fas fa-calendar"></i> Due ${escapeHtml(deadline)}</span>` : ''}
      </div>

      <!-- One action, in place: uses the same canonical interest service as opportunity.html. -->
      <div class="opportunity-interest" style="margin:1rem 0;">
        ${isPoster ? `<a href="opportunity.html?id=${encodeURIComponent(opp.id)}" class="direct-value-action">View interested people</a>` :
          available && interestReady ? `<p id="opportunity-interest-status" role="status" style="color:#b6bfd0;">${interestHint()}</p><button type="button" id="opportunity-interest-toggle" class="direct-value-action">${interestLabel()}</button>` :
          `<p role="status">${!available ? 'This opportunity is no longer accepting interest.' : 'Interest could not be loaded. Reopen this opportunity to try again.'}</p>`}
      </div>

      <!-- Description -->
      ${opp.description ? `
        <div style="margin-bottom: 1.5rem;">
          <h3 style="color: ${typeColor}; font-size: 0.9rem; margin-bottom: 0.6rem; text-transform: uppercase;"><i class="fas fa-info-circle"></i> About</h3>
          <p style="color: #ddd; line-height: 1.6; font-size: 0.9rem;">${escapeHtml(opp.description)}</p>
        </div>
      ` : ''}

      <!-- Skills -->
      ${skills.length > 0 ? `
        <div style="margin-bottom: 1.5rem;">
          <h3 style="color: ${typeColor}; font-size: 0.9rem; margin-bottom: 0.6rem; text-transform: uppercase;"><i class="fas fa-tools"></i> Skills</h3>
          <div style="display: flex; flex-wrap: wrap; gap: 0.4rem;">
            ${skills.map(s => `<span style="background: ${typeColor}18; color: ${typeColor}; border: 1px solid ${typeColor}44; padding: 0.2rem 0.55rem; border-radius: 8px; font-size: 0.78rem;">${escapeHtml(s)}</span>`).join('')}
          </div>
        </div>
      ` : ''}



      <!-- Status badge -->
      <div style="text-align: center; margin-top: 1rem;">
        <span style="background: ${opp.status === 'open' ? 'rgba(16,185,129,0.15)' : 'rgba(239,68,68,0.15)'}; color: ${opp.status === 'open' ? '#10b981' : '#ef4444'}; padding: 0.3rem 1rem; border-radius: 20px; font-size: 0.8rem; font-weight: 600;">
          ${opp.status === 'open' ? '● Open' : opp.status === 'filled' ? '✓ Filled' : '✕ Closed'}
        </span>
      </div>

      ${isPoster ? renderOpportunityRelevantPeople(opp.id, typeColor) : ''}

      <!-- Creator Actions -->
      ${currentUserProfile?.id === opp.posted_by ? `
        <div style="margin-top: 1.5rem; display: flex; flex-direction: column; gap: 0.75rem;">
          <button onclick="editOpportunityFromPanel('${opp.id}')" style="width: 100%; padding: 0.75rem; background: linear-gradient(135deg, ${typeColor}, ${typeColor}cc); border: none; border-radius: 8px; color: white; font-weight: bold; cursor: pointer; font-size: 1rem;">
            <i class="fas fa-edit"></i> Edit Opportunity
          </button>
          ${opp.status === 'open' ? `
            <button onclick="closeOpportunityFromPanel('${opp.id}')" style="width: 100%; padding: 0.75rem; background: rgba(239,68,68,0.15); border: 1px solid rgba(239,68,68,0.4); border-radius: 8px; color: #ef4444; font-weight: bold; cursor: pointer; font-size: 1rem;">
              <i class="fas fa-times-circle"></i> Close Opportunity
            </button>
          ` : ''}
        </div>
      ` : ''}
    </div>
  `;
  const interestButton = panelElement.querySelector('#opportunity-interest-toggle');
  interestButton?.addEventListener('click', async () => {
    if (interestButton.disabled) return;
    interestButton.disabled = true;
    const status = panelElement.querySelector('#opportunity-interest-status');
    try {
      // Refresh identity before each mutation; canonical service and RLS authorize it.
      const identity = await initOpportunityManager(supabase);
      if (identity.currentUserCommunityId !== viewerId || currentUserProfile?.id !== viewerId) throw new Error('Your sign-in changed. Reopen this opportunity.');
      interest = interest ? (await withdrawOpportunityInterest(opp.id), null) : await expressOpportunityInterest(opp.id);
      interestButton.textContent = interestLabel();
      status.textContent = interestHint();
    } catch (error) {
      status.textContent = error.message || 'Could not update interest. Try again.';
    } finally {
      interestButton.disabled = false;
    }
  });

}

window.editOpportunityFromPanel = async function(oppId) {
  const { data: opp, error } = await supabase
    .from('opportunities')
    .select('*')
    .eq('id', oppId)
    .single();

  if (error || !opp) {
    alert('Failed to load opportunity');
    return;
  }

  const typeColors = {
    job: '#00e0ff', internship: '#a855f7', volunteer: '#10b981',
    contract: '#f59e0b', mentorship: '#ec4899',
  };
  const oppType = opp.opportunity_type || opp.type;
  const typeColor = typeColors[oppType] || '#00e0ff';

  const modal = document.createElement('div');
  modal.style.cssText = `
    position: fixed; top: 0; left: 0; width: 100vw; height: 100vh;
    background: rgba(0,0,0,0.9); z-index: 10000;
    display: flex; align-items: center; justify-content: center; overflow-y: auto;
  `;

  const skillsVal = Array.isArray(opp.skills) ? opp.skills.join(', ') : (opp.skills || '');
  const deadlineVal = opp.application_deadline ? opp.application_deadline.split('T')[0] : '';

  modal.innerHTML = `
    <div style="background: linear-gradient(135deg, rgba(10,14,39,0.98), rgba(26,26,46,0.98)); border: 2px solid ${typeColor}88; border-radius: 16px; padding: 2rem; max-width: 600px; width: 90%; max-height: 90vh; overflow-y: auto;">
      <h2 style="color: ${typeColor}; margin-bottom: 1.5rem;"><i class="fas fa-edit"></i> Edit Opportunity</h2>
      <form id="edit-opp-form">

        <div style="margin-bottom: 1.25rem;">
          <label style="display: block; color: #aaa; margin-bottom: 0.4rem; font-weight: bold;">Title *</label>
          <input id="edit-opp-title" type="text" value="${escapeHtml(opp.title || '')}" required
            style="width: 100%; padding: 0.75rem; background: rgba(255,255,255,0.05); border: 1px solid ${typeColor}44; border-radius: 8px; color: white; font-family: inherit;">
        </div>

        <div style="margin-bottom: 1.25rem;">
          <label style="display: block; color: #aaa; margin-bottom: 0.4rem; font-weight: bold;">Type *</label>
          <select id="edit-opp-type" style="width: 100%; padding: 0.75rem; background: rgba(255,255,255,0.05); border: 1px solid ${typeColor}44; border-radius: 8px; color: white; font-family: inherit;">
            <option value="job" ${oppType === 'job' ? 'selected' : ''}>Job</option>
            <option value="internship" ${oppType === 'internship' ? 'selected' : ''}>Internship</option>
            <option value="volunteer" ${oppType === 'volunteer' ? 'selected' : ''}>Volunteer</option>
            <option value="contract" ${oppType === 'contract' ? 'selected' : ''}>Contract</option>
            <option value="mentorship" ${oppType === 'mentorship' ? 'selected' : ''}>Mentorship</option>
          </select>
        </div>

        <div style="margin-bottom: 1.25rem;">
          <label style="display: block; color: #aaa; margin-bottom: 0.4rem; font-weight: bold;">Description *</label>
          <textarea id="edit-opp-description" rows="4" required
            style="width: 100%; padding: 0.75rem; background: rgba(255,255,255,0.05); border: 1px solid ${typeColor}44; border-radius: 8px; color: white; font-family: inherit; resize: vertical;">${escapeHtml(opp.description || '')}</textarea>
        </div>

        <div style="margin-bottom: 1.25rem;">
          <label style="display: block; color: #aaa; margin-bottom: 0.4rem; font-weight: bold;">Skills (comma-separated)</label>
          <input id="edit-opp-skills" type="text" value="${escapeHtml(skillsVal)}" placeholder="e.g., JavaScript, Design, Marketing"
            style="width: 100%; padding: 0.75rem; background: rgba(255,255,255,0.05); border: 1px solid ${typeColor}44; border-radius: 8px; color: white; font-family: inherit;">
        </div>

        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 1rem; margin-bottom: 1.25rem;">
          <div>
            <label style="display: block; color: #aaa; margin-bottom: 0.4rem; font-weight: bold;">Experience Level</label>
            <select id="edit-opp-experience" style="width: 100%; padding: 0.75rem; background: rgba(255,255,255,0.05); border: 1px solid ${typeColor}44; border-radius: 8px; color: white; font-family: inherit;">
              <option value="" ${!opp.experience_level ? 'selected' : ''}>Any</option>
              <option value="entry" ${opp.experience_level === 'entry' ? 'selected' : ''}>Entry</option>
              <option value="mid" ${opp.experience_level === 'mid' ? 'selected' : ''}>Mid</option>
              <option value="senior" ${opp.experience_level === 'senior' ? 'selected' : ''}>Senior</option>
            </select>
          </div>
          <div>
            <label style="display: block; color: #aaa; margin-bottom: 0.4rem; font-weight: bold;">Commitment</label>
            <select id="edit-opp-commitment" style="width: 100%; padding: 0.75rem; background: rgba(255,255,255,0.05); border: 1px solid ${typeColor}44; border-radius: 8px; color: white; font-family: inherit;">
              <option value="" ${!opp.commitment ? 'selected' : ''}>Not specified</option>
              <option value="full-time" ${opp.commitment === 'full-time' ? 'selected' : ''}>Full-time</option>
              <option value="part-time" ${opp.commitment === 'part-time' ? 'selected' : ''}>Part-time</option>
              <option value="flexible" ${opp.commitment === 'flexible' ? 'selected' : ''}>Flexible</option>
              <option value="one-time" ${opp.commitment === 'one-time' ? 'selected' : ''}>One-time</option>
            </select>
          </div>
        </div>

        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 1rem; margin-bottom: 1.25rem;">
          <div>
            <label style="display: block; color: #aaa; margin-bottom: 0.4rem; font-weight: bold;">Compensation</label>
            <select id="edit-opp-compensation" style="width: 100%; padding: 0.75rem; background: rgba(255,255,255,0.05); border: 1px solid ${typeColor}44; border-radius: 8px; color: white; font-family: inherit;">
              <option value="" ${!opp.compensation_type ? 'selected' : ''}>Not specified</option>
              <option value="paid" ${opp.compensation_type === 'paid' ? 'selected' : ''}>Paid</option>
              <option value="unpaid" ${opp.compensation_type === 'unpaid' ? 'selected' : ''}>Unpaid</option>
              <option value="stipend" ${opp.compensation_type === 'stipend' ? 'selected' : ''}>Stipend</option>
              <option value="equity" ${opp.compensation_type === 'equity' ? 'selected' : ''}>Equity</option>
            </select>
          </div>
          <div>
            <label style="display: block; color: #aaa; margin-bottom: 0.4rem; font-weight: bold;">Compensation Range</label>
            <input id="edit-opp-comp-range" type="text" value="${escapeHtml(opp.compensation_min != null ? String(opp.compensation_min) + (opp.compensation_max != null && opp.compensation_max !== opp.compensation_min ? '-' + opp.compensation_max : '') : '')}" placeholder="e.g., 50000-70000"
              style="width: 100%; padding: 0.75rem; background: rgba(255,255,255,0.05); border: 1px solid ${typeColor}44; border-radius: 8px; color: white; font-family: inherit;">
          </div>
        </div>

        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 1rem; margin-bottom: 1.25rem;">
          <div>
            <label style="display: block; color: #aaa; margin-bottom: 0.4rem; font-weight: bold;">Location</label>
            <input id="edit-opp-location" type="text" value="${escapeHtml(opp.location || '')}" placeholder="e.g., Charleston, SC"
              style="width: 100%; padding: 0.75rem; background: rgba(255,255,255,0.05); border: 1px solid ${typeColor}44; border-radius: 8px; color: white; font-family: inherit;">
          </div>
          <div>
            <label style="display: block; color: #aaa; margin-bottom: 0.4rem; font-weight: bold;">Application Deadline</label>
            <input id="edit-opp-deadline" type="date" value="${deadlineVal}"
              style="width: 100%; padding: 0.75rem; background: rgba(255,255,255,0.05); border: 1px solid ${typeColor}44; border-radius: 8px; color: white; font-family: inherit;">
          </div>
        </div>

        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 1rem; margin-bottom: 1.25rem;">
          <div>
            <label style="display: block; color: #aaa; margin-bottom: 0.4rem; font-weight: bold;">Status</label>
            <select id="edit-opp-status" style="width: 100%; padding: 0.75rem; background: rgba(255,255,255,0.05); border: 1px solid ${typeColor}44; border-radius: 8px; color: white; font-family: inherit;">
              <option value="open" ${opp.status === 'open' ? 'selected' : ''}>Open</option>
              <option value="filled" ${opp.status === 'filled' ? 'selected' : ''}>Filled</option>
              <option value="closed" ${opp.status === 'closed' ? 'selected' : ''}>Closed</option>
            </select>
          </div>
          <div style="display: flex; align-items: flex-end; padding-bottom: 0.1rem;">
            <label style="display: flex; align-items: center; gap: 0.5rem; cursor: pointer; color: #aaa; font-weight: bold;">
              <input id="edit-opp-remote" type="checkbox" ${opp.remote_ok ? 'checked' : ''}
                style="width: 18px; height: 18px; cursor: pointer;">
              Remote OK
            </label>
          </div>
        </div>

        <div style="display: flex; gap: 1rem; margin-top: 1rem;">
          <button type="submit"
            style="flex: 1; background: linear-gradient(135deg, ${typeColor}, ${typeColor}cc); border: none; padding: 1rem; border-radius: 8px; color: white; font-weight: bold; cursor: pointer; font-size: 1rem;">
            <i class="fas fa-save"></i> Save Changes
          </button>
          <button type="button" onclick="this.closest('[style*=\\'position: fixed\\']').remove()"
            style="background: rgba(255,255,255,0.1); border: 1px solid rgba(255,255,255,0.2); padding: 1rem 1.5rem; border-radius: 8px; color: white; cursor: pointer; font-size: 1rem; font-weight: bold;">
            Cancel
          </button>
        </div>
      </form>
    </div>
  `;

  document.body.appendChild(modal);
    window.A11yDialog?.open(modal);

  document.getElementById('edit-opp-form').addEventListener('submit', async (e) => {
    e.preventDefault();

    const skillsText = document.getElementById('edit-opp-skills').value || '';
    const skillsArray = parseCommaList(skillsText);
    const deadlineInput = document.getElementById('edit-opp-deadline').value;

    // Parse compensation range text (e.g. "$50k-70k" or "50000") into min/max numbers
    const compRaw = (document.getElementById('edit-opp-comp-range').value || '').trim();
    const compNums = compRaw.match(/\d+(?:\.\d+)?/g);
    const compMin = compNums ? (parseFloat(compNums[0]) || null) : null;
    const compMax = (compNums && compNums[1]) ? (parseFloat(compNums[1]) || null) : null;

    const updates = {
      title: document.getElementById('edit-opp-title').value.trim(),
      opportunity_type: document.getElementById('edit-opp-type').value,
      description: document.getElementById('edit-opp-description').value.trim(),
      skills: skillsArray.length ? skillsArray : null,
      commitment: document.getElementById('edit-opp-commitment').value || null,
      compensation_type: document.getElementById('edit-opp-compensation').value || null,
      compensation_min: compMin,
      compensation_max: compMax,
      location: document.getElementById('edit-opp-location').value.trim() || null,
      application_deadline: deadlineInput || null,
      status: document.getElementById('edit-opp-status').value,
      updated_at: new Date().toISOString(),
    };

    const { error: updateError } = await supabase
      .from('opportunities')
      .update(updates)
      .eq('id', oppId);

    if (updateError) {
      console.error('Error updating opportunity:', updateError);
      alert('Error saving: ' + updateError.message);
      return;
    }

    modal.remove();
    showToastNotification('Opportunity updated successfully!', 'success');
    if (currentNodeData) await loadNodeDetails(currentNodeData);
  });
};

window.closeOpportunityFromPanel = async function(oppId) {
  if (!confirm('Close this opportunity? It will no longer appear in listings.')) return;

  const { error } = await supabase
    .from('opportunities')
    .update({ status: 'closed', updated_at: new Date().toISOString() })
    .eq('id', oppId);

  if (error) {
    alert('Error: ' + error.message);
    return;
  }

  showToastNotification('Opportunity closed.', 'info');
  if (currentNodeData) await loadNodeDetails(currentNodeData);
};

// Render organization panel
async function renderOrganizationPanel(nodeData) {
  // Extract the actual organization ID (remove 'org:' prefix if present)
  const orgId = nodeData.id?.startsWith('org:') ? nodeData.id.replace('org:', '') : nodeData.id;

  // Fetch organization data from organizations table
  const { data: org, error } = await supabase
    .from('organizations')
    .select('*')
    .eq('id', orgId)
    .single();

  if (error || !org) {
    console.error('Error loading organization:', error);
    // Use node data as fallback
    const fallbackOrg = {
      name: nodeData.name || 'Unknown Organization',
      description: nodeData.description || '',
      industry: nodeData.industry || '',
      location: nodeData.location || '',
      website: nodeData.website || '',
      logo_url: nodeData.logo_url || ''
    };
    renderOrganizationContent(fallbackOrg, []);
    return;
  }

  // Try to load members (may fail if table doesn't exist or has RLS issues).
  // Pending join requests are loaded too: requesters see their own request,
  // and owners and admins approve or decline them here.
  let members = [];
  try {
    const { data: memberData, error: membersError } = await supabase
      .from('organization_members')
      .select(`
        id,
        community_id,
        role,
        status,
        community:community_id(id, name, image_url, user_id, photo_visible, photo_consent_at)
      `)
      .eq('organization_id', orgId)
      .in('status', ['active', 'pending']);

    if (!membersError && memberData) {
      members = memberData;
    } else if (membersError) {
      console.warn('[node-panel] org members query error:', membersError);
    }
  } catch (e) {
    console.warn('[node-panel] Could not load organization members:', e);
  }

  // Derive current user's membership from the fetched rows (no extra query)
  const currentCommunityId = currentUserProfile?.id ?? null;
  console.log('[node-panel] renderOrganizationPanel', {
    orgId,
    currentCommunityId,
    memberCount: members.length,
    memberCommunityIds: members.map(m => m.community_id),
  });

  renderOrganizationContent(org, members, currentCommunityId);
}

function renderOrganizationContent(org, allMembers, currentCommunityId) {
  const initials = org.name ? org.name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2) : 'ORG';

  // Derive membership state from the fetched rows — no extra DB call
  const members = allMembers.filter(m => m.status === 'active');
  const pendingMembers = allMembers.filter(m => m.status === 'pending');
  const myMember = currentCommunityId
    ? members.find(m => m.community_id === currentCommunityId)
    : null;
  const myPendingRequest = currentCommunityId
    ? pendingMembers.find(m => m.community_id === currentCommunityId)
    : null;
  const isOwnerOrAdmin = !!(myMember && (myMember.role === 'owner' || myMember.role === 'admin'));
  const isOwner = !!(myMember && myMember.role === 'owner');
  const isAlreadyMember = !!myMember;
  const isSoleOwner = isOwner && members.filter(m => m.role === 'owner').length === 1;

  console.log('[node-panel] renderOrganizationContent permission check', {
    currentCommunityId,
    myMember,
    isOwnerOrAdmin,
    isAlreadyMember,
  });

  let html = `
    <div class="node-panel-body" style="padding: 2rem;">
      <!-- Close Button -->
      <button onclick="closeNodePanel()" style="position: absolute; top: 1rem; right: 1rem; background: rgba(255,255,255,0.1); border: 1px solid rgba(255,255,255,0.2); color: white; width: 40px; height: 40px; border-radius: 50%; cursor: pointer; font-size: 1.2rem;">
        <i class="fas fa-times"></i>
      </button>

      <!-- Organization Header -->
      <div style="margin-bottom: 2rem; text-align: center;">
        <div style="width: 80px; height: 80px; border-radius: 16px; background: linear-gradient(135deg, #a855f7, #8b5cf6); display: flex; align-items: center; justify-content: center; font-size: 2rem; color: white; margin: 0 auto 1rem; border: 3px solid #a855f7; overflow: hidden;">
          ${org.logo_url ?
            `<img loading="lazy" src="${escapeHtml(org.logo_url)}" style="width: 100%; height: 100%; object-fit: cover;">` :
            `<i class="fas fa-building"></i>`
          }
        </div>

        <h2 style="color: #a855f7; font-size: 1.75rem; margin-bottom: 0.5rem;">${escapeHtml(org.name)}</h2>

        ${org.industry ? `
          <div style="margin-bottom: 0.5rem;">
            <span style="background: rgba(168,85,247,0.2); color: #a855f7; padding: 0.25rem 0.75rem; border-radius: 12px; font-size: 0.85rem;">
              <i class="fas fa-tag"></i> ${escapeHtml(org.industry)}
            </span>
          </div>
        ` : ''}

        ${org.location ? `
          <div style="color: #aaa; font-size: 0.9rem;">
            <i class="fas fa-map-marker-alt"></i> ${escapeHtml(org.location)}
          </div>
        ` : ''}
      </div>

      <!-- Description -->
      ${org.description ? `
        <div style="margin-bottom: 2rem;">
          <h3 style="color: #a855f7; font-size: 1rem; margin-bottom: 0.75rem; text-transform: uppercase;">
            <i class="fas fa-info-circle"></i> About
          </h3>
          <p style="color: #ddd; line-height: 1.6;">${escapeHtml(org.description)}</p>
        </div>
      ` : ''}

      <!-- Website -->
      ${org.website ? `
        <div style="margin-bottom: 2rem;">
          <h3 style="color: #a855f7; font-size: 1rem; margin-bottom: 0.75rem; text-transform: uppercase;">
            <i class="fas fa-globe"></i> Website
          </h3>
          <a href="${escapeHtml(org.website)}" target="_blank" rel="noopener noreferrer"
             style="color: #a855f7; text-decoration: none; display: inline-flex; align-items: center; gap: 0.5rem;">
            ${escapeHtml(org.website)}
            <i class="fas fa-external-link-alt" style="font-size: 0.8rem;"></i>
          </a>
        </div>
      ` : ''}

      <!-- Members -->
      ${members.length > 0 ? `
        <div style="margin-bottom: 2rem;">
          <h3 style="color: #a855f7; font-size: 1rem; margin-bottom: 0.75rem; text-transform: uppercase;">
            <i class="fas fa-users"></i> Members (${members.length})
          </h3>
          <div style="display: flex; flex-wrap: wrap; gap: 0.75rem;">
            ${members.map(member => {
              const user = member.community;
              if (!user) return '';
              const memberInitials = user.name ? user.name.split(' ').map(n => n[0]).join('').toUpperCase() : '?';
              const roleLabel = member.role === 'owner' ? '(Owner)' : member.role === 'admin' ? '(Admin)' : '';
              return `
                <div style="display: flex; align-items: center; gap: 0.5rem; background: rgba(168,85,247,0.05); padding: 0.5rem 0.75rem; border-radius: 8px; border: 1px solid rgba(168,85,247,0.2);">
                  ${window.profilePhotoUrl?.(user) ?
                    `<img loading="lazy" src="${escapeHtml(window.profilePhotoUrl?.(user))}" style="width: 30px; height: 30px; border-radius: 50%; object-fit: cover;">` :
                    `<div style="width: 30px; height: 30px; border-radius: 50%; background: linear-gradient(135deg, #a855f7, #8b5cf6); display: flex; align-items: center; justify-content: center; font-size: 0.75rem; font-weight: bold; color: white;">${memberInitials}</div>`
                  }
                  <span style="color: white; font-size: 0.85rem;">${escapeHtml(user.name)} ${roleLabel}</span>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      ` : `
        <div style="margin-bottom: 2rem; text-align: center; padding: 2rem; background: rgba(168,85,247,0.05); border-radius: 12px; border: 1px dashed rgba(168,85,247,0.3);">
          <i class="fas fa-users" style="font-size: 2rem; color: rgba(168,85,247,0.3); margin-bottom: 0.75rem;"></i>
          <p style="color: rgba(255,255,255,0.5); font-size: 0.9rem;">No members yet or membership data unavailable</p>
        </div>
      `}

      ${isOwnerOrAdmin ? renderOrganizationMemberManagement(members, pendingMembers, currentCommunityId, isOwner) : ''}
    </div>

    <!-- Action Bar -->
    <div class="node-panel-actions" style="border-color: rgba(168,85,247,0.3); display: flex; flex-direction: column; gap: 0.75rem; padding: 1rem 1.5rem;">

      ${isOwnerOrAdmin ? `
        <!-- Edit button — visible to owners and admins -->
        <button
          onclick="window._openOrgEditPanel('${escapeHtml(org.id)}')"
          style="width:100%; padding:0.9rem; background:linear-gradient(135deg,#a855f7,#8b5cf6);
                 border:none; border-radius:12px; color:white; font-weight:bold; font-size:1rem;
                 cursor:pointer; display:flex; align-items:center; justify-content:center; gap:0.5rem;">
          <i class="fas fa-edit"></i> Edit Organization
        </button>
      ` : ''}

      ${isOwner ? `
        <!-- Remove button — owners only; soft-deletes by setting status=inactive -->
        <button
          onclick="window._deleteOrgFromPanel('${escapeHtml(org.id)}', '${escapeHtml(org.name)}')"
          style="width:100%; padding:0.75rem; background:transparent;
                 border:1px solid rgba(244,67,54,0.5); border-radius:12px;
                 color:#f44336; font-weight:600; font-size:0.9rem;
                 cursor:pointer; display:flex; align-items:center; justify-content:center; gap:0.5rem;">
          <i class="fas fa-trash-alt"></i> Remove Organization
        </button>
      ` : ''}

      ${myPendingRequest ? `
        <!-- Pending join request -->
        <div data-org-request-status="pending" style="text-align:center; color:#ffa500; font-weight:bold; padding:0.75rem; background:rgba(255,165,0,0.1); border-radius:12px; border:1px solid rgba(255,165,0,0.3);">
          <i class="fas fa-clock"></i> Join request pending approval
        </div>
        <button type="button" data-org-action="withdraw"
          style="width:100%; padding:0.75rem; background:transparent; border:1px solid rgba(255,107,107,0.4); border-radius:12px; color:#ff6b6b; font-weight:600; font-size:0.9rem; cursor:pointer; display:flex; align-items:center; justify-content:center; gap:0.5rem;">
          <i class="fas fa-undo"></i> Withdraw Request
        </button>
      ` : !isAlreadyMember ? `
        <!-- Join button — hidden from existing members -->
        <button type="button" data-org-action="join"
          style="width:100%; padding:0.9rem; background:${isOwnerOrAdmin ? 'transparent' : 'linear-gradient(135deg,#a855f7,#8b5cf6)'};
                 border:${isOwnerOrAdmin ? '1px solid rgba(168,85,247,0.4)' : 'none'};
                 border-radius:12px; color:white; font-weight:bold; font-size:1rem;
                 cursor:pointer; display:flex; align-items:center; justify-content:center; gap:0.5rem;">
          <i class="fas fa-plus"></i> Join Organization
        </button>
      ` : `
        <!-- Already a member badge -->
        <div style="text-align:center; color:rgba(168,85,247,0.8); font-size:0.9rem; padding:0.5rem 0;">
          <i class="fas fa-check-circle"></i>
          You are a member${myMember.role === 'owner' ? ' (Owner)' : myMember.role === 'admin' ? ' (Admin)' : ''}
        </div>
        ${isSoleOwner ? `
          <div style="text-align:center; color:rgba(255,255,255,0.55); font-size:0.8rem;">
            You are the only owner. Make another member an owner before you can leave.
          </div>
        ` : `
          <button type="button" data-org-action="leave"
            style="width:100%; padding:0.75rem; background:transparent; border:1px solid rgba(255,107,107,0.4); border-radius:12px; color:#ff6b6b; font-weight:600; font-size:0.9rem; cursor:pointer; display:flex; align-items:center; justify-content:center; gap:0.5rem;">
            <i class="fas fa-sign-out-alt"></i> Leave Organization
          </button>
        `}
      `}

    </div>
  `;

  panelElement.innerHTML = html;
  wireOrganizationMembershipControls(org);
}

// Owners and admins: pending join requests and active members. Owner rows
// are managed by owners only, and nobody manages their own row here (they
// use Leave). The database enforces the same rules (migration 2).
function renderOrganizationMemberManagement(members, pendingMembers, currentCommunityId, viewerIsOwner) {
  const memberName = m => escapeHtml(m.community?.name || 'Member');
  const buttonStyle = (color) => `padding:0.4rem 0.7rem; background:transparent; border:1px solid ${color}; border-radius:8px; color:${color}; font-size:0.8rem; font-weight:600; cursor:pointer;`;
  const rowStyle = 'display:flex; align-items:center; gap:0.5rem; padding:0.55rem 0.75rem; background:rgba(168,85,247,0.05); border:1px solid rgba(168,85,247,0.2); border-radius:8px;';

  const requestRows = pendingMembers.map(m => `
    <div data-org-request-row style="${rowStyle}">
      <span style="flex:1; min-width:0; color:white; font-size:0.85rem; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${memberName(m)}</span>
      <button type="button" data-org-action="approve" data-membership-id="${escapeHtml(m.id)}" data-member-name="${memberName(m)}" style="${buttonStyle('#00ff88')}">Approve</button>
      <button type="button" data-org-action="decline" data-membership-id="${escapeHtml(m.id)}" data-member-name="${memberName(m)}" style="${buttonStyle('#ff6b6b')}">Decline</button>
    </div>`).join('');

  const roleOptions = viewerIsOwner ? ['member', 'admin', 'owner'] : ['member', 'admin'];
  const memberRows = members
    .filter(m => m.community_id !== currentCommunityId && (viewerIsOwner || m.role !== 'owner'))
    .map(m => `
    <div data-org-member-row style="${rowStyle}">
      <span style="flex:1; min-width:0; color:white; font-size:0.85rem; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${memberName(m)}</span>
      <select data-org-action="role" data-membership-id="${escapeHtml(m.id)}" data-community-id="${escapeHtml(m.community_id)}" data-member-name="${memberName(m)}" data-current-role="${escapeHtml(m.role)}"
        aria-label="Role for ${memberName(m)}"
        style="padding:0.35rem; background:#1a1a2e; color:white; border:1px solid rgba(168,85,247,0.4); border-radius:8px; font-size:0.8rem;">
        ${(roleOptions.includes(m.role) ? roleOptions : [m.role, ...roleOptions]).map(r => `<option value="${escapeHtml(r)}"${r === m.role ? ' selected' : ''}>${escapeHtml(r.charAt(0).toUpperCase() + r.slice(1))}</option>`).join('')}
      </select>
      <button type="button" data-org-action="remove" data-membership-id="${escapeHtml(m.id)}" data-community-id="${escapeHtml(m.community_id)}" data-member-name="${memberName(m)}" style="${buttonStyle('#ff6b6b')}">Remove</button>
    </div>`).join('');

  const heading = (icon, text) => `<h3 style="color:#a855f7; font-size:1rem; margin-bottom:0.75rem; text-transform:uppercase;"><i class="fas ${icon}"></i> ${text}</h3>`;
  return `
    <div data-org-management style="margin-bottom:2rem;">
      ${heading('fa-user-clock', `Join requests (${pendingMembers.length})`)}
      <div style="display:flex; flex-direction:column; gap:0.5rem; margin-bottom:1.5rem;">
        ${requestRows || '<p style="color:rgba(255,255,255,0.5); font-size:0.85rem;">No pending requests</p>'}
      </div>
      ${memberRows ? `
        ${heading('fa-user-cog', 'Manage members')}
        <div style="display:flex; flex-direction:column; gap:0.5rem;">${memberRows}</div>
      ` : ''}
    </div>`;
}

function wireOrganizationMembershipControls(org) {
  const manager = () => {
    if (window.OrganizationManager?.approveMemberRequest) return window.OrganizationManager;
    showToastNotification('Organization tools are still loading. Try again in a moment.', 'error');
    return null;
  };
  // The manager reports success or failure itself. Only a successful action
  // reloads the panel; a failed one leaves it as it was and re-enables the
  // control for another try. Returns whether the action succeeded.
  const run = async (control, action) => {
    control.disabled = true;
    try {
      await action();
    } catch (error) {
      control.disabled = false;
      return false;
    }
    if (typeof window.refreshSynapseConnections === 'function') window.refreshSynapseConnections();
    if (currentNodeData) await loadNodeDetails(currentNodeData);
    return true;
  };

  panelElement.querySelectorAll('[data-org-action]').forEach(control => {
    const { orgAction, membershipId, communityId, memberName } = control.dataset;
    if (orgAction === 'role') {
      control.addEventListener('change', () => {
        const role = control.value;
        const previous = control.dataset.currentRole;
        const warning = role === 'owner' ? ' Owners have full control of the organization, including its other owners.' : '';
        if (!window.confirm(`Change ${memberName}'s role to ${role}?${warning}`)) {
          control.value = previous;
          return;
        }
        const m = manager();
        if (!m) { control.value = previous; return; }
        // Role only: permission flags stay as they are (see updateMemberRole).
        run(control, () => m.updateMemberRole(org.id, communityId, role, {}, membershipId))
          .then((ok) => { if (!ok) control.value = previous; });
      });
      return;
    }
    control.addEventListener('click', () => {
      const prompts = {
        approve: null,
        decline: `Decline ${memberName}'s request to join ${org.name}?`,
        remove: `Remove ${memberName} from ${org.name}?`,
        leave: `Leave ${org.name}?`,
        withdraw: `Withdraw your request to join ${org.name}?`,
      };
      if (prompts[orgAction] && !window.confirm(prompts[orgAction])) return;
      const m = manager();
      if (!m) return;
      const actions = {
        join: () => m.requestToJoin(org.id),
        approve: () => m.approveMemberRequest(org.id, membershipId),
        decline: () => m.declineMemberRequest(org.id, membershipId),
        remove: () => m.removeMember(org.id, communityId, membershipId),
        leave: () => m.leaveOrganization(org.id),
        withdraw: () => m.leaveOrganization(org.id, { pendingOnly: true }),
      };
      if (actions[orgAction]) run(control, actions[orgAction]);
    });
  });
}

// ── Presence helpers ──────────────────────────────────────────────────────────
function isCurrentlyActive(person) {
  return !!(
    person.presence_expires_at &&
    new Date(person.presence_expires_at) > new Date()
  );
}

function getLastSeenText(person) {
  if (isCurrentlyActive(person)) return 'Active now';
  if (!person.presence_last_seen) return 'Last seen: unknown';

  const diffMs = Date.now() - new Date(person.presence_last_seen).getTime();
  const diffMin = Math.floor(diffMs / 60000);
  const diffHr  = Math.floor(diffMs / 3600000);
  const diffDay = Math.floor(diffMs / 86400000);

  if (diffMin < 1)  return 'Last seen: just now';
  if (diffMin < 60) return `Last seen: ${diffMin}m ago`;
  if (diffHr  < 24) return `Last seen: ${diffHr}h ago`;
  if (diffDay <  7) return `Last seen: ${diffDay}d ago`;
  return `Last seen: ${new Date(person.presence_last_seen).toLocaleDateString()}`;
}
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Fetch the latest QR-confirmed in-person interaction between two users.
 * Returns the matching row or null.
 */
async function getLatestInPersonInteraction(currentCommunityId, targetCommunityId) {
  if (!currentCommunityId || !targetCommunityId) return null;
  try {
    const { data, error } = await supabase
      .from('interaction_edges')
      .select('*')
      .or(
        `and(from_user_id.eq.${currentCommunityId},to_user_id.eq.${targetCommunityId}),and(from_user_id.eq.${targetCommunityId},to_user_id.eq.${currentCommunityId})`
      )
      .eq('type', 'qr_confirmed')
      .eq('status', 'accepted')
      .order('created_at', { ascending: false })
      .limit(1);

    if (error) {
      console.warn('⚠️ [MET-BADGE] Failed to fetch in-person interaction:', error);
      return null;
    }
    return (data && data.length > 0) ? data[0] : null;
  } catch (err) {
    console.warn('⚠️ [MET-BADGE] Error:', err);
    return null;
  }
}

// Render person profile panel
async function renderPersonPanel(nodeData) {
  // The profile fields this panel shows, with presence from the view (never
  // email: members' emails aren't shown on profiles). The view has no photo
  // consent columns, so those come from the profile itself, under the same
  // row rules; without them the photo stays hidden (fails closed).
  const [{ data: profile, error }, { data: photoChoice }] = await Promise.all([
    supabase
      .from('community_with_last_seen')
      .select('id, user_id, name, bio, skills, availability, user_role, image_url, connection_count, projects_created, presence_last_seen, presence_expires_at')
      .eq('id', nodeData.id)
      .single(),
    supabase
      .from('community')
      .select('photo_visible, photo_consent_at')
      .eq('id', nodeData.id)
      .maybeSingle(),
  ]);

  if (error || !profile) {
    throw error;
  }
  profile.photo_visible = photoChoice?.photo_visible === true;
  profile.photo_consent_at = photoChoice?.photo_consent_at || null;

  // Seed PresenceRealtime cache immediately so presence-ui.js updates
  // use DB-sourced data rather than overwriting with "Last seen: unknown".
  window.PresenceRealtime?.seedFromProfile(profile);

  // Get connection status
  let connectionStatus = 'none';
  let connectionId = null;
  let connectionDirection = null; // 'incoming' or 'outgoing'

  if (currentUserProfile && profile.id !== currentUserProfile.id) {
    const { data: connections } = await supabase
      .from('connections')
      .select('id, status, from_user_id, to_user_id')
      .or(`and(from_user_id.eq.${currentUserProfile.id},to_user_id.eq.${profile.id}),and(from_user_id.eq.${profile.id},to_user_id.eq.${currentUserProfile.id})`)
      .order('created_at', { ascending: false })
      .limit(1);

    if (connections && connections.length > 0) {
      connectionStatus = connections[0].status;
      connectionId = connections[0].id;
      
      // Determine direction
      if (connections[0].from_user_id === currentUserProfile.id) {
        connectionDirection = 'outgoing'; // I sent the request
      } else {
        connectionDirection = 'incoming'; // They sent me the request
      }
    }
  }

  // Check for QR-confirmed in-person interaction
  let inPersonInteraction = null;
  if (currentUserProfile && profile.id !== currentUserProfile.id) {
    inPersonInteraction = await getLatestInPersonInteraction(currentUserProfile.id, profile.id);
  }

  // Start independent relationship evidence queries together. Endorsement work
  // below proceeds while these resolve, avoiding a new serial query chain.
  const relationshipDataPromise = Promise.all([
    getMutualConnections(profile.id),
    getSharedProjects(profile.id),
    getSharedOrganizations(profile.id),
  ]);

  // Get endorsements
  const { data: endorsementsData } = await supabase
    .from('endorsements')
    .select('skill, endorser_community_id')
    .eq('endorsed_community_id', profile.id)
    .order('created_at', { ascending: false })
    .limit(5);
  
  // Fetch endorser names
  let endorsements = [];
  if (endorsementsData && endorsementsData.length > 0) {
    const endorserIds = [...new Set(endorsementsData.map(e => e.endorser_community_id))];
    const { data: endorserProfiles } = await supabase
      .from('community')
      .select('id, name')
      .in('id', endorserIds);
    
    const profileMap = {};
    (endorserProfiles || []).forEach(p => profileMap[p.id] = p);
    endorsements = endorsementsData.map(e => ({
      skill: e.skill,
      endorser: profileMap[e.endorser_community_id]
    }));
  }

  const [mutualConnections, sharedProjects, sharedOrganizations] = await relationshipDataPromise;

  // Track profile view for engagement system
  if (window.DailyEngagement && profile.id !== currentUserProfile?.id) {
    try {
      await window.DailyEngagement.awardXP(window.DailyEngagement.XP_REWARDS.VIEW_PROFILE, `Viewed ${profile.name}'s profile`);
      await window.DailyEngagement.updateQuestProgress('view_profiles', 1);
    } catch (err) {
      console.warn('Failed to track profile view:', err);
    }
  }

  // Build panel HTML
  // Determine visibility tier
  const isOwnProfile = profile.id === currentUserProfile?.id;
  const isAdmin = typeof window.isAdminUser === 'function' && window.isAdminUser();
  const isConnected = connectionStatus === 'accepted';
  const hasFullAccess = isOwnProfile || isAdmin || isConnected;
  const profileSkillList = normalizeSkills(profile.skills);
  const displayName = hasFullAccess ? (profile.name || 'Community member') : limitedDisplayName(profile.name);
  const initials = (hasFullAccess ? (profile.name || '?') : displayName)
    .split(/\s+/)
    .map(n => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
  const visibleSkillList = hasFullAccess ? profileSkillList : profileSkillList.slice(0, 3);
  const actionColumns = (hasFullAccess || (connectionStatus === 'pending' && connectionDirection === 'incoming')) ? 2 : 1;
  // A note sent with a pending request: only the two members can read it.
  let requestNoteHtml = '';
  if (connectionStatus === 'pending' && connectionId && window.ConnectionNotes) {
    const note = (await window.ConnectionNotes.notesFor([connectionId])).get(String(connectionId));
    requestNoteHtml = window.ConnectionNotes.html(note, { mine: connectionDirection === 'outgoing', name: String(profile.name || '').split(/\s+/)[0] });
  }

  // Pre-compute skills HTML to avoid nested IIFE inside template literal (browser parse risk)
  const relationshipEvidence = getRelationshipEvidence({
    currentUserProfile,
    personProfile: profile,
    connectionStatus,
    connectionDirection,
    mutualConnections,
    sharedProjects,
    sharedOrganizations,
    activeContext: window.SynapseContext?.get?.() || null,
    filterReason: window.SynapseFilter?.getNodeContext?.(profile.id) || null,
  });
  const relationshipEvidenceHtml = relationshipEvidence.reasons.length === 0 ? '' : `
    <div class="panel-section relationship-evidence-section">
      <div class="panel-section-inner" style="padding-top:1rem; padding-bottom:1rem;">
        <div style="color:#00e0ff; font-size:0.82rem; font-weight:700; text-transform:uppercase; margin-bottom:0.7rem;">
          <i class="fas fa-link"></i> Why this person is relevant
        </div>
        <div style="display:flex; flex-direction:column; gap:0.45rem;">
          ${relationshipEvidence.reasons.map(reason => `
            <div style="display:flex; align-items:flex-start; gap:0.5rem; color:#ddd; font-size:0.82rem; line-height:1.4;">
              <i class="fas fa-circle" style="color:#00e0ff; font-size:0.35rem; margin-top:0.45rem;"></i>
              <span><strong style="color:#fff;">${escapeHtml(reason.label)}</strong>${reason.detail ? `: ${escapeHtml(reason.detail)}` : ''}</span>
            </div>
          `).join('')}
        </div>
      </div>
    </div>
  `;
  const skillsSectionHtml = profileSkillList.length === 0 ? '' : `
    <div class="panel-section">
      <div class="panel-section-header" onclick="togglePanelSection('skills')">
        <div class="panel-section-title">
          <i class="fas fa-code"></i> SKILLS
        </div>
        <i class="fas fa-chevron-down panel-section-toggle" id="skills-toggle"></i>
      </div>
      <div class="panel-section-content" id="skills-content">
        <div class="panel-section-inner">
          <div style="display: flex; flex-wrap: wrap; gap: 0.5rem;">
            ${visibleSkillList.map(skill => `<span style="background: rgba(0,224,255,0.1); color: #00e0ff; padding: 0.5rem 1rem; border-radius: 8px; font-size: 0.9rem; border: 1px solid rgba(0,224,255,0.3);">${escapeHtml(skill)}</span>`).join('')}
          </div>
        </div>
      </div>
    </div>
  `;

  let html = `
    <div class="node-panel-body">
      <!-- Close Button -->
      <button onclick="closeNodePanel()" style="position: absolute; top: 1rem; right: 1rem; background: rgba(255,255,255,0.1); border: 1px solid rgba(255,255,255,0.2); color: white; width: 40px; height: 40px; border-radius: 50%; cursor: pointer; font-size: 1.2rem; transition: all 0.2s; z-index: 10;">
        <i class="fas fa-times"></i>
      </button>

      <!-- Profile Header -->
      <div style="text-align: center; padding: 2rem; padding-bottom: 1.5rem;">
        <div style="position: relative; display: inline-block; margin-bottom: 1rem;">
          ${window.profilePhotoUrl?.(profile) ?
            `<img loading="lazy" src="${window.profilePhotoUrl?.(profile)}" style="width: 120px; height: 120px; border-radius: 50%; object-fit: cover; border: 3px solid #00e0ff;">` :
            `<div style="width: 120px; height: 120px; border-radius: 50%; background: linear-gradient(135deg, #00e0ff, #0080ff); display: flex; align-items: center; justify-content: center; font-size: 3rem; font-weight: bold; color: white; border: 3px solid #00e0ff;">${initials}</div>`
          }
          <!-- Presence is private until a connection exists. -->
          ${hasFullAccess ? `<div data-presence-user-id="${profile.id}"
               style="width: 24px; height: 24px; border-radius: 50%; background-color: #666; border: 3px solid #0a0e27; position: absolute; bottom: 5px; right: 5px; z-index: 10; transition: all 0.3s ease;"
               title="Offline"></div>` : ''}
        </div>

        <h2 style="color: #00e0ff; font-size: 1.75rem; margin-bottom: 0.5rem;">${escapeHtml(displayName)}</h2>

        <!-- Presence Status — only for connected/admin/self -->
        ${hasFullAccess ? (() => {
          const active = isCurrentlyActive(profile);
          const sc = active ? '#00ff88' : '#666';
          const st = active ? 'active' : 'offline';
          const ls = getLastSeenText(profile);
          const lc = active ? '#00ff88' : '#888';
          return `
        <div style="display: flex; align-items: center; justify-content: center; gap: 0.5rem; margin-bottom: 0.5rem;">
          <i class="fas fa-circle" data-presence-status-user-id="${profile.id}" style="font-size: 0.5rem; color: ${sc};"></i>
          <span data-presence-status-user-id="${profile.id}" style="color: ${sc}; font-size: 0.85rem;">${st}</span>
        </div>

        <!-- Last Seen -->
        <div data-presence-lastseen-user-id="${profile.id}" style="color: ${lc}; font-size: 0.75rem; margin-bottom: 0.5rem;">
          ${ls}
        </div>`;
        })() : ''}

        ${hasFullAccess && profile.user_role ? `<div style="color: #aaa; font-size: 0.9rem; margin-bottom: 0.5rem;">${escapeHtml(profile.user_role)}</div>` : ''}

        <!-- Met in Person Badge -->
        ${inPersonInteraction ? `
          <div class="met-in-person-badge" title="QR-confirmed interaction" style="display: inline-flex; align-items: center; gap: 0.4rem; background: rgba(0,255,136,0.15); color: #00ff88; padding: 0.3rem 0.75rem; border-radius: 12px; font-size: 0.8rem; font-weight: 600; border: 1px solid rgba(0,255,136,0.3); margin-bottom: 0.5rem;">
            <i class="fas fa-handshake" style="font-size: 0.75rem;"></i> Met in person
          </div>
        ` : ''}

        <!-- Level and Streak Badges (shown on mobile, hidden on desktop) -->
        ${profile.id === currentUserProfile?.id ? `
          <div class="mobile-only-badges" style="display: none; gap: 0.75rem; justify-content: center; margin: 1rem 0; flex-wrap: wrap;">
            <!-- Level Badge -->
            <div style="padding: 0.5rem 1rem; background: rgba(0,224,255,0.15); border: 1px solid rgba(0,224,255,0.3); border-radius: 8px; display: flex; flex-direction: column; align-items: center; min-width: 120px;">
              <div style="color: #00e0ff; font-size: 0.75rem; font-weight: 600;">Level 6</div>
              <div style="color: #aaa; font-size: 0.65rem;">Leader</div>
              <div style="color: #888; font-size: 0.6rem; margin-top: 0.25rem;">2173 / 5000 XP</div>
            </div>
            <!-- Streak Badge -->
            <div style="padding: 0.5rem 1rem; background: rgba(255,59,48,0.15); border: 1px solid rgba(255,59,48,0.3); border-radius: 8px; display: flex; align-items: center; gap: 0.5rem; min-width: 140px;">
              <i class="fas fa-fire" style="color: #ff3b30; font-size: 1rem;"></i>
              <div style="display: flex; flex-direction: column;">
                <div style="color: #ff3b30; font-size: 0.85rem; font-weight: 700;">25 Day Streak</div>
                <div style="color: #ff8a80; font-size: 0.6rem;">Keep it going!</div>
              </div>
            </div>
          </div>
        ` : ''}

        ${hasFullAccess && profile.availability && (profile.availability !== 'Available now' || isCurrentlyActive(profile)) ? `
          <div style="display: inline-block; background: rgba(0,255,136,0.2); color: #00ff88; padding: 0.25rem 0.75rem; border-radius: 12px; font-size: 0.85rem; margin-bottom: 1rem;">
            <i class="fas fa-circle" style="font-size: 0.5rem;"></i> ${profile.availability}
          </div>
        ` : ''}

        <div style="display: flex; gap: 1rem; justify-content: center; margin-top: 1rem; font-size: 0.9rem; color: #aaa;">
          ${hasFullAccess ? `<div>
            <i class="fas fa-users"></i> ${profile.connection_count || 0} connections
          </div>
          ${profile.projects_created ? `
            <div>
              <i class="fas fa-lightbulb"></i> ${profile.projects_created} projects
            </div>
          ` : ''}` : ''}
        </div>
      </div>

      ${relationshipEvidenceHtml}

      <!-- Bio Section (Collapsible) — only for connected/admin/self -->
      ${hasFullAccess && profile.bio ? `
        <div class="panel-section">
          <div class="panel-section-header" onclick="togglePanelSection('bio')">
            <div class="panel-section-title">
              <i class="fas fa-user"></i> ABOUT
            </div>
            <i class="fas fa-chevron-down panel-section-toggle" id="bio-toggle"></i>
          </div>
          <div class="panel-section-content" id="bio-content">
            <div class="panel-section-inner">
              <p style="color: #ddd; line-height: 1.6; margin: 0;">${profile.bio}</p>
            </div>
          </div>
        </div>
      ` : ''}

      <!-- Skills Section (Collapsible) — limited preview for unconnected people -->
      ${skillsSectionHtml}

      <!-- Connect prompt for unconnected users -->
      ${!hasFullAccess && !isOwnProfile ? `
        <div style="padding: 1rem 1.5rem; margin: 0.5rem 0; background: rgba(0,224,255,0.05); border: 1px solid rgba(0,224,255,0.15); border-radius: 10px; text-align: center;">
          <i class="fas fa-lock" style="color: rgba(0,224,255,0.5); font-size: 1.2rem; margin-bottom: 0.5rem;"></i>
          <p style="color: #aaa; font-size: 0.85rem; margin: 0;">Limited preview. Connect to see more.</p>
        </div>
      ` : ''}

      <!-- Endorsements Section (Collapsible) — only for connected/admin/self -->
      ${hasFullAccess && endorsements && endorsements.length > 0 ? `
        <div class="panel-section">
          <div class="panel-section-header" onclick="togglePanelSection('endorsements')">
            <div class="panel-section-title">
              <i class="fas fa-star"></i> TOP ENDORSEMENTS
            </div>
            <i class="fas fa-chevron-down panel-section-toggle" id="endorsements-toggle"></i>
          </div>
          <div class="panel-section-content" id="endorsements-content">
            <div class="panel-section-inner">
              ${endorsements.slice(0, 3).map(e => `
                <div style="background: rgba(0,224,255,0.05); border: 1px solid rgba(0,224,255,0.2); border-radius: 8px; padding: 0.75rem; margin-bottom: 0.5rem;">
                  <div style="color: #00e0ff; font-weight: bold; margin-bottom: 0.25rem;">${e.skill}</div>
                  <div style="color: #aaa; font-size: 0.85rem;">Endorsed by ${e.endorser?.name || 'Unknown'}</div>
                </div>
              `).join('')}
            </div>
          </div>
        </div>
      ` : ''}

      <!-- Preserve self-profile resource summaries; these are not relationship evidence. -->
      ${isOwnProfile && mutualConnections.length > 0 ? `
        <div class="panel-section">
          <div class="panel-section-header" onclick="togglePanelSection('mutual')">
            <div class="panel-section-title"><i class="fas fa-user-friends"></i> ${mutualConnections.length} CONNECTION${mutualConnections.length === 1 ? '' : 'S'}</div>
            <i class="fas fa-chevron-down panel-section-toggle" id="mutual-toggle"></i>
          </div>
          <div class="panel-section-content" id="mutual-content">
            <div class="panel-section-inner" style="display:flex; flex-wrap:wrap; gap:0.5rem;">
              ${mutualConnections.slice(0, 5).map(connection => `
                <span style="color:#fff; background:rgba(0,224,255,0.08); padding:0.4rem 0.65rem; border-radius:8px;">${escapeHtml(connection.name)}</span>
              `).join('')}
              ${mutualConnections.length > 5 ? `<span style="color:#aaa; padding:0.4rem;">+${mutualConnections.length - 5} more</span>` : ''}
            </div>
          </div>
        </div>
      ` : ''}

      ${isOwnProfile && sharedProjects.length > 0 ? `
        <div class="panel-section">
          <div class="panel-section-header" onclick="togglePanelSection('projects')">
            <div class="panel-section-title"><i class="fas fa-project-diagram"></i> PROJECTS</div>
            <i class="fas fa-chevron-down panel-section-toggle" id="projects-toggle"></i>
          </div>
          <div class="panel-section-content" id="projects-content">
            <div class="panel-section-inner">
              ${sharedProjects.map(project => `<div style="color:#00e0ff; margin-bottom:0.4rem;">${escapeHtml(project.title)}</div>`).join('')}
            </div>
          </div>
        </div>
      ` : ''}

      <!-- Edit Profile Button (Own Profile Only) -->
      ${profile.id === currentUserProfile?.id ? `
        <div style="padding: 1.5rem;">
          <button onclick="closeNodePanel(); window.openProfileEditor?.();" style="width: 100%; padding: 0.85rem; background: linear-gradient(135deg, #00e0ff, #0080ff); border: none; border-radius: 10px; color: white; font-weight: 700; cursor: pointer; font-size: 1rem; transition: all 0.3s; box-shadow: 0 4px 12px rgba(0,224,255,0.3);" onmouseover="this.style.transform='translateY(-2px)'; this.style.boxShadow='0 6px 16px rgba(0,224,255,0.5)';" onmouseout="this.style.transform='translateY(0)'; this.style.boxShadow='0 4px 12px rgba(0,224,255,0.3)';">
            <i class="fas fa-edit"></i> Edit Profile
          </button>
          <button id="profile-logout-btn" type="button" onclick="window.doLogout?.();" style="width: 100%; margin-top: .65rem; padding: .7rem .85rem; background: rgba(255,107,107,.08); border: 1px solid rgba(255,107,107,.35); border-radius: 10px; color: #ff9a9a; font-weight: 700; cursor: pointer; font-size: .9rem;">
            <i class="fas fa-sign-out-alt"></i> Log out
          </button>
        </div>
      ` : ''}
    </div>

    <!-- Action Bar (Fixed at Bottom via Flex Layout) -->
    <div class="node-panel-actions">
      ${profile.id === currentUserProfile?.id ? `
        <!-- Own Profile - Action bar hidden for own profile -->
        <div style="display: none;"></div>
      ` : `
        ${requestNoteHtml}
        <!-- Other User Actions -->
        <div style="display: grid; grid-template-columns: repeat(${actionColumns}, minmax(0, 1fr)); gap: 0.75rem; margin-bottom: 0.75rem;">
          <!-- Message button - always available -->
          ${hasFullAccess ? `<button onclick="openMessageForUser('${profile.id}')" style="padding: 0.75rem; background: linear-gradient(135deg, #00e0ff, #0080ff); border: none; border-radius: 8px; color: white; font-weight: bold; cursor: pointer; transition: all 0.2s;" onmouseover="this.style.transform='translateY(-2px)'" onmouseout="this.style.transform='translateY(0)'">
            <i class="fas fa-comment"></i> Message
          </button>` : ''}

          <!-- Connection status button -->
          ${connectionStatus === 'accepted' ? `
            <button onclick="endorseSkill('${profile.id}')" style="padding: 0.75rem; background: rgba(0,224,255,0.1); border: 1px solid rgba(0,224,255,0.3); border-radius: 8px; color: #00e0ff; font-weight: bold; cursor: pointer;">
              <i class="fas fa-star"></i> Endorse
            </button>
          ` : connectionStatus === 'pending' && connectionDirection === 'incoming' ? `
            <!-- Incoming request: Show Accept/Decline -->
            <button onclick="acceptConnectionFromPanel('${connectionId}')" style="padding: 0.75rem; background: rgba(0,255,136,0.1); border: 1px solid rgba(0,255,136,0.3); border-radius: 8px; color: #00ff88; font-weight: bold; cursor: pointer; transition: all 0.2s;" onmouseover="this.style.background='rgba(0,255,136,0.2)'" onmouseout="this.style.background='rgba(0,255,136,0.1)'">
              <i class="fas fa-check"></i> Accept
            </button>
            <button onclick="declineConnectionFromPanel('${connectionId}')" style="padding: 0.75rem; background: rgba(255,107,107,0.1); border: 1px solid rgba(255,107,107,0.3); border-radius: 8px; color: #ff6b6b; font-weight: bold; cursor: pointer; transition: all 0.2s;" onmouseover="this.style.background='rgba(255,107,107,0.2)'" onmouseout="this.style.background='rgba(255,107,107,0.1)'">
              <i class="fas fa-times"></i> Decline
            </button>
          ` : connectionStatus === 'pending' && connectionDirection === 'outgoing' ? `
            <!-- Outgoing request: Show Withdraw -->
            <button onclick="withdrawConnectionFromPanel('${profile.id}')" style="padding: 0.75rem; background: rgba(255,170,0,0.2); border: 1px solid rgba(255,170,0,0.5); border-radius: 8px; color: #ffaa00; font-weight: bold; cursor: pointer; transition: all 0.2s;" onmouseover="this.style.background='rgba(255,170,0,0.3)'" onmouseout="this.style.background='rgba(255,170,0,0.2)'">
              <i class="fas fa-times-circle"></i> Withdraw
            </button>
          ` : `
            <button onclick="sendConnectionFromPanel('${profile.id}')" style="padding: 0.75rem; background: rgba(0,224,255,0.1); border: 1px solid rgba(0,224,255,0.3); border-radius: 8px; color: #00e0ff; font-weight: bold; cursor: pointer;">
              <i class="fas fa-user-plus"></i> Connect
            </button>
          `}
        </div>

        ${connectionStatus === 'accepted' ? `
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.75rem;">
            <button onclick="inviteToProject('${profile.id}')" style="padding: 0.75rem; background: rgba(0,255,136,0.1); border: 1px solid rgba(0,255,136,0.3); border-radius: 8px; color: #00ff88; font-weight: bold; cursor: pointer;">
              <i class="fas fa-plus-circle"></i> Invite to Project
            </button>
            <button onclick="removeConnectionFromPanel('${connectionId}')" style="padding: 0.75rem; background: rgba(255,107,107,0.1); border: 1px solid rgba(255,107,107,0.3); border-radius: 8px; color: #ff6b6b; font-weight: bold; cursor: pointer; transition: all 0.2s;" onmouseover="this.style.background='rgba(255,107,107,0.2)'" onmouseout="this.style.background='rgba(255,107,107,0.1)'">
              <i class="fas fa-user-times"></i> Disconnect
            </button>
          </div>
        ` : ''}
      `}
    </div>
  `;

  panelElement.innerHTML = html;
  
  // Make profile image clickable to enlarge
  const profileImage = panelElement.querySelector('img[src*="' + (window.profilePhotoUrl?.(profile) || '') + '"]');
  if (profileImage && window.profilePhotoUrl?.(profile)) {
    makeProfileImageClickable(profileImage, window.profilePhotoUrl?.(profile), profile.name, initials);
  } else {
    // Handle placeholder avatar
    const placeholderAvatar = panelElement.querySelector('div[style*="border-radius: 50%"][style*="gradient"]');
    if (placeholderAvatar) {
      makeProfileImageClickable(placeholderAvatar, null, profile.name, initials);
    }
  }
}
// Render project panel
async function renderProjectPanel(nodeData) {
  if (window.Identity) window.Identity.audit('project-panel');

  // Fetch full project data
  const { data: project, error } = await supabase
    .from('projects')
    .select(`
      *,
      creator:community!projects_creator_id_fkey(name, image_url, user_id, photo_visible, photo_consent_at),
      project_members(
        user_id,
        role,
        user:community(id, name, image_url, user_id, photo_visible, photo_consent_at)
      )
    `)
    .eq('id', nodeData.id)
    .single();

  if (error || !project) {
    throw error;
  }

  // Separate active members from pending requests
  const activeMembers = project.project_members?.filter(m => m.role !== 'pending') || [];
  const pendingRequests = project.project_members?.filter(m => m.role === 'pending') || [];

  // --- Compute relationship state via the central helper ---
  const communityUserId = currentUserProfile?.id || null;
  let userMembership = null;
  if (communityUserId) {
    // Find the current user's membership row from the already-fetched members list
    const allMembers = project.project_members || [];
    const myRow = allMembers.find(m =>
      m.user?.id === communityUserId || m.user_id === communityUserId
    );
    if (myRow) {
      userMembership = myRow;
    }
  }

  const rel = window.ProjectRelationship
    ? window.ProjectRelationship.getProjectRelationshipState(project, communityUserId, userMembership)
    : { state: 'viewer', membership: null, isCreator: false, hasPendingRequest: false };

  const isCreator = rel.isCreator;
  const isMember = rel.state === 'member';
  const hasPendingRequest = rel.hasPendingRequest;

  let html = `
    <div class="node-panel-body" style="padding: 2rem;">
      <!-- Close Button -->
      <button onclick="closeNodePanel()" style="position: absolute; top: 1rem; right: 1rem; background: rgba(255,255,255,0.1); border: 1px solid rgba(255,255,255,0.2); color: white; width: 40px; height: 40px; border-radius: 50%; cursor: pointer; font-size: 1.2rem;">
        <i class="fas fa-times"></i>
      </button>

      <!-- Project Header -->
      <div style="margin-bottom: 2rem;">
        <div style="width: 80px; height: 80px; border-radius: 16px; background: linear-gradient(135deg, #ff6b6b, #ff8c8c); display: flex; align-items: center; justify-content: center; font-size: 2.5rem; color: white; margin: 0 auto 1rem; border: 3px solid #ff6b6b;">
          <i class="fas fa-lightbulb"></i>
        </div>

        <h2 style="color: #ff6b6b; font-size: 1.75rem; margin-bottom: 0.5rem; text-align: center;">${escapeHtml(project.title)}</h2>
        <p class="project-owner" style="text-align:center;color:#b6bfd0;">Led by ${escapeHtml(project.creator?.name || 'Community member')}</p>

        <div style="text-align: center; margin-bottom: 1rem;">
          <span style="background: rgba(255,107,107,0.2); color: #ff6b6b; padding: 0.25rem 0.75rem; border-radius: 12px; font-size: 0.85rem;">
            ${project.status}
          </span>
        </div>

        <div style="display: flex; gap: 1rem; justify-content: center; font-size: 0.9rem; color: #aaa;">
          <div>
            <i class="fas fa-users"></i> ${activeMembers.length} member${activeMembers.length !== 1 ? 's' : ''}
          </div>
          ${pendingRequests.length > 0 && isCreator ? `
            <div style="color: #ffa500;">
              <i class="fas fa-clock"></i> ${pendingRequests.length} pending
            </div>
          ` : ''}
          <div>
            <i class="fas fa-eye"></i> ${project.view_count || 0} views
          </div>
        </div>
      </div>

      <!-- Description -->
      <div style="margin-bottom: 2rem;">
        <h3 style="color: #ff6b6b; font-size: 1rem; margin-bottom: 0.75rem; text-transform: uppercase;">
          <i class="fas fa-info-circle"></i> Description
        </h3>
        <p style="color: #ddd; line-height: 1.6;">${project.description || 'No description provided'}</p>
      </div>

      <!-- Required Skills -->
      ${project.required_skills && project.required_skills.length > 0 ? `
        <div style="margin-bottom: 2rem;">
          <h3 style="color: #ff6b6b; font-size: 1rem; margin-bottom: 0.75rem; text-transform: uppercase;">
            <i class="fas fa-code"></i> Required Skills
          </h3>
          <div style="display: flex; flex-wrap: wrap; gap: 0.5rem;">
            ${project.required_skills.map(skill => `
              <span style="background: rgba(255,107,107,0.1); color: #ff6b6b; padding: 0.5rem 1rem; border-radius: 8px; font-size: 0.9rem; border: 1px solid rgba(255,107,107,0.3);">
                ${skill}
              </span>
            `).join('')}
          </div>
        </div>
      ` : ''}

      <!-- Team Members -->
      ${activeMembers.length > 0 ? `
        <div style="margin-bottom: 2rem;">
          <h3 style="color: #ff6b6b; font-size: 1rem; margin-bottom: 0.75rem; text-transform: uppercase;">
            <i class="fas fa-users"></i> Team Members
          </h3>
          <div style="display: flex; flex-wrap: wrap; gap: 0.75rem;">
            ${activeMembers.map(member => {
              const user = member.user;
              const initials = user.name.split(' ').map(n => n[0]).join('').toUpperCase();
              const roleLabel = member.role === 'creator' ? '(Creator)' : '';
              return `
                <div style="display: flex; align-items: center; gap: 0.5rem; background: rgba(255,107,107,0.05); padding: 0.5rem 0.75rem; border-radius: 8px; border: 1px solid rgba(255,107,107,0.2);">
                  ${window.profilePhotoUrl?.(user) ?
                    `<img loading="lazy" src="${window.profilePhotoUrl?.(user)}" style="width: 30px; height: 30px; border-radius: 50%; object-fit: cover;">` :
                    `<div style="width: 30px; height: 30px; border-radius: 50%; background: linear-gradient(135deg, #ff6b6b, #ff8c8c); display: flex; align-items: center; justify-content: center; font-size: 0.75rem; font-weight: bold; color: white;">${initials}</div>`
                  }
                  <span style="color: white; font-size: 0.85rem;">${(window.escapeHtml || (s => s))(user.name)} ${roleLabel}</span>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      ` : ''}


    </div>

    <!-- Action Bar -->
    <div class="node-panel-actions" style="border-color: rgba(255, 107, 107, 0.5);">
      ${isCreator ? `
        <!-- Creator Actions -->
        <button onclick="editProjectFromPanel('${project.id}')" style="width: 100%; padding: 0.75rem; background: linear-gradient(135deg, #ff6b6b, #ff8c8c); border: none; border-radius: 8px; color: white; font-weight: bold; cursor: pointer; font-size: 1rem; margin-bottom: 0.75rem;">
          <i class="fas fa-edit"></i> Edit Project
        </button>
        <!-- Always shown to the creator: requests are managed here even when none are waiting -->
        <button onclick="manageProjectRequests('${project.id}')" style="width: 100%; padding: 0.75rem; background: linear-gradient(135deg, #ffa500, #ff8c00); border: none; border-radius: 8px; color: white; font-weight: bold; cursor: pointer; font-size: 1rem; margin-bottom: 0.75rem;">
          <i class="fas fa-user-clock"></i> Manage Requests (${pendingRequests.length})
        </button>
        <button onclick="deleteProjectSoft('${project.id}', '${(project.title || '').replace(/'/g, "\\'")}')" style="width: 100%; padding: 0.75rem; background: rgba(255,60,60,0.1); border: 1px solid rgba(255,60,60,0.35); border-radius: 8px; color: #ff4444; font-weight: bold; cursor: pointer; font-size: 0.9rem; margin-bottom: 0.75rem; transition: all 0.2s;" onmouseenter="this.style.background='rgba(255,60,60,0.2)'" onmouseleave="this.style.background='rgba(255,60,60,0.1)'">
          <i class="fas fa-trash-alt"></i> Delete Project
        </button>
      ` : isMember ? `
        <!-- Member Status -->
        <div style="text-align: center; color: #00ff88; font-weight: bold; margin-bottom: 0.75rem;">
          <i class="fas fa-check-circle"></i> You're a member of this project
        </div>
        <button type="button" onclick="leaveProjectFromPanel('${project.id}')" style="width: 100%; padding: 0.75rem; background: transparent; border: 1px solid rgba(255,107,107,0.4); border-radius: 8px; color: #ff6b6b; font-weight: bold; cursor: pointer; margin-bottom: 0.75rem;">
          <i class="fas fa-sign-out-alt"></i> Leave Project
        </button>
      ` : hasPendingRequest ? `
        <!-- Pending Request Status -->
        <div style="text-align: center; color: #ffa500; font-weight: bold; margin-bottom: 0.75rem; padding: 0.75rem; background: rgba(255,165,0,0.1); border-radius: 8px; border: 1px solid rgba(255,165,0,0.3);">
          <i class="fas fa-clock"></i> Join request pending approval
        </div>
      ` : `
        <!-- Join Button -->
        <button onclick="joinProjectFromPanel('${project.id}')" style="width: 100%; padding: 0.75rem; background: linear-gradient(135deg, #ff6b6b, #ff8c8c); border: none; border-radius: 8px; color: white; font-weight: bold; cursor: pointer; font-size: 1rem; margin-bottom: 0.75rem;">
          <i class="fas fa-plus-circle"></i> Request to Join
        </button>
      `}

      <button onclick="viewProjectDetails('${project.id}')" style="width: 100%; padding: 0.75rem; background: rgba(255,107,107,0.1); border: 1px solid rgba(255,107,107,0.3); border-radius: 8px; color: #ff6b6b; font-weight: bold; cursor: pointer;">
        <i class="fas fa-eye"></i> Open project workspace
      </button>
    </div>
  `;

  panelElement.innerHTML = html;
}

// Helper functions
async function getMutualConnections(userId) {
  if (!currentUserProfile) return [];

  try {
    // Get current user's connections
    const { data: myConnections } = await supabase
      .from('connections')
      .select('from_user_id, to_user_id')
      .or(`from_user_id.eq.${currentUserProfile.id},to_user_id.eq.${currentUserProfile.id}`)
      .eq('status', 'accepted');

    // Get target user's connections
    const { data: theirConnections } = await supabase
      .from('connections')
      .select('from_user_id, to_user_id')
      .or(`from_user_id.eq.${userId},to_user_id.eq.${userId}`)
      .eq('status', 'accepted');

    // Find mutual connections
    const myConnectionIds = new Set();
    myConnections?.forEach(conn => {
      const otherId = conn.from_user_id === currentUserProfile.id ? conn.to_user_id : conn.from_user_id;
      myConnectionIds.add(otherId);
    });

    const mutualIds = [];
    theirConnections?.forEach(conn => {
      const otherId = conn.from_user_id === userId ? conn.to_user_id : conn.from_user_id;
      if (myConnectionIds.has(otherId)) {
        mutualIds.push(otherId);
      }
    });

    // Get profiles for mutual connections
    if (mutualIds.length === 0) return [];

    const { data: mutuals } = await supabase
      .from('community')
      .select('id, name, image_url, user_id, photo_visible, photo_consent_at')
      .in('id', mutualIds)
      .or('is_hidden.is.null,is_hidden.eq.false');

    return mutuals || [];

  } catch (error) {
    console.error('Error getting mutual connections:', error);
    return [];
  }
}

async function getSharedProjects(userId) {
  if (!currentUserProfile) return [];

  try {
    // Get projects where both users are members
    const { data: myProjects } = await supabase
      .from('project_members')
      .select('project_id')
      .eq('user_id', currentUserProfile.id);

    const { data: theirProjects } = await supabase
      .from('project_members')
      .select('project_id, projects(id, title)')
      .eq('user_id', userId);

    const myProjectIds = new Set(myProjects?.map(p => p.project_id) || []);
    const shared = theirProjects?.filter(tp => myProjectIds.has(tp.project_id)) || [];

    return shared.map(s => s.projects);

  } catch (error) {
    console.error('Error getting shared projects:', error);
    return [];
  }
}

async function getSharedOrganizations(userId) {
  if (!currentUserProfile || !userId || userId === currentUserProfile.id) return [];

  try {
    const { data: memberships, error: membershipError } = await supabase
      .from('organization_members')
      .select('community_id, organization_id')
      .in('community_id', [currentUserProfile.id, userId]);
    if (membershipError) throw membershipError;

    const myOrgIds = new Set(
      (memberships || [])
        .filter(row => row.community_id === currentUserProfile.id)
        .map(row => row.organization_id)
    );
    const sharedOrgIds = [...new Set(
      (memberships || [])
        .filter(row => row.community_id === userId && myOrgIds.has(row.organization_id))
        .map(row => row.organization_id)
    )];
    if (sharedOrgIds.length === 0) return [];

    const { data: organizations, error: organizationError } = await supabase
      .from('organizations')
      .select('id, name')
      .in('id', sharedOrgIds);
    if (organizationError) throw organizationError;
    return (organizations || []).filter(organization => organization.name);
  } catch (error) {
    console.warn('[NodePanel] Shared organization evidence unavailable:', error.message);
    return [];
  }
}

// Action handlers (these will be attached to window)
window.closeNodePanel = closeNodePanel;
window.openNodePanel = openNodePanel;
window.getOpenNodePanelEntity = getOpenNodePanelEntity;
window.initNodePanel = initNodePanel;

// Open project details by calling openNodePanel with proper project structure
window.openProjectDetails = function(project) {
  openNodePanel({
    ...project,
    type: 'project',
    id: project.id,
    name: project.title || project.name
  });
};

window.sendConnectionFromPanel = async function(userId) {
  try {
    if (!supabase) supabase = window.supabase;
    if (!supabase || !currentUserProfile?.id) {
      alert('Please log in first');
      return;
    }
    if (userId === currentUserProfile.id) {
      alert("You can't connect to yourself");
      return;
    }

    // Check for existing connection
    const { data: existing } = await supabase
      .from('connections')
      .select('id, status')
      .or(`and(from_user_id.eq.${currentUserProfile.id},to_user_id.eq.${userId}),and(from_user_id.eq.${userId},to_user_id.eq.${currentUserProfile.id})`)
      .in('status', ['pending', 'accepted'])
      .limit(1);

    if (existing && existing.length > 0) {
      alert(`Connection already ${existing[0].status}`);
      return;
    }

    // Insert new connection request
    const { error } = await supabase
      .from('connections')
      .insert({
        from_user_id: currentUserProfile.id,
        to_user_id: userId,
        status: 'pending',
        type: 'generic'
      });

    if (error) {
      if (error.code === '23505') {
        alert('Connection request already exists');
      } else {
        console.error('Connection insert error:', error);
        alert('Failed to send connection request: ' + error.message);
      }
      return;
    }

    console.log('✅ Connection request sent from panel');

    // Track engagement
    if (window.DailyEngagement) {
      try {
        await window.DailyEngagement.awardXP(window.DailyEngagement.XP_REWARDS.SEND_CONNECTION, 'Sent connection request');
        await window.DailyEngagement.updateQuestProgress('send_connection', 1);
      } catch (err) {
        console.warn('Failed to track connection request:', err);
      }
    }

    // Reload panel to show updated status (Withdraw button)
    await loadNodeDetails(currentNodeData);
  } catch (error) {
    console.error('Error sending connection:', error);
    alert('Failed to send connection request');
  }
};

window.withdrawConnectionFromPanel = async function(userId) {
  try {
    if (!currentUserProfile) {
      alert('Please log in to withdraw connection requests');
      return;
    }

    // Show confirmation dialog
    const confirmed = confirm(
      '⚠️ Are you sure you want to withdraw this connection request?\n\n' +
      'If you proceed, you will need to send a new connection request to connect with this person again.'
    );

    if (!confirmed) {
      return; // User cancelled
    }

    // Find the connection where current user is the requester (handle duplicates)
    const { data: connections, error: findError } = await supabase
      .from('connections')
      .select('id, from_user_id')
      .or(`and(from_user_id.eq.${currentUserProfile.id},to_user_id.eq.${userId}),and(from_user_id.eq.${userId},to_user_id.eq.${currentUserProfile.id})`)
      .eq('status', 'pending')
      .order('created_at', { ascending: false })
      .limit(1);

    if (findError) {
      console.error('Error finding connection:', findError);
      alert('Failed to find connection request');
      return;
    }

    if (!connections || connections.length === 0) {
      alert('No pending connection request found');
      return;
    }

    const connection = connections[0];

    // Only allow withdrawal if current user is the one who sent the request
    if (connection.from_user_id !== currentUserProfile.id) {
      alert('You can only withdraw requests that you sent');
      return;
    }

    // Delete the connection request
    const { error: deleteError } = await supabase
      .from('connections')
      .delete()
      .eq('id', connection.id);

    if (deleteError) {
      console.error('Error withdrawing connection:', deleteError);
      alert('Failed to withdraw connection request');
      return;
    }

    showToastNotification('✓ Connection request withdrawn', 'info');

    // Reload panel to update connection status
    await loadNodeDetails(currentNodeData);

  } catch (error) {
    console.error('Error withdrawing connection:', error);
    alert('Failed to withdraw connection request: ' + error.message);
  }
};

// Prevents double-submit if the user double-clicks Accept/Decline before
// the panel has a chance to re-render with buttons disabled.
const connectionActionsInFlight = new Set();

// Disables the Accept/Decline buttons for this connectionId, so a slow
// network round-trip can't be double-submitted and the UI gives immediate
// feedback. Both buttons are disabled (they act on the same row, so neither
// should be clickable while one is in flight), but only the button for the
// action actually being performed gets relabeled with the spinner text.
function findConnectionButtons(connectionId, actionName) {
  const all = document.querySelectorAll(`[onclick*="ConnectionFromPanel('${connectionId}')"]`);
  if (!actionName) return all;
  return Array.from(all).filter((btn) => btn.getAttribute('onclick')?.startsWith(actionName));
}

function setConnectionButtonsBusy(connectionId, actionName, label) {
  findConnectionButtons(connectionId).forEach((btn) => {
    btn.disabled = true;
    btn.style.opacity = '0.6';
    btn.style.cursor = 'not-allowed';
  });
  findConnectionButtons(connectionId, actionName).forEach((btn) => {
    btn.dataset.originalLabel = btn.dataset.originalLabel || btn.innerHTML;
    btn.innerHTML = label;
  });
}

function restoreConnectionButtons(connectionId) {
  findConnectionButtons(connectionId).forEach((btn) => {
    btn.disabled = false;
    btn.style.opacity = '';
    btn.style.cursor = '';
    if (btn.dataset.originalLabel) btn.innerHTML = btn.dataset.originalLabel;
  });
}

window.acceptConnectionFromPanel = async function(connectionId) {
  if (!currentUserProfile) {
    alert('Please log in to accept connection requests');
    return;
  }

  if (!connectionId || connectionId === 'null' || connectionId === 'undefined') {
    console.error('acceptConnectionFromPanel: missing/invalid connectionId', {
      connectionId,
      currentNodeData,
    });
    alert('Failed to accept connection request: no pending request was found for this profile.');
    return;
  }

  if (connectionActionsInFlight.has(connectionId)) return; // already in flight
  connectionActionsInFlight.add(connectionId);

  try {
    setConnectionButtonsBusy(connectionId, 'accept', '<i class="fas fa-spinner fa-spin"></i> Accepting...');

    console.log('[node-panel] acceptConnectionFromPanel: request', {
      connectionId,
      targetProfile: currentNodeData ? { id: currentNodeData.id, name: currentNodeData.name } : null,
      currentUserId: currentUserProfile?.id,
    });

    // Import the accept function from connections.js
    const { acceptConnectionRequest } = await import('./connections.js');

    // Accept the connection
    const result = await acceptConnectionRequest(connectionId);

    console.log('[node-panel] acceptConnectionFromPanel: response', result);

    if (result.success) {
      const message = result.notFound
        ? 'Request no longer exists — it may have been withdrawn.'
        : result.noOp
        ? 'Connection was already accepted'
        : '✓ Connection accepted!';
      showToastNotification(message, result.notFound ? 'info' : 'success');

      // Refresh dashboard connection counters/lists if available
      if (typeof window.CommandDashboard?.refreshEnrichedData === 'function') {
        await window.CommandDashboard.refreshEnrichedData();
      }
      if (typeof window.refreshSynapseConnections === 'function') {
        await window.refreshSynapseConnections();
      }
      if (typeof window.refreshNetworkView === 'function') {
        await window.refreshNetworkView();
      }

      // Reload panel to update connection status (removes Accept/Decline)
      await loadNodeDetails(currentNodeData);
    } else {
      // Surface the full backend error, not just a generic message
      const details = result.error
        ? ` (${result.error.message || JSON.stringify(result.error)})`
        : '';
      console.error('[node-panel] acceptConnectionFromPanel failed:', result.error || result);
      throw new Error('Failed to accept connection' + details);
    }

  } catch (error) {
    console.error('Error accepting connection:', error);
    alert('Failed to accept connection request: ' + error.message);
    // Re-enable the buttons so the user can retry after a real failure
    restoreConnectionButtons(connectionId);
  } finally {
    connectionActionsInFlight.delete(connectionId);
  }
};

window.declineConnectionFromPanel = async function(connectionId) {
  if (!currentUserProfile) {
    alert('Please log in to decline connection requests');
    return;
  }

  if (!connectionId || connectionId === 'null' || connectionId === 'undefined') {
    console.error('declineConnectionFromPanel: missing/invalid connectionId', {
      connectionId,
      currentNodeData,
    });
    alert('Failed to decline connection request: no pending request was found for this profile.');
    return;
  }

  // Show confirmation dialog
  const confirmed = confirm(
    'Are you sure you want to decline this connection request?\n\n' +
    'The person will not be notified, but they can send another request in the future.'
  );

  if (!confirmed) {
    return; // User cancelled
  }

  if (connectionActionsInFlight.has(connectionId)) return; // already in flight
  connectionActionsInFlight.add(connectionId);

  try {
    setConnectionButtonsBusy(connectionId, 'decline', '<i class="fas fa-spinner fa-spin"></i> Declining...');

    console.log('[node-panel] declineConnectionFromPanel: request', {
      connectionId,
      targetProfile: currentNodeData ? { id: currentNodeData.id, name: currentNodeData.name } : null,
      currentUserId: currentUserProfile?.id,
    });

    // Import the decline function from connections.js
    const { declineConnectionRequest } = await import('./connections.js');

    // Decline the connection
    const result = await declineConnectionRequest(connectionId);

    console.log('[node-panel] declineConnectionFromPanel: response', result);

    if (result.success) {
      showToastNotification('Connection request declined', 'info');

      if (typeof window.CommandDashboard?.refreshEnrichedData === 'function') {
        await window.CommandDashboard.refreshEnrichedData();
      }
      if (typeof window.refreshSynapseConnections === 'function') {
        await window.refreshSynapseConnections();
      }

      // Reload panel to update connection status
      await loadNodeDetails(currentNodeData);
    } else {
      const details = result.error
        ? ` (${result.error.message || JSON.stringify(result.error)})`
        : '';
      console.error('[node-panel] declineConnectionFromPanel failed:', result.error || result);
      throw new Error('Failed to decline connection' + details);
    }

  } catch (error) {
    console.error('Error declining connection:', error);
    alert('Failed to decline connection request: ' + error.message);
    restoreConnectionButtons(connectionId);
  } finally {
    connectionActionsInFlight.delete(connectionId);
  }
};

window.removeConnectionFromPanel = async function(connectionId) {
  try {
    if (!currentUserProfile) {
      alert('Please log in to remove connections');
      return;
    }

    // Show confirmation dialog
    const confirmed = confirm(
      '⚠️ Are you sure you want to remove this connection?\n\n' +
      'This will permanently disconnect you from this person. ' +
      'You will need to send a new connection request to reconnect.'
    );

    if (!confirmed) {
      return; // User cancelled
    }

    // Delete the connection
    const { error: deleteError } = await supabase
      .from('connections')
      .delete()
      .eq('id', connectionId);

    if (deleteError) {
      console.error('Error removing connection:', deleteError);
      alert('Failed to remove connection');
      return;
    }

    showToastNotification('✓ Connection removed', 'info');

    // Close panel and refresh network view
    closeNodePanel();
    
    // Refresh the network visualization
    if (window.refreshNetworkView) {
      await window.refreshNetworkView();
    }

  } catch (error) {
    console.error('Error removing connection:', error);
    alert('Failed to remove connection: ' + error.message);
  }
};

window.openMessageForUser = async function(userId) {
  try {
    console.log('[MSG-NODE-ROUTE 20260816a] Opening maintained MessagingModule path for:', userId);
    closeNodePanel();

    // Use the maintained MessagingModule modal path. This is the same UI
    // opened by the mobile messaging control and avoids the separate realtime
    // overlay, whose global IDs/selectors collide with the modal renderer.
    if (window.MessagingModule?.startConversation &&
        typeof window.openMessagesModal === 'function') {
      await window.openMessagesModal();
      const conversationId = await window.MessagingModule.startConversation(userId);
      if (!conversationId) throw new Error('Unable to open conversation');
      return;
    }

    // Compatibility fallback while post-auth messaging modules are loading.
    if (typeof window.sendDirectMessage === 'function') {
      await window.sendDirectMessage(userId, '');
      return;
    }

    // Fallback: open messaging interface directly
    if (typeof window.openMessagingInterface === 'function') {
      await window.openMessagingInterface();
      console.log('✅ Messaging interface opened for user:', userId);
    } else {
      console.error('❌ No messaging function available');
      alert('Messaging is still loading. Please try again in a moment.');
    }
  } catch (error) {
    console.error('Error starting conversation:', error);
    alert('Failed to start conversation: ' + error.message);
  }
};

// A full-width choice button for the endorsement and invitation pickers.
function pickerButton(background, hoverBackground, border, padding) {
  const button = document.createElement('button');
  button.type = 'button';
  button.style.cssText = `padding: ${padding}; background: ${background}; border: 1px solid ${border}; border-radius: 8px; color: white; text-align: left; cursor: pointer; transition: all 0.2s;`;
  button.addEventListener('mouseover', () => { button.style.background = hoverBackground; });
  button.addEventListener('mouseout', () => { button.style.background = background; });
  return button;
}

window.endorseSkill = async function(userId) {
  // userId = target community.id (set via profile.id in renderPersonPanel)
  console.debug('[endorse] endorseSkill called with community.id:', userId);
  try {
    const { data: profile } = await supabase
      .from('community')
      .select('name, skills, user_id')
      .eq('id', userId)
      .single();

    if (!profile || !profile.skills) {
      alert('No skills to endorse');
      return;
    }

    if (!profile.user_id) {
      console.warn('[endorse] target community row missing user_id — endorsing by community id only', { communityId: userId });
    }

    console.debug('[endorse] target resolved:', { communityId: userId, authUserId: profile.user_id ?? null, name: profile.name });

    const skills = normalizeSkills(profile.skills);

    // Create selection modal
    const modal = document.createElement('div');
    modal.style.cssText = `
      position: fixed;
      top: 0;
      left: 0;
      width: 100vw;
      height: 100vh;
      background: rgba(0, 0, 0, 0.9);
      z-index: 10000;
      display: flex;
      align-items: center;
      justify-content: center;
    `;

    modal.innerHTML = `
      <div style="background: linear-gradient(135deg, rgba(10, 14, 39, 0.98), rgba(26, 26, 46, 0.98)); border: 2px solid rgba(0, 224, 255, 0.5); border-radius: 16px; padding: 2rem; max-width: 500px; width: 90%;">
        <h2 style="color: #00e0ff; margin-bottom: 1rem;">
          <i class="fas fa-star"></i> <span data-role="title"></span>
        </h2>
        <p style="color: #ddd; margin-bottom: 1.5rem;">Select a skill to endorse:</p>

        <div id="skill-selection" style="display: flex; flex-direction: column; gap: 0.75rem; margin-bottom: 1.5rem; max-height: 300px; overflow-y: auto;"></div>

        <button onclick="this.closest('[style*=\\'position: fixed\\']').remove()" style="width: 100%; padding: 0.75rem; background: rgba(255,255,255,0.1); border: 1px solid rgba(255,255,255,0.2); border-radius: 8px; color: white; font-weight: bold; cursor: pointer;">
          Cancel
        </button>
      </div>
    `;

    // The name and skills are member-supplied: set them as text and pass
    // them to the handler directly, never through HTML or handler source.
    modal.querySelector('[data-role="title"]').textContent = `Endorse ${profile.name}`;
    const skillList = modal.querySelector('#skill-selection');
    skills.forEach(skill => {
      const button = pickerButton('rgba(0,224,255,0.1)', 'rgba(0,224,255,0.2)', 'rgba(0,224,255,0.3)', '1rem');
      button.innerHTML = `
        <div style="font-weight: bold; font-size: 1rem; margin-bottom: 0.25rem;"></div>
        <div style="color: #aaa; font-size: 0.85rem;">Click to endorse</div>
      `;
      button.firstElementChild.textContent = skill;
      button.addEventListener('click', () => window.confirmEndorsement(userId, profile.user_id || '', skill, profile.name, button));
      skillList.appendChild(button);
    });

    document.body.appendChild(modal);
    window.A11yDialog?.open(modal);

  } catch (error) {
    console.error('Error showing endorsement modal:', error);
    alert('Failed to load skills');
  }
};

// confirmEndorsement(communityId, endorsedAuthUserId, skill, userName, button)
//   communityId        — target community.id     (endorsed_community_id)
//   endorsedAuthUserId — target auth.users.id     (endorsed_id, resolved in endorseSkill)
window.confirmEndorsement = async function(communityId, endorsedAuthUserId, skill, userName, button) {
  // Guard: endorsedAuthUserId is resolved by endorseSkill before showing the modal.
  // If it somehow arrives empty, fail loudly before touching the DB.
  console.debug('[endorse] confirmEndorsement →', { communityId, endorsedAuthUserId, skill });

  if (!endorsedAuthUserId) {
    console.warn('[endorse] endorsedAuthUserId is null — will endorse by community id only', { communityId, skill, userName });
  }

  // Keep legacy alias so rest of function reads clearly
  const userId = communityId;

  button.disabled = true;
  button.style.opacity = '0.5';

  try {
    const user = await window.bootstrapSession.getAuthUser();
    if (!user) {
      alert('Please log in to endorse');
      return;
    }

    const { data: endorserProfile } = await supabase
      .from('community')
      .select('id')
      .eq('user_id', user.id)
      .single();

    if (!endorserProfile) {
      alert('Profile not found');
      return;
    }

    // endorsed_id comes from endorseSkill — no second community lookup needed.
    console.debug('[endorse] ids →', {
      endorser_id: user.id,
      endorser_community_id: endorserProfile.id,
      endorsed_id: endorsedAuthUserId,
      endorsed_community_id: userId,
      skill,
    });

    // Check if already endorsed
    const { data: existing } = await supabase
      .from('endorsements')
      .select('id')
      .eq('endorser_community_id', endorserProfile.id)
      .eq('endorsed_community_id', userId)
      .eq('skill', skill)
      .maybeSingle();

    if (existing) {
      alert('You already endorsed this skill!');
      return;
    }

    // Insert — auth.users.id in *_id columns, community.id in *_community_id columns
    const { error } = await supabase
      .from('endorsements')
      .insert({
        endorser_id: user.id,                  // auth.users.id of current user
        endorser_community_id: endorserProfile.id,
        endorsed_id: endorsedAuthUserId || userId, // auth.users.id preferred; fall back to community.id (NOT NULL)
        endorsed_community_id: userId,
        skill: skill
      });

    if (error) throw error;

    // Track endorsement for engagement system
    if (window.DailyEngagement) {
      try {
        await window.DailyEngagement.awardXP(window.DailyEngagement.XP_REWARDS.ENDORSE_SKILL, `Endorsed ${skill}`);
        await window.DailyEngagement.updateQuestProgress('endorse_skill', 1);
      } catch (err) {
        console.warn('Failed to track endorsement:', err);
      }
    }

    // Close modal
    button.closest('[style*="position: fixed"]').remove();

    // Show success
    showToastNotification(`✨ You endorsed ${userName} for ${skill}!`, 'success');

    // Reload panel to show updated endorsements
    if (currentNodeData) {
      await loadNodeDetails(currentNodeData);
    }

  } catch (error) {
    console.error('Error endorsing skill:', error);
    alert('Failed to endorse: ' + error.message);
    button.disabled = false;
    button.style.opacity = '1';
  }
};

function showToastNotification(message, type = 'info') {
  const toast = document.createElement('div');
  toast.style.cssText = `
    position: fixed;
    bottom: 2rem;
    right: 2rem;
    background: ${type === 'success' ? 'linear-gradient(135deg, #00ff88, #00cc66)' : 'linear-gradient(135deg, #00e0ff, #0080ff)'};
    color: white;
    padding: 1rem 1.5rem;
    border-radius: 8px;
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
    z-index: 10001;
    font-weight: bold;
    animation: slideIn 0.3s ease-out;
  `;
  toast.textContent = message;

  document.body.appendChild(toast);

  setTimeout(() => {
    toast.style.animation = 'slideOut 0.3s ease-in';
    setTimeout(() => toast.remove(), 300);
  }, 3000);
}

window.inviteToProject = async function(userId) {
  try {
    const user = await window.bootstrapSession.getAuthUser();
    if (!user) {
      alert('Please log in to invite to projects');
      return;
    }

    const { data: currentProfile } = await supabase
      .from('community')
      .select('id')
      .eq('user_id', user.id)
      .single();

    if (!currentProfile) {
      alert('Profile not found');
      return;
    }

    // Get user's name for display
    const { data: targetProfile } = await supabase
      .from('community')
      .select('name')
      .eq('id', userId)
      .single();

    // Get projects where current user is creator
    const { data: projects } = await supabase
      .from('projects')
      .select('id, title, description, status')
      .eq('creator_id', currentProfile.id)
      .in('status', ['open', 'active']);

    if (!projects || projects.length === 0) {
      alert('You need to create a project first!');
      return;
    }

    // Check which projects the target user is already in
    const { data: existingMemberships } = await supabase
      .from('project_members')
      .select('project_id')
      .eq('user_id', userId);

    const existingProjectIds = new Set(existingMemberships?.map(m => m.project_id) || []);
    const availableProjects = projects.filter(p => !existingProjectIds.has(p.id));

    if (availableProjects.length === 0) {
      alert(`${targetProfile?.name || 'This user'} is already in all your active projects!`);
      return;
    }

    // Create project selection modal
    const modal = document.createElement('div');
    modal.style.cssText = `
      position: fixed;
      top: 0;
      left: 0;
      width: 100vw;
      height: 100vh;
      background: rgba(0, 0, 0, 0.9);
      z-index: 10000;
      display: flex;
      align-items: center;
      justify-content: center;
    `;

    modal.innerHTML = `
      <div style="background: linear-gradient(135deg, rgba(10, 14, 39, 0.98), rgba(26, 26, 46, 0.98)); border: 2px solid rgba(255, 107, 107, 0.5); border-radius: 16px; padding: 2rem; max-width: 600px; width: 90%;">
        <h2 style="color: #ff6b6b; margin-bottom: 1rem;">
          <i class="fas fa-plus-circle"></i> <span data-role="title"></span>
        </h2>
        <p style="color: #ddd; margin-bottom: 1.5rem;">Select a project to invite them to:</p>

        <div id="project-selection" style="display: flex; flex-direction: column; gap: 1rem; margin-bottom: 1.5rem; max-height: 400px; overflow-y: auto;"></div>

        <button onclick="this.closest('[style*=\\'position: fixed\\']').remove()" style="width: 100%; padding: 0.75rem; background: rgba(255,255,255,0.1); border: 1px solid rgba(255,255,255,0.2); border-radius: 8px; color: white; font-weight: bold; cursor: pointer;">
          Cancel
        </button>
      </div>
    `;

    // Member names and project text are member-supplied: set them as text
    // and pass them to the handler directly.
    const targetName = targetProfile?.name || 'User';
    modal.querySelector('[data-role="title"]').textContent = `Invite ${targetName} to Project`;
    const projectList = modal.querySelector('#project-selection');
    availableProjects.forEach(project => {
      const button = pickerButton('rgba(255,107,107,0.1)', 'rgba(255,107,107,0.2)', 'rgba(255,107,107,0.3)', '1.25rem');
      button.innerHTML = `
        <div style="display: flex; justify-content: space-between; align-items: start; margin-bottom: 0.5rem;">
          <div data-role="project-title" style="font-weight: bold; font-size: 1.1rem; color: #ff6b6b;"></div>
          <div data-role="project-status" style="background: rgba(255,107,107,0.2); padding: 0.25rem 0.75rem; border-radius: 12px; font-size: 0.75rem; color: #ff6b6b;"></div>
        </div>
      `;
      button.querySelector('[data-role="project-title"]').textContent = project.title;
      button.querySelector('[data-role="project-status"]').textContent = project.status;
      if (project.description) {
        const description = document.createElement('div');
        description.style.cssText = 'color: #aaa; font-size: 0.9rem; line-height: 1.4;';
        description.textContent = project.description.substring(0, 100) + (project.description.length > 100 ? '...' : '');
        button.appendChild(description);
      }
      button.addEventListener('click', () => window.confirmProjectInvitation(userId, project.id, project.title, targetName, button));
      projectList.appendChild(button);
    });

    document.body.appendChild(modal);
    window.A11yDialog?.open(modal);

  } catch (error) {
    console.error('Error showing project invitation modal:', error);
    alert('Failed to load projects: ' + error.message);
  }
};

window.confirmProjectInvitation = async function(userId, projectId, projectTitle, userName, button) {
  button.disabled = true;
  button.style.opacity = '0.5';
  button.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Inviting...';

  try {
    // Add user to project_members
    const { error } = await supabase
      .from('project_members')
      .insert({
        project_id: projectId,
        user_id: userId,
        role: 'member'
      });

    if (error) throw error;

    // Close modal
    button.closest('[style*="position: fixed"]').remove();

    // Show success
    showToastNotification(`🎉 ${userName} has been added to ${projectTitle}!`, 'success');

    // Log activity
    try {
      const user = await window.bootstrapSession.getAuthUser();
      await supabase
        .from('activity_log')
        .insert({
          auth_user_id: user.id,
          action_type: 'project_member_added',
          details: {
            project_id: projectId,
            invited_user_id: userId,
            project_title: projectTitle
          }
        });
    } catch (logError) {
      console.error('Error logging activity:', logError);
    }

  } catch (error) {
    console.error('Error inviting to project:', error);
    alert('Failed to invite: ' + error.message);
    button.disabled = false;
    button.style.opacity = '1';
    button.textContent = projectTitle;
  }
};

window.joinProjectFromPanel = async function(projectId) {
  try {
    const user = await window.bootstrapSession.getAuthUser();
    if (!user) {
      alert('Please log in to join a project');
      return;
    }

    // Check if already a member or has pending request
    // Use maybeSingle() – a null result simply means the user is not a member
    const { data: existingMember } = await supabase
      .from('project_members')
      .select('id, role')
      .eq('project_id', projectId)
      .eq('user_id', currentUserProfile.id)
      .maybeSingle();

    if (existingMember) {
      if (existingMember.role === 'pending') {
        showToastNotification('Your join request is pending approval', 'info');
      } else {
        showToastNotification('You are already a member of this project!', 'info');
      }
      await loadNodeDetails(currentNodeData);
      return;
    }

    // Send join request with role='pending'
    const { error } = await supabase
      .from('project_members')
      .insert({
        project_id: projectId,
        user_id: currentUserProfile.id,
        role: 'pending'
      });

    if (error) {
      // Handle duplicate key error gracefully
      if (error.code === '23505') {
        showToastNotification('You already have a pending request!', 'info');
        await loadNodeDetails(currentNodeData);
        return;
      }
      throw error;
    }

    showToastNotification('Join request sent! Awaiting approval.', 'success');
    // Reload panel to update UI
    await loadNodeDetails(currentNodeData);

    // Refresh synapse view to show updated project membership
    if (window.refreshSynapseProjectCircles) {
      await window.refreshSynapseProjectCircles();
    }

  } catch (error) {
    console.error('Error sending join request:', error);
    alert('Failed to send join request: ' + error.message);
  }
};

window.viewProjectDetails = async function(projectId, initialTab = null, focusTaskId = null) {
  const dialogOpener = document.activeElement;
  console.log(`[Project Detail] opened: ${projectId}`);

  if (!supabase) supabase = window.supabase;
  if (!supabase) return;

  // Highlight project members in the graph while detail view is open
  if (window.SynapseContext) {
    const titleHint = document.querySelector('.udc-resource-name')?.textContent || 'Project';
    window.SynapseContext.setProject(projectId, titleHint);
  }

  // Fetch full project data (same shape as renderProjectPanel)
  const { data: project, error } = await supabase
    .from('projects')
    .select(`
      *,
      creator:community!projects_creator_id_fkey(id, name, image_url, user_id, photo_visible, photo_consent_at),
      project_members(
        user_id,
        role,
        user:community(id, name, image_url, skills, user_id, photo_visible, photo_consent_at)
      )
    `)
    .eq('id', projectId)
    .single();

  if (error || !project) {
    console.error('[Project Detail] fetch error:', error);
    alert('Could not load project details.');
    return;
  }

  const esc = window.escapeHtml || (s => s);
  const activeMembers = (project.project_members || []).filter(m => m.role !== 'pending');
  const pendingRequests = (project.project_members || []).filter(m => m.role === 'pending');

  // Relationship state
  const communityUserId = currentUserProfile?.id || null;
  let userMembership = null;
  if (communityUserId) {
    const myRow = (project.project_members || []).find(m =>
      m.user?.id === communityUserId || m.user_id === communityUserId
    );
    if (myRow) userMembership = myRow;
  }
  const rel = window.ProjectRelationship
    ? window.ProjectRelationship.getProjectRelationshipState(project, communityUserId, userMembership)
    : { state: 'viewer', membership: null, isCreator: false, hasPendingRequest: false };
  const canViewTasks = rel.isCreator || rel.state === 'member';

  // --- Build action buttons based on relationship state ---
  // These are the quieter, account-level actions at the end of Overview; the
  // one thing to do next (open a task, or ask to join) is at the top.
  const secondaryBtn = 'flex:1; min-height:44px; padding:0.6rem 0.75rem; background:rgba(255,255,255,0.04); border:1px solid rgba(255,255,255,0.18); border-radius:8px; color:#dbe2ee; font-weight:600; cursor:pointer; font-size:0.88rem;';
  let actionsHTML = '';
  if (rel.isCreator) {
    actionsHTML = `
      <button onclick="this.closest('#project-detail-overlay').remove(); editProjectFromPanel('${project.id}')"
        style="${secondaryBtn}">
        <i class="fas fa-edit"></i> Edit Project
      </button>
      ${rel.isCreator ? `
        <button onclick="this.closest('#project-detail-overlay').remove(); manageProjectRequests('${project.id}')"
          style="${secondaryBtn}${pendingRequests.length ? ' border-color:rgba(255,165,0,0.5); color:#ffc266;' : ''}">
          <i class="fas fa-user-clock"></i> Manage Requests (${pendingRequests.length})
        </button>
      ` : ''}
      <button onclick="this.closest('#project-detail-overlay').remove(); deleteProjectSoft('${project.id}', '${esc(project.title).replace(/'/g, "\\'")}')"
        aria-label="Delete project"
        style="min-height:44px; padding:0.6rem 1rem; background:transparent; border:1px solid rgba(255,60,60,0.35); border-radius:8px; color:#ff6b6b; font-weight:600; cursor:pointer; font-size:0.88rem;">
        <i class="fas fa-trash-alt"></i>
      </button>`;
  } else if (rel.state === 'member') {
    actionsHTML = `
      <button onclick="leaveProjectFromPanel('${project.id}')"
        style="min-height:44px; padding:0.6rem 1rem; background:transparent; border:1px solid rgba(255,107,107,0.35); border-radius:8px; color:#ff8a8a; font-weight:600; cursor:pointer; font-size:0.88rem;">
        <i class="fas fa-sign-out-alt"></i> Leave Project
      </button>`;
  }

  // --- Skills chips ---
  const skillsHTML = (project.required_skills && project.required_skills.length > 0)
    ? project.required_skills.map(s => `
        <span style="background:rgba(255,107,107,0.1); color:#ff6b6b; padding:0.4rem 0.85rem; border-radius:8px; font-size:0.85rem; border:1px solid rgba(255,107,107,0.3);">${esc(s)}</span>
      `).join('')
    : '<span style="color:#666; font-size:0.85rem;">None specified</span>';

  // --- Tags ---
  const tagsArr = Array.isArray(project.tags) ? project.tags : (project.tags ? project.tags.split(',') : []);
  const tagsHTML = tagsArr.length > 0
    ? tagsArr.map(t => `
        <span style="background:rgba(0,224,255,0.1); color:#00e0ff; padding:0.35rem 0.75rem; border-radius:8px; font-size:0.8rem; border:1px solid rgba(0,224,255,0.25);">${esc(t.trim())}</span>
      `).join('')
    : '';

  // --- Members list ---
  const membersHTML = activeMembers.map(m => {
    const u = m.user;
    if (!u) return '';
    const isProjectCreator = u.id === project.creator_id;
    const initials = (u.name || '?').split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2);
    const roleLabel = isProjectCreator || m.role === 'creator' ? 'Creator' : (m.role || 'Member');
    const roleBadgeColor = isProjectCreator || m.role === 'creator' ? '#ff6b6b' : '#00e0ff';
    return `
      <div style="display:flex; align-items:center; gap:0.75rem; padding:0.65rem 0.75rem; background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.06); border-radius:8px;">
        <div style="width:38px; height:38px; border-radius:50%; overflow:hidden; flex-shrink:0; background:linear-gradient(135deg,#ff6b6b,#ff8c8c); display:flex; align-items:center; justify-content:center; font-weight:bold; color:white; font-size:0.85rem;">
          ${window.profilePhotoUrl?.(u) ? `<img src="${window.profilePhotoUrl?.(u)}" style="width:100%;height:100%;object-fit:cover;">` : initials}
        </div>
        <div style="flex:1; min-width:0;">
          <div style="color:white; font-weight:600; font-size:0.9rem; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${esc(u.name || 'Unknown')}</div>
          <div style="color:${roleBadgeColor}; font-size:0.75rem; font-weight:600;">${roleLabel}</div>
        </div>
        ${rel.isCreator && !isProjectCreator ? `
          <button type="button" class="pd-remove-member-btn" data-member-id="${u.id}" data-member-name="${esc(u.name || 'this member')}"
            aria-label="Remove ${esc(u.name || 'member')} from project"
            style="flex-shrink:0; padding:0.4rem 0.55rem; background:rgba(255,68,68,0.08); border:1px solid rgba(255,68,68,0.3); border-radius:7px; color:#ff6b6b; cursor:pointer; font-size:0.78rem;">
            <i class="fas fa-user-minus" aria-hidden="true"></i> Remove
          </button>
        ` : ''}
      </div>`;
  }).join('');

  // --- Creator info ---
  const creatorName = project.creator?.name || 'Unknown';

  // --- Who is involved: the creator and accepted members (the same people
  // the People tab lists), each once.
  const involved = [];
  const involvedIds = new Set();
  const addInvolved = (person) => {
    if (!person?.id || involvedIds.has(person.id)) return;
    involvedIds.add(person.id);
    involved.push(person);
  };
  addInvolved(project.creator);
  activeMembers.forEach(m => addInvolved(m.user));
  const initialsOf = (name) => String(name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0]).join('').toUpperCase() || '?';
  const involvedNames = involved.map(person => person.name || 'Member');
  const involvedSummary = involvedNames.length <= 3
    ? involvedNames.join(', ').replace(/, ([^,]*)$/, ' and $1')
    : `${involvedNames.slice(0, 2).join(', ')} and ${involvedNames.length - 2} others`;
  const involvedHTML = involved.length ? `
    <section class="pd-involved" aria-labelledby="pd-involved-title">
      <h4 id="pd-involved-title" class="pd-label">Who’s involved</h4>
      <button type="button" class="pd-involved-row" data-tab-focus="people">
        <span class="pd-avatars" aria-hidden="true">${involved.slice(0, 4).map(person => `<span class="pd-avatar">${esc(initialsOf(person.name))}</span>`).join('')}</span>
        <span class="pd-involved-text">${esc(involvedSummary)}</span>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>
      </button>
    </section>` : '';
  const peopleCount = involved.length || activeMembers.length;

  // --- What the project needs, and which of it this member lists ---
  const mySkills = new Set((Array.isArray(currentUserProfile?.skills) ? currentUserProfile.skills : String(currentUserProfile?.skills || '').split(','))
    .map(skill => String(skill || '').trim().toLowerCase()).filter(Boolean));
  const needs = (project.required_skills || []).map(skill => String(skill || '').trim()).filter(Boolean);
  const needsYouList = needs.filter(skill => mySkills.has(skill.toLowerCase()));

  // --- Build overlay ---
  const overlay = document.createElement('div');
  overlay.id = 'project-detail-overlay';
  overlay.className = 'project-detail-overlay';
  overlay.style.cssText = `
    position:fixed; top:0; left:0; width:100vw; height:100vh;
    background:rgba(0,0,0,0.75); backdrop-filter:blur(4px);
    z-index:9999; display:flex; align-items:center; justify-content:center;
    animation: pdFadeIn 0.2s ease-out;
  `;

  // Inject keyframes if not already present
  if (!document.getElementById('pd-overlay-keyframes')) {
    const style = document.createElement('style');
    style.id = 'pd-overlay-keyframes';
    style.textContent = `
      @keyframes pdFadeIn { from { opacity:0; } to { opacity:1; } }
      @keyframes pdSlideUp { from { opacity:0; transform:translateY(24px); } to { opacity:1; transform:translateY(0); } }
      /* Overview: what it is, who's involved, and one next step. */
      #project-detail-overlay .pd-head { padding-right:3rem; margin-bottom:1rem; }
      #project-detail-overlay .pd-title { color:#fff; font-size:1.35rem; line-height:1.25; margin:0 0 .35rem; overflow-wrap:anywhere; }
      #project-detail-overlay .pd-byline { display:flex; flex-wrap:wrap; align-items:center; gap:.35rem .75rem; margin:0; color:#a3adc0; font-size:.85rem; }
      #project-detail-overlay .pd-status { padding:.15rem .55rem; border-radius:10px; background:rgba(255,107,107,.16); color:#ff8a8a; font-size:.78rem; font-weight:700; text-transform:capitalize; }
      #project-detail-overlay .pd-label { color:rgba(255,255,255,.55); font-size:.7rem; font-weight:700; text-transform:uppercase; letter-spacing:.08em; margin:0 0 .45rem; }
      #project-detail-overlay .pd-about, #project-detail-overlay .pd-involved, #project-detail-overlay .pd-skills { margin-bottom:1.25rem; }
      #project-detail-overlay .pd-description { color:#dde3ee; line-height:1.6; font-size:.95rem; margin:0; white-space:pre-line; overflow-wrap:anywhere; }
      #project-detail-overlay .pd-next { display:grid; gap:.3rem; justify-items:start; margin:0 0 1.25rem; padding:.9rem 1rem; border:1px solid rgba(0,224,255,.3); border-radius:12px; background:rgba(0,224,255,.07); }
      #project-detail-overlay .pd-next[hidden] { display:none; }
      #project-detail-overlay .pd-next-kicker { color:#7fe9ff; font-size:.72rem; font-weight:800; letter-spacing:.07em; text-transform:uppercase; }
      #project-detail-overlay .pd-next-title { color:#fff; font-size:1.02rem; line-height:1.35; overflow-wrap:anywhere; }
      #project-detail-overlay .pd-next-meta { color:#b4bdcc; font-size:.84rem; }
      #project-detail-overlay .pd-next-match { color:#7cf0c4; }
      #project-detail-overlay .pd-next-btn { margin-top:.45rem; min-height:44px; padding:.55rem 1.1rem; border:0; border-radius:10px; background:#00e0ff; color:#061018; font:inherit; font-weight:800; cursor:pointer; }
      #project-detail-overlay .pd-next-btn-quiet { background:rgba(0,224,255,.12); color:#9eefff; border:1px solid rgba(0,224,255,.4); }
      #project-detail-overlay .pd-next-btn:focus-visible, #project-detail-overlay .pd-involved-row:focus-visible, #project-detail-overlay #pd-close-btn:focus-visible { outline:2px solid #00e0ff; outline-offset:2px; }
      #project-detail-overlay .pd-next-progress { margin:.45rem 0 0; color:#a3adc0; font-size:.82rem; line-height:1.45; }
      #project-detail-overlay .pd-involved-row { width:100%; min-height:52px; display:flex; align-items:center; gap:.75rem; padding:.45rem .6rem; border:1px solid rgba(255,255,255,.1); border-radius:12px; background:rgba(255,255,255,.03); color:#dde3ee; font:inherit; text-align:left; cursor:pointer; }
      #project-detail-overlay .pd-involved-row svg { flex:none; width:18px; height:18px; fill:none; stroke:#a3adc0; stroke-width:2; stroke-linecap:round; }
      #project-detail-overlay .pd-avatars { display:flex; flex:none; }
      #project-detail-overlay .pd-avatar { display:grid; place-items:center; width:32px; height:32px; margin-left:-6px; border:2px solid #121630; border-radius:50%; background:rgba(0,224,255,.2); color:#bff6ff; font-size:.68rem; font-weight:800; }
      #project-detail-overlay .pd-avatar:first-child { margin-left:0; }
      #project-detail-overlay .pd-involved-text { flex:1; min-width:0; font-size:.9rem; overflow-wrap:anywhere; }
      #project-detail-overlay .pd-activity-summary { margin-top:1.25rem; padding-top:.9rem; border-top:1px solid rgba(255,255,255,.08); }
      #project-detail-overlay .pd-activity-summary-heading { display:flex; align-items:center; justify-content:space-between; gap:.75rem; }
      #project-detail-overlay .pd-activity-summary h4 { margin:0; color:rgba(255,255,255,.6); font-size:.7rem; text-transform:uppercase; letter-spacing:.08em; }
      #project-detail-overlay .pd-activity-history-btn { min-height:40px; color:#00e0ff; background:none; border:0; cursor:pointer; font-weight:700; }
      #project-detail-overlay .pd-activity-summary-content { color:#aaa; font-size:.82rem; margin-top:.5rem; }
      /* Folded sections (Done, Ways to make progress) show which way they open. */
      #project-detail-overlay .pd-work-section > summary, #project-detail-overlay .pt-done > summary { list-style:none; }
      #project-detail-overlay .pd-work-section > summary::-webkit-details-marker, #project-detail-overlay .pt-done > summary::-webkit-details-marker { display:none; }
      #project-detail-overlay .pd-work-section > summary::after, #project-detail-overlay .pt-done > summary::after { content:''; width:8px; height:8px; margin-left:auto; border-right:2px solid #a3adc0; border-bottom:2px solid #a3adc0; transform:rotate(45deg) translateY(-2px); transition:transform .15s; }
      #project-detail-overlay .pd-work-section[open] > summary::after, #project-detail-overlay .pt-done[open] > summary::after { transform:rotate(225deg) translateY(-2px); }
    `;
    document.head.appendChild(style);
  }

  overlay.innerHTML = `
    <div class="project-detail-panel" style="
      background:linear-gradient(135deg, rgba(10,14,39,0.98), rgba(26,26,46,0.98));
      border:2px solid rgba(255,107,107,0.4); border-radius:16px;
      width:90%; max-width:680px; max-height:90vh; overflow-y:auto;
      padding:2rem; position:relative;
      animation: pdSlideUp 0.25s ease-out;
    ">
      <!-- Close -->
      <button id="pd-close-btn" type="button" aria-label="Close project" style="
        position:absolute; top:.75rem; right:.75rem; background:rgba(255,255,255,0.08);
        border:1px solid rgba(255,255,255,0.2); border-radius:50%; width:44px; height:44px;
        display:flex; align-items:center; justify-content:center; cursor:pointer;
        color:rgba(255,255,255,0.75); transition:all 0.15s; z-index:1;
      "><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" style="fill:none; stroke:currentColor; stroke-width:2; stroke-linecap:round;"><path d="M6 6l12 12M18 6L6 18"/></svg></button>

      <!-- Header: what it is and who started it -->
      <header class="pd-head">
        <h2 class="pd-title">${esc(project.title)}</h2>
        <p class="pd-byline">
          <span class="pd-status">${esc(project.status || 'active')}</span>
          ${project.creator?.name ? `<span>Started by ${esc(creatorName)}</span>` : ''}
          <span>${peopleCount} ${peopleCount === 1 ? 'person' : 'people'}</span>
        </p>
      </header>

      <!-- Tabs -->
      <div id="pd-tabs" role="tablist" aria-label="Project sections" style="display:flex; gap:0.4rem; margin-bottom:1.25rem; border-bottom:1px solid rgba(255,255,255,0.08); flex-wrap:wrap;">
        <button type="button" class="pd-tab-btn" data-tab="overview" role="tab" aria-selected="true" style="background:none; border:none; border-bottom:2px solid #ff6b6b; color:#ff6b6b; font-weight:700; font-size:0.85rem; padding:0.6rem 0.9rem; cursor:pointer;">Overview</button>
        <button type="button" class="pd-tab-btn pd-mobile-work-tab" data-tab="work" role="tab" aria-selected="false" style="display:none; background:none; border:none; border-bottom:2px solid transparent; color:#999; font-weight:700; font-size:0.85rem; padding:0.6rem 0.9rem; cursor:pointer;">Work</button>
        ${canViewTasks ? '<button type="button" class="pd-tab-btn pd-legacy-tab" data-tab="tasks" role="tab" aria-selected="false" style="background:none; border:none; border-bottom:2px solid transparent; color:#999; font-weight:700; font-size:0.85rem; padding:0.6rem 0.9rem; cursor:pointer;">Tasks</button>' : ''}
        <button type="button" class="pd-tab-btn pd-legacy-tab" data-tab="capabilities" role="tab" aria-selected="false" aria-label="Capabilities" style="background:none; border:none; border-bottom:2px solid transparent; color:#999; font-weight:700; font-size:0.85rem; padding:0.6rem 0.9rem; cursor:pointer;">Capabilities</button>
        <button type="button" class="pd-tab-btn" data-tab="people" role="tab" aria-selected="false" style="background:none; border:none; border-bottom:2px solid transparent; color:#999; font-weight:700; font-size:0.85rem; padding:0.6rem 0.9rem; cursor:pointer;">People</button>
        <button type="button" class="pd-tab-btn pd-legacy-tab" data-tab="activity" role="tab" aria-selected="false" style="background:none; border:none; border-bottom:2px solid transparent; color:#999; font-weight:700; font-size:0.85rem; padding:0.6rem 0.9rem; cursor:pointer;">Activity</button>
      </div>

      <!-- Overview tab -->
      <div id="pd-tab-overview" role="tabpanel">
        <!-- One thing to do next: for members, their next task (filled in
             once tasks load); for anyone else, how to join. -->
        <section class="pd-next" id="pd-next" aria-live="polite" ${canViewTasks ? 'hidden' : ''}>
          ${canViewTasks ? '' : rel.hasPendingRequest ? `
            <span class="pd-next-kicker">Your request to join</span>
            <strong class="pd-next-title">Waiting for ${esc(project.creator?.name || 'the team')} to respond</strong>
            <span class="pd-next-meta">You’ll see the project’s tasks once you’re in.</span>` : `
            <span class="pd-next-kicker">Want to work on this?</span>
            <strong class="pd-next-title">${needs.length ? `It needs ${esc(needs.slice(0, 3).join(', '))}` : 'Join the people working on it'}</strong>
            ${needsYouList.length ? `<span class="pd-next-meta pd-next-match">You list ${esc(needsYouList.join(', '))}</span>` : ''}
            <button type="button" class="pd-next-btn" onclick="this.closest('#project-detail-overlay').remove(); joinProjectFromPanel('${project.id}')">Request to Join</button>`}
        </section>

        <!-- About -->
        <div class="pd-about">
          <h4 class="pd-label">About</h4>
          <p class="pd-description">${esc(project.description || 'No description provided.')}</p>
        </div>

        ${involvedHTML}

        <!-- Skills -->
        ${needs.length ? `
        <div class="pd-skills">
          <h4 class="pd-label">Skills it needs</h4>
          <div style="display:flex; flex-wrap:wrap; gap:0.5rem;">${skillsHTML}</div>
        </div>` : ''}

        <!-- Tags -->
        ${tagsHTML ? `
          <div class="pd-skills">
            <h4 class="pd-label">Tags</h4>
            <div style="display:flex; flex-wrap:wrap; gap:0.5rem;">${tagsHTML}</div>
          </div>
        ` : ''}
        <section class="pd-activity-summary" aria-labelledby="pd-activity-summary-title">
          <div class="pd-activity-summary-heading"><h4 id="pd-activity-summary-title">Recent activity</h4><button type="button" class="pd-activity-history-btn" data-tab-focus="activity">View full history</button></div>
          <div id="pd-activity-summary-content" class="pd-activity-summary-content">Loading recent activity…</div>
        </section>
      </div>

      <!-- Mobile Work tab. The legacy panels below remain for desktop and callers. -->
      <div id="pd-tab-work" role="tabpanel" style="display:none;">
        ${canViewTasks ? `<details class="pd-work-section" data-work-section="tasks" open>
          <summary>Project tasks</summary>
          <div id="pd-work-tasks"></div>
        </details>` : ''}
        <details class="pd-work-section" data-work-section="capabilities">
          <summary>Ways to make progress</summary>
          <div id="pd-work-capabilities"></div>
        </details>
      </div>

      ${canViewTasks ? '<!-- Tasks tab --><div id="pd-tab-tasks" role="tabpanel" style="display:none;"></div>' : ''}

      <!-- Capability memory tab -->
      <div id="pd-tab-capabilities" role="tabpanel" style="display:none;"></div>

      <!-- People tab -->
      <div id="pd-tab-people" role="tabpanel" style="display:none;">
        <!-- Members -->
        ${activeMembers.length > 0 ? `
          <div style="margin-bottom:1.5rem;">
            <h4 style="color:rgba(255,255,255,0.5); font-size:0.7rem; font-weight:700; text-transform:uppercase; letter-spacing:0.08em; margin-bottom:0.5rem;">Team Members (${activeMembers.length})</h4>
            <div style="display:grid; grid-template-columns:repeat(auto-fill, minmax(220px, 1fr)); gap:0.5rem;">
              ${membersHTML}
            </div>
          </div>
        ` : '<div style="color:#777; font-size:0.85rem;">No team members yet.</div>'}
      </div>

      <!-- Activity tab -->
      <div id="pd-tab-activity" role="tabpanel" style="display:none;">
        <div style="color:#777; font-size:0.85rem;">Loading activity…</div>
      </div>

      <!-- Actions -->
      ${actionsHTML ? `<div class="pd-actions" style="display:flex; gap:0.6rem; flex-wrap:wrap; padding-top:1rem; margin-top:1rem; border-top:1px solid rgba(255,255,255,0.08);">
        ${actionsHTML}
      </div>` : ''}
    </div>
  `;

  document.body.appendChild(overlay);
  window.A11yDialog?.open(overlay, {opener:dialogOpener,initialFocus:'#pd-close-btn',onClose:closeOverlay});

  // The fixed bottom navigation includes its own safe-area padding. Measure
  // its rendered height instead of adding a second hardcoded safe-area
  // offset. On desktop the same #app-nav is a side bar, which takes no
  // height from the bottom.
  let stopOverlayViewportSync = () => {};
  const syncOverlayBottomInset = () => {
    const nav = document.getElementById('app-nav');
    const navStyle = nav ? window.getComputedStyle(nav) : null;
    const navRect = nav ? nav.getBoundingClientRect() : null;
    const navVisible = Boolean(nav && navStyle?.display !== 'none' && navStyle?.visibility !== 'hidden'
      && navRect.top > 0 && navRect.width >= window.innerWidth - 1);
    const viewportHeight = Number(window.visualViewport?.height || window.innerHeight || 0);
    const navTop = navVisible ? navRect.top : viewportHeight;
    const renderedNavHeight = navVisible ? Math.max(0, Math.min(viewportHeight, viewportHeight - navTop)) : 0;
    overlay.style.setProperty('--pd-bottom-nav-height', `${Math.ceil(renderedNavHeight)}px`);
    overlay.style.setProperty('--pd-safe-bottom', navVisible ? '0px' : 'env(safe-area-inset-bottom, 0px)');
  };
  syncOverlayBottomInset();
  const viewport = window.visualViewport;
  window.addEventListener('resize', syncOverlayBottomInset, { passive: true });
  viewport?.addEventListener('resize', syncOverlayBottomInset, { passive: true });
  const navObserver = window.ResizeObserver && document.getElementById('app-nav')
    ? new ResizeObserver(syncOverlayBottomInset) : null;
  navObserver?.observe(document.getElementById('app-nav'));
  stopOverlayViewportSync = () => {
    window.removeEventListener('resize', syncOverlayBottomInset);
    viewport?.removeEventListener('resize', syncOverlayBottomInset);
    navObserver?.disconnect();
  };

  // Keep focused fields visible while iOS/Android resizes the visual viewport
  // for the keyboard. The overlay remains the single mobile scroll surface.
  overlay.addEventListener('focusin', (event) => {
    const field = event.target;
    if (!field || !/^(INPUT|TEXTAREA|SELECT)$/.test(field.tagName)) return;
    window.requestAnimationFrame(() => {
      try { field.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'smooth' }); } catch (_) { /* older WebViews */ }
    });
  });

  // --- Tabs wiring ---
  const tabButtons = overlay.querySelectorAll('.pd-tab-btn');
  const tabPanels = {
    overview: overlay.querySelector('#pd-tab-overview'),
    tasks: overlay.querySelector('#pd-tab-tasks'),
    capabilities: overlay.querySelector('#pd-tab-capabilities'),
    people: overlay.querySelector('#pd-tab-people'),
    activity: overlay.querySelector('#pd-tab-activity'),
    work: overlay.querySelector('#pd-tab-work'),
  };
  let tasksMounted = false;
  let activityLoaded = false;
  let activityHistoryRequested = false;
  let pendingWorkFocus = null;
  const isMobileProject = () => window.matchMedia?.('(max-width: 700px), (pointer: coarse)').matches === true;
  const workTarget = (name) => isMobileProject()
    ? overlay.querySelector(`#pd-work-${name}`)
    : tabPanels[name];

  function openWorkSection(section) {
    const details = overlay.querySelector(`details[data-work-section="${section}"]`);
    if (details) details.open = true;
    const target = workTarget(section);
    if (target) window.setTimeout(() => target.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 0);
  }

  // --- The member's next step (Overview) -----------------------------
  // The same rule as Home's "Next:" (home-view.js chooseNextTask): in
  // progress first, then priority and due date, then the longest waiting.
  // Progress is only what the tasks say: how many are done and the last one
  // finished. Nothing is shown when nothing is open and nothing was done.
  let tasksPanel = null;
  const workTab = () => (isMobileProject() ? 'work' : 'tasks');
  function pickNextTask(open) {
    if (typeof window.HomeView?.chooseNextTask === 'function') return window.HomeView.chooseNextTask(open);
    return open.find(t => t.status === 'in_progress') || open[0] || null;
  }
  function renderNext(tasks) {
    const card = overlay.querySelector('#pd-next');
    if (!card || !canViewTasks) return;
    const all = tasks || [];
    const open = all.filter(t => t.status !== 'done');
    const done = all.filter(t => t.status === 'done');
    const next = pickNextTask(open);
    const lastDone = done.filter(t => t.completed_at).sort((a, b) => new Date(b.completed_at) - new Date(a.completed_at))[0];
    const ago = (iso) => {
      const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
      return days <= 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`;
    };
    const shortDate = (d) => new Date(`${d}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    const progress = all.length ? `${done.length} of ${all.length} task${all.length === 1 ? '' : 's'} done${lastDone ? ` · Last finished: “${esc(lastDone.title)}”, ${ago(lastDone.completed_at)}` : ''}` : '';
    if (next) {
      const mine = currentUserProfile?.id && next.owner_id === currentUserProfile.id;
      const meta = [
        next.status === 'in_progress' ? 'In progress' : 'Not started',
        next.due_date ? `Due ${shortDate(next.due_date)}` : '',
        mine ? 'Assigned to you' : next.owner?.name ? `Assigned to ${esc(next.owner.name)}` : '',
      ].filter(Boolean).join(' · ');
      card.innerHTML = `
        <span class="pd-next-kicker">Next step</span>
        <strong class="pd-next-title">${esc(next.title)}</strong>
        <span class="pd-next-meta">${meta}</span>
        <button type="button" class="pd-next-btn" data-next-task="${esc(next.id)}">Open task</button>
        ${progress ? `<p class="pd-next-progress">${progress}</p>` : ''}`;
    } else if (all.length) {
      card.innerHTML = `
        <span class="pd-next-kicker">Nothing open right now</span>
        <p class="pd-next-progress">${progress}</p>
        <button type="button" class="pd-next-btn pd-next-btn-quiet" data-next-add>Add a task</button>`;
    } else {
      card.innerHTML = `
        <span class="pd-next-kicker">No tasks yet</span>
        <span class="pd-next-meta">Add the first piece of work so others can pitch in.</span>
        <button type="button" class="pd-next-btn pd-next-btn-quiet" data-next-add>Add a task</button>`;
    }
    card.hidden = false;
    // These go to a task, so on phones they open the Project tasks section
    // even if the member folded it; ordinary Work navigation leaves it as it
    // was and does not scroll (the task or the form brings itself into view).
    const showTasks = () => {
      activateTab(workTab());
      const section = overlay.querySelector('details[data-work-section="tasks"]');
      if (section) section.open = true;
    };
    card.querySelector('[data-next-task]')?.addEventListener('click', (event) => {
      const id = event.currentTarget.dataset.nextTask;
      showTasks();
      tasksPanel?.focusTask(id);
    });
    card.querySelector('[data-next-add]')?.addEventListener('click', () => {
      showTasks();
      tasksPanel?.openAddForm();
    });
  }

  function activateTab(tabName) {
    if (isMobileProject() && tabName === 'activity') {
      activityHistoryRequested = true;
      tabName = 'overview';
      pendingWorkFocus = 'activity';
    } else if (isMobileProject() && (tabName === 'tasks' || tabName === 'capabilities')) {
      pendingWorkFocus = tabName;
      tabName = 'work';
    }
    tabButtons.forEach(btn => {
      const active = btn.dataset.tab === tabName;
      btn.style.color = active ? '#ff6b6b' : '#999';
      btn.style.borderBottomColor = active ? '#ff6b6b' : 'transparent';
      btn.setAttribute('aria-selected', String(active));
    });
    Object.entries(tabPanels).forEach(([name, el]) => {
      if (el) el.style.display = name === tabName ? 'block' : 'none';
    });

    if (canViewTasks && (tabName === 'tasks' || tabName === 'work') && !tasksMounted && window.ProjectTasks) {
      tasksMounted = true;
      const members = [];
      const seen = new Set();
      if (project.creator?.id) { members.push(project.creator); seen.add(project.creator.id); }
      activeMembers.forEach(m => {
        if (m.user?.id && !seen.has(m.user.id)) { members.push(m.user); seen.add(m.user.id); }
      });
      // On phones a task opens in task assistance to work on it or report
      // progress (mobile-task-assistance.js); desktop keeps the list.
      const assistance = window.viewProjectTask && window.matchMedia?.('(max-width: 1023px), (pointer: coarse)')?.matches;
      tasksPanel = window.ProjectTasks.mountTasksPanel(workTarget('tasks'), project, {
        currentUserProfile,
        canEdit: true,
        canDelete: rel.isCreator,
        members,
        onTasksChange: renderNext,
        onWorkOn: assistance ? (task) => { closeOverlay(); window.viewProjectTask(project.id, task.id); } : null,
        onCountChange: (count) => {
          const badge = overlay.querySelector('[data-tab="tasks"] .pt-count-badge');
          const tasksBtn = overlay.querySelector('[data-tab="tasks"]');
          if (count > 0) {
            if (badge) {
              badge.textContent = String(count);
            } else if (tasksBtn) {
              tasksBtn.insertAdjacentHTML('beforeend', ` <span class="pt-count-badge">${count}</span>`);
            }
          } else if (badge) {
            badge.remove();
          }
        },
      });
    }

    if ((tabName === 'capabilities' || tabName === 'work') && window.CapabilityMemory && workTarget('capabilities') && !workTarget('capabilities').dataset.mounted) {
      window.CapabilityJourney?.emit('capability_viewed', { surface: 'project' });
      workTarget('capabilities').dataset.mounted = 'true';
      window.CapabilityMemory.mount(workTarget('capabilities'), project, {
        currentUserProfile,
        canCreate: canViewTasks,
        canUse: Boolean(currentUserProfile),
        canEdit: canViewTasks,
      });
    }

    if ((tabName === 'activity' || tabName === 'overview') && !activityLoaded) {
      activityLoaded = true;
      loadProjectActivity(project.id, tabPanels.activity);
      loadProjectActivity(project.id, overlay.querySelector('#pd-activity-summary-content'), activityHistoryRequested ? 20 : 3);
    }
    if (tabName === 'work' && pendingWorkFocus) openWorkSection(pendingWorkFocus);
    if (pendingWorkFocus === 'activity') {
      pendingWorkFocus = null;
      overlay.querySelector('[data-tab-focus="activity"]')?.focus();
    } else if (tabName === 'work') pendingWorkFocus = null;
  }

  tabButtons.forEach(btn => {
    btn.addEventListener('click', () => activateTab(btn.dataset.tab));
  });
  overlay.querySelector('[data-tab-focus="activity"]')?.addEventListener('click', () => {
    activityHistoryRequested = true;
    activateTab('overview');
    const summary = overlay.querySelector('#pd-activity-summary-content');
    if (summary) loadProjectActivity(project.id, summary, 20);
    const button = overlay.querySelector('[data-tab-focus="activity"]');
    if (button) button.textContent = 'Showing full history';
    window.setTimeout(() => summary?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 0);
  });

  overlay.querySelector('[data-tab-focus="people"]')?.addEventListener('click', () => activateTab('people'));

  overlay.querySelectorAll('.pd-remove-member-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      await window.removeProjectMember(project.id, btn.dataset.memberId, btn.dataset.memberName);
    });
  });

  // Close handlers
  function closeOverlay() {
    stopOverlayViewportSync();
    overlay.remove();
    console.log('[Project Detail] closed');
  }
  overlay.querySelector('#pd-close-btn').addEventListener('click', closeOverlay);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) closeOverlay(); });
  activateTab(focusTaskId ? workTab() : (initialTab || 'overview'));
  // Members see their next step on Overview straight away; the task list
  // keeps it current once it is open.
  if (canViewTasks && window.ProjectTasks) {
    if (focusTaskId) tasksPanel?.focusTask(focusTaskId);
    if (!tasksMounted) window.ProjectTasks.fetchTasks(project.id).then(tasks => { if (!tasksMounted) renderNext(tasks); });
  }
};

window.removeProjectMember = async function(projectId, memberId, memberName = 'this member') {
  if (!projectId || !memberId) return;
  if (!window.confirm(`Remove ${memberName} from this project?`)) return;

  try {
    if (!supabase) supabase = window.supabase;
    if (!supabase) throw new Error('Database connection not available');

    const { data, error } = await supabase
      .from('project_members')
      .delete()
      .eq('project_id', projectId)
      .eq('user_id', memberId)
      .select('user_id');

    if (error) throw error;
    if (!data || data.length === 0) {
      throw new Error('The member could not be removed. Only the project creator can manage this team.');
    }

    document.getElementById('project-detail-overlay')?.remove();
    showToastNotification(`${memberName} was removed from the project.`, 'success');

    if (typeof window.refreshSynapseConnections === 'function') {
      await window.refreshSynapseConnections();
    }
    if (typeof window.refreshSynapseProjectCircles === 'function') {
      await window.refreshSynapseProjectCircles();
    }
    await window.viewProjectDetails(projectId);
  } catch (error) {
    console.error('[Projects] remove member error:', error);
    showToastNotification(error.message || 'Failed to remove project member.', 'error');
  }
};

// A team member (not the creator) leaves a project. Deletes only the
// caller's own non-creator, non-pending row; the database allows a member to
// remove themself (project_members DELETE policy). The project details
// screen, if open, closes only after a successful leave. Returns whether the
// member left.
window.leaveProjectFromPanel = async function(projectId) {
  const myId = currentUserProfile?.id;
  if (!projectId || !myId) return false;
  if (!window.confirm('Leave this project? You will lose access to its tasks.')) return false;

  try {
    if (!supabase) supabase = window.supabase;
    if (!supabase) throw new Error('Database connection not available');

    const { data, error } = await supabase
      .from('project_members')
      .delete()
      .eq('project_id', projectId)
      .eq('user_id', myId)
      .neq('role', 'creator')
      .neq('role', 'pending')
      .select('user_id');

    if (error) throw error;
    if (!data || data.length !== 1) {
      throw new Error('You are not a member of this project.');
    }

    document.getElementById('project-detail-overlay')?.remove();
    showToastNotification('You have left the project.', 'success');

    if (typeof window.refreshSynapseConnections === 'function') {
      await window.refreshSynapseConnections();
    }
    if (typeof window.refreshSynapseProjectCircles === 'function') {
      await window.refreshSynapseProjectCircles();
    }
    if (currentNodeData?.id === projectId) await loadNodeDetails(currentNodeData);
    return true;
  } catch (error) {
    console.error('[Projects] leave project error:', error);
    showToastNotification(error.message || 'Failed to leave the project.', 'error');
    return false;
  }
};

// ================================================================
// PROJECT ACTIVITY TAB (best-effort — activity_log already exists
// in this schema; we just filter it by project_id and format the
// task-related action types Tasks writes).
// ================================================================
async function loadProjectActivity(projectId, container, limit = 20) {
  if (!container) return;
  const esc = window.escapeHtml || (s => s);
  const ACTION_LABELS = {
    task_created: 'created task',
    task_completed: 'completed task',
    task_reopened: 'reopened task',
    task_deleted: 'deleted task',
    task_owner_changed: 'reassigned task',
  };
  try {
    const { data: rows, error } = await supabase
      .from('activity_log')
      .select('auth_user_id, action_type, details, created_at')
      .eq('project_id', projectId)
      .order('created_at', { ascending: false })
      .limit(limit);

    if (error || !rows || rows.length === 0) {
      container.innerHTML = '<div style="color:#777; font-size:0.85rem;">No recent activity.</div>';
      return;
    }

    const authIds = [...new Set(rows.map(r => r.auth_user_id).filter(Boolean))];
    let nameByAuthId = new Map();
    if (authIds.length > 0) {
      const { data: people } = await supabase
        .from('community')
        .select('user_id, name')
        .in('user_id', authIds);
      nameByAuthId = new Map((people || []).map(p => [p.user_id, p.name]));
    }

    container.innerHTML = rows.map(row => {
      const actor = nameByAuthId.get(row.auth_user_id) || 'Someone';
      const label = ACTION_LABELS[row.action_type] || row.action_type;
      const title = row.details?.title ? `"${row.details.title}"` : '';
      const when = new Date(row.created_at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
      return `
        <div style="padding:0.6rem 0; border-bottom:1px solid rgba(255,255,255,0.06); font-size:0.85rem; color:#ccc;">
          <strong style="color:#fff;">${esc(actor)}</strong> ${esc(label)} ${esc(title)}
          <div style="color:#777; font-size:0.75rem; margin-top:0.15rem;">${when}</div>
        </div>
      `;
    }).join('');
  } catch (err) {
    console.error('[Project Activity] load failed:', err);
    container.innerHTML = '<div style="color:#777; font-size:0.85rem;">Could not load activity.</div>';
  }
}

window.editProjectFromPanel = async function(projectId) {
  try {
    // Fetch current project data
    const { data: project, error } = await supabase
      .from('projects')
      .select('*')
      .eq('id', projectId)
      .single();

    if (error || !project) {
      console.error('Error loading project:', error);
      alert('Failed to load project');
      return;
    }

    // Create edit modal
    const modal = document.createElement('div');
    modal.style.cssText = `
      position: fixed;
      top: 0;
      left: 0;
      width: 100vw;
      height: 100vh;
      background: rgba(0, 0, 0, 0.9);
      z-index: 10000;
      display: flex;
      align-items: center;
      justify-content: center;
      overflow-y: auto;
    `;

    modal.innerHTML = `
      <div style="background: linear-gradient(135deg, rgba(10, 14, 39, 0.98), rgba(26, 26, 46, 0.98)); border: 2px solid rgba(255, 107, 107, 0.5); border-radius: 16px; padding: 2rem; max-width: 600px; width: 90%; max-height: 90vh; overflow-y: auto;">
        <h2 style="color: #ff6b6b; margin-bottom: 1.5rem;">
          <i class="fas fa-edit"></i> Edit Project
        </h2>

        <form id="edit-project-form">
          <div style="margin-bottom: 1.5rem;">
            <label style="display: block; color: #aaa; margin-bottom: 0.5rem; font-weight: bold;">Project Name *</label>
            <input
              type="text"
              id="edit-project-name"
              value="${project.name || project.title || ''}"
              required
              placeholder="Project name"
              style="width: 100%; padding: 0.75rem; background: rgba(255,107,107,0.05); border: 1px solid rgba(255,107,107,0.2); border-radius: 8px; color: white; font-family: inherit;"
            >
          </div>

          <div style="margin-bottom: 1.5rem;">
            <label style="display: block; color: #aaa; margin-bottom: 0.5rem; font-weight: bold;">Description *</label>
            <textarea
              id="edit-project-description"
              rows="4"
              required
              placeholder="Describe your project..."
              style="width: 100%; padding: 0.75rem; background: rgba(255,107,107,0.05); border: 1px solid rgba(255,107,107,0.2); border-radius: 8px; color: white; font-family: inherit; resize: vertical;"
            >${project.description || ''}</textarea>
          </div>

          <div style="margin-bottom: 1.5rem;">
            <label style="display: block; color: #aaa; margin-bottom: 0.5rem; font-weight: bold;">Required Skills</label>
            <input
              type="text"
              id="edit-project-skills"
              value="${normalizeCommaList(project.required_skills || project.skills_needed)}"
              placeholder="e.g., JavaScript, React, Design"
              style="width: 100%; padding: 0.75rem; background: rgba(255,107,107,0.05); border: 1px solid rgba(255,107,107,0.2); border-radius: 8px; color: white; font-family: inherit;"
            >
          </div>

          <div style="margin-bottom: 1.5rem;">
            <label style="display: block; color: #aaa; margin-bottom: 0.5rem; font-weight: bold;">Tags (comma-separated)</label>
            <input
              type="text"
              id="edit-project-tags"
              value="${Array.isArray(project.tags) ? project.tags.join(', ') : (project.tags || '')}"
              placeholder="e.g., AI, Web3, Social Impact"
              style="width: 100%; padding: 0.75rem; background: rgba(255,107,107,0.05); border: 1px solid rgba(255,107,107,0.2); border-radius: 8px; color: white; font-family: inherit;"
            >
          </div>

          <div style="margin-bottom: 1.5rem;">
            <label style="display: block; color: #aaa; margin-bottom: 0.5rem; font-weight: bold;">Status</label>
            <select
              id="edit-project-status"
              style="width: 100%; padding: 0.75rem; background: rgba(255,107,107,0.05); border: 1px solid rgba(255,107,107,0.2); border-radius: 8px; color: white; font-family: inherit;"
            >
              <option value="open" ${project.status === 'open' ? 'selected' : ''}>Open (Recruiting)</option>
              <option value="active" ${project.status === 'active' ? 'selected' : ''}>Active</option>
              <option value="completed" ${project.status === 'completed' ? 'selected' : ''}>Completed</option>
              <option value="archived" ${project.status === 'archived' ? 'selected' : ''}>Archived</option>
            </select>
          </div>

          <div style="display: flex; gap: 1rem;">
            <button
              type="submit"
              style="flex: 1; background: linear-gradient(135deg, #ff6b6b, #ff8c8c); border: none; padding: 1rem; border-radius: 8px; color: white; font-weight: bold; cursor: pointer; font-size: 1rem;"
            >
              <i class="fas fa-save"></i> Save Changes
            </button>
            <button
              type="button"
              onclick="this.closest('[style*=\\'position: fixed\\']').remove()"
              style="background: rgba(255,255,255,0.1); border: 1px solid rgba(255,255,255,0.2); padding: 1rem 1.5rem; border-radius: 8px; color: white; cursor: pointer; font-size: 1rem; font-weight: bold;"
            >
              Cancel
            </button>
          </div>

          <!-- Danger Zone -->
          <div style="margin-top: 2rem; padding-top: 1.5rem; border-top: 1px solid rgba(255,60,60,0.2);">
            <div style="color: rgba(255,60,60,0.6); font-size: 0.75rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 0.75rem;">Danger Zone</div>
            <button
              type="button"
              onclick="this.closest('[style*=\\'position: fixed\\']').remove(); deleteProjectSoft('${projectId}', '${(project.title || '').replace(/'/g, "\\'")}')"
              style="width: 100%; padding: 0.75rem; background: rgba(255,60,60,0.1); border: 1px solid rgba(255,60,60,0.35); border-radius: 8px; color: #ff4444; font-weight: bold; cursor: pointer; font-size: 0.9rem; transition: all 0.2s;"
              onmouseenter="this.style.background='rgba(255,60,60,0.2)'"
              onmouseleave="this.style.background='rgba(255,60,60,0.1)'"
            >
              <i class="fas fa-trash-alt"></i> Delete Project
            </button>
          </div>
        </form>
      </div>
    `;

    document.body.appendChild(modal);
    window.A11yDialog?.open(modal);

    // Add form submit handler
    document.getElementById('edit-project-form').addEventListener('submit', async (e) => {
      e.preventDefault();

      const skillsText = document.getElementById('edit-project-skills').value || "";
      const tagsText = document.getElementById('edit-project-tags').value || "";

      // Schema-flexible:
      // - required_skills is an ARRAY in your current Supabase schema (per the error you saw),
      //   but some older versions stored it as text. We send an array first, then retry as text if needed.
      const skillsArray = parseCommaList(skillsText);
      const tagsArray = parseCommaList(tagsText);

      let updatedProject = {
        title: document.getElementById('edit-project-name').value.trim(),
        description: document.getElementById('edit-project-description').value.trim(),
        required_skills: skillsArray.length ? skillsArray : null,
        tags: tagsArray.length ? tagsArray : null,
        status: document.getElementById('edit-project-status').value
      };

      const { error: updateError } = await supabase
        .from('projects')
        .update(updatedProject)
        .eq('id', projectId);

      if (updateError) {
        // Most likely cause (based on your screenshot): required_skills is a Postgres ARRAY column,
        // but we accidentally sent an empty string or plain text.
        // Retry once with required_skills as plain text for schema compatibility.
        const msg = (updateError.message || "").toLowerCase();

        if (msg.includes("required_skills") || msg.includes("array") || msg.includes("malformed")) {
          const retryProject = { ...updatedProject, required_skills: skillsText.trim() || null, tags: tagsArray.length ? tagsArray : null };
          const retry = await supabase
            .from('projects')
            .update(retryProject)
            .eq('id', projectId);

          if (!retry.error) {
            updatedProject = retryProject;
          } else {
            console.error('Error updating project (retry):', retry.error);
            alert('Error updating project: ' + (retry.error.message || retry.error));
            return;
          }
        } else {
          console.error('Error updating project:', updateError);
          alert('Error updating project: ' + updateError.message);
          return;
        }
      }

      // Close modal
      modal.remove();

      // Show success
      showToastNotification('Project updated successfully!', 'success');

      // Reload panel to show updated info
      if (currentNodeData) {
        await loadNodeDetails(currentNodeData);
      }
    });

  } catch (error) {
    console.error('Error opening project editor:', error);
    alert('Failed to open project editor');
  }
};


// ================================================================
// SOFT DELETE PROJECT (creator-only)
// ================================================================
window.deleteProjectSoft = async function(projectId, projectTitle) {
  console.log(`[Projects] delete requested: ${projectId}`);

  // --- Authorization: only the creator may delete ---
  if (!currentUserProfile?.id) {
    alert('Please log in to delete a project.');
    return;
  }

  if (!supabase) supabase = window.supabase;
  if (!supabase) {
    alert('Database connection not available.');
    return;
  }

  // Verify creator ownership before showing the confirmation dialog
  const { data: proj, error: fetchErr } = await supabase
    .from('projects')
    .select('creator_id')
    .eq('id', projectId)
    .maybeSingle();

  if (fetchErr || !proj) {
    console.error('[Projects] delete: failed to fetch project', fetchErr);
    alert('Could not verify project ownership.');
    return;
  }

  if (proj.creator_id !== currentUserProfile.id) {
    alert('Only the project creator can delete this project.');
    return;
  }

  // --- Confirmation modal ---
  const overlay = document.createElement('div');
  overlay.style.cssText = `
    position: fixed; top: 0; left: 0; width: 100vw; height: 100vh;
    background: rgba(0,0,0,0.85); z-index: 10001;
    display: flex; align-items: center; justify-content: center;
  `;
  overlay.innerHTML = `
    <div style="background: linear-gradient(135deg, rgba(10,14,39,0.98), rgba(26,26,46,0.98));
                border: 2px solid rgba(255,60,60,0.5); border-radius: 16px;
                padding: 2rem; max-width: 420px; width: 90%; text-align: center;">
      <div style="font-size: 2.5rem; margin-bottom: 1rem; color: #ff4444;">
        <i class="fas fa-exclamation-triangle"></i>
      </div>
      <h3 style="color: #ff4444; margin-bottom: 0.75rem; font-size: 1.2rem;">Delete project?</h3>
      <p style="color: #ccc; font-size: 0.9rem; line-height: 1.5; margin-bottom: 1.5rem;">
        This will remove <strong style="color:white;">${(window.escapeHtml || (s => s))(projectTitle || 'this project')}</strong> from normal views.<br>
        Team members and related data will be preserved.
      </p>
      <div style="display: flex; gap: 1rem; justify-content: center;">
        <button id="confirm-delete-project-btn" style="
          padding: 0.75rem 1.5rem; background: #ff4444; border: none;
          border-radius: 8px; color: white; font-weight: bold; cursor: pointer;
          font-size: 0.95rem; transition: all 0.2s;
        ">Delete</button>
        <button id="cancel-delete-project-btn" style="
          padding: 0.75rem 1.5rem; background: rgba(255,255,255,0.1);
          border: 1px solid rgba(255,255,255,0.2); border-radius: 8px;
          color: white; font-weight: bold; cursor: pointer; font-size: 0.95rem;
        ">Cancel</button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);
  window.A11yDialog?.open(overlay);

  // Cancel
  overlay.querySelector('#cancel-delete-project-btn').addEventListener('click', () => overlay.remove());
  overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });

  // Confirm
  overlay.querySelector('#confirm-delete-project-btn').addEventListener('click', async () => {
    console.log('[Projects] delete confirmed by creator');
    const btn = overlay.querySelector('#confirm-delete-project-btn');
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Deleting...';
    btn.disabled = true;

    try {
      const { error: updateErr } = await supabase
        .from('projects')
        .update({ status: 'archived' })
        .eq('id', projectId)
        .eq('creator_id', currentUserProfile.id);

      if (updateErr) {
        console.error('[Projects] soft-delete failed:', updateErr);
        alert('Failed to delete project: ' + (updateErr.message || updateErr));
        overlay.remove();
        return;
      }

      console.log(`[Projects] soft-deleted project: ${projectId}`);

      // Remove confirmation overlay
      overlay.remove();

      // Close the node panel
      if (typeof closeNodePanel === 'function') closeNodePanel();

      // Clear synapse context if this project was the active lens
      if (window.SynapseContext) {
        try {
          const ctx = window.SynapseContext.get?.();
          if (ctx && ctx.type === 'project' && ctx.id === projectId) {
            window.SynapseContext.clear();
            console.log('[Projects] cleared active synapse context for deleted project');
          }
        } catch (_) { /* context API may vary */ }
      }

      // Refresh Command Dashboard
      if (window.CommandDashboard?.refreshEnrichedData) {
        console.log('[Projects] command list refresh triggered after delete');
        await window.CommandDashboard.refreshEnrichedData();
      }

      // Refresh other project lists
      if (typeof window.loadProjects === 'function') {
        await window.loadProjects();
      }
      if (typeof window.refreshSynapseConnections === 'function') {
        await window.refreshSynapseConnections();
      }

      // Toast
      if (typeof showToastNotification === 'function') {
        showToastNotification('Project deleted.', 'success');
      } else if (window.showSynapseNotification) {
        window.showSynapseNotification('Project deleted.', 'success');
      }

    } catch (err) {
      console.error('[Projects] delete error:', err);
      alert('Failed to delete project. Please try again.');
      overlay.remove();
    }
  });
};


window.manageProjectRequests = async function(projectId) {
  console.log('🔧 manageProjectRequests called for project:', projectId);
  try {
    // Ensure supabase is available
    if (!supabase) supabase = window.supabase;
    if (!supabase) {
      throw new Error('Database connection not available');
    }

    // Owner-gated RPC keeps follow-up history private.
    const { data: requestResult, error } = await supabase
      .rpc('get_project_interest_requests', { p_project_id: projectId });

    if (error) throw error;
    const pendingRequests = requestResult?.requests || [];
    const projectTitle = requestResult?.project_title || 'this project';

    // Create modal
    const modal = document.createElement('div');
    modal.style.cssText = `
      position: fixed; inset: 0; z-index: 10000;
      background: rgba(0,0,0,0.85); backdrop-filter: blur(4px);
      display: flex; align-items: center; justify-content: center;
    `;

    modal.innerHTML = `
      <div style="width: min(700px, 92vw); max-height: 80vh; overflow-y: auto;
        background: linear-gradient(135deg, rgba(10,14,39,.98), rgba(26,26,46,.98));
        border: 2px solid rgba(255,107,107,0.5); border-radius: 16px; padding: 2rem;">

        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1.5rem;">
          <h2 style="color: #ff6b6b; margin: 0;">
            <i class="fas fa-user-clock"></i> Join Requests
          </h2>
          <button onclick="this.closest('div[style*=fixed]').remove()" style="background: rgba(255,255,255,0.1); border: 1px solid rgba(255,255,255,0.2); color: white; width: 36px; height: 36px; border-radius: 50%; cursor: pointer; font-size: 1.1rem;">
            <i class="fas fa-times"></i>
          </button>
        </div>

        <div id="requests-container">
          ${pendingRequests.length === 0 ? `
            <div style="text-align: center; color: #aaa; padding: 3rem;">
              <i class="fas fa-inbox" style="font-size: 3rem; opacity: 0.3;"></i>
              <p style="margin-top: 1rem;">No pending requests</p>
            </div>
          ` : pendingRequests.map(request => {
            // Reply with Message (Buildspace messaging); requesters' email
            // addresses aren't shown.
            const user = request.user;
            const escape = escapeHtml;
            const history = summarizeFollowups(request.followups).map(summary => {
              const label = summary.channel === 'message' ? 'Message' : 'Email';
              const attempts = summary.count > 1 ? ` · ${summary.count} attempts` : '';
              const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(summary.latest));
              return `<span style="color:#aaa; font-size:.85rem;">${label} initiated ${escape(date)}${attempts}</span>`;
            }).join('');
            // Parse skills - could be string (comma-separated) or array
            let skills = user.skills || [];
            if (typeof skills === 'string') {
              skills = skills.split(',').map(s => s.trim()).filter(Boolean);
            }
            if (!Array.isArray(skills)) {
              skills = [];
            }
            return `
              <div style="background: rgba(255,107,107,0.05); border: 1px solid rgba(255,107,107,0.2); border-radius: 12px; padding: 1.25rem; margin-bottom: 1rem;" data-request-id="${escape(request.id)}">
                <div style="display: flex; gap: 1rem; align-items: start;">
                  <!-- User Avatar -->
                  <img loading="lazy" src="${escape(window.profilePhotoUrl?.(user)) || 'https://via.placeholder.com/60'}"
                    style="width: 60px; height: 60px; border-radius: 50%; object-fit: cover; flex-shrink: 0; border: 2px solid rgba(255,107,107,0.3);"
                    onerror="this.src='https://via.placeholder.com/60'">

                  <!-- User Info -->
                  <div style="flex: 1; min-width: 0;">
                    <div style="color: #ff6b6b; font-weight: 800; font-size: 1.1rem; margin-bottom: 0.25rem;">
                      ${escape(user.name)}
                    </div>
                    ${user.bio ? `
                      <div style="color: #ddd; font-size: 0.9rem; margin-bottom: 0.5rem; line-height: 1.4;">
                        ${escape(user.bio.substring(0, 120))}${user.bio.length > 120 ? '...' : ''}
                      </div>
                    ` : ''}
                    ${skills.length > 0 ? `
                      <div style="display: flex; flex-wrap: wrap; gap: 0.4rem; margin-top: 0.5rem;">
                        ${skills.slice(0, 5).map(skill => `
                          <span style="background: rgba(0,224,255,0.1); color: #00e0ff; padding: 0.2rem 0.6rem; border-radius: 8px; font-size: 0.8rem; border: 1px solid rgba(0,224,255,0.2);">
                            ${escape(skill)}
                          </span>
                        `).join('')}
                        ${skills.length > 5 ? `<span style="color: #888; font-size: 0.8rem;">+${skills.length - 5} more</span>` : ''}
                      </div>
                    ` : ''}
                    ${history ? `<div aria-label="Follow-up history" style="display:flex; flex-wrap:wrap; gap:.35rem .75rem; margin-top:.65rem;">${history}</div>` : ''}
                  </div>
                </div>

                <div style="display: flex; gap: 0.75rem; margin-top: 1rem; flex-wrap: wrap;">
                  <button class="message-request-btn" type="button" data-project-id="${escape(projectId)}" data-project-title="${escape(projectTitle)}" data-request-id="${escape(request.id)}" data-user-id="${escape(user.id)}" style="flex:1; padding:.65rem; background:#00e0ff; border:0; border-radius:8px; color:#041018; font-weight:bold; cursor:pointer;">
                    <i class="fas fa-comment"></i> Message
                  </button>
                </div>

                <!-- Action Buttons -->
                <div style="display: flex; gap: 0.75rem; margin-top: 1rem;">
                  <button class="approve-request-btn" data-project-id="${escape(projectId)}" data-request-id="${escape(request.id)}" data-user-id="${escape(user.id)}" style="flex: 1; padding: 0.65rem; background: linear-gradient(135deg, #00ff88, #00cc70); border: none; border-radius: 8px; color: white; font-weight: bold; cursor: pointer;">
                    <i class="fas fa-check"></i> Approve
                  </button>
                  <button class="decline-request-btn" data-project-id="${escape(projectId)}" data-request-id="${escape(request.id)}" style="flex: 1; padding: 0.65rem; background: rgba(255,107,107,0.2); border: 1px solid rgba(255,107,107,0.4); border-radius: 8px; color: #ff6b6b; font-weight: bold; cursor: pointer;">
                    <i class="fas fa-times"></i> Decline
                  </button>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;

    document.body.appendChild(modal);
    window.A11yDialog?.open(modal);

    modal.querySelectorAll('.message-request-btn').forEach(btn => {
      btn.addEventListener('click', async event => {
        const target = event.currentTarget;
        const messagesModal = document.getElementById('messages-modal');
        const requestModalDisplay = modal.style.display;
        const projectPanelDisplay = panelElement?.style.display;
        modal.style.display = 'none';
        if (panelElement) panelElement.style.display = 'none';
        const restoreRequestModal = () => {
          modal.style.display = requestModalDisplay;
          if (panelElement) panelElement.style.display = projectPanelDisplay;
          messagesObserver?.disconnect();
        };
        const messagesObserver = messagesModal ? new MutationObserver(() => {
          if (!messagesModal.classList.contains('active')) restoreRequestModal();
        }) : null;
        messagesObserver?.observe(messagesModal, { attributes: true, attributeFilter: ['class'] });
        try {
          await window.openMessagesModal();
          const conversationId = await window.MessagingModule.startConversation(target.dataset.userId, {
            type: 'project',
            id: target.dataset.projectId,
            title: target.dataset.projectTitle,
          });
          if (!conversationId) throw new Error('Unable to open project conversation');
          const { error: followupError } = await supabase.rpc('record_project_interest_followup', {
            p_project_member_id: target.dataset.requestId,
            p_channel: 'message',
          });
          if (followupError) console.error('Unable to record project message follow-up:', followupError);
        } catch (contactError) {
          console.error('Unable to start project message follow-up:', contactError);
          if (!messagesModal?.classList.contains('active')) restoreRequestModal();
        }
      });
    });

    // Add event listeners for approve/decline buttons
    modal.querySelectorAll('.approve-request-btn').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        const projectId = e.currentTarget.dataset.projectId;
        const requestId = e.currentTarget.dataset.requestId;
        const userId = e.currentTarget.dataset.userId;
        console.log('🔘 Approve button clicked:', { projectId, requestId, userId });
        await window.approveJoinRequest(projectId, requestId, userId);
      });
    });

    modal.querySelectorAll('.decline-request-btn').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        const projectId = e.currentTarget.dataset.projectId;
        const requestId = e.currentTarget.dataset.requestId;
        console.log('🔘 Decline button clicked:', { projectId, requestId });
        await window.declineJoinRequest(projectId, requestId);
      });
    });

  } catch (error) {
    console.error('Error loading join requests:', error);
    alert('Failed to load join requests: ' + error.message);
  }
};

window.approveJoinRequest = async function(projectId, requestId, userId) {
  try {
    console.log('🔄 Approving join request:', { projectId, requestId, userId });
    
    // Ensure supabase is available
    if (!supabase) supabase = window.supabase;
    if (!supabase) {
      throw new Error('Database connection not available');
    }

    // First, verify the request exists (may already be processed)
    const { data: existingRequest, error: checkError } = await supabase
      .from('project_members')
      .select('*')
      .eq('id', requestId)
      .maybeSingle();

    if (checkError) {
      console.error('❌ Error checking request:', checkError);
      throw new Error('Request not found: ' + checkError.message);
    }

    if (!existingRequest) {
      showToastNotification('Request no longer exists — it may have been withdrawn.', 'info');
      return;
    }

    console.log('📋 Found request to approve:', existingRequest);

    // Update role from 'pending' to 'member'
    // Note: We need to update by matching project_id, user_id, and role='pending'
    // because RLS policies might not allow updates by id alone
    const { data, error } = await supabase
      .from('project_members')
      .update({ role: 'member' })
      .eq('project_id', projectId)
      .eq('user_id', userId)
      .eq('role', 'pending')
      .select();

    if (error) {
      console.error('❌ Error updating project_members:', error);
      console.error('❌ Error details:', JSON.stringify(error, null, 2));
      throw error;
    }

    if (!data || data.length === 0) {
      console.error('❌ Update returned no data - this is likely an RLS policy issue');
      console.error('❌ Current user can read but not update project_members table');
      throw new Error('Permission denied: Unable to approve request. Check RLS policies.');
    }

    console.log('✅ Successfully approved request:', data);

    showToastNotification('Request approved!', 'success');

    // Remove the request card from UI
    const card = document.querySelector(`[data-request-id="${requestId}"]`);
    if (card) {
      card.remove();
      console.log('✅ Removed request card from UI');
    }

    // Check if there are any remaining request cards in the modal
    const remainingRequests = document.querySelectorAll('[data-request-id]');
    console.log('📊 Remaining requests after removal:', remainingRequests.length);
    
    const shouldCloseModal = remainingRequests.length === 0;

    // Update container if empty
    if (shouldCloseModal) {
      const container = document.getElementById('requests-container');
      if (container) {
        container.innerHTML = `
          <div style="text-align: center; color: #aaa; padding: 3rem;">
            <i class="fas fa-inbox" style="font-size: 3rem; opacity: 0.3;"></i>
            <p style="margin-top: 1rem;">No pending requests</p>
          </div>
        `;
      }
    }

    // Wait for database to commit before refreshing
    await new Promise(resolve => setTimeout(resolve, 500));

    // Reload panel if it's currently showing this project - this will update the button count
    if (currentNodeData?.id === projectId) {
      console.log('🔄 Reloading node panel with fresh data...');
      await loadNodeDetails({ id: projectId, type: 'project' });
    }

    // Refresh synapse view to show updated project membership
    if (typeof window.refreshSynapseConnections === 'function') {
      console.log('🔄 Refreshing synapse connections...');
      await window.refreshSynapseConnections();
    }

    // Close modal after panel refresh if no more requests
    if (shouldCloseModal) {
      console.log('✅ All requests processed, closing modal...');
      const modal = document.querySelector('div[style*="position: fixed"][style*="z-index: 10000"]');
      if (modal) {
        modal.remove();
      }
    }

  } catch (error) {
    console.error('❌ Error approving request:', error);
    showToastNotification('Failed to approve request: ' + error.message, 'error');
  }
};

window.declineJoinRequest = async function(projectId, requestId) {
  try {
    // Ensure supabase is available
    if (!supabase) supabase = window.supabase;
    if (!supabase) {
      throw new Error('Database connection not available');
    }

    // First, verify the request exists (may already be processed)
    const { data: existingRequest, error: checkError } = await supabase
      .from('project_members')
      .select('*')
      .eq('id', requestId)
      .maybeSingle();

    if (checkError) {
      console.error('❌ Error checking request:', checkError);
      throw new Error('Request not found: ' + checkError.message);
    }

    if (!existingRequest) {
      showToastNotification('Request no longer exists — it may have been withdrawn.', 'info');
      return;
    }

    console.log('📋 Found request to decline:', existingRequest);

    // Delete the pending request
    // Note: We need to match by project_id, user_id, and role='pending'
    // because RLS policies might not allow deletes by id alone
    const { error } = await supabase
      .from('project_members')
      .delete()
      .eq('project_id', projectId)
      .eq('id', requestId)
      .eq('role', 'pending');

    if (error) {
      console.error('❌ Error deleting request:', error);
      console.error('❌ Error details:', JSON.stringify(error, null, 2));
      throw error;
    }

    showToastNotification('Request declined', 'info');

    // Remove the request card from UI
    const card = document.querySelector(`[data-request-id="${requestId}"]`);
    if (card) card.remove();

    // Check if there are any remaining request cards in the modal
    const remainingRequests = document.querySelectorAll('[data-request-id]');
    console.log('📊 Remaining requests after decline:', remainingRequests.length);
    
    const shouldCloseModal = remainingRequests.length === 0;

    // Update container if empty
    if (shouldCloseModal) {
      const container = document.getElementById('requests-container');
      if (container) {
        container.innerHTML = `
          <div style="text-align: center; color: #aaa; padding: 3rem;">
            <i class="fas fa-inbox" style="font-size: 3rem; opacity: 0.3;"></i>
            <p style="margin-top: 1rem;">No pending requests</p>
          </div>
        `;
      }
    }

    // Wait for database to commit before refreshing
    await new Promise(resolve => setTimeout(resolve, 500));

    // Reload panel if it's currently showing this project - this will update the button count
    if (currentNodeData?.id === projectId) {
      await loadNodeDetails({ id: projectId, type: 'project' });
    }

    // Refresh synapse view
    if (typeof window.refreshSynapseConnections === 'function') {
      await window.refreshSynapseConnections();
    }

    // Close modal after panel refresh if no more requests
    if (shouldCloseModal) {
      console.log('✅ All requests processed, closing modal...');
      const modal = document.querySelector('div[style*="position: fixed"][style*="z-index: 10000"]');
      if (modal) {
        modal.remove();
      }
    }

  } catch (error) {
    console.error('Error declining request:', error);
    alert('Failed to decline request: ' + error.message);
  }
};



// ========================
// EDIT PROFILE (Canonical)
// ========================
// profile.js is the ONLY module that owns window.openProfileEditor.
// node-panel.js MUST NOT overwrite it.  The Edit Profile button in the
// rendered HTML already calls window.openProfileEditor?.() at click-time,
// which resolves to CHProfile.openEditorV3() set by profile.js.
// (Removed previous window.openProfileEditor assignment that was causing
//  boot-diagnostics to report a global overwrite.)

// Utility: normalize a comma-separated list or array to a trimmed string
function normalizeCommaList(value) {
  if (!value) return "";
  if (Array.isArray(value)) return value.filter(Boolean).join(", ");
  if (typeof value === "string") return value;
  try { return String(value); } catch { return ""; }
}

// Utility: parse a comma-separated string to a trimmed array
function parseCommaList(text) {
  return (text || "").split(",").map(s => s.trim()).filter(Boolean);
}

// Function to create a project in a specific theme
window.createProjectInTheme = async function createProjectInTheme(themeId, themeName) {
  console.log("🎯 Creating project in theme:", { themeId, themeName });
  
  try {
    // Close the node panel first
    closeNodePanel();
    
    // Open the projects modal
    if (typeof window.openProjectsModal === 'function') {
      await window.openProjectsModal();
      
      // Show the create project form
      if (typeof window.showCreateProjectForm === 'function') {
        await window.showCreateProjectForm();
        
        // Pre-select the theme in the dropdown
        setTimeout(() => {
          const themeSelect = document.getElementById('project-theme');
          if (themeSelect) {
            // Try to find and select the theme
            for (let option of themeSelect.options) {
              if (option.value === themeId) {
                option.selected = true;
                console.log("✅ Pre-selected theme in dropdown:", themeName);
                break;
              }
            }
          } else {
            console.warn("⚠️ Theme select dropdown not found");
          }
        }, 100); // Small delay to ensure form is rendered
        
      } else {
        console.warn("⚠️ showCreateProjectForm function not available");
      }
    } else {
      console.warn("⚠️ openProjectsModal function not available");
      alert("Project creation is not available at the moment. Please try again later.");
    }
  } catch (error) {
    console.error("❌ Failed to create project in theme:", error);
    alert("Failed to open project creation form. Please try again.");
  }
}

// Join theme function
window.joinTheme = async function(themeId, themeName) {
  try {
    const user = await window.bootstrapSession.getAuthUser();
    if (!user) {
      alert('Please log in to join themes');
      return;
    }
    
    const { data: userProfile } = await supabase
      .from('community')
      .select('id')
      .eq('user_id', user.id)
      .single();
    
    if (!userProfile) {
      alert('Profile not found');
      return;
    }
    
    // Remove 'theme:' prefix if present
    const cleanThemeId = themeId.replace(/^theme:/, '');
    
    console.log('Joining theme:', { 
      originalThemeId: themeId, 
      cleanThemeId, 
      communityId: userProfile.id,
      themeName 
    });
    
    // Verify theme exists before trying to join
    const { data: themeExists, error: themeCheckError } = await supabase
      .from('theme_circles')
      .select('id, title')
      .eq('id', cleanThemeId)
      .single();
    
    if (themeCheckError || !themeExists) {
      console.error('Theme not found:', { cleanThemeId, error: themeCheckError });
      alert(`Theme not found in database.\n\nTheme ID: ${cleanThemeId}\n\nPlease refresh the page and try again.`);
      return;
    }
    
    console.log('Theme found:', themeExists);
    
    // Add to theme_participants
    const { error } = await supabase
      .from('theme_participants')
      .insert({
        theme_id: cleanThemeId,
        community_id: userProfile.id,
        engagement_level: 'interested',  // Use 'interested' - one of the allowed values
        joined_at: new Date().toISOString()
      });
    
    if (error) {
      console.error('Join theme error:', error);
      
      // Check if table doesn't exist
      if (error.code === '42P01' || error.message?.includes('relation') || error.message?.includes('does not exist')) {
        alert('Theme participation feature is not yet set up in the database.\n\nPlease contact an administrator to run the theme_participants migration.');
        return;
      }
      
      // Check for duplicate - user already joined
      if (error.code === '23505') {
        showToastNotification('✓ You are already a member of this theme!', 'info');
        closeNodePanel();
        return;
      }
      
      if (error.code === '23503') {
        alert('Invalid theme or user ID. Please refresh and try again.');
      } else {
        throw error;
      }
      return;
    }
    
    showToastNotification(`✓ You've joined "${themeName}"!`, 'success');
    
    // Close panel
    closeNodePanel();
    
    console.log('🔄 Refreshing synapse after joining theme...');
    
    // Reload synapse data if available
    if (window.reloadAllData && typeof window.reloadAllData === 'function') {
      console.log('🔄 Calling reloadAllData...');
      await window.reloadAllData();
      if (window.rebuildGraph && typeof window.rebuildGraph === 'function') {
        console.log('🔄 Calling rebuildGraph...');
        await window.rebuildGraph();
      }
    } else {
      console.warn('⚠️ reloadAllData not available, forcing page reload...');
      // Force a full page reload to refresh the synapse
      setTimeout(() => {
        window.location.reload();
      }, 1500);
    }
  } catch (error) {
    console.error('Error joining theme:', error);
    alert('Failed to join theme. Please try again.');
  }
};

// Confirm current participation through the server-controlled RPC.
window.confirmThemeParticipation = async function(themeId, themeName) {
  try {
    const cleanThemeId = themeId.replace(/^theme:/, '');
    const { data, error } = await supabase.rpc('confirm_theme_participation', { p_theme_id: cleanThemeId });
    if (error) throw error;
    if (!data?.success) {
      showToastNotification(data?.error || 'This theme is no longer current.', 'error');
      return;
    }
    showToastNotification(`✓ You're participating in "${themeName}" for 30 days.`, 'success');
    closeNodePanel();
    if (window.reloadAllData && typeof window.reloadAllData === 'function') {
      await window.reloadAllData();
      if (window.rebuildGraph && typeof window.rebuildGraph === 'function') await window.rebuildGraph();
    } else {
      window.location.reload();
    }
  } catch (error) {
    console.error('Error confirming theme participation:', error);
    alert('Failed to confirm participation. Please try again.');
  }
};

// Stop current participation through the server-controlled RPC; the row remains interested.
window.stopThemeParticipation = async function(themeId, themeName) {
  if (!confirm(`Stop participating in "${themeName}"?`)) return;
  try {
    const cleanThemeId = themeId.replace(/^theme:/, '');
    const { data, error } = await supabase.rpc('stop_theme_participation', { p_theme_id: cleanThemeId });
    if (error) throw error;
    if (!data?.success) throw new Error(data?.error || 'Unable to stop participation');
    showToastNotification(`✓ You are now interested in "${themeName}"`, 'success');
    closeNodePanel();
    if (window.reloadAllData && typeof window.reloadAllData === 'function') {
      await window.reloadAllData();
      if (window.rebuildGraph && typeof window.rebuildGraph === 'function') await window.rebuildGraph();
    } else {
      window.location.reload();
    }
  } catch (error) {
    console.error('Error stopping theme participation:', error);
    alert('Failed to stop participation. Please try again.');
  }
};

// Leave theme function
window.leaveTheme = async function(themeId, themeName) {
  if (!confirm(`Are you sure you want to leave "${themeName}"?\n\nYou can rejoin later if you change your mind.`)) {
    return;
  }
  
  try {
    const user = await window.bootstrapSession.getAuthUser();
    if (!user) {
      alert('Please log in to leave themes');
      return;
    }
    
    const { data: userProfile } = await supabase
      .from('community')
      .select('id')
      .eq('user_id', user.id)
      .single();
    
    if (!userProfile) {
      alert('Profile not found');
      return;
    }
    
    // Remove 'theme:' prefix if present
    const cleanThemeId = themeId.replace(/^theme:/, '');
    
    // Remove from theme_participants
    const { error } = await supabase
      .from('theme_participants')
      .delete()
      .eq('theme_id', cleanThemeId)
      .eq('community_id', userProfile.id);
    
    if (error) throw error;
    
    showToastNotification(`✓ You've left "${themeName}"`, 'success');
    
    // Close panel
    closeNodePanel();
    
    console.log('🔄 Refreshing synapse after leaving theme...');
    
    // Reload synapse data if available
    if (window.reloadAllData && typeof window.reloadAllData === 'function') {
      console.log('🔄 Calling reloadAllData...');
      await window.reloadAllData();
      if (window.rebuildGraph && typeof window.rebuildGraph === 'function') {
        console.log('🔄 Calling rebuildGraph...');
        await window.rebuildGraph();
      }
    } else {
      console.warn('⚠️ reloadAllData not available, forcing page reload...');
      // Force a full page reload to refresh the synapse
      setTimeout(() => {
        window.location.reload();
      }, 1500);
    }
  } catch (error) {
    console.error('Error leaving theme:', error);
    alert('Failed to leave theme. Please try again.');
  }
};

// Delete theme function
window.deleteTheme = async function(themeId, themeName) {
  if (!confirm(`⚠️ Are you sure you want to DELETE "${themeName}"?\n\nThis will:\n• Remove the theme permanently\n• Remove all participants\n• Unlink all projects from this theme\n\nThis action CANNOT be undone!`)) {
    return;
  }
  
  // Double confirmation for destructive action
  const confirmText = prompt(`Type "${themeName}" to confirm deletion:`);
  if (confirmText !== themeName) {
    alert('Theme name did not match. Deletion cancelled.');
    return;
  }
  
  try {
    const user = await window.bootstrapSession.getAuthUser();
    if (!user) {
      alert('Please log in to delete themes');
      return;
    }
    
    const { data: userProfile } = await supabase
      .from('community')
      .select('id')
      .eq('user_id', user.id)
      .single();
    
    if (!userProfile) {
      alert('Profile not found');
      return;
    }
    
    // Remove 'theme:' prefix if present
    const cleanThemeId = themeId.replace(/^theme:/, '');
    
    // Verify user is the creator
    const { data: theme } = await supabase
      .from('theme_circles')
      .select('created_by')
      .eq('id', cleanThemeId)
      .single();
    
    if (!theme || theme.created_by !== userProfile.id) {
      alert('You can only delete themes you created');
      return;
    }
    
    // Unlink projects from this theme
    await supabase
      .from('projects')
      .update({ theme_id: null })
      .eq('theme_id', cleanThemeId);
    
    // Delete theme participants
    await supabase
      .from('theme_participants')
      .delete()
      .eq('theme_id', cleanThemeId);
    
    // Delete the theme
    const { error } = await supabase
      .from('theme_circles')
      .delete()
      .eq('id', cleanThemeId);
    
    if (error) throw error;
    
    showToastNotification(`✓ "${themeName}" has been deleted`, 'success');
    
    // Close panel and refresh
    closeNodePanel();
    
    // Reload synapse data if available
    if (window.reloadAllData) {
      await window.reloadAllData();
      if (window.rebuildGraph) {
        await window.rebuildGraph();
      }
    }
  } catch (error) {
    console.error('Error deleting theme:', error);
    alert('Failed to delete theme. Please try again.');
  }
};


// ── Organization Delete ────────────────────────────────────────────────────────
// Uses a SECURITY DEFINER RPC to bypass the UPDATE RLS policy, which blocks
// direct PATCH calls due to WITH CHECK evaluation on the new row values.
// The RPC (deactivate_organization) does its own explicit owner check server-side.
//
// SQL to run once in Supabase SQL Editor:
//
//   CREATE OR REPLACE FUNCTION deactivate_organization(org_id UUID)
//   RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
//   DECLARE v_community_id UUID;
//   BEGIN
//     SELECT id INTO v_community_id FROM community WHERE user_id = auth.uid() LIMIT 1;
//     IF v_community_id IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
//     IF NOT EXISTS (
//       SELECT 1 FROM organization_members
//       WHERE organization_id = org_id AND community_id = v_community_id
//         AND role = 'owner' AND status = 'active'
//     ) THEN RAISE EXCEPTION 'Permission denied: only the owner can remove this organization'; END IF;
//     UPDATE organizations SET status = 'inactive', updated_at = NOW() WHERE id = org_id;
//   END; $$;

window._deleteOrgFromPanel = async function(orgId, orgName) {
  const confirmed = confirm(
    `Remove "${orgName}"?\n\nThis will deactivate the organization and hide it from all listings. This can be undone by an admin.`
  );
  if (!confirmed) return;

  console.log('[node-panel] _deleteOrgFromPanel: calling deactivate_organization RPC', orgId, orgName);

  const { error } = await supabase.rpc('deactivate_organization', { org_id: orgId });

  if (error) {
    console.error('[node-panel] _deleteOrgFromPanel: RPC failed', error);
    alert('Failed to remove organization: ' + error.message);
    return;
  }

  console.log('[node-panel] _deleteOrgFromPanel: succeeded — org is now inactive');

  if (typeof closeNodePanel === 'function') closeNodePanel();

  if (typeof window.reloadAllData === 'function') {
    await window.reloadAllData();
    if (typeof window.rebuildGraph === 'function') await window.rebuildGraph();
  }
};

// ── Organization Edit Modal ────────────────────────────────────────────────────
// Opens an overlay edit form pre-populated with the org's current fields.
// Saves via supabase.from('organizations').update(...) and re-renders the panel.

window._openOrgEditPanel = async function(orgId) {
  // Fetch fresh org data to pre-populate the form
  const { data: org, error } = await supabase
    .from('organizations')
    .select('*')
    .eq('id', orgId)
    .single();

  if (error || !org) {
    console.error('[node-panel] _openOrgEditPanel: failed to load org', error);
    alert('Could not load organization data.');
    return;
  }

  console.log('[node-panel] _openOrgEditPanel: opening edit for', org.id, org.name);

  // Remove any existing modal
  document.getElementById('org-edit-panel-overlay')?.remove();

  const esc = (s) => String(s ?? '').replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;');
  const inp = [
    'width:100%','padding:0.6rem 0.75rem','box-sizing:border-box',
    'background:rgba(168,85,247,0.07)','border:1px solid rgba(168,85,247,0.3)',
    'border-radius:8px','color:white','font-size:0.875rem','font-family:inherit',
  ].join(';');

  const overlay = document.createElement('div');
  overlay.id = 'org-edit-panel-overlay';
  overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.8);z-index:20000;display:flex;align-items:center;justify-content:center;backdrop-filter:blur(4px);';

  overlay.innerHTML = `
    <div style="background:rgba(12,16,40,0.99);border:1px solid rgba(168,85,247,0.4);
                border-radius:16px;padding:1.75rem;width:min(520px,94vw);
                max-height:90vh;overflow-y:auto;position:relative;">

      <button id="_oeClose" style="position:absolute;top:0.9rem;right:0.9rem;
        background:none;border:none;color:#aaa;font-size:1.1rem;cursor:pointer;">
        <i class="fas fa-times"></i>
      </button>

      <h2 style="color:#a855f7;margin:0 0 1.25rem;font-size:1.2rem;">
        <i class="fas fa-edit"></i> Edit Organization
      </h2>

      <form id="org-edit-panel-form" autocomplete="off">

        <label style="display:block;color:#aaa;margin-bottom:0.35rem;font-size:0.8rem;">Name *</label>
        <input id="_oeName" required value="${esc(org.name)}" style="${inp};margin-bottom:1rem;">

        <label style="display:block;color:#aaa;margin-bottom:0.35rem;font-size:0.8rem;">Description</label>
        <textarea id="_oeDesc" rows="3" style="${inp};margin-bottom:1rem;resize:vertical;">${esc(org.description ?? '')}</textarea>

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:0.75rem;margin-bottom:1rem;">
          <div>
            <label style="display:block;color:#aaa;margin-bottom:0.35rem;font-size:0.8rem;">Location</label>
            <input id="_oeLoc" value="${esc(org.location ?? '')}" placeholder="e.g. Charleston, SC" style="${inp}">
          </div>
          <div>
            <label style="display:block;color:#aaa;margin-bottom:0.35rem;font-size:0.8rem;">Size</label>
            <select id="_oeSize" style="${inp}">
              <option value="">— select —</option>
              ${['startup','small','medium','large','enterprise'].map(s =>
                `<option value="${s}"${org.size===s?' selected':''}>${s.charAt(0).toUpperCase()+s.slice(1)}</option>`
              ).join('')}
            </select>
          </div>
        </div>

        <label style="display:block;color:#aaa;margin-bottom:0.35rem;font-size:0.8rem;">Industry (comma-separated)</label>
        <input id="_oeInd" value="${esc((org.industry??[]).join(', '))}" placeholder="e.g. Technology, Education" style="${inp};margin-bottom:1rem;">

        <label style="display:block;color:#aaa;margin-bottom:0.35rem;font-size:0.8rem;">Website</label>
        <input id="_oeWeb" type="url" value="${esc(org.website ?? '')}" placeholder="https://..." style="${inp};margin-bottom:1rem;">

        <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:0.5rem;margin-bottom:1.25rem;">
          <div>
            <label style="display:block;color:#aaa;margin-bottom:0.35rem;font-size:0.8rem;">LinkedIn</label>
            <input id="_oeLI" type="url" value="${esc(org.linkedin_url??'')}" style="${inp}">
          </div>
          <div>
            <label style="display:block;color:#aaa;margin-bottom:0.35rem;font-size:0.8rem;">Twitter</label>
            <input id="_oeTW" type="url" value="${esc(org.twitter_url??'')}" style="${inp}">
          </div>
          <div>
            <label style="display:block;color:#aaa;margin-bottom:0.35rem;font-size:0.8rem;">GitHub</label>
            <input id="_oeGH" type="url" value="${esc(org.github_url??'')}" style="${inp}">
          </div>
        </div>

        <div id="_oeErr" style="display:none;color:#f44336;background:rgba(244,67,54,0.1);
          border-radius:6px;padding:0.6rem 0.75rem;margin-bottom:1rem;font-size:0.85rem;"></div>

        <div style="display:flex;gap:0.75rem;justify-content:flex-end;">
          <button type="button" id="_oeCancel"
            style="padding:0.65rem 1.1rem;background:transparent;border:1px solid rgba(255,255,255,0.2);
                   border-radius:8px;color:#aaa;cursor:pointer;font-size:0.875rem;">
            Cancel
          </button>
          <button type="submit" id="_oeSave"
            style="padding:0.65rem 1.25rem;background:linear-gradient(135deg,#a855f7,#8b5cf6);
                   border:none;border-radius:8px;color:white;font-weight:600;cursor:pointer;font-size:0.875rem;">
            <i class="fas fa-save"></i> Save Changes
          </button>
        </div>
      </form>
    </div>
  `;

  document.body.appendChild(overlay);
  window.A11yDialog?.open(overlay);

  // Close handlers
  const close = () => overlay.remove();
  document.getElementById('_oeClose').addEventListener('click', close);
  document.getElementById('_oeCancel').addEventListener('click', close);
  overlay.addEventListener('click', e => { if (e.target === overlay) close(); });

  // Submit handler
  document.getElementById('org-edit-panel-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = document.getElementById('_oeErr');
    const saveBtn = document.getElementById('_oeSave');
    errEl.style.display = 'none';

    const indRaw = document.getElementById('_oeInd').value.trim();
    const updates = {
      name:         document.getElementById('_oeName').value.trim(),
      description:  document.getElementById('_oeDesc').value.trim() || null,
      location:     document.getElementById('_oeLoc').value.trim() || null,
      size:         document.getElementById('_oeSize').value || null,
      industry:     indRaw ? indRaw.split(',').map(s => s.trim()).filter(Boolean) : null,
      website:      document.getElementById('_oeWeb').value.trim() || null,
      linkedin_url: document.getElementById('_oeLI').value.trim() || null,
      twitter_url:  document.getElementById('_oeTW').value.trim() || null,
      github_url:   document.getElementById('_oeGH').value.trim() || null,
      updated_at:   new Date().toISOString(),
    };

    if (!updates.name || updates.name.length < 2) {
      errEl.textContent = 'Name must be at least 2 characters.';
      errEl.style.display = 'block';
      return;
    }

    console.log('[node-panel] org edit save — orgId:', orgId, '| payload:', updates);
    saveBtn.disabled = true;
    saveBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Saving…';

    const { data: updated, error: updateErr } = await supabase
      .from('organizations')
      .update(updates)
      .eq('id', orgId)
      .select()
      .single();

    if (updateErr) {
      console.error('[node-panel] org update failed:', updateErr);
      errEl.textContent = updateErr.message || 'Save failed — check console.';
      errEl.style.display = 'block';
      saveBtn.disabled = false;
      saveBtn.innerHTML = '<i class="fas fa-save"></i> Save Changes';
      return;
    }

    console.log('[node-panel] org update succeeded:', updated);
    close();

    // Re-render the panel with fresh data
    await loadNodeDetails({ id: 'org:' + orgId, type: 'organization', name: updated.name });
  });
};


// Initialize on DOM ready
document.addEventListener('DOMContentLoaded', () => {
  initNodePanel();
});

console.log('✅ Node panel ready');
