/* Login preview: show a real community need as several distinct ways to contribute.
 * Cards are grouped from the reviewed, explicitly public Charleston inventory.
 * Signed-out pages never query member profiles, ideas, projects, or private records.
 */
(function () {
  'use strict';
  const DAY = 86400000;
  const ROTATE_MS = 6500;
  const preview = document.getElementById('ie-login-preview');
  const link = document.getElementById('ie-login-preview-link');
  const kicker = document.getElementById('ie-login-preview-kicker');
  const title = document.getElementById('ie-login-preview-title');
  const organization = document.getElementById('ie-login-preview-org');
  const ways = document.getElementById('ie-login-preview-ways');
  if (!preview || !link || !kicker || !title || !organization || !ways) return;

  const TOPIC_LABELS = {
    animals: 'Animal care', food: 'Food access', construction: 'Housing and building',
    community: 'Community support', literacy: 'Literacy', education: 'Learning',
    events: 'Community events', retail: 'Local services',
    administration: 'Operations', volunteering: 'Community contribution'
  };
  const safeHttpsUrl = value => {
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
    } catch (_) { return null; }
  };

  function buildShowcases(rows, now) {
    const groups = new Map();
    rows.forEach(row => {
      if (!row || row.status !== 'published' || row.geographicRelevance !== 'charleston-sc' ||
          row.eligibility !== 'adult_public' ||
          !['contribution', 'learning', 'social'].includes(row.participationType) ||
          typeof row.title !== 'string' || !row.title.trim() ||
          typeof row.organization !== 'string' || !row.organization.trim()) return;
      const reviewed = Date.parse(row.reviewedAt);
      const deadline = Date.parse(row.deadline);
      const url = safeHttpsUrl(row.sourceUrl);
      if (!Number.isFinite(reviewed) || reviewed > now || now - reviewed >= 7 * DAY ||
          !Number.isFinite(deadline) || deadline <= now || !url) return;
      const topics = Array.isArray(row.topics) ? row.topics : [];
      const topic = topics.find(value => TOPIC_LABELS[String(value).toLowerCase()]);
      if (!topic) return;
      const key = [row.organization.trim(), url, String(topic).toLowerCase()].join('|');
      if (!groups.has(key)) groups.set(key, {
        title: TOPIC_LABELS[String(topic).toLowerCase()],
        organization: row.organization.trim(), url, roles: []
      });
      groups.get(key).roles.push(row.title.trim());
    });
    return [...groups.values()]
      .filter(group => new Set(group.roles).size >= 2)
      .map(group => ({ ...group, roles: [...new Set(group.roles)] }));
  }

  async function loadPreview() {
    try {
      const response = await fetch('./data/hpe-published-opportunities.json', {
        credentials: 'omit', cache: 'no-store'
      });
      if (!response.ok) return;
      const inventory = await response.json();
      if (inventory?.schemaVersion !== 1 || !Array.isArray(inventory.opportunities)) return;
      const showcases = buildShowcases(inventory.opportunities, Date.now());
      if (!showcases.length) return;

      let activeIndex = 0, hovered = false, focused = false;
      let rotationTimer = null, transitionTimer = null;
      function showShowcase(index, animate) {
        const item = showcases[index];
        if (!item || !safeHttpsUrl(item.url)) return;
        const update = () => {
          link.href = item.url;
          kicker.textContent = 'A community need';
          title.textContent = item.title + ' in Charleston';
          organization.textContent = item.organization;
          ways.replaceChildren();
          item.roles.slice(0, 3).forEach(role => {
            const chip = document.createElement('span');
            chip.className = 'ie-login-preview-way';
            chip.textContent = role;
            ways.appendChild(chip);
          });
          if (item.roles.length > 3) {
            const more = document.createElement('span');
            more.className = 'ie-login-preview-way ie-login-preview-way--more';
            more.textContent = '+' + (item.roles.length - 3) + ' more';
            ways.appendChild(more);
          }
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
        return showcases.length > 1 && !document.hidden && !hovered && !focused &&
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
        activeIndex = (activeIndex + 1) % showcases.length;
        showShowcase(activeIndex, true);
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
      showShowcase(activeIndex, false);
      startRotation();
    } catch (_) {
      // A failed or stale inventory should never block sign-in.
    }
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', loadPreview, { once: true });
  } else loadPreview();
})();
