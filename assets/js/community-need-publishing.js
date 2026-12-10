import { supabase } from './supabaseClient.js';

const TABLE = 'community_need_publications';
const MAX_CAPABILITIES = 8;
let mounted = false;

const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, ch => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[ch]));

function validHttps(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch (_) { return false; }
}

function mount() {
  if (mounted) return;
  const projectsModal = document.getElementById('projects-modal');
  if (!projectsModal) return;
  mounted = true;

  const trigger = document.getElementById('community-need-publish-open');
  trigger?.addEventListener('click', openManager);

  const dialog = document.createElement('section');
  dialog.id = 'community-need-manager';
  dialog.hidden = true;
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-labelledby', 'community-need-heading');
  dialog.innerHTML = `
    <div class="cnm-panel">
      <header class="cnm-header">
        <div><p class="cnm-eyebrow">INNOVATION ENGINE</p><h2 id="community-need-heading">Publish a community need</h2>
        <p>Share the need, the capabilities that could help, and one clear next step.</p></div>
        <button type="button" class="cnm-close" data-close aria-label="Close">×</button>
      </header>
      <div class="cnm-layout">
        <form id="cnm-form" class="cnm-form">
          <input type="hidden" id="cnm-id">
          <label>What needs to change? <input id="cnm-title" maxlength="120" minlength="5" required placeholder="e.g. Make neighborhood food access more reliable"></label>
          <label>Describe the need <textarea id="cnm-summary" rows="4" minlength="20" maxlength="600" required placeholder="Explain the community need in plain language. Avoid private or identifying details."></textarea></label>
          <label>Organization <span>(optional)</span><input id="cnm-organization" maxlength="120" placeholder="Organization or community group"></label>
          <label>Capabilities that would help <span>(comma-separated, up to 8)</span><input id="cnm-capabilities" required placeholder="Service design, volunteer coordination, logistics"></label>
          <label>Where should interested people go? <input id="cnm-url" type="url" required placeholder="https://example.org/get-involved"></label>
          <label>Link text <input id="cnm-action" maxlength="40" value="Learn more" required></label>
          <label>Public listing expires <select id="cnm-expiry"><option value="14">In 14 days</option><option value="30" selected>In 30 days</option><option value="60">In 60 days</option><option value="90">In 90 days</option></select></label>
          <div class="cnm-consent"><strong>Before publishing</strong><p>Anyone can see the title, summary, organization, capability labels, and action link. Your account ID, profile, private project, and private idea are not included. Do not include personal or confidential information.</p></div>
          <div class="cnm-actions"><button type="button" class="cnm-secondary" data-close>Cancel</button><button type="submit" name="intent" value="draft" class="cnm-secondary">Save draft</button><button type="submit" name="intent" value="publish" class="cnm-primary">Preview & publish</button></div>
          <p id="cnm-status" class="cnm-status" role="status" aria-live="polite"></p>
        </form>
        <aside class="cnm-preview"><p class="cnm-eyebrow">PUBLIC PREVIEW</p><h3 id="cnm-preview-title">Your community need</h3><p id="cnm-preview-org">Organization</p><p id="cnm-preview-summary">Your description will appear here.</p><strong>Ways people can help</strong><div id="cnm-preview-capabilities" class="cnm-chips"></div><p class="cnm-preview-note">This is exactly the information shown on the signed-out login page.</p></aside>
      </div>
      <div class="cnm-existing"><h3>Your published needs and drafts</h3><div id="cnm-list"><p>Loading…</p></div></div>
    </div>`;
  document.body.appendChild(dialog);

  const style = document.createElement('style');
  style.textContent = `
    #community-need-manager{position:fixed;inset:0;z-index:12000;background:rgba(3,7,20,.88);backdrop-filter:blur(8px);overflow:auto;padding:clamp(10px,3vw,28px)}
    #community-need-manager[hidden]{display:none}
    .cnm-panel{max-width:980px;margin:0 auto;background:#10182c;border:1px solid rgba(0,224,255,.28);border-radius:18px;color:#f5f7ff;box-shadow:0 24px 80px #0009;overflow:hidden}
    .cnm-header{display:flex;justify-content:space-between;gap:16px;padding:22px 26px;border-bottom:1px solid #ffffff1a}
    .cnm-header h2{margin:3px 0 6px;color:#fff;font-size:clamp(1.25rem,3vw,1.7rem)}
    .cnm-header p{margin:0;color:#aebbd0;line-height:1.5}
    .cnm-eyebrow{font-size:.68rem;letter-spacing:.14em;color:#00d7ee!important;font-weight:700}
    .cnm-close{background:transparent;border:0;color:#cbd5e1;font-size:28px;cursor:pointer;align-self:flex-start}
    .cnm-layout{display:grid;grid-template-columns:minmax(0,1.2fr) minmax(230px,.8fr);gap:22px;padding:24px 26px}
    .cnm-form{display:grid;gap:13px;min-width:0}
    .cnm-form label{display:grid;gap:6px;color:#e6edf8;font-size:.88rem;font-weight:600}
    .cnm-form label span{font-weight:400;color:#91a1b8}
    .cnm-form input,.cnm-form textarea,.cnm-form select{width:100%;box-sizing:border-box;background:#0a1122;border:1px solid #34445e;border-radius:9px;color:#fff;padding:11px 12px;font:inherit;min-width:0}
    .cnm-form input:focus,.cnm-form textarea:focus,.cnm-form select:focus{outline:2px solid #00bcd4;outline-offset:1px}
    .cnm-consent{background:#0b2633;border:1px solid #126477;border-radius:10px;padding:12px 14px}
    .cnm-consent p{margin:5px 0 0;color:#bfd3df;font-size:.82rem;line-height:1.5}
    .cnm-actions{display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap}
    .cnm-actions button{border-radius:8px;padding:10px 13px;font-weight:650;cursor:pointer}
    .cnm-secondary{background:#1b2940;border:1px solid #41516a;color:#e4edf9}
    .cnm-primary{background:#00bcd4;border:1px solid #00d9ee;color:#061522}
    .cnm-status{min-height:1.2em;margin:0;color:#b9d8e2;font-size:.85rem}
    .cnm-preview{align-self:start;background:#0a1122;border:1px solid #2a405b;border-radius:12px;padding:17px;position:sticky;top:12px}
    .cnm-preview h3{margin:8px 0;color:#fff;font-size:1.15rem;line-height:1.3}
    .cnm-preview p{color:#b9c8da;line-height:1.5;overflow-wrap:anywhere}
    .cnm-preview strong{font-size:.83rem}
    .cnm-chips{display:flex;gap:6px;flex-wrap:wrap;margin-top:9px}
    .cnm-chip{font-size:.76rem;color:#8feafa;background:#0e3442;border:1px solid #1b6070;border-radius:20px;padding:5px 9px}
    .cnm-preview-note{font-size:.75rem;border-top:1px solid #ffffff1a;padding-top:10px}
    .cnm-existing{padding:0 26px 24px}
    .cnm-existing h3{font-size:1rem;color:#dce8f7}
    .cnm-record{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 0;border-top:1px solid #ffffff18}
    .cnm-record strong{display:block;color:#f2f7ff}
    .cnm-record small{color:#9eb0c6}
    .cnm-record-actions{display:flex;gap:7px;flex-wrap:wrap}
    .cnm-record-actions button{background:#1b2940;border:1px solid #41516a;color:#e4edf9;border-radius:7px;padding:7px 9px;cursor:pointer}
    .cnm-record-actions button[data-action="withdraw"]{color:#ffb8b8}
    @media(max-width:680px){.cnm-layout{grid-template-columns:1fr;padding:17px}.cnm-header{padding:18px}.cnm-preview{position:static}.cnm-existing{padding:0 17px 20px}.cnm-record{align-items:flex-start;flex-direction:column}.cnm-actions{justify-content:stretch}.cnm-actions button{flex:1}.cnm-panel{border-radius:13px}}
  `;
  document.head.appendChild(style);

  dialog.addEventListener('click', event => {
    if (event.target === dialog || event.target.closest('[data-close]')) closeManager();
    const button = event.target.closest('[data-action]');
    if (button) handleRecordAction(button.dataset.action, button.dataset.id);
  });
  const form = dialog.querySelector('#cnm-form');
  form.addEventListener('input', updatePreview);
  form.addEventListener('submit', saveNeed);
  updatePreview();
}

