// Responsive feature parity: one navigation and the same functions at phone,
// tablet and desktop widths.
//
//   node scripts/tests/browser/run-responsive-parity.mjs [outDir]
//
// Serves this repository locally and opens the real index.html in headless
// Google Chrome, replacing only supabaseClient.js with a stub backed by the
// test-only fake client (scripts/tests/fixtures). At each width it drives the
// app with real touch or mouse input at element coordinates, so a control
// that is hidden, off-screen or covered by another surface fails the run:
//   - the shared navigation (#app-nav): Home · Explore · Inbox · You, in
//     that order, as a bottom bar or side bar; no other navigation. Network
//     has no tab: You → Your Network opens it, with You marked
//   - each destination, its active state, and history left untouched
//   - Inbox (Messages) and You (profile) from every page
//   - Actions, Settings and Admin entry points
//   - Explore: Organizations and Opportunities, organization management,
//     and notification links opening panels over any page
//   - what Home, Explore and Network each show (and do not show), including
//     after resizing across the breakpoint
//   - Network: people, requests, search, the map and "People you met"
//     (event names and dates, consented photos at card size, Connect)
//   - search from Network: people stay in Network, anything else opens in
//     Explore
//   - scrolling: with a mouse wheel (and touch drags on touch screens) the
//     last item of Home, Explore, Network, Inbox and You can be reached,
//     clear of the navigation, at phone, tablet, short and desktop sizes,
//     after switching pages, closing a panel and resizing
//   - closing dialogs: with iOS-sized safe areas, the You (profile) close
//     button sits below the status bar / Dynamic Island, is at least 44px,
//     clear of the profile header, stays put while the profile scrolls, and
//     a real tap closes it back to the same page; Messages, Settings, Actions
//     and goal assistance close the same way
//   - Messages: a real tap on a conversation opens its chat, which can be
//     written in, from phones through iPads and 769–1023px windows to desktop;
//     rotating an iPad with a conversation open keeps that conversation
//   - Home during unread refreshes (every 30 seconds and when messages are
//     read): expanded sections, unfinished text, focus and scroll stay, and
//     the Inbox badge shows the new count
//   - Settings → "Map suggestions": one switch, on by default, saved on the
//     device and announced to the map; no separate Discovery button or
//     preferences dialog
//   - Settings itself, from phones (portrait and landscape) through iPads to
//     short laptop windows: header and Save stay in view while the body
//     scrolls, comfortable touch targets, a labelled dialog that keeps
//     keyboard focus and returns it, only settings that work (no Quiet
//     Mode, language, email or push, whose stored values are kept), Save-only
//     saving
//   - Explore search: keyboard-safe input, suggestions on screen, opening a
//     result, and Enter for full results
//   - goal assistance on phones and tablets, closed by navigating away
//   - resizing across the desktop breakpoint, signed-out boot
//   - Log out (cancel keeps you signed in; confirm signs out)
// Screenshots are written to outDir. Requires Google Chrome.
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
    { id: 'm1', conversation_id: '52000000-0000-4000-8000-000000000001', sender_id: '51000000-0000-4000-8000-000000000001', content: 'Hi! Saw your note about the flood map — want to compare notes this week?', created_at: '2026-10-16T12:50:00Z', read: true },
    { id: 'm2', conversation_id: '52000000-0000-4000-8000-000000000001', sender_id: me, content: 'Yes, I have GIS data from last spring.', created_at: '2026-10-16T12:52:00Z', read: true },
    { id: 'm3', conversation_id: '52000000-0000-4000-8000-000000000001', sender_id: me, content: 'Thursday afternoon works for me.', created_at: '2026-10-16T12:53:00Z', read: true },
    { id: 'm4', conversation_id: '52000000-0000-4000-8000-000000000001', sender_id: '51000000-0000-4000-8000-000000000001', content: 'Great — Thursday at 3?', created_at: '2026-10-16T12:59:00Z', read: false },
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


const AUDIT_W = {
  phone: WIDTHS[0],
  narrow: { ...WIDTHS[0], name: 'narrow', width: 320, height: 640 },
  tablet: { ...WIDTHS[1], name: 'tablet', width: 768, height: 1024 },
  desktop: { ...WIDTHS[2], name: 'desktop', width: 1440, height: 900 },
};
const flagOn = on => callInPage(function (v) { window.ExperiencePresentationV033 = { members: v ? [String(window.__fixtureProfile.id)] : [] }; return window.ExperiencePresentation?.apply?.(); }, on);
const tryCall = async (fn, wait = 1200) => { try { await callInPage(fn); } catch (e) { console.log('ERR', e.message.slice(0, 120)); } await sleep(wait); };

