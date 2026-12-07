// Experience Presentation 0.3.3 across the whole app (flag ExperiencePresentationV033):
// Explore, Network, Inbox (list and conversation), You, Settings and the
// person panel, in headless Google Chrome against the fake Supabase client
// (fixture community, 20 conversations, real messages in one), at 320, 390,
// 768 and 1440 px. With the flag on: no legacy palette (navy, cyan, purple,
// gradients) on any screen, no sideways overflow, faces only under the app's
// photo policy, relationship marks, Inbox still sends, You leads with the
// person, one filled action in the panel, 44px targets, the focus ring, and
// axe finds nothing new. With the flag off: none of it. Turning it off
// restores the original markup.
//
//   node scripts/tests/browser/run-unified-ui.mjs [outDir]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(process.env.PARITY_TEST_ROOT || path.join(path.dirname(fileURLToPath(import.meta.url)), '../../..'));
const outDir = path.resolve(process.argv[2] || path.join(os.tmpdir(), 'buildspace-responsive'));
fs.mkdirSync(outDir, { recursive: true });
const CHROME = process.env.CHROME_PATH || (process.platform === 'darwin'
  ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  : 'google-chrome');

const WIDTHS = [
  { name: 'phone', width: 390, height: 844, mobile: true, ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' },
  { name: 'tablet', width: 820, height: 1180, mobile: true, ua: 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' },
  { name: 'desktop', width: 1366, height: 900, mobile: false, ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0 Safari/537.36' },
];

const stubClient = `const s = window.supabase;
export const supabase = s; export const supabaseClient = s; export default s;
export async function signInWithGitHub() {} export async function signInWithGoogle() {}
export async function ensureCommunityUser() { return window.__fixtureProfile; }
export async function isAuthenticated() { return true; }
export async function getCurrentUser() { return (await s.auth.getUser()).data.user; }
export async function getUserProfile() { return window.__fixtureProfile; }
export async function getCYNQCards() { return []; } export async function createCYNQCard() { return null; }
export async function updateCYNQCard() { return null; } export async function deleteCYNQCard() { return null; }
export async function getCYNQCardsByStage() { return []; } export async function getCYNQCardCounts() { return {}; }
export async function moveCYNQCard() { return null; }`;

const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname.endsWith('/supabaseClient.js')) { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end(stubClient); }
  if (url.pathname === '/sw.js') { res.writeHead(404); return res.end(); }
  const file = path.join(root, decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname));
  if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
// Served as buildspace.test (mapped to this server): realtimeManager.js has a
// dev-only guard on localhost/127.0.0.1 that stops Messages from loading.
const base = `http://buildspace.test:${server.address().port}`;

const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-parity-chrome-'));
const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profileDir}`, '--no-first-run', '--host-resolver-rules=MAP buildspace.test 127.0.0.1', '--no-default-browser-check', '--disable-gpu', '--no-sandbox', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
const wsUrl = await new Promise((resolve, reject) => {
  let buffer = '';
  chrome.stderr.on('data', chunk => { buffer += chunk; const m = buffer.match(/DevTools listening on (ws:\/\/\S+)/); if (m) resolve(m[1]); });
  chrome.on('error', reject);
  setTimeout(() => reject(new Error(`Chrome did not start (${CHROME})`)), 30000);
});
const targets = await (await fetch(wsUrl.replace('ws://', 'http://').replace(/\/devtools\/browser\/.*/, '/json/list'))).json();
const socket = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(resolve => socket.addEventListener('open', resolve));
let seq = 0;
const pending = new Map();
const pageErrors = [];
socket.addEventListener('message', event => {
  const msg = JSON.parse(event.data);
  if (msg.id && pending.has(msg.id)) { const { resolve, reject } = pending.get(msg.id); pending.delete(msg.id); msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result); }
  if (msg.method === 'Runtime.exceptionThrown') {
    const d = msg.params.exceptionDetails;
    pageErrors.push(`${d?.exception?.description || d?.text} @ ${d?.url || ''}`);
  }
  if (msg.method === 'Page.javascriptDialogOpening') send('Page.handleJavaScriptDialog', { accept: false }).catch(() => {});
  if (msg.method === 'Fetch.requestPaused') {
    const local = msg.params.request.url.startsWith(base);
    send(local ? 'Fetch.continueRequest' : 'Fetch.failRequest', local ? { requestId: msg.params.requestId } : { requestId: msg.params.requestId, errorReason: 'BlockedByClient' }).catch(() => {});
  }
});
const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); socket.send(JSON.stringify({ id, method, params })); });
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function evaluate(expression) {
  const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) throw new Error(`${expression.slice(0, 80)} → ${result.exceptionDetails.exception?.description || result.exceptionDetails.text}`);
  return result.result.value;
}
async function waitFor(expression, label, timeout = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeout) { if (await evaluate(`!!(${expression})`).catch(() => false)) return true; await sleep(100); }
  throw new Error(`Timed out waiting for ${label}`);
}
const results = [];
function check(ok, label, detail = '') { results.push({ ok: Boolean(ok), label }); console.log(`${ok ? '  ok  ' : '  FAIL'} ${label}${!ok && detail ? ` — ${detail}` : ''}`); }
async function shot(name) {
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(outDir, `${name}.png`), Buffer.from(data, 'base64'));
}

let current = WIDTHS[0];
// Where would a real finger or pointer land? The element must be visible,
// on screen, clear of the tab bar (unless it is in it) and own that point.
// Selectors are passed as arguments, never spliced into evaluated code.
async function callInPage(fn, ...args) {
  const global = (await send('Runtime.evaluate', { expression: 'globalThis' })).result;
  const result = await send('Runtime.callFunctionOn', { functionDeclaration: fn.toString(), objectId: global.objectId, arguments: args.map(value => ({ value })), awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  return result.result.value;
}
const locate = (selector) => callInPage(function (sel) {
  const el = document.querySelector(sel);
  if (!el) return { missing: true };
  el.scrollIntoView({ block: 'center', inline: 'nearest' });
  const r = el.getBoundingClientRect();
  const x = r.left + r.width / 2, y = r.top + r.height / 2;
  const hit = document.elementFromPoint(x, y);
  // The bottom navigation must not cover the element (the desktop side bar
  // is checked by hit-testing like everything else).
  const bar = document.getElementById('app-nav');
  const barRect = bar && !bar.hidden ? bar.getBoundingClientRect() : null;
  // A full-screen dialog over the bar (Messages below 1024px) is not covered by it.
  const barHit = barRect && document.elementFromPoint(barRect.left + barRect.width / 2, barRect.top + barRect.height / 2);
  const bottomBar = barRect && barRect.top > 0 && barRect.width >= innerWidth - 1 && !!barHit && bar.contains(barHit);
  const barTop = bottomBar ? barRect.top : innerHeight;
  const onScreen = r.width > 0 && r.height > 0 && r.left >= -1 && r.right <= innerWidth + 1 && r.top >= -1 && r.bottom <= innerHeight + 1;
  const clear = el.closest('#app-nav') ? true : r.bottom <= barTop + 1;
  return { x, y, onScreen, clear, owns: !!hit && (hit === el || el.contains(hit)), hit: hit ? (hit.id || String(hit.className).slice(0, 40) || hit.tagName) : null };
}, selector);
async function usable(selector) {
  const info = await locate(selector);
  return !info.missing && info.onScreen && info.clear && info.owns;
}
async function press(selector, label = selector) {
  const info = await locate(selector);
  if (info.missing) throw new Error(`Missing: ${label}`);
  if (!info.onScreen || !info.clear || !info.owns) throw new Error(`${label} is not usable (on screen: ${info.onScreen}, clear of tab bar: ${info.clear}, hit: ${info.hit})`);
  if (current.mobile) {
    await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: info.x, y: info.y }] });
    await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } else {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: info.x, y: info.y });
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: info.x, y: info.y, button: 'left', clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: info.x, y: info.y, button: 'left', clickCount: 1 });
  }
  await sleep(350);
}
async function step(label, fn) {
  try { await fn(); } catch (error) { check(false, label, error.message.split('\n')[0]); await shot(`${current.name}-failed-${results.length}`).catch(() => {}); }
}
const visibleText = (selector) => callInPage(function (sel) {
  const el = document.querySelector(sel);
  return el && el.getClientRects().length ? el.innerText : '';
}, selector);
const isOpen = {
  messages: `(() => { const m = document.getElementById('messages-modal'); return m && getComputedStyle(m).display !== 'none' && m.getBoundingClientRect().height > 0; })()`,
  settings: `!!document.getElementById('settings-modal-overlay')`,
  panel: `document.getElementById('node-side-panel')?.classList.contains('open')`,
  confirm: `document.getElementById('ds-confirm-modal')?.classList.contains('active')`,
};
async function closeMessages() {
  await evaluate(`window.closeMessagesModal?.(); true`);
  await waitFor(`!${isOpen.messages}`, 'messages to close', 4000).catch(() => {});
}
async function closePanel() {
  await evaluate(`window.closeNodePanel?.(); true`);
  await sleep(400);
}

// Fixture community: the assistance fixtures plus one organization the
// member owns and one open public opportunity, so Explore has something in
// every tab.
const fixtures = fs.readFileSync(path.join(root, 'scripts/tests/fixtures/assistance-fixtures.js'), 'utf8');
const fake = fs.readFileSync(path.join(root, 'scripts/tests/fixtures/fake-supabase.js'), 'utf8');
const boot = `${fixtures}\n${fake}\n(() => {
  const signedOut = (() => { try { return localStorage.getItem('__paritySignedOut') === '1'; } catch (_) { return false; } })();
  const seed = window.AssistanceFixtures.seed();
  const me = seed.community[0].id;
  seed.organizations = [{ id: '30000000-0000-4000-8000-0000000000a1', name: 'Harbor Builders', description: 'Fixture organization', status: 'active', created_by: me, created_at: '2026-09-01T00:00:00Z' }];
  seed.organization_members = [{ id: '31000000-0000-4000-8000-0000000000a1', organization_id: '30000000-0000-4000-8000-0000000000a1', community_id: me, role: 'owner', status: 'active' }];
  seed.opportunities = [{ id: '40000000-0000-4000-8000-0000000000a1', title: 'Mentor first-time founders', description: 'Fixture opportunity', status: 'open', is_public: true, application_deadline: null, organization_id: '30000000-0000-4000-8000-0000000000a1', created_at: '2026-09-02T00:00:00Z' }];
  // People you met: two events. Sam shared a large photo with consent (a full
  // size upload, 1067px); Riley's photo has no consent, so initials show;
  // Dana and Sam are already connected (so they show Connected, not Connect);
  // Riley is not.
  const [, dana, sam, riley] = seed.community;
  Object.assign(sam, { image_url: '/images/bubbleh512.png', photo_visible: true, photo_consent_at: '2026-09-01T00:00:00Z' });
  Object.assign(riley, { image_url: '/images/bubbleh.png', photo_visible: true, photo_consent_at: null });
  const eventPeers = { success: true, events: [
    { event_name: 'Charleston Founders Meetup', occurred_at: '2026-10-10T22:00:00Z', peers: [
      { edge_id: 'e1000000-0000-4000-8000-000000000001', community_id: sam.id, name: sam.name, headline: 'Frontend engineer', signal_type: 'qr_confirmed', status: 'suggested' },
      { edge_id: 'e1000000-0000-4000-8000-000000000002', community_id: dana.id, name: dana.name, headline: 'Event planner', signal_type: 'ble', status: 'promoted' },
    ] },
    { event_name: 'HCD Event', occurred_at: '2026-09-18T17:00:00Z', peers: [
      { edge_id: 'e1000000-0000-4000-8000-000000000003', community_id: riley.id, name: riley.name, headline: 'Speaker coach', signal_type: 'ble', status: 'suggested' },
    ] },
  ] };
  // The person panel reads this view.
  // Long lists for the scrolling checks: a member with many skills (Skills
  // shows 15) and 20 conversations in Inbox.
  seed.community.push({ id: '50000000-0000-4000-8000-0000000000a1', user_id: 'auth-morgan', name: 'Morgan (fixture)', interests: [],
    skills: Array.from({ length: 40 }, (_, i) => 'Skill ' + String(i + 1).padStart(2, '0')) });
  const meRow = seed.community[0];
  seed.conversations = Array.from({ length: 20 }, (_, i) => {
    const n = String(i + 1).padStart(2, '0');
    const other = { id: '51000000-0000-4000-8000-0000000000' + n, user_id: 'auth-contact-' + n, name: 'Contact ' + n, email: '' };
    return { id: '52000000-0000-4000-8000-0000000000' + n, participant_1_id: me, participant_2_id: other.id,
      participant_1: { ...meRow }, participant_2: other, last_message_at: new Date(Date.UTC(2026, 9, 16, 12, 60 - i)).toISOString(),
      last_message_preview: 'Message ' + n, created_at: '2026-10-01T00:00:00Z' };
  });
  seed.community_with_last_seen = seed.community.map(row => ({ ...row }));
  seed.messages = [
    { id: 'm1', conversation_id: '52000000-0000-4000-8000-000000000001', sender_id: '51000000-0000-4000-8000-000000000001', content: 'Hi! Saw your note about the flood map. Want to compare notes this week?', created_at: '2026-10-16T12:50:00Z', read: true },
    { id: 'm2', conversation_id: '52000000-0000-4000-8000-000000000001', sender_id: me, content: 'Yes, I have GIS data from last spring.', created_at: '2026-10-16T12:52:00Z', read: true },
    { id: 'm3', conversation_id: '52000000-0000-4000-8000-000000000001', sender_id: '51000000-0000-4000-8000-000000000001', content: 'Great. Thursday at 3?', created_at: '2026-10-16T12:59:00Z', read: false },
  ];
  const session = signedOut ? null : { access_token: 'fixture', user: { id: 'auth-me', email: 'member@example.test' } };
  window.supabase = window.createFakeSupabase(seed, { session });
  const rpc = window.supabase.rpc;
  window.__promoted = [];
  window.__eventPeerLoads = 0;
  window.supabase.rpc = async (name, args) => {
    if (name === 'get_nearify_event_peers') { window.__eventPeerLoads += 1; return { data: eventPeers, error: null }; }
    if (name === 'get_unread_count') return { data: window.__unreadCount ?? 3, error: null };
    if (name === 'promote_edge_to_connection') { window.__promoted.push(args.p_edge_id); return { data: { success: true, status: 'pending' }, error: null }; }
    return rpc(name, args);
  };
  window.__fixtureProfile = seed.community[0];
  // The map cannot load against the fake client, so the network module shows
  // a "critical error" toast that would cover controls (such as the
  // Messages close button); remove it. Production loads the map.
  const toast = 'A critical error occurred. Please reload the page.';
  new MutationObserver(() => {
    document.querySelectorAll('body *').forEach(el => {
      if ((el.textContent || '').trim() === toast && (el.parentElement?.textContent || '').trim() !== toast) el.remove();
    });
  }).observe(document, { childList: true, subtree: true });
})();`;

async function load(w) {
  current = w;
  await send('Emulation.setDeviceMetricsOverride', { width: w.width, height: w.height, deviceScaleFactor: 1, mobile: w.mobile });
  await send('Emulation.setTouchEmulationEnabled', { enabled: w.mobile, maxTouchPoints: w.mobile ? 5 : 1 });
  await send('Emulation.setUserAgentOverride', { userAgent: w.ua });
  await send('Page.navigate', { url: `${base}/index.html` });
  await waitFor(`document.readyState === 'complete'`, 'page load', 20000);
  await sleep(2500);
  if (!(await evaluate(`!!window.currentUserProfile?.id`))) {
    await evaluate(`(() => { window.currentUserProfile = window.__fixtureProfile; document.querySelectorAll('#login-section, .login-overlay, #auth-container').forEach(el => el.style.display = 'none'); window.dispatchEvent(new CustomEvent('profile-loaded', { detail: { user: { id: 'auth-me' }, profile: window.__fixtureProfile } })); })()`);
  }
  await waitFor(`window.CommandDashboard && document.querySelector('#udc-resource-tabs [data-resource="organizations"]')`, 'dashboard', 15000);
  await sleep(1200);
}

async function exploreChecks(prefix) {
  await step(`${prefix}: Organizations tab is visible and opens the organization list`, async () => {
    await press('#udc-resource-tabs [data-resource="organizations"]', 'Organizations tab');
    await waitFor(`/Harbor Builders/.test(document.getElementById('udc-resource-list')?.innerText || '')`, 'organization list', 6000);
    check(true, `${prefix}: Organizations tab is visible and opens the organization list`);
  });
  await step(`${prefix}: an organization opens its panel`, async () => {
    await press('#udc-resource-list .udc-resource-item[data-id="30000000-0000-4000-8000-0000000000a1"] .udc-resource-show-btn', 'Harbor Builders details');
    await waitFor(`${isOpen.panel} && /Harbor Builders/.test(document.getElementById('node-side-panel').innerText)`, 'organization panel', 6000);
    check(await usable('#node-side-panel [data-org-management]') || /Join requests/.test(await visibleText('#node-side-panel')), `${prefix}: an organization opens its panel`);
    await shot(`${current.name}-org-panel`);
    await closePanel();
  });
  await step(`${prefix}: Opportunities tab is visible and lists open opportunities`, async () => {
    await press('#udc-resource-tabs [data-resource="opportunities"]', 'Opportunities tab');
    await waitFor(`/Mentor first-time founders/.test(document.getElementById('udc-resource-list')?.innerText || '')`, 'opportunity list', 6000);
    check(true, `${prefix}: Opportunities tab is visible and lists open opportunities`);
  });
}

async function searchChecks(prefix) {
  await step(`${prefix}: search box is usable`, async () => {
    await evaluate(`document.getElementById('cd-explore-body')?.scrollTo?.(0, 0); document.querySelector('#command-dashboard .cd-scroll-area')?.scrollTo?.(0, 0); true`);
    await press('#global-search', 'search box');
    check(await evaluate(`document.activeElement?.id === 'global-search'`), `${prefix}: search box is usable`);
    const size = await evaluate(`parseFloat(getComputedStyle(document.getElementById('global-search')).fontSize)`);
    if (current.mobile) check(size >= 16, `${prefix}: search text is at least 16px (no iOS zoom on focus)`, `${size}px`);
    // With unread actions both header buttons show; neither may cover the
    // search field or its submit button.
    if (current.mobile) {
      await evaluate(`document.getElementById('btn-actions-mobile').dataset.empty = 'false'; true`);
      const overlap = await evaluate(`(() => {
        const box = document.getElementById('search-container').getBoundingClientRect();
        const hits = (r) => r.width && r.height && r.left < box.right && r.right > box.left && r.top < box.bottom && r.bottom > box.top;
        return ['btn-actions-mobile'].filter(id => hits(document.getElementById(id).getBoundingClientRect()));
      })()`);
      check(overlap.length === 0 && await usable('#search-button') && await usable('#btn-actions-mobile'),
        `${prefix}: with Actions showing, the search field and button stay uncovered`, `overlapping: ${overlap.join(', ')}`);
      await evaluate(`document.getElementById('btn-actions-mobile').dataset.empty = 'true'; document.getElementById('global-search').focus(); true`);
    }
    const hints = await evaluate(`(() => { const i = document.getElementById('global-search'); return [i.getAttribute('enterkeyhint'), i.getAttribute('autocapitalize'), i.getAttribute('autocomplete')].join(','); })()`);
    check(hints === 'search,off,off', `${prefix}: keyboard shows Search and does not autocapitalize`, hints);
  });
  await step(`${prefix}: typing shows suggestions on screen, below the box`, async () => {
    await send('Input.insertText', { text: 'Dana' });
    await waitFor(`(() => { const b = document.getElementById('search-suggestions'); return b && getComputedStyle(b).display !== 'none' && /Dana/.test(b.innerText); })()`, 'suggestions', 6000);
    const geo = await evaluate(`(() => { const b = document.getElementById('search-suggestions').getBoundingClientRect(); const i = document.getElementById('global-search').getBoundingClientRect(); return { below: b.top >= i.bottom - 1, onScreen: b.top >= 0 && b.top < innerHeight - 40 }; })()`);
    check(geo.below && geo.onScreen, `${prefix}: typing shows suggestions on screen, below the box`, JSON.stringify(geo));
    await shot(`${current.name}-search-suggestions`);
  });
  await step(`${prefix}: choosing a suggestion opens that person`, async () => {
    await press('#search-suggestions .search-suggestion-item', 'Dana suggestion');
    await waitFor(`${isOpen.panel}`, 'person panel', 6000);
    check(/Dana/.test(await visibleText('#node-side-panel')), `${prefix}: choosing a suggestion opens that person`);
    await closePanel();
  });
  await step(`${prefix}: Enter shows full search results`, async () => {
    await press('#global-search', 'search box');
    await evaluate(`(() => { const i = document.getElementById('global-search'); i.select(); return true; })()`);
    await send('Input.insertText', { text: 'Sam' });
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await waitFor(`(() => { const m = document.getElementById('quick-connect-modal'); return m && getComputedStyle(m).display !== 'none' && /Sam/.test(m.innerText); })()`, 'search results', 6000);
    check(true, `${prefix}: Enter shows full search results`);
    await shot(`${current.name}-search-results`);
    await evaluate(`window.closeQuickConnectModal?.(); true`);
    await sleep(300);
  });
}

async function messagesCheck(prefix, opener) {
  await step(`${prefix}: Messages opens`, async () => {
    await press(opener, 'Messages button');
    await waitFor(isOpen.messages, 'messages', 6000);
    check(true, `${prefix}: Messages opens`);
    await closeMessages();
  });
}

async function settingsCheck(prefix, open) {
  await step(`${prefix}: Settings opens the shared settings and closes`, async () => {
    await open();
    await waitFor(isOpen.settings, 'settings', 5000);
    check(await usable('#settings-close-btn'), `${prefix}: Settings opens the shared settings and closes`);
    await press('#settings-close-btn', 'Close settings');
    await waitFor(`!${isOpen.settings}`, 'settings to close', 3000);
  });
}

async function logoutChecks(prefix, openButton) {
  await step(`${prefix}: Log out → Cancel keeps you signed in`, async () => {
    await evaluate(`window.__logoutCalls = 0; window.handleLogout = async () => { window.__logoutCalls += 1; localStorage.setItem('__parityLogout', '1'); }; true`);
    await openButton();
    await waitFor(isOpen.confirm, 'logout confirmation', 4000);
    check(await usable('#ds-confirm-ok') && await usable('#ds-confirm-cancel'), `${prefix}: Log out asks first, above every surface`);
    await press('#ds-confirm-cancel', 'Cancel');
    await waitFor(`!${isOpen.confirm}`, 'confirmation to close', 3000);
    check(await evaluate(`window.__logoutCalls === 0`), `${prefix}: Log out → Cancel keeps you signed in`);
  });
  await step(`${prefix}: Log out → Confirm signs out`, async () => {
    await evaluate(`localStorage.removeItem('__parityLogout'); true`);
    await openButton();
    await waitFor(isOpen.confirm, 'logout confirmation', 4000);
    await press('#ds-confirm-ok', 'Log out');
    await waitFor(`localStorage.getItem('__parityLogout') === '1'`, 'sign-out', 6000);
    check(true, `${prefix}: Log out → Confirm signs out`);
  });
}

const NAV = (destination) => `#app-nav [data-destination="${destination}"]`;
const destination = () => evaluate(`document.body.dataset.destination || ''`);
const current_ = () => evaluate(`document.querySelector('#app-nav [aria-current="page"]')?.dataset.destination || ''`);