function closeManager() {
  const dialog = document.getElementById('community-need-manager');
  if (dialog) dialog.hidden = true;
}

function field(id) { return document.getElementById(id); }

function readForm() {
  const capabilities = field('cnm-capabilities').value.split(',')
    .map(value => value.trim()).filter(Boolean);
  return {
    id: field('cnm-id').value || null,
    need_title: field('cnm-title').value.trim(),
    need_summary: field('cnm-summary').value.trim(),
    organization_name: field('cnm-organization').value.trim() || null,
    capabilities: [...new Set(capabilities)].slice(0, MAX_CAPABILITIES),
    action_url: field('cnm-url').value.trim(),
    action_label: field('cnm-action').value.trim(),
    expires_at: new Date(Date.now() + Number(field('cnm-expiry').value) * 86400000).toISOString()
  };
}

function updatePreview() {
  const data = readForm();
  field('cnm-preview-title').textContent = data.need_title || 'Your community need';
  field('cnm-preview-org').textContent = data.organization_name || 'Charleston community';
  field('cnm-preview-summary').textContent = data.need_summary || 'Your description will appear here.';
  const chips = field('cnm-preview-capabilities');
  chips.replaceChildren();
  data.capabilities.forEach(label => {
    const chip = document.createElement('span');
    chip.className = 'cnm-chip';
    chip.textContent = label;
    chips.appendChild(chip);
  });
}

function resetForm() {
  field('cnm-form').reset();
  field('cnm-id').value = '';
  field('cnm-action').value = 'Learn more';
  field('cnm-expiry').value = '30';
  updatePreview();
}