const outline = (sel) => callInPage(function (q) {
  const root = document.querySelector(q);
  if (!root) return q + ': missing';
  const walk = (el, d) => {
    if (d > 6) return '';
    const cls = typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\s+/).slice(0, 3).join('.') : '';
    const id = el.id ? '#' + el.id : '';
    const own = [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent.trim()).join(' ').slice(0, 40);
    let out = '  '.repeat(d) + el.tagName.toLowerCase() + id + cls + (own ? ' "' + own + '"' : '') + (el.getClientRects().length ? '' : ' [hidden]') + '\n';
    let prev = null, rep = 0;
    for (const c of el.children) { const sig = c.tagName + c.className; if (sig === prev) { rep++; continue; } if (rep) out += '  '.repeat(d + 1) + `…×${rep}\n`; rep = 0; prev = sig; out += walk(c, d + 1); }
    if (rep) out += '  '.repeat(d + 1) + `…×${rep}\n`;
    return out;
  };
  return walk(root, 0);
}, sel);

const legacy = (rootSel) => callInPage(function (q) {
  const parse = v => { const m = /rgba?\(([^)]+)\)/.exec(v); if (!m) return null; const [r, g, b, a = 1] = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r, g, b, a }; };
  const hsl = ({ r, g, b }) => { r /= 255; g /= 255; b /= 255; const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2; if (max === min) return { h: 0, s: 0, l }; const d = max - min; const s = l > .5 ? d / (2 - max - min) : d / (max + min); const h = max === r ? ((g - b) / d + (g < b ? 6 : 0)) : max === g ? (b - r) / d + 2 : (r - g) / d + 4; return { h: h * 60, s, l }; };
  const roots = q.split(',').map(x => document.querySelector(x.trim())).filter(Boolean);
  const bad = new Map();
  for (const root of roots) for (const el of [root, ...root.querySelectorAll('*')]) {
    if (!el.getClientRects().length) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || el.closest('[inert]') && !root.contains(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue;
    if (/gradient/.test(cs.backgroundImage)) bad.set(el.tagName.toLowerCase() + '.' + String(el.className).split(' ')[0] + '#' + el.id + ' gradient', 1);
    for (const [prop, width] of [['color', null], ['backgroundColor', null], ['borderTopColor', 'borderTopWidth'], ['borderLeftColor', 'borderLeftWidth'], ['borderBottomColor', 'borderBottomWidth']]) {
      if (width && parseFloat(cs[width]) === 0) continue;
      if (prop === 'color' && !(el.childNodes && [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()))) continue;
      const c = parse(cs[prop]);
      if (!c || c.a < .2) continue;
      const { h, s, l } = hsl(c);
      const accent = h >= 120 && h <= 170;
      const semantic = (h < 20 || h > 340) || (h >= 35 && h <= 50 && s < .75);
      if (s > .3 && l > .1 && l < .93 && !accent && !semantic) bad.set(`${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]}#${el.id} ${prop} ${cs[prop]} "${(el.textContent || '').trim().slice(0, 24)}"`, 1);
    }
  }
  return [...bad.keys()].slice(0, 14);
}, rootSel);
const report = async (n, sel) => { const b = await legacy(sel); console.log(`LEGACY ${n}: ${b.length}`); b.forEach(x => console.log('   ', x)); };

