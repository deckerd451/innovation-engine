/* Login preview: show one currently reviewed, explicitly public Charleston pathway.
 * Uses the same published inventory and freshness rules as Discover. It never
 * queries member profiles or private project records from the signed-out page.
 */
(function () {
  'use strict';

  const DAY = 86400000;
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

      // Keep the choice stable and predictable: the inventory is curated and
      // ordered by the publisher, and Discover uses the same current-pathway rule.
      const item = current[0];
      link.href = safeHttpsUrl(item.sourceUrl);
      title.textContent = item.title.trim();
      organization.textContent = item.organization.trim();
      preview.hidden = false;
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
