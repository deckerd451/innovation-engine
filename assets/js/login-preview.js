/* Login preview prioritizes member-published community needs.
 * When none have been published yet, it can show recently reviewed, explicitly
 * public community pathways already curated by Innovation Engine. It never
 * queries private ideas, projects, profiles, or member capability records.
 */
import { supabase } from './supabaseClient.js';

(function () {
  'use strict';
  const ROTATE_MS = 6500;
  const REVIEW_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
  const preview = document.getElementById('ie-login-preview');
  const link = document.getElementById('ie-login-preview-link');
  const kicker = document.getElementById('ie-login-preview-kicker');
  const title = document.getElementById('ie-login-preview-title');
  const organization = document.getElementById('ie-login-preview-org');
  const bridge = document.getElementById('ie-login-preview-bridge');
  const ways = document.getElementById('ie-login-preview-ways');
  const action = preview?.querySelector('.ie-login-preview-action');
  if (!preview || !link || !kicker || !title || !organization || !bridge || !ways || !action) return;

  const TOPIC_LABELS = {
    animals: 'Animal care',
    food: 'Food access',
    construction: 'Housing and building',
    community: 'Community support',
    literacy: 'Literacy',
    education: 'Learning',
    events: 'Community events',
    retail: 'Local services',
    administration: 'Operations'
  };

  const safeHttpsUrl = value => {
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
    } catch (_) { return null; }
  };

  function validNeed(row) {
    const url = safeHttpsUrl(row?.action_url);
    const capabilities = Array.isArray(row?.capabilities)
      ? row.capabilities.filter(value => typeof value === 'string' && value.trim()).slice(0, 3)
      : [];
    return row && typeof row.need_title === 'string' && row.need_title.trim() &&
      typeof row.need_summary === 'string' && row.need_summary.trim() &&
      capabilities.length > 0 && url
      ? {
          need_title: row.need_title.trim(),
          need_summary: row.need_summary.trim(),
          organization_name: row.organization_name || 'Charleston community',
          capabilities,
          action_label: row.action_label || 'Learn more',
          action_url: url
        }
      : null;
  }

  async function loadPublishedNeeds() {
    try {
      const { data, error } = await supabase
        .from('published_community_needs')
        .select('id,need_title,need_summary,organization_name,capabilities,action_label,action_url,published_at,expires_at')
        .gt('expires_at', new Date().toISOString())
        .order('published_at', { ascending: false })
        .limit(12);
      if (error) return [];
      return (Array.isArray(data) ? data : []).map(validNeed).filter(Boolean);
    } catch (_) {
      return [];
    }
  }

  async function loadCuratedFallback() {
    try {
      const response = await fetch('./data/hpe-published-opportunities.json', {
        credentials: 'omit',
        cache: 'no-store'
      });
      if (!response.ok) return [];
      const inventory = await response.json();
      if (inventory?.schemaVersion !== 1 || !Array.isArray(inventory.opportunities)) return [];

      const now = Date.now();
      const groups = new Map();
      inventory.opportunities.forEach(row => {
        if (!row || row.status !== 'published' || row.geographicRelevance !== 'charleston-sc' ||
            row.eligibility !== 'adult_public' ||
            !['contribution', 'learning', 'social'].includes(row.participationType) ||
            typeof row.title !== 'string' || !row.title.trim() ||
            typeof row.organization !== 'string' || !row.organization.trim()) return;

        const reviewedAt = Date.parse(row.reviewedAt);
        const deadline = Date.parse(row.deadline);
        const url = safeHttpsUrl(row.sourceUrl);
        if (!Number.isFinite(reviewedAt) || reviewedAt > now ||
            now - reviewedAt >= REVIEW_MAX_AGE_MS ||
            !Number.isFinite(deadline) || deadline <= now || !url) return;

        const topic = (Array.isArray(row.topics) ? row.topics : [])
          .find(value => TOPIC_LABELS[String(value).toLowerCase()]);
        if (!topic) return;

        const key = [row.organization.trim(), url, String(topic).toLowerCase()].join('|');
        if (!groups.has(key)) {
          groups.set(key, {
            title: TOPIC_LABELS[String(topic).toLowerCase()],
            organization: row.organization.trim(),
            url,
            roles: []
          });
        }
        groups.get(key).roles.push(row.title.trim());
      });

      return [...groups.values()]
        .map(group => ({ ...group, roles: [...new Set(group.roles)] }))
        .filter(group => group.roles.length >= 2)
        .map(group => ({
          need_title: group.title + ' in Charleston',
          need_summary: group.organization + ' has several ways to contribute to this community need.',
          organization_name: group.organization,
          capabilities: group.roles.slice(0, 3),
          action_label: 'See ways to help',
          action_url: group.url
        }));
    } catch (_) {
      return [];
    }
  }

  function showItems(items) {
    if (!items.length) return;

    let activeIndex = 0;
    let hovered = false;
    let focused = false;
    let rotationTimer = null;
    let transitionTimer = null;

    function showItem(index, animate) {
      const item = items[index];
      if (!item || !safeHttpsUrl(item.action_url)) return;
      const update = () => {
        link.href = item.action_url;
        kicker.textContent = 'A community need';
        title.textContent = item.need_title;
        organization.textContent = item.organization_name || 'Charleston community';
        bridge.textContent = item.need_summary;
        ways.replaceChildren();
        item.capabilities.forEach(capability => {
          const chip = document.createElement('span');
          chip.className = 'ie-login-preview-way';
          chip.textContent = capability;
          ways.appendChild(chip);
        });
        action.textContent = item.action_label + ' →';
        preview.hidden = false;
        preview.classList.remove('is-changing');
      };

      if (animate && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        preview.classList.add('is-changing');
        window.clearTimeout(transitionTimer);
        transitionTimer = window.setTimeout(update, 220);
      } else update();
    }

    function rotationAllowed() {
      return items.length > 1 && !document.hidden && !hovered && !focused &&
        !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }
    function startRotation() {
      if (!rotationAllowed() || rotationTimer !== null) return;
      rotationTimer = window.setInterval(rotate, ROTATE_MS);
    }
    function stopRotation() {
      if (rotationTimer !== null) window.clearInterval(rotationTimer);
      rotationTimer = null;
    }
    function rotate() {
      if (!rotationAllowed()) return;
      activeIndex = (activeIndex + 1) % items.length;
      showItem(activeIndex, true);
    }

    preview.addEventListener('mouseenter', () => { hovered = true; stopRotation(); });
    preview.addEventListener('mouseleave', () => { hovered = false; startRotation(); });
    preview.addEventListener('focusin', () => { focused = true; stopRotation(); });
    preview.addEventListener('focusout', event => {
      if (!preview.contains(event.relatedTarget)) {
        focused = false;
        startRotation();
      }
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) stopRotation();
      else startRotation();
    });

    showItem(activeIndex, false);
    startRotation();
  }

  async function loadPreview() {
    const publishedNeeds = await loadPublishedNeeds();
    const items = publishedNeeds.length ? publishedNeeds : await loadCuratedFallback();
    showItems(items);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', loadPreview, { once: true });
  } else loadPreview();
})();