async function openManager() {
  mount();
  const dialog = document.getElementById('community-need-manager');
  if (!dialog) return;
  dialog.hidden = false;
  resetForm();
  // Opened from the Projects dialog: register with the shared focus trap so
  // this becomes the dialog on top. Otherwise Projects' trap leaves it inert
  // (visible, but taps pass through and nothing takes focus).
  window.A11yDialog?.open(dialog, { initialFocus: '#cnm-title', onClose: closeManager });
  await loadOwnNeeds();
}

async function loadOwnNeeds() {
  const list = field('cnm-list');
  list.innerHTML = '<p>Loading your listings…</p>';
  const { data, error } = await supabase.from(TABLE)
    .select('id,need_title,status,updated_at,expires_at')
    .order('updated_at', { ascending: false }).limit(30);
  if (error) {
    list.textContent = 'Could not load your listings. Please try again.';
    return;
  }
  if (!data?.length) {
    list.innerHTML = '<p>You have not created a community-need listing yet.</p>';
    return;
  }
  list.innerHTML = data.map(row => `
    <div class="cnm-record">
      <div><strong>${escapeHtml(row.need_title)}</strong><small>${escapeHtml(row.status)} · expires ${new Date(row.expires_at).toLocaleDateString()}</small></div>
      <div class="cnm-record-actions">
        <button type="button" data-action="edit" data-id="${escapeHtml(row.id)}">Edit</button>
        ${row.status !== 'withdrawn' ? `<button type="button" data-action="withdraw" data-id="${escapeHtml(row.id)}">Withdraw</button>` : ''}
      </div>
    </div>`).join('');
}

async function handleRecordAction(action, id) {
  if (!id) return;
  if (action === 'edit') {
    const { data, error } = await supabase.from(TABLE)
      .select('id,need_title,need_summary,organization_name,capabilities,action_url,action_label,status,expires_at')
      .eq('id', id).single();
    if (error || !data) { field('cnm-status').textContent = 'Could not load that listing.'; return; }
    field('cnm-id').value = data.id;
    field('cnm-title').value = data.need_title;
    field('cnm-summary').value = data.need_summary;
    field('cnm-organization').value = data.organization_name || '';
    field('cnm-capabilities').value = (data.capabilities || []).join(', ');
    field('cnm-url').value = data.action_url;
    field('cnm-action').value = data.action_label || 'Learn more';
    const remaining = Math.ceil((Date.parse(data.expires_at) - Date.now()) / 86400000);
    field('cnm-expiry').value = String([14,30,60,90].reduce((best,n)=>Math.abs(n-remaining)<Math.abs(best-remaining)?n:best,30));
    field('cnm-status').textContent = data.status === 'published'
      ? 'Editing a public listing. Save as draft to remove it from public view, or publish the updated version.'
      : 'Editing a private draft. Choose Preview & publish when ready.';
    updatePreview();
    field('cnm-title').focus();
    return;
  }
  if (action === 'withdraw' && window.confirm('Withdraw this public community need? It will disappear from the login page.')) {
    const { error } = await supabase.from(TABLE).update({ status: 'withdrawn' }).eq('id', id);
    field('cnm-status').textContent = error ? 'Could not withdraw the listing.' : 'Listing withdrawn. It is no longer public.';
    if (!error) await loadOwnNeeds();
  }
}

async function saveNeed(event) {
  event.preventDefault();
  const intent = event.submitter?.value || 'draft';
  const data = readForm();
  const status = intent === 'publish' ? 'published' : 'draft';
  const statusEl = field('cnm-status');
  const enteredCapabilities = field('cnm-capabilities').value.split(',').map(value => value.trim()).filter(Boolean);
  if (data.capabilities.length < 1 || enteredCapabilities.length > MAX_CAPABILITIES) {
    statusEl.textContent = 'Add between 1 and 8 capabilities, separated by commas.';
    return;
  }
  if (!validHttps(data.action_url)) {
    statusEl.textContent = 'Use a valid HTTPS link for the public action.';
    return;
  }
  if (data.need_title.length < 5 || data.need_summary.length < 20 || data.action_label.length < 2) {
    statusEl.textContent = 'Complete the required fields before saving.';
    return;
  }
  if (status === 'published' && !window.confirm('Publish this listing? The title, summary, organization, capability labels, and action link will be visible to anyone, including signed-out visitors.')) return;
  const { id, ...payload } = data;
  payload.status = status;
  statusEl.textContent = status === 'published' ? 'Publishing…' : 'Saving draft…';
  let query = id
    ? supabase.from(TABLE).update(payload).eq('id', id)
    : supabase.from(TABLE).insert(payload);
  const { error } = await query;
  if (error) {
    console.error('[Community Needs] save failed:', error);
    statusEl.textContent = 'Could not save this listing. Check your connection and try again.';
    return;
  }
  statusEl.textContent = status === 'published'
    ? 'Published. This listing can now appear on the login page.'
    : 'Draft saved privately. It is not visible to visitors.';
  resetForm();
  await loadOwnNeeds();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', mount, { once: true });
} else mount();