const probe = (sels) => callInPage(function (list) {
  return list.map(q => { const el = document.querySelector(q); if (!el) return q + ': missing'; const cs = getComputedStyle(el); const r = el.getBoundingClientRect();
    return `${q}: ${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.width)}x${Math.round(r.height)} disp=${cs.display} bg=${cs.backgroundColor} bgi=${cs.backgroundImage.slice(0,40)} border=${cs.borderTopWidth} ${cs.borderTopColor} shadow=${cs.boxShadow.slice(0,50)} outline=${cs.outlineStyle} cls=${String(el.className).slice(0,60)} body=${document.body.className.slice(0,90)}`; });
}, sels);
const dump = async (n, sel) => fs.writeFileSync(path.join(outDir, `${n}.txt`), await outline(sel));
try {
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: boot });
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  const FLAG = process.env.AUDIT_FLAG !== 'off';
  const tag = FLAG ? 'on' : 'off';
  for (const name of (process.env.VPS || 'phone,desktop').split(',')) {
    const w = AUDIT_W[name];
    await load(w);
    await flagOn(FLAG); await sleep(400);
    const s = async n => shot(`${name}-${tag}-${n}`);
    await s('01-home');
    await report(`${name} 01-home`, '#main-content, #mobile-you-screen, #app-nav');
    await evaluate(`window.__auditPerson = '33333333-3333-4333-8333-333333333333'; true`);
    await go('explore'); await s('02-explore-people');
    if (process.env.PROBE) { await sleep(1500); await s('02b-explore-later'); }
    if (process.env.PROBE) console.log('PROBE', await callInPage(function () { const out = []; let el = document.elementFromPoint(1200, 400); while (el) { const cs = getComputedStyle(el); out.push((el.id ? '#' + el.id : el.tagName + '.' + String(el.className).split(' ')[0]) + ' z=' + cs.zIndex + ' pos=' + cs.position + ' bg=' + cs.backgroundColor + ' op=' + cs.opacity + ' vis=' + cs.visibility); el = el.parentElement; } const r = document.getElementById('network-reflection'); const rc = getComputedStyle(r); out.push('rail z=' + rc.zIndex + ' pos=' + rc.position + ' transform=' + rc.transform + ' vis=' + rc.visibility + ' op=' + rc.opacity); return out.join('\n'); }));
    await report(`${name} explore`, '#main-content, #network-reflection');
    if (name === 'desktop') { await dump('dom-explore', '#cd-explore') ; await dump('dom-main', '#main-content'); }
    for (const r of ['projects', 'skills', 'organizations', 'opportunities']) {
      await tryCall(new Function(`document.querySelector('#udc-resource-tabs [data-resource="${r}"]')?.click(); return true;`), 1000);
      await s('02-explore-' + r);
    }
    await tryCall(function () { const i = document.querySelector('#global-search, #search-input, input[type="search"]'); if (i) { i.focus(); i.value = 'Da'; i.dispatchEvent(new Event('input', { bubbles: true })); } return true; }, 1200);
    await s('03-search');
    await tryCall(function () { const i = document.activeElement; if (i && i.tagName === 'INPUT') { i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); i.blur(); } return true; }, 400);
    await go('network'); await s('04-network');
    await report(`${name} network`, '#main-content, #network-reflection');
    if (name === 'desktop') await dump('dom-network', '#main-content');
    await tryCall(function () { document.getElementById('btn-view-network-map')?.click(); return true; }, 1800);
    await s('05-map');
    await go('inbox');
    await waitFor(`document.querySelector('#conversations-list .conversation-item')`, 'conversations', 6000).catch(() => {});
    await s('06-inbox');
    await report(`${name} 06-inbox`, '#messages-modal');
    await tryCall(function () { document.querySelector('#conversations-list .conversation-item')?.click(); return true; }, 1800);
    await s('07-thread');
    if (process.env.PROBE) console.log('PROBE', (await probe(['#messages-modal > .modal-content', '.conversations-sidebar', '.chat-panel', '.message.sent .message-bubble ~ *, .message-delete-btn, .delete-message-btn'])).join('\n'));
    await report(`${name} 07-thread`, '#messages-modal');
    if (name === 'desktop') await dump('dom-messages', '#messages-modal');
    await closeMessages();
    await go('you'); await s('08-you');
    await report(`${name} you`, '#profile-modal');
    if (name === 'desktop') await dump('dom-you', '#profile-modal');
    await tryCall(function () { document.getElementById('btn-profile-settings')?.click(); return true; }, 1400);
    await s('09-settings');
    await report(`${name} 09-settings`, '#settings-modal-overlay');
    if (name === 'desktop') await dump('dom-settings', '#settings-modal-overlay');
    await tryCall(function () { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); document.querySelector('#settings-modal-overlay .settings-close, #settings-modal-overlay [aria-label="Close"]')?.click(); return true; }, 800);
    await go('home');
    await tryCall(function () { const p = window.__fixtureProfile; const all = window.supabase.__seed?.community || []; window.openNodePanel?.({ id: window.__auditPerson, type: 'person' }); return true; }, 1800);
    await s('10-person-panel');
    await report(`${name} 10-person-panel`, '#node-side-panel');
    if (name === 'desktop') await dump('dom-panel', '#node-side-panel');
    await closePanel();
    await tryCall(function () { document.querySelector('#udc-resource-tabs [data-resource="organizations"]')?.click(); return true; }, 600);
    await go('explore');
    await tryCall(function () { document.querySelector('#udc-resource-tabs [data-resource="projects"]')?.click(); return true; }, 900);
    await tryCall(function () { const b = document.querySelector('#udc-resource-list button, .udc-resource-item button'); b?.click(); return true; }, 1800);
    await s('11-project-or-entity');
    await closePanel();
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
  try { fs.rmSync(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch (_) {}
  console.log('audit done', outDir);
  process.exit(0);
}