async function waitForPage(page, timeout = 5000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await callInPage(function (p) { return document.body.dataset.destination === p; }, page).catch(() => false)) return;
    await sleep(100);
  }
  throw new Error(`Timed out waiting for ${page} destination`);
}

async function go(page) {
  if (page === 'network') {
    // Network has no tab: You → Your Network.
    if ((await destination()) !== 'you') {
      await press(NAV('you'), 'You');
      await waitForPage('you');
    }
    await press('#btn-open-your-network', 'Your Network');
  } else {
    await press(NAV(page), page);
  }
  await waitForPage(page);
  await sleep(300);
}

// ---------------------------------------------------------------- helpers
const axeSource = fs.readFileSync(path.join(root, 'node_modules/axe-core/axe.min.js'), 'utf8');
const VIEWS = {
  narrow: { ...WIDTHS[0], name: 'narrow', width: 320, height: 640 },
  phone: WIDTHS[0],
  tablet: { ...WIDTHS[1], name: 'tablet', width: 768, height: 1024 },
  desktop: { ...WIDTHS[2], name: 'desktop', width: 1440, height: 900 },
};
const SAM = '33333333-3333-4333-8333-333333333333';
const setFlag = on => callInPage(function (v) { window.ExperiencePresentationV033 = { members: v ? [String(window.__fixtureProfile.id)] : [] }; return window.ExperiencePresentation.apply(); }, on);
const isOn = () => evaluate(`document.documentElement.classList.contains('xp-v033')`);

