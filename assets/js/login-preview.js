/* Login preview: rotate through currently reviewed, explicitly public Charleston pathways.
 * Uses the same published inventory and freshness rules as Discover. It never
 * queries member profiles or private project records from the signed-out page.
 */
(function () {
  'use strict';

  const DAY = 86400000;
  const ROTATE_MS = 6500;
  const preview = document.getElementById('ie-login-preview');
  const link = document.getElementById('ie-login-preview-link');
  const title = document.getElementById('ie-login-preview-title');
  const organization = document.getElementById('ie-login-preview-org');
  if (!preview || !link || !title || !organization) return;

  const safeHttpsUrl = value => {
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
    } catch (_) {
      return null;
    }
  };

  async function loadPreview() {
    try {
      const response = await fetch('./data/hpe-published-opportunities.json', {
        credentials: 'omit',
        cache: 'no-store'
      });
      if (!response.ok) return;
      const inventory = await response.json();
      if (inventory?.schemaVersion !== 1 || !Array.isArray(inventory.opportunities)) return;

      const now = Date.now();
      const current = inventory.opportunities.filter(row => {
        if (!row || row.status !== 'published' ||
            row.geographicRelevance !== 'charleston-sc' ||
            row.eligibility !== 'adult_public' ||
            !['contribution', 'learning', 'social'].includes(row.participationType) ||
            typeof row.title !== 'string' || !row.title.trim() ||
            typeof row.organization !== 'string' || !row.organization.trim()) return false;
        const reviewed = Date.parse(row.reviewedAt);
        const deadline = Date.parse(row.deadline);
        return Number.isFinite(reviewed) && reviewed <= now &&
          now - reviewed < 7 * DAY && Number.isFinite(deadline) && deadline > now &&
          !!safeHttpsUrl(row.sourceUrl);
      });
      if (!current.length) return;

      let activeIndex = 0;
      let hovered = false;
      let focused = false;
      let rotationTimer = null;
      let transitionTimer = null;

      function showOpportunity(index, animate) {
        const item = current[index];
        const destination = safeHttpsUrl(item.sourceUrl);
        if (!destination) return;

        const update = () => {
          link.href = destination;
          title.textContent = item.title.trim();
          organization.textContent = item.organization.trim();
          preview.hidden = false;
          preview.classList.remove('is-changing');
        };

        if (animate && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
          preview.classList.add('is-changing');
          window.clearTimeout(transitionTimer);
          transitionTimer = window.setTimeout(update, 220);
        } else {
          update();
        }
      }

      function rotate() {
        if (hovered || focused || document.hidden || current.length < 2) return;
        activeIndex = (activeIndex + 1) % current.length;
        showOpportunity(activeIndex, true);
      }

      preview.addEventListener('mouseenter', () => { hovered = true; });
      preview.addEventListener('mouseleave', () => { hovered = false; });
      preview.addEventListener('focusin', () => { focused = true; });
      preview.addEventListener('focusout', event => {
        if (!preview.contains(event.relatedTarget)) focused = false;
      });
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden && !hovered && !focused && current.length > 1 &&
            !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
          // Resume with a full interval rather than changing immediately on return.
          window.clearInterval(rotationTimer);
          rotationTimer = window.setInterval(rotate, ROTATE_MS);
        }
      });

      showOpportunity(activeIndex, false);
      if (current.length > 1 && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        rotationTimer = window.setInterval(rotate, ROTATE_MS);
      }
    } catch (_) {
      // A failed or stale inventory should never block sign-in.
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', loadPreview, { once: true });
  } else {
    loadPreview();
  }
})();
