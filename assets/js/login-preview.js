/* Login preview reads only the purpose-built, explicitly published public feed.
 * It never queries ideas, projects, profiles, or member capability records.
 */
(function () {
  'use strict';
  const ROTATE_MS = 6500;
  const preview = document.getElementById('ie-login-preview');
  const link = document.getElementById('ie-login-preview-link');
  const kicker = document.getElementById('ie-login-preview-kicker');
  const title = document.getElementById('ie-login-preview-title');
  const organization = document.getElementById('ie-login-preview-org');
  const bridge = document.getElementById('ie-login-preview-bridge');
  const ways = document.getElementById('ie-login-preview-ways');
  const action = preview?.querySelector('.ie-login-preview-action');
  if (!preview || !link || !kicker || !title || !organization || !bridge || !ways || !action) return;

  const safeHttpsUrl = value => {
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
    } catch (_) { return null; }
  };

  function validNeed(row) {
    const url = safeHttpsUrl(row?.action_url);
    return row && typeof row.need_title === 'string' && row.need_title.trim() &&
      typeof row.need_summary === 'string' && row.need_summary.trim() &&
      Array.isArray(row.capabilities) && row.capabilities.length > 0 && url
      ? { ...row, action_url: url,
          capabilities: row.capabilities.filter(value => typeof value === 'string' && value.trim()).slice(0, 3) }
      : null;
  }

  async function loadPreview() {
    try {
      const { supabase } = await import('./supabaseClient.js');
      const { data, error } = await supabase
        .from('published_community_needs')
        .select('id,need_title,need_summary,organization_name,capabilities,action_label,action_url,published_at,expires_at')
        .gt('expires_at', new Date().toISOString())
        .order('published_at', { ascending: false })
        .limit(12);
      if (error) throw error;
      const needs = (Array.isArray(data) ? data : []).map(validNeed).filter(Boolean);
      if (!needs.length) return;

      let activeIndex = 0, hovered = false, focused = false, rotationTimer = null, transitionTimer = null;
      function showNeed(index, animate) {
        const item = needs[index];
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
          action.textContent = (item.action_label || 'Learn more') + ' →';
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
        return needs.length > 1 && !document.hidden && !hovered && !focused &&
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
        activeIndex = (activeIndex + 1) % needs.length;
        showNeed(activeIndex, true);
      }
      preview.addEventListener('mouseenter', () => { hovered = true; stopRotation(); });
      preview.addEventListener('mouseleave', () => { hovered = false; startRotation(); });
      preview.addEventListener('focusin', () => { focused = true; stopRotation(); });
      preview.addEventListener('focusout', event => {
        if (!preview.contains(event.relatedTarget)) { focused = false; startRotation(); }
      });
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) stopRotation();
        else startRotation();
      });
      showNeed(activeIndex, false);
      startRotation();
    } catch (_) {
      // A missing feed or unavailable database must never block sign-in.
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', loadPreview, { once: true });
  } else loadPreview();
})();