// Visible legacy colours inside the given roots: navy/cyan/blue/purple hues or
// gradients. The accent green family and semantic red/amber are allowed.
const legacy = (roots) => callInPage(function (q) {
  const parse = v => { const m = /rgba?\(([^)]+)\)/.exec(v); if (!m) return null; const [r, g, b, a = 1] = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r, g, b, a }; };
  const hsl = ({ r, g, b }) => { r /= 255; g /= 255; b /= 255; const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2; if (max === min) return { h: 0, s: 0, l }; const d = max - min; const s = l > .5 ? d / (2 - max - min) : d / (max + min); const h = max === r ? ((g - b) / d + (g < b ? 6 : 0)) : max === g ? (b - r) / d + 2 : (r - g) / d + 4; return { h: h * 60, s, l }; };
  const bad = new Set();
  for (const root of q.split(',').map(x => document.querySelector(x.trim())).filter(Boolean)) {
    for (const el of [root, ...root.querySelectorAll('*')]) {
      if (!el.getClientRects().length) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden') continue;
      const r = el.getBoundingClientRect();
      if (r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue;
      if (el.closest('svg')) continue; // the map's relationship colours are data
      if (el.closest('.xp-art')) continue; // photographs (and their placeholder) are imagery
      if (/gradient/.test(cs.backgroundImage)) bad.add(`${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]}#${el.id} gradient`);
      for (const [prop, width] of [['color', null], ['backgroundColor', null], ['borderTopColor', 'borderTopWidth'], ['borderLeftColor', 'borderLeftWidth']]) {
        if (width && parseFloat(cs[width]) === 0) continue;
        if (prop === 'color' && ![...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) continue;
        const c = parse(cs[prop]);
        if (!c || c.a < .2) continue;
        const { h, s, l } = hsl(c);
        // Legacy: navy/cyan/blue/purple (170–300°). Accent greens, semantic
        // reds and ambers, and the warm whites stay allowed.
        if (h > 170 && h < 300 && s > .3 && l > .08 && l < .93) bad.add(`${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]}#${el.id} ${prop} ${cs[prop]}`);
      }
    }
  }
  return [...bad].slice(0, 8);
}, roots);
const overflow = () => callInPage(function () { return document.scrollingElement.scrollWidth - innerWidth; });
const small = (sels) => callInPage(function (q) {
  return [...document.querySelectorAll(q)].filter(el => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden')
    .filter(el => el.getBoundingClientRect().height < 43.5).map(el => (el.textContent.trim() || el.getAttribute('aria-label') || el.className).slice(0, 24) + ':' + Math.round(el.getBoundingClientRect().height));
}, sels);
const axe = async (sel) => {
  if (!(await evaluate('!!window.axe'))) await evaluate(axeSource + ';true');
  const out = await evaluate(`axe.run(document.querySelector(${JSON.stringify(sel)}), { runOnly: { type: 'tag', values: ['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa'] } }).then(r => JSON.stringify(r.violations.map(v => [v.id, v.nodes.slice(0, 3).map(n => n.target.join(' ') + ' ' + (n.any[0]?.message || '').slice(0, 90))])))`);
  const list = JSON.parse(out);
  if (process.env.AXE_DEBUG) list.forEach(v => console.log('    axe', JSON.stringify(v)));
  return list.map(v => v[0]);
};
// Screens for the record: phone and desktop always; every width (and the
// flag-off "before") with UI_SHOTS=1.
const snap = async (name, phase, screen) => {
  if (process.env.UI_SHOTS || (phase === 'after' && (name === 'desktop' || name === 'phone'))) await shot(`${name}-${phase}-${screen}`);
};
async function openPanel(id) {
  await evaluate(`window.openNodePanel?.({ id: ${JSON.stringify(id)}, type: 'person' }); true`);
  await waitFor(`document.getElementById('node-side-panel')?.classList.contains('open') && document.querySelector('#node-side-panel h2')`, 'person panel', 6000);
  await sleep(400);
}
async function openThread() {
  await go('inbox');
  await waitFor(`document.querySelector('#conversations-list .conversation-item')`, 'conversations', 6000);
  await callInPage(function () { document.querySelector('#conversations-list .conversation-item').click(); return true; });
  await waitFor(`document.querySelectorAll('#messages-area .message').length >= 3`, 'messages', 6000);
  await sleep(300);
}
async function closeSettings() {
  await evaluate(`document.getElementById('settings-close-btn')?.click(); true`);
  await sleep(300);
}

try {
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: boot });
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });

  for (const name of (process.env.UI_ONLY ? process.env.UI_ONLY.split(',') : ['narrow', 'phone', 'tablet', 'desktop'])) {
    const w = VIEWS[name];
    console.log(`\nUnified UI, ${name} (${w.width}px)`);
    await load(w);

    // ---- flag off: nothing of the presentation
    // Shipped: on for every signed-in member (owner decision, 2026-12-03).
    // The rest starts from the rollback (flag off) and turns it on again.
    check(await isOn() && await evaluate(`window.ExperiencePresentationV033?.allMembers === true`), `${name}: on by default for every signed-in member`);
    await setFlag(false);
    await sleep(300);
    check(!(await isOn()), `${name}: the flag turns it off again (rollback)`);
    await go('explore');
    await sleep(400);
    await sleep(400);
    await snap(name, 'before', 'explore');
    const offExplore = await evaluate(`JSON.stringify({ xp: document.querySelectorAll('[data-xp], .xp-avatar, [data-xp-kind], .xp-rel, .udc-person-actions, .udc-resource-why').length })`);
    check(offExplore === '{"xp":0}', `${name}: flag off: Explore has no presentation elements`, offExplore);
    const axeOff = {};
    axeOff.explore = await axe('#main-content');
    await evaluate(`document.querySelector('#udc-resource-tabs [data-resource="projects"]')?.click(); true`);
    await sleep(500);
    axeOff.projects = await axe('#main-content');
    const projectsOff = await evaluate(`JSON.stringify([...document.querySelectorAll('#udc-resource-list .udc-resource-item')].map(r => r.outerHTML))`);
    await evaluate(`document.querySelector('#udc-resource-tabs [data-resource="people"]')?.click(); true`);
    await sleep(400);
    await go('you');
    await sleep(300);
    await snap(name, 'before', 'you');
    const pristineYou = await evaluate(`document.querySelector('#profile-modal .ch-profile-top').innerHTML`);
    axeOff.you = await axe('#profile-modal');
    await go('home');
    await sleep(300);
    axeOff.home = await axe('#main-content');
    await openThread();
    axeOff.inbox = await axe('#messages-modal');
    await sleep(900);
    await snap(name, 'before', 'inbox');
    await closeMessages();
    if (process.env.UI_SHOTS) {
      await go('home'); await sleep(500); await snap(name, 'before', 'home');
      await go('network'); await sleep(600); await snap(name, 'before', 'network');
      await go('home'); await openPanel(SAM); await snap(name, 'before', 'person'); await closePanel();
    }
    await go('home');

    // ---- flag on
    check(await setFlag(true) && await isOn(), `${name}: on for the listed member`);
    await sleep(500);
    await snap(name, 'after', 'home');
    let bad = await legacy('#main-content, #app-nav');
    check(!bad.length, `${name}: Home has no legacy palette`, JSON.stringify(bad));

    // Editorial Home (0.3.4): a labelled photograph and three image-led ways in.
    await waitFor(`document.querySelectorAll('.xp-ways .xp-tile img').length === 3`, 'ways in', 4000).catch(() => {});
    await sleep(500);
    const ed = await callInPage(function () {
      const hero = document.querySelector('.home-idea .xp-hero-art');
      const img = hero?.querySelector('img');
      const tiles = [...document.querySelectorAll('.xp-ways .xp-tile')];
      const label = el => el?.querySelector('figcaption')?.textContent || '';
      return {
        hero: !!hero, alt: img?.getAttribute('alt'), loaded: !!img && img.complete && img.naturalWidth > 0, local: !!img && new URL(img.src).origin === location.origin,
        heroLabel: label(hero), eyebrow: !!document.querySelector('.home-idea > .xp-eyebrow'),
        tiles: tiles.length, tileLabels: tiles.every(t => /^Illustrative photo/.test(label(t))), tileButtons: tiles.map(t => t.querySelector('button')?.textContent.trim()),
        tilesLoaded: tiles.every(t => { const i = t.querySelector('img'); return i && i.getAttribute('alt') === '' && (i.complete ? i.naturalWidth > 0 : true); }),
        heroWide: innerWidth >= 1024 ? hero.getBoundingClientRect().left > document.getElementById('home-idea-title').getBoundingClientRect().right : true,
        headingPx: parseFloat(getComputedStyle(document.getElementById('home-idea-title')).fontSize),
      };
    });
    check(ed.hero && ed.alt === '' && ed.loaded && ed.local && /^Illustrative photo · .+ \/ Unsplash$/.test(ed.heroLabel) && ed.eyebrow,
      `${name}: Home leads with a local photograph, decorative to assistive technology and labelled "Illustrative photo" with its credit`, JSON.stringify(ed));
    check(ed.heroWide && ed.headingPx >= 38, `${name}: large type, photograph beside it on desktop`, JSON.stringify({ heroWide: ed.heroWide, px: ed.headingPx }));
    check(ed.tiles === 3 && ed.tileLabels && ed.tilesLoaded, `${name}: three image-led ways in, each photo labelled illustrative`, JSON.stringify(ed));
    await callInPage(function () { document.querySelector('.xp-ways')?.scrollIntoView({ block: 'start' }); return true; });
    await sleep(500);
    await snap(name, 'after', 'home-ways');
    const tinyWays = await small('.xp-ways .xp-tile-action');
    check(!tinyWays.length, `${name}: ways-in actions are at least 44px`, JSON.stringify(tinyWays));
    const axeHome = await axe('#main-content');
    check(!axeHome.filter(v => !axeOff.home.includes(v)).length, `${name}: axe finds nothing new on the editorial Home`, JSON.stringify({ on: axeHome, off: axeOff.home }));
    await callInPage(function () { [...document.querySelectorAll('.xp-ways .xp-tile-action')].find(b => /Start here/.test(b.textContent))?.click(); return true; });
    await sleep(300);
    check(await evaluate(`document.activeElement?.id === 'home-idea-input'`), `${name}: "Start here" puts the cursor in the composer`);
    const homeOrder = await evaluate(`(() => { const g = document.querySelector('.home-grid'); const k = [...g.children]; const at = s => k.findIndex(e => e.matches(s)); return JSON.stringify({ goal: at('.home-idea'), ways: at('.xp-ways'), more: at('.home-more'), heroLast: document.querySelector('.home-idea').lastElementChild?.classList.contains('xp-hero-art') }); })()`);
    const o2 = JSON.parse(homeOrder);
    check(o2.goal < o2.ways && (o2.more < 0 || o2.ways < o2.more) && o2.heroLast, `${name}: the photo follows the composer's results; ways in come after the member's own sections`, homeOrder);
    await callInPage(function () { [...document.querySelectorAll('.xp-ways .xp-tile-action')].find(b => /Explore projects/.test(b.textContent))?.click(); return true; });
    await waitFor(`document.querySelector('#udc-resource-tabs [data-resource="projects"]')?.classList.contains('active') || document.querySelector('#udc-resource-tabs [data-resource="projects"]')?.getAttribute('aria-selected') === 'true'`, 'projects tab', 5000).catch(() => {});
    const landed = await evaluate(`(() => { const t = document.querySelector('#udc-resource-tabs [data-resource="projects"]'); return !!t && (t.classList.contains('active') || t.getAttribute('aria-selected') === 'true') && !!document.getElementById('udc-resource-list')?.getClientRects().length; })()`);
    check(landed, `${name}: "Explore projects" opens Explore on Projects`);
    await sleep(200);
    check(await evaluate(`document.activeElement === document.querySelector('#udc-resource-tabs [data-resource="projects"]')`), `${name}: keyboard focus moves to the Projects tab`);
    await evaluate(`document.querySelector('#udc-resource-tabs [data-resource="people"]')?.click(); true`);
    await sleep(300);
    await go('home');
    await sleep(300);

    // Explore
    await go('explore');
    await waitFor(`document.querySelectorAll('#udc-resource-list .udc-resource-item .xp-avatar').length >= 5`, 'faces', 6000).catch(() => {});
    await sleep(600);
    const ex = await callInPage(function (sam) {
      const rows = [...document.querySelectorAll('#udc-resource-list .udc-resource-item')];
      const row = n => rows.find(r => r.querySelector('.udc-resource-name')?.textContent.startsWith(n));
      const list = document.getElementById('udc-resource-list');
      const cols = getComputedStyle(list).gridTemplateColumns.split(' ').length;
      return {
        rows: rows.length, faces: rows.filter(r => r.querySelector(':scope > .xp-avatar[aria-hidden="true"]')).length,
        samPhoto: !!row('Sam')?.querySelector('.xp-avatar img'), rileyPhoto: !!row('Riley')?.querySelector('.xp-avatar img'), rileyInitials: row('Riley')?.querySelector('.xp-avatar')?.textContent.trim(),
        dana: row('Dana')?.querySelector('.udc-resource-meta')?.dataset.rel, jordan: row('Jordan')?.querySelector('.udc-resource-meta')?.dataset.rel,
        cols, kind: list.dataset.xpKind,
      };
    }, SAM);
    check(ex.rows >= 5 && ex.faces === ex.rows && ex.kind === 'people', `${name}: Explore people each have a face (photo or initials, hidden from assistive technology)`, JSON.stringify(ex));
    check(ex.samPhoto && !ex.rileyPhoto && /^R/.test(ex.rileyInitials || ''), `${name}: photos only where the member consented (Sam); initials otherwise (Riley)`, JSON.stringify(ex));
    check(ex.dana === 'connected' && ex.jordan === 'pending', `${name}: relationships marked with words and a mark (connected, pending)`, JSON.stringify(ex));
    // The direct path to people (hybrid decision): contact from the row.
    const dp = await callInPage(function () {
      const rows = [...document.querySelectorAll('#udc-resource-list .udc-resource-item')];
      const row = n => rows.find(r => r.querySelector('.udc-resource-name')?.textContent.startsWith(n));
      const acts = r => [...(r?.querySelectorAll('.udc-person-actions > *') || [])].map(e => e.textContent.trim());
      return { dana: acts(row('Dana')), sam: acts(row('Sam')), jordan: acts(row('Jordan')), riley: acts(row('Riley')), rileyWhy: row('Riley')?.querySelector('.udc-resource-meta')?.textContent,
        profileLabel: row('Riley')?.querySelector('.udc-person-profile')?.getAttribute('aria-label') };
    });
    check(JSON.stringify(dp.dana) === '["Message","Profile"]' && JSON.stringify(dp.sam) === '["Message","Profile"]' && JSON.stringify(dp.jordan) === '["Profile"]' && JSON.stringify(dp.riley) === '["Connect","Profile"]',
      `${name}: each person can be contacted from the row: Message if connected, Connect if not; a pending request only says so once`, JSON.stringify(dp));
    check(/^Lists public speaking$/.test(dp.rileyWhy || '') && /^View profile of R/.test(dp.profileLabel || ''), `${name}: why this person, in declared terms; Profile stays available`, JSON.stringify(dp));
    const tinyPeople = await small('#udc-resource-list :is(.udc-person-message, .udc-person-connect)');
    check(!tinyPeople.length, `${name}: Message and Connect are at least 44px`, JSON.stringify(tinyPeople));
    // Connect: nothing is sent until "Send request".
    const insertsBefore = await evaluate(`(window.supabase.__log || []).filter(e => e.table === 'connections' && e.mode === 'insert').length`);
    await callInPage(function () { [...document.querySelectorAll('#udc-resource-list .udc-resource-item')].find(r => /^Riley/.test(r.querySelector('.udc-resource-name')?.textContent)).querySelector('.udc-person-connect').click(); return true; });
    await sleep(200);
    const confirmShown = await callInPage(function () {
      const form = document.querySelector('#udc-resource-list .udc-person-note');
      const row = form?.closest('.udc-resource-item'), f = form?.getBoundingClientRect(), r = row?.getBoundingClientRect();
      const inside = !!f && f.left >= r.left - 1 && f.right <= r.right + 1 && f.top >= r.top - 1 && f.bottom <= r.bottom + 1;
      const overlaps = [...document.querySelectorAll('#udc-resource-list .udc-resource-item')].filter(o => o !== row).some(o => { const b = o.getBoundingClientRect(); return f && f.left < b.right && f.right > b.left && f.top < b.bottom && f.bottom > b.top; });
      return { shown: !!form, inside, overlaps, text: form?.querySelector('.udc-person-note-hint')?.textContent || '', focus: document.activeElement?.textContent?.trim(), expanded: document.querySelector('.udc-person-connect[aria-expanded="true"]') != null };
    });
    const afterOpen = await evaluate(`(window.supabase.__log || []).filter(e => e.table === 'connections' && e.mode === 'insert').length`);
    check(confirmShown.inside && !confirmShown.overlaps, `${name}: the Connect confirmation stays inside its card and covers no other person`, JSON.stringify(confirmShown));
    check(confirmShown.shown && /can accept or decline/.test(confirmShown.text) && confirmShown.focus === 'Send request' && confirmShown.expanded && afterOpen === insertsBefore,
      `${name}: Connect shows what will happen and sends nothing yet`, JSON.stringify({ ...confirmShown, insertsBefore, afterOpen }));
    // An optional note, labelled with who sees it, goes with the request.
    const noteField = await callInPage(function () {
      const form = document.querySelector('#udc-resource-list .udc-person-note');
      const area = form?.querySelector('textarea.udc-person-note-text');
      const label = area && form.querySelector(`label[for="${area.id}"]`)?.textContent.replace(/\s+/g, ' ').trim();
      if (area) area.value = '  Loved your talk on   civic data.  ';
      return { area: !!area, label, max: area?.maxLength };
    });
    check(noteField.area && /^Add a note \(optional, only R\S* .*sees it\)$/.test(noteField.label || '') && noteField.max === 280,
      `${name}: an optional note, labelled with who sees it, up to 280 characters`, JSON.stringify(noteField));
    await callInPage(function () { document.querySelector('#udc-resource-list .udc-person-note button[type="submit"]').click(); return true; });
    await waitFor(`[...document.querySelectorAll('#udc-resource-list .udc-resource-item')].find(r => /^Riley/.test(r.querySelector('.udc-resource-name')?.textContent))?.querySelector('.udc-resource-meta')?.textContent === 'Connection request'`, 'pending after send', 4000).catch(() => {});
    const sent = await callInPage(function () {
      const r = [...document.querySelectorAll('#udc-resource-list .udc-resource-item')].find(x => /^Riley/.test(x.querySelector('.udc-resource-name')?.textContent));
      const ins = (window.supabase.__log || []).filter(e => e.table === 'connections' && e.mode === 'insert');
      const last = ins[ins.length - 1]?.payload || {};
      return { status: r?.querySelector('.udc-resource-meta')?.textContent, connectGone: !r?.querySelector('.udc-person-connect'), inserts: ins.length, payload: { status: last.status, type: last.type, hasContext: 'context_type' in last, note: last.request_note }, focus: document.activeElement?.getAttribute('aria-label') };
    });
    check(sent.status === 'Connection request' && sent.connectGone && sent.inserts === insertsBefore + 1 && sent.payload.status === 'pending' && sent.payload.type === 'generic' && !sent.payload.hasContext && /^View profile of R/.test(sent.focus || ''),
      `${name}: Send request creates one plain pending request; the row shows it and keeps focus nearby`, JSON.stringify(sent));
    check(sent.payload.note === 'Loved your talk on civic data.', `${name}: the note is sent with the request, tidied`, JSON.stringify(sent.payload));
    // Before the database has the note column, the request still goes, without it.
    const fallback = await callInPage(async function () {
      const real = window.supabase.from;
      const inserts = [];
      window.supabase.from = (table) => ({ insert: async (row) => { inserts.push(row); return 'request_note' in row ? { data: null, error: { code: 'PGRST204', message: "Could not find the 'request_note' column of 'connections'" } } : { data: [row], error: null }; } });
      try { return { result: await window.ConnectionNotes.insertRequest({ from_user_id: 'a', to_user_id: 'b', status: 'pending', type: 'generic' }, 'Hello'), inserts }; }
      finally { window.supabase.from = real; }
    });
    check(!fallback.result.error && fallback.result.noteDropped && fallback.inserts.length === 2 && !('request_note' in fallback.inserts[1]),
      `${name}: without the note column yet, the request is sent without the note and that is said`, JSON.stringify(fallback));
    // Connected meanwhile (another tab): Connect → Send request shows Message, not a request.
    const morgan = await callInPage(async function () {
      const row = [...document.querySelectorAll('#udc-resource-list .udc-resource-item')].find(r => r.querySelector('.udc-person-connect'));
      if (!row) return { skipped: true };
      const id = row.dataset.id;
      window.supabase.__db.connections.push({ from_user_id: id, to_user_id: String(window.__fixtureProfile.id), status: 'accepted' });
      row.querySelector('.udc-person-connect').click();
      await new Promise(r => setTimeout(r, 100));
      row.querySelector('.udc-person-note button[type="submit"]').click();
      await new Promise(r => setTimeout(r, 600));
      const now = document.querySelector(`#udc-resource-list .udc-resource-item[data-id="${CSS.escape(id)}"]`);
      return { message: !!now?.querySelector('.udc-person-message'), meta: now?.querySelector('.udc-resource-meta')?.textContent, focus: document.activeElement?.textContent?.trim() };
    });
    check(morgan.skipped || (morgan.message && morgan.meta === 'Connected' && morgan.focus === 'Message'), `${name}: someone connected meanwhile shows Message, not a request`, JSON.stringify(morgan));

    // A pending request's note shows in the person panel, as text, to the two members.
    const notePanel = await callInPage(async function () {
      const me = String(window.__fixtureProfile.id);
      const row = [...document.querySelectorAll('#udc-resource-list .udc-resource-item')].find(r => /^Jordan/.test(r.querySelector('.udc-resource-name')?.textContent));
      const conn = window.supabase.__db.connections.find(c => c.status === 'pending' && [c.from_user_id, c.to_user_id].map(String).includes(String(row?.dataset.id)) && [c.from_user_id, c.to_user_id].map(String).includes(me));
      if (!row || !conn) return { skipped: true };
      if (!conn.id) conn.id = '61000000-0000-4000-8000-0000000000aa';
      conn.request_note = 'Hi <b>there</b>, saw your workshop.';
      row.querySelector('.udc-person-profile').click();
      for (let i = 0; i < 40 && !document.querySelector('#node-side-panel [data-connection-note]'); i++) await new Promise(r => setTimeout(r, 100));
      const note = document.querySelector('#node-side-panel [data-connection-note]');
      const out = { label: note?.querySelector('.connection-request-note-label')?.textContent, text: note?.querySelector('.connection-request-note-text')?.textContent, html: !!note?.querySelector('b'), mine: String(conn.from_user_id) === me };
      window.closeNodePanel?.();
      delete conn.request_note;
      await new Promise(r => setTimeout(r, 300));
      return out;
    });
    check(notePanel.skipped || (notePanel.text === 'Hi <b>there</b>, saw your workshop.' && !notePanel.html && (notePanel.mine ? notePanel.label === 'Your note' : /^\S+’s note$/.test(notePanel.label || ''))),
      `${name}: a request's note shows in the person panel, as plain text`, JSON.stringify(notePanel));
    if (name === 'desktop') check(ex.cols >= 2, `${name}: people fill the width as cards`, String(ex.cols));
    bad = await legacy('#main-content, #network-reflection');
    check(!bad.length, `${name}: Explore has no legacy palette`, JSON.stringify(bad));
    check((await overflow()) <= 0, `${name}: Explore has no sideways overflow`);
    for (const tab of ['projects', 'themes', 'organizations', 'opportunities']) {
      await evaluate(`document.querySelector('#udc-resource-tabs [data-resource="${tab}"]')?.click(); true`);
      await sleep(500);
      bad = await legacy('#main-content');
      check(!bad.length && (await overflow()) <= 0, `${name}: Explore ${tab}: no legacy palette, no overflow`, JSON.stringify(bad));
      if (tab !== 'themes') {
        const cards = await callInPage(function (t) {
          const rows = [...document.querySelectorAll('#udc-resource-list .udc-resource-item[data-id]')];
          const peopleFree = new Set(window.EditorialPhotos.PHOTOS.filter(p => p.people === false).map(p => p.id));
          return { kind: document.getElementById('udc-resource-list').dataset.xpKind, rows: rows.length, art: rows.filter(r => /^Illustrative photo, not of this (project|organization|opportunity) · /.test(r.querySelector(':scope > .xp-art figcaption')?.textContent || '') && r.querySelector(':scope > .xp-art img')?.getAttribute('alt') === '' && peopleFree.has(r.querySelector(':scope > .xp-art')?.dataset.xpPhoto)).length };
        }, tab);
        check(cards.kind === tab && cards.rows > 0 && cards.art === cards.rows, `${name}: Explore ${tab} are image cards with people-free photos labelled "not of this …"`, JSON.stringify(cards));
        if (tab === 'projects') {
          const axeProjects = await axe('#main-content');
          check(!axeProjects.filter(v => !axeOff.projects.includes(v)).length, `${name}: axe finds nothing new on Explore projects`, JSON.stringify({ on: axeProjects, off: axeOff.projects }));
          // (Rows animate their border; read it once the transition is over.)
          const sel = await callInPage(async function () { const r = document.querySelector('#udc-resource-list .udc-resource-item[data-id]'); r.classList.add('is-selected'); await new Promise(res => setTimeout(res, 600)); const c = getComputedStyle(r).borderTopColor; r.classList.remove('is-selected'); return c; });
          check(sel === 'rgb(128, 214, 163)', `${name}: a selected project card keeps its accent border`, sel);
        }
        await snap(name, 'after', `explore-${tab}`);
      } else {
        await waitFor(`!document.querySelector('#udc-resource-list .xp-art')`, 'skills list', 3000).catch(() => {});
        const none = await evaluate(`document.querySelectorAll('#udc-resource-list .xp-art').length`);
        check(none === 0, `${name}: skills stay a compact list (no photographs)`, String(none));
      }
    }
    await evaluate(`document.querySelector('#udc-resource-tabs [data-resource="people"]')?.click(); true`);
    await sleep(500);
    // Keyboard focus (Tab from the element before), as :focus-visible needs.
    await callInPage(function () { const b = document.querySelector('#udc-resource-list .udc-resource-show-btn'); const all = [...document.querySelectorAll('button, a[href], input')].filter(e => e.getClientRects().length); all[all.indexOf(b) - 1]?.focus(); return true; });
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    const ring = await callInPage(function () {
      const b = document.activeElement;
      const cs = getComputedStyle(b); return { el: b.className, w: cs.outlineWidth, c: cs.outlineColor, o: cs.outlineOffset, s: cs.outlineStyle };
    });
    check(ring.s === 'solid' && parseFloat(ring.w) >= 2 && ring.c === 'rgb(128, 214, 163)', `${name}: Explore focus ring is the accent ring`, JSON.stringify(ring));
    await snap(name, 'after', 'explore');
    const axeExplore = await axe('#main-content');
    check(!axeExplore.filter(v => !axeOff.explore.includes(v)).length, `${name}: axe finds nothing new on Explore`, JSON.stringify({ on: axeExplore, off: axeOff.explore }));

    // Network
    await go('network');
    await sleep(600);
    bad = await legacy('#main-content, #network-reflection');
    check(!bad.length && (await overflow()) <= 0, `${name}: Network has no legacy palette and no overflow`, JSON.stringify(bad));
    await snap(name, 'after', 'network');

    // Inbox
    await openThread();
    bad = await legacy('#messages-modal');
    check(!bad.length, `${name}: Inbox has no legacy palette`, JSON.stringify(bad));
    const inbox = await callInPage(function () {
      const content = document.querySelector('#messages-modal > .modal-content').getBoundingClientRect();
      const nav = document.getElementById('app-nav').getBoundingClientRect();
      const input = document.querySelector('.message-input').getBoundingClientRect();
      const sent = document.querySelector('#messages-area .message.sent .message-bubble');
      const recv = document.querySelector('#messages-area .message.received .message-bubble');
      return {
        fill: innerWidth >= 1024 ? Math.abs(content.right - innerWidth) < 2 && Math.abs(content.top) < 2 && Math.abs(content.left - nav.right) < 3 : true,
        inputClear: innerWidth >= 1024 || input.bottom <= nav.top + 1,
        // Sent messages hug the right edge, received the left.
        // Sent messages carry their avatar on the right, received on the left.
        sentRight: sent && recv ? (() => { const side = b => b.closest('.message').querySelector('.message-avatar').getBoundingClientRect().left - b.getBoundingClientRect().left; return side(sent) > 0 && side(recv) < 0; })() : false,
        sentBg: sent && getComputedStyle(sent).backgroundColor, recvBg: recv && getComputedStyle(recv).backgroundColor,
      };
    });
    check(inbox.fill && inbox.inputClear && inbox.sentRight && inbox.sentBg !== inbox.recvBg,
      `${name}: Inbox fills its space (desktop), composer above the navigation (phones), bubbles distinguish sides`, JSON.stringify(inbox));
    const before = await evaluate(`document.querySelectorAll('#messages-area .message').length`);
    await callInPage(function () { const t = document.querySelector('.message-input'); t.focus(); t.value = 'See you then'; t.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('.send-button').click(); return true; });
    await waitFor(`document.querySelectorAll('#messages-area .message').length > ${before}`, 'sent message', 6000).catch(() => {});
    const after = await evaluate(`[...document.querySelectorAll('#messages-area .message.sent')].some(m => /See you then/.test(m.textContent))`);
    check(after, `${name}: Inbox still sends a message`);
    const tiny = await small('#messages-modal :is(.new-message-btn, .send-button, .conversation-item, .modal-close, #conv-search-input)');
    check(!tiny.length, `${name}: Inbox controls are at least 44px`, JSON.stringify(tiny));
    const del = await callInPage(function () {
      const b = [...document.querySelectorAll('#messages-area .msg-delete-btn')].find(x => x.getClientRects().length && getComputedStyle(x).visibility !== 'hidden' && getComputedStyle(x).opacity !== '0');
      if (!b) return { none: true };
      const r = b.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const hits = [[-20, 0], [20, 0], [0, -20], [0, 20]].map(([dx, dy]) => document.elementFromPoint(cx + dx, cy + dy) === b);
      // A tap on the bubble's own corner, inside the text, is not Delete.
      const bubble = b.closest('.message-bubble').getBoundingClientRect();
      const inside = document.elementFromPoint(bubble.right - 15, bubble.top + 15);
      return { hits, colour: getComputedStyle(b).color, insideIsDelete: inside === b || !!inside?.closest?.('.msg-delete-btn') };
    });
    const hitsOut = del.hits && [del.hits[1], del.hits[2]].every(Boolean); // right and up: away from the bubble
    check(!del.none && hitsOut && !del.insideIsDelete && del.colour === 'rgb(242, 184, 181)',
      `${name}: delete has a 44px hit area that grows away from the message, never over its text, in the danger colour`, JSON.stringify(del));
    await sleep(1200); // messages fade in
    bad = await legacy('#messages-modal');
    check(!bad.length, `${name}: Inbox keeps the palette while typing`, JSON.stringify(bad));
    await snap(name, 'after', 'inbox');
    const axeInbox = await axe('#messages-modal');
    check(!axeInbox.filter(v => !axeOff.inbox.includes(v)).length, `${name}: axe finds nothing new in Inbox`, JSON.stringify({ on: axeInbox, off: axeOff.inbox }));
    check((await overflow()) <= 0, `${name}: Inbox has no sideways overflow`);
    await evaluate(`document.activeElement?.blur(); true`);
    await sleep(450);
    await closeMessages();

    // You
    await go('you');
    await sleep(500);
    const you = await callInPage(function () {
      const top = document.querySelector('#profile-modal .ch-profile-top');
      const kids = [...top.children];
      const at = sel => kids.findIndex(k => k.matches(sel));
      const edit = document.getElementById('btn-open-profile-editor');
      return { header: at('.ch-profile-header'), now: at('.ch-right-now-card'), cards: at('.ch-profile-cards'), network: at('.ch-your-network'), account: at('.xp-account-label'), apps: at('.ch-network-experiences-card'), actions: at('.ch-profile-actions'), editBg: getComputedStyle(edit).backgroundColor };
    });
    const order = ['header', 'now', 'cards', 'network', 'account', 'apps', 'actions'].map(k => you[k]).filter(i => i >= 0);
    check(order.length >= 6 && order.every((v, i) => i === 0 || v > order[i - 1]) && you.editBg !== 'rgb(128, 214, 163)',
      `${name}: You leads with the person (what they look for, bring and like), then their network, then the account; editing is secondary`, JSON.stringify(you));
    bad = await legacy('#profile-modal');
    check(!bad.length && (await overflow()) <= 0, `${name}: You has no legacy palette and no overflow`, JSON.stringify(bad));
    const axeYou = await axe('#profile-modal');
    check(!axeYou.filter(v => !axeOff.you.includes(v)).length, `${name}: axe finds nothing new on You`, JSON.stringify({ on: axeYou, off: axeOff.you }));
    await snap(name, 'after', 'you');
    // Settings
    await evaluate(`document.getElementById('btn-profile-settings')?.click(); true`);
    await waitFor(`!!document.getElementById('settings-modal-overlay')`, 'Settings', 4000);
    await sleep(300);
    bad = await legacy('#settings-modal-overlay');
    const save = await evaluate(`getComputedStyle(document.getElementById('settings-save-btn')).backgroundColor`);
    check(!bad.length && save === 'rgb(128, 214, 163)', `${name}: Settings has no legacy palette; Save is the one filled action`, JSON.stringify([bad, save]));
    await snap(name, 'after', 'settings');
    await closeSettings();
    await go('home');

    // Person panel
    await openPanel(SAM);
    bad = await legacy('#node-side-panel');
    const filled = await callInPage(function () { return [...document.querySelectorAll('#node-side-panel .node-panel-actions button')].filter(b => b.getClientRects().length && getComputedStyle(b).backgroundColor === 'rgb(128, 214, 163)').map(b => b.textContent.trim()); });
    check(!bad.length && filled.length === 1, `${name}: the person panel has no legacy palette and one filled action`, JSON.stringify([bad, filled]));
    const tinyPanel = await small('#node-side-panel .node-panel-actions button');
    check(!tinyPanel.length, `${name}: panel actions are at least 44px`, JSON.stringify(tinyPanel));
    await snap(name, 'after', 'person');
    await closePanel();

    // ---- rollback, in place: no navigation between the snapshots, so the
    // screen is not re-rendered and only stop() can restore it.
    const rel = () => evaluate(`JSON.stringify([...document.querySelectorAll('#udc-resource-list .udc-resource-item')].map(r => r.outerHTML))`);
    // You: open with the flag off, turn it on in place, then off again.
    check(!(await setFlag(false)), `${name}: turned off`);
    await go('you');
    await sleep(300);
    const youOff = await evaluate(`document.querySelector('#profile-modal .ch-profile-top').innerHTML`);
    await setFlag(true);
    await waitFor(`!!document.querySelector('#profile-modal .ch-profile-top > .xp-account-label')`, 'You composed', 4000);
    const youOn = await evaluate(`document.querySelector('#profile-modal .ch-profile-top').innerHTML`);
    await setFlag(false);
    const youBack = await evaluate(`document.querySelector('#profile-modal .ch-profile-top').innerHTML`);
    check(youOn !== youOff && youBack === youOff, `${name}: rollback in place: You goes back exactly, without a re-render`);
    // Explore: the same.
    await go('explore');
    await sleep(400);
    const exOff = await rel();
    await setFlag(true);
    await waitFor(`document.querySelectorAll('#udc-resource-list .xp-avatar img').length >= 1`, 'Explore photo', 6000);
    // A photo that fails to load falls back to initials, and isn't retried.
    const broken = await callInPage(async function () {
      const img = document.querySelector('#udc-resource-list .xp-avatar img');
      const avatar = img.parentElement;
      img.dispatchEvent(new Event('error'));
      document.getElementById('udc-resource-list').append(document.createComment('poke')); // a DOM change re-runs the enhancer
      await new Promise(r => setTimeout(r, 400));
      return { img: !!avatar.querySelector('img'), text: avatar.textContent.trim() };
    });
    check(!broken.img && /^[A-Z]{1,2}$/.test(broken.text), `${name}: a photo that fails falls back to initials and isn't requested again`, JSON.stringify(broken));
    await setFlag(false);
    const exBack = await rel();
    const leftovers = await evaluate(`document.querySelectorAll('[data-xp], .xp-avatar, [data-xp-kind], .xp-rel, [data-xp-duplicate]').length + getComputedStyle(document.documentElement).getPropertyValue('--xp-desktop-nav-w').length`);
    check(exBack === exOff && leftovers === 0, `${name}: rollback in place: Explore rows go back exactly, nothing left`, String(leftovers));
    // Projects tab and Home: same, in place.
    await evaluate(`document.querySelector('#udc-resource-tabs [data-resource="projects"]')?.click(); true`);
    await sleep(500);
    const prOff = await evaluate(`JSON.stringify([...document.querySelectorAll('#udc-resource-list .udc-resource-item')].map(r => r.outerHTML))`);
    await setFlag(true);
    await waitFor(`document.querySelector('#udc-resource-list .xp-art')`, 'project photos', 4000).catch(() => {});
    await setFlag(false);
    const prBack = await evaluate(`JSON.stringify([...document.querySelectorAll('#udc-resource-list .udc-resource-item')].map(r => r.outerHTML))`);
    check(prBack === prOff && prOff === projectsOff, `${name}: rollback in place: project cards go back exactly`);
    await evaluate(`document.querySelector('#udc-resource-tabs [data-resource="people"]')?.click(); true`);
    await go('home');
    await sleep(300);
    const homeOff = await evaluate(`document.querySelector('.home-view').outerHTML`);
    await setFlag(true);
    await waitFor(`document.querySelector('.xp-ways .xp-tile')`, 'ways in', 4000).catch(() => {});
    await setFlag(false);
    const homeBack = await evaluate(`document.querySelector('.home-view').outerHTML`);
    check(homeBack === homeOff, `${name}: rollback in place: Home goes back exactly (no photo, ways in, eyebrow or classes left)`);
    // A photo read that answers after the presentation is turned off adds nothing.
    await callInPage(function () {
      const sb = window.supabase; const from = sb.from.bind(sb);
      window.__xpFrom = sb.from;
      sb.from = t => {
        const q = from(t);
        if (t !== 'community') return q;
        return { select: (...a) => ({ in: (...b) => new Promise(r => setTimeout(() => r(from(t).select(...a).in(...b)), 700)) }) };
      };
      return true;
    });
    await setFlag(true);
    await sleep(100);
    await setFlag(false);
    await sleep(1200);
    const late = await evaluate(`document.querySelectorAll('.xp-avatar, [data-xp]').length`);
    await callInPage(function () { window.supabase.from = window.__xpFrom; delete window.__xpFrom; return true; });
    check(late === 0, `${name}: a photo read that answers after turning off adds nothing`, String(late));
    // ...and leaves no photo decision behind for whoever turns it on next
    // (another viewer): the stale reply arrived while off, above.
    await callInPage(function () {
      window.__xpPolicy = [window.shouldHideProfilePhoto, window.profilePhotoUrl];
      window.shouldHideProfilePhoto = () => true; window.profilePhotoUrl = () => null;
      return true;
    });
    await setFlag(true);
    await waitFor(`document.querySelectorAll('#udc-resource-list .xp-avatar').length >= 5`, 'faces', 6000);
    await sleep(800);
    const stale = await evaluate(`document.querySelectorAll('#udc-resource-list .xp-avatar img').length`);
    await setFlag(false);
    await callInPage(function () { [window.shouldHideProfilePhoto, window.profilePhotoUrl] = window.__xpPolicy; delete window.__xpPolicy; return true; });
    check(stale === 0, `${name}: a late reply leaves no photo decisions for the next viewer`, String(stale));
    await go('home');
  }
} catch (error) {
  check(false, 'Run aborted', error.message);
  await shot('zz-failure').catch(() => {});
} finally {
  socket.close();
  const exited = new Promise(resolve => chrome.once('exit', resolve));
  chrome.kill();
  await Promise.race([exited, sleep(3000)]);
  server.close();
  try { fs.rmSync(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch (_) { /* temp profile */ }
  const failed = results.filter(r => !r.ok);
  console.log(`\n${failed.length ? '❌' : '✅'} ${results.length - failed.length}/${results.length} unified UI checks passed. Screenshots: ${outDir}`);
  process.exit(failed.length ? 1 : 0);
}
