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
//   - Network: people, requests, search and the map
//   - Inbox: "People you met" (moved from Network)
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
  // Specialist categories are accessible through the More disclosure.
  if (selector.includes('data-resource=') && await callInPage(sel => document.querySelector(sel)?.matches('[data-secondary-category][hidden]') || false, selector)) {
    await press('#ie-more-categories', 'More categories');
  }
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
  // Three unread messages (the Messages header shows a count), in the
  // oldest conversations so the chat checks on the newest are unaffected.
  seed.messages = (seed.messages || []).concat(seed.conversations.slice(-3).map((c, i) => ({ id: '53000000-0000-4000-8000-00000000000' + (i + 1),
    conversation_id: c.id, sender_id: c.participant_2_id, content: 'Unread ' + (i + 1), read: false, created_at: '2026-10-15T12:00:00Z' })));
  seed.community_with_last_seen = seed.community.map(row => ({ ...row }));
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
    // With unread actions pending (the Actions button itself stays hidden;
    // Inbox answers them), nothing covers the search field or its button.
    if (current.mobile) {
      await evaluate(`document.getElementById('btn-actions-mobile').dataset.empty = 'false'; true`);
      const overlap = await evaluate(`(() => {
        const box = document.getElementById('search-container').getBoundingClientRect();
        const hits = (r) => r.width && r.height && r.left < box.right && r.right > box.left && r.top < box.bottom && r.bottom > box.top;
        return ['btn-actions-mobile'].filter(id => hits(document.getElementById(id).getBoundingClientRect()));
      })()`);
      check(overlap.length === 0 && await usable('#search-button'),
        `${prefix}: with Actions pending, the search field and button stay uncovered`, `overlapping: ${overlap.join(', ')}`);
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

// What the page shows. "Shown" means rendered, not hidden by CSS and not
// inert; it may be below the fold.
const contentState = () => callInPage(function () {
  const $ = (sel) => document.querySelector(sel);
  const shown = (el) => !!el && el.getClientRects().length > 0 && el.checkVisibility({ visibilityProperty: true }) && !el.closest('[inert]');
  const rect = (el) => el.getBoundingClientRect();
  const history = $('#cd-network-history');
  const photos = history ? [...history.querySelectorAll('img.ch-peer-avatar')] : [];
  const cards = history ? [...history.querySelectorAll('.ch-peer-card')] : [];
  return {
    homeScreen: shown($('#mobile-you-screen')),
    focus: shown($('#cd-focus')),
    explore: shown($('#cd-explore')),
    search: shown($('#global-search')),
    tabs: [...document.querySelectorAll('#udc-resource-tabs .udc-resource-tab')].filter(shown).map(t => t.dataset.resource),
    activeTab: $('#udc-resource-tabs .udc-resource-tab.active')?.dataset.resource || '',
    listLabel: $('#udc-resource-list .udc-resource-section-label')?.textContent || '',
    heading: $('#cd-explore-toggle span')?.textContent || '',
    listText: shown($('#udc-resource-list')) ? $('#udc-resource-list').innerText : '',
    histories: document.querySelectorAll('#cd-network-history').length,
    metInInbox: !!history?.closest('#messages-modal .inbox-met'),
    history: shown(history),
    historyText: history ? history.innerText : '',
    photos: photos.map(img => ({ w: Math.round(rect(img).width), h: Math.round(rect(img).height), src: img.getAttribute('src') })),
    initials: history ? history.querySelectorAll('.ch-peer-avatar-placeholder').length : 0,
    fits: history ? history.scrollWidth <= history.clientWidth + 1 && rect(history).left >= -1 && rect(history).right <= innerWidth + 1 : null,
    tallestCard: cards.length ? Math.round(Math.max(...cards.map(c => rect(c).height))) : 0,
    map: shown($('#synapse-main-view')),
    mobileState: [...document.body.classList].filter(c => /^mobile-surface-|^mobile-network-list$/.test(c)).join(' '),
    dashboardInert: !!$('#command-dashboard')?.closest('[inert]'),
  };
});

// Each destination has one purpose: Home its own content, Explore the
// categories, Network your people (and the map on desktop). People you met
// is in Inbox only. Nothing from one leaks into another.
async function expectPage(P, page, label = `${P}: ${page} shows only its own content`) {
  await waitForPage(page);
  if (page === 'network') {
    await waitFor(`/Dana \\(fixture\\)/.test(document.getElementById('udc-resource-list')?.innerText || '')`, 'your people', 8000);
  } else {
    await sleep(300);
  }
  const c = await contentState();
  const desktop = !current.mobile;
  const problems = [];
  const want = (ok, what) => { if (!ok) problems.push(what); };
  if (page === 'home') {
    want(desktop ? c.focus : c.homeScreen, 'Home content');
    want(!c.explore, 'no Explore list');
    want(!c.search, 'no search bar (search is in Explore)');
    want(!c.map, 'no map');
    if (desktop) {
      // Home is headed by a welcome, never "You" (the profile destination).
      const heading = await evaluate(`(() => { const h = document.getElementById('cd-user-name'); return h && h.getClientRects().length ? h.tagName + ':' + h.textContent.trim() : ''; })()`);
      want(!heading, 'no redundant welcome heading');
    }
  } else if (page === 'explore') {
    want(c.search && c.explore, 'search and Explore list');
    want(c.tabs.slice(0, 3).join() === 'people,projects,opportunities' && c.tabs.includes(c.activeTab) && c.tabs.every(t => ['people','projects','opportunities','themes','organizations'].includes(t)), `primary categories and reachable selection (${c.tabs})`);
    want(c.heading === 'Explore', `headed Explore (${c.heading})`);
    want(!c.focus && !c.homeScreen, 'no Home content');
    want(!c.map, 'no map');
  } else {
    want(c.search && c.explore, 'people search and list');
    want(c.heading === 'Your Network', `headed Your Network (${c.heading})`);
    want(c.tabs.join() === 'people' && c.activeTab === 'people' && /People/.test(c.listLabel), `only people (${c.tabs}; ${c.activeTab}; ${c.listLabel})`);
    want(/Dana \(fixture\)/.test(c.listText) && /Jordan \(fixture\)[\s\S]*Connection request/.test(c.listText), 'connections and requests');
    want(!c.focus && !c.homeScreen, 'no Home content');
    want(desktop ? c.map : !c.map, desktop ? 'the map beside the list' : 'the list (map behind View map)');
  }
  want(!c.history, 'no People you met (it is in Inbox)');
  if (desktop) want(!c.mobileState && !c.dashboardInert, `no phone layout state (${c.mobileState}${c.dashboardInert ? ' inert' : ''})`);
  check(problems.length === 0, label, problems.join('; '));
  return c;
}

// People you met, in Inbox: one row that opens the section, with the same
// content, consent and card layout as before.
async function openMet() {
  if ((await destination()) !== 'inbox') await press(NAV('inbox'), 'Inbox');
  await waitFor(`(() => { const d = document.querySelector('#messages-modal .inbox-met'); return d && !d.hidden && d.getClientRects().length > 0; })()`, 'People you met row in Inbox', 10000);
  await evaluate(`(() => { const d = document.querySelector('#messages-modal .inbox-met'); if (!d.open) d.querySelector('summary').click(); return true; })()`);
  await waitFor(`/Charleston Founders Meetup/.test(document.querySelector('#messages-modal .inbox-met #cd-network-history')?.innerText || '')`, 'People you met', 8000);
  await sleep(300);
}
async function expectMet(P, label = `${P}: Inbox → People you met shows its content`) {
  await openMet();
  const c = await contentState();
  const problems = [];
  const want = (ok, what) => { if (!ok) problems.push(what); };
  {
    want(c.histories === 1 && c.history && c.metInInbox, 'People you met, once, in Inbox');
    const summary = await evaluate(`document.querySelector('#messages-modal .inbox-met summary')?.textContent.trim()`);
    want(/^People you met at events · 3$/.test(summary), `one row, People you met at events · 3 (${summary})`);
    for (const text of ['Charleston Founders Meetup', 'Oct 10, 2026', 'HCD Event', 'Sam (fixture)', 'Frontend engineer', 'Riley (fixture)', 'Dana (fixture)', 'Connected']) {
      want(c.historyText.toUpperCase().includes(text.toUpperCase()), `People you met: ${text}`);
    }
    // Sam consented to a photo; Riley did not and Dana has none: initials.
    want(c.photos.length === 1 && c.photos[0].src === '/images/bubbleh512.png' && c.initials === 2, `consented photo only (${JSON.stringify(c.photos)}, ${c.initials} initials)`);
    want(c.photos.every(p => p.w > 0 && p.w <= 40 && p.h <= 40), `avatar at card size (${JSON.stringify(c.photos)})`);
    want(c.fits && c.tallestCard <= 140, `cards fit the width (fits ${c.fits}, tallest ${c.tallestCard}px)`);
  }
  check(problems.length === 0, label, problems.join('; '));
  return c;
}

async function contentChecks(P) {
  for (const page of ['home', 'explore', 'network', 'explore', 'home']) {
    await step(`${P}: ${page} content`, async () => {
      await go(page);
      await expectPage(P, page);
    });
  }
  // Explore's last category must not follow you into Network.
  await step(`${P}: Network lists people after another Explore category`, async () => {
    await go('explore');
    await press('#udc-resource-tabs [data-resource="opportunities"]', 'Opportunities tab');
    await go('network');
    await expectPage(P, 'network', `${P}: Network lists people after another Explore category`);
  });
  await step(`${P}: Inbox → People you met`, async () => {
    await expectMet(P);
    await shot(`${P}-inbox-people-you-met`);
  });
  // Inbox is the only home of People you met: opening You over it adds no
  // second copy and no load of the event data (reopening Inbox refreshes it
  // once).
  await step(`${P}: You over Inbox adds no second People you met`, async () => {
    await openMet();
    const before = await evaluate(`window.__eventPeerLoads`);
    await press(NAV('you'), 'You');
    await waitFor(`(() => { const m = document.getElementById('profile-modal'); return m && getComputedStyle(m).display !== 'none' && m.getClientRects().length; })()`, 'profile', 6000);
    await sleep(1500);
    const state = await evaluate(`({
      inYou: document.querySelectorAll('#profile-modal .ch-nearify-events-panel').length,
      copies: document.querySelectorAll('.ch-nearify-events-panel').length,
      network: /Charleston Founders Meetup/.test(document.querySelector('#messages-modal .inbox-met #cd-network-history')?.innerText || ''),
      ids: document.querySelectorAll('[id^="nearify-events"]').length,
      loads: window.__eventPeerLoads,
    })`);
    await evaluate(`window.closeProfileModal?.(); true`);
    await sleep(400);
    await openMet();
    const after = await evaluate(`({ dest: document.body.dataset.destination, copies: document.querySelectorAll('.ch-nearify-events-panel').length, loads: window.__eventPeerLoads })`);
    check(state.inYou === 0 && state.copies === 1 && state.network && state.ids === 0 && state.loads === before
      && after.dest === 'inbox' && after.copies === 1 && after.loads <= before + 1,
      `${P}: You over Inbox adds no second People you met`, JSON.stringify({ before, state, after }));
  });
  await step(`${P}: People you met → Connect sends a request`, async () => {
    await openMet();
    await press('#cd-network-history .ch-btn-peer-connect[data-edge-id="e1000000-0000-4000-8000-000000000003"]', 'Connect (Riley)');
    await waitFor(`/Request sent/.test(document.querySelector('#cd-network-history .ch-peer-card[data-edge-id="e1000000-0000-4000-8000-000000000003"]')?.innerText || '')`, 'request sent', 4000);
    check(await evaluate(`window.__promoted.join() === 'e1000000-0000-4000-8000-000000000003'`), `${P}: People you met → Connect sends a request`);
    await closeMessages();
  });
  if (current.mobile) {
    await step(`${P}: Network → View map opens the map`, async () => {
      await go('network');
      await press('#cd-mobile-view-map', 'View map');
      await waitFor(`document.body.classList.contains('buildspace-view-network')`, 'map view', 4000);
      const c = await contentState();
      check(c.map && !c.explore && (await current_()) === 'you', `${P}: Network → View map opens the map`, JSON.stringify({ map: c.map, list: c.explore }));
      await shot(`${P}-network-map`);
      await go('network');
      await expectPage(P, 'network', `${P}: Network returns to the list from the map`);
    });
    // The fake client has no graph data, so the map reports an error toast;
    // start the next checks from a fresh page.
    await load(current);
  }
}

// Search from Network: a person stays in Network; anything else opens in
// Explore with its category selected.
async function networkSearchChecks(P) {
  const choose = async (text, pattern) => {
    await press('#global-search', 'search box');
    await evaluate(`(() => { const i = document.getElementById('global-search'); i.select(); return true; })()`);
    await send('Input.insertText', { text });
    await waitFor(`[...document.querySelectorAll('#search-suggestions .search-suggestion-item')].some(i => ${pattern}.test(i.innerText))`, `${text} suggestion`, 6000);
    const index = await evaluate(`[...document.querySelectorAll('#search-suggestions .search-suggestion-item')].findIndex(i => ${pattern}.test(i.innerText))`);
    await press(`#search-suggestions .search-suggestion-item[data-index="${index}"]`, `${text} suggestion`);
  };
  await step(`${P}: Network search → a person opens in Network`, async () => {
    await go('network');
    await choose('Sam', '/Sam \\(fixture\\)/');
    await waitFor(`${isOpen.panel} && /Sam/.test(document.getElementById('node-side-panel').innerText)`, 'person panel', 6000);
    check((await destination()) === 'network' && (await current_()) === 'you', `${P}: Network search → a person opens in Network`);
    await closePanel();
    await expectPage(P, 'network', `${P}: Network keeps its people after a person search`);
  });
  for (const [kind, text, pattern, tab, panelText] of [
    ['an opportunity', 'Mentor', '/Mentor first-time founders/', 'opportunities', /Mentor first-time founders/],
    ['an organization', 'Harbor', '/Harbor Builders/', 'organizations', /Harbor Builders/],
  ]) {
    await step(`${P}: Network search → ${kind} opens in Explore`, async () => {
      await go('network');
      await choose(text, pattern);
      await waitForPage('explore');
      await waitFor(`${isOpen.panel} && ${panelText}.test(document.getElementById('node-side-panel').innerText)`, `${kind} panel`, 6000);
      const c = await contentState();
      check((await current_()) === 'explore' && c.activeTab === tab && c.tabs.includes(tab) && c.tabs.slice(0, 3).join() === 'people,projects,opportunities' && !c.history && c.explore,
        `${P}: Network search → ${kind} opens in Explore`, JSON.stringify({ tab: c.activeTab, tabs: c.tabs, histories: c.histories }));
      await shot(`${P}-network-search-${tab}`);
      await closePanel();
    });
  }
  await evaluate(`(() => { const i = document.getElementById('global-search'); i.value = ''; i.blur(); document.getElementById('search-suggestions')?.replaceChildren(); return true; })()`);
}

// ── Scrolling ────────────────────────────────────────────────────────────
// Where the element is now, without scrolling it into view (locate() does).
const reach = (selector) => callInPage(function (sel) {
  const el = document.querySelector(sel);
  if (!el) return { missing: true };
  const r = el.getBoundingClientRect();
  const bar = document.getElementById('app-nav');
  const br = bar && !bar.hidden ? bar.getBoundingClientRect() : null;
  // The bottom bar limits what can be seen unless a full-screen window
  // (Messages, the profile) is on top of it.
  const barShown = br && br.top > 0 && br.width >= innerWidth - 1 && bar.contains(document.elementFromPoint(br.left + br.width / 2, br.top + br.height / 2));
  const limit = barShown ? br.top : innerHeight;
  const x = r.left + r.width / 2, y = r.top + Math.min(r.height / 2, 20);
  const hit = y >= 0 && y < innerHeight ? document.elementFromPoint(x, y) : null;
  return { top: Math.round(r.top), bottom: Math.round(r.bottom), limit: Math.round(limit), navTop: br ? Math.round(br.top) : null,
    ok: r.height > 0 && r.top >= -1 && r.bottom <= limit + 1 && !!hit && (hit === el || el.contains(hit)),
    hit: hit ? (hit.id || String(hit.className).slice(0, 30) || hit.tagName) : null };
}, selector);

// A point inside the element's scroll area (or the page, if none scrolls),
// clear of the navigation, and every scroll area back at the top.
const scrollPoint = (selector, reset) => callInPage(function (sel, resetAll) {
  const el = document.querySelector(sel);
  const scrollers = [];
  for (let a = el?.parentElement; a; a = a.parentElement) {
    if (/(auto|scroll)/.test(getComputedStyle(a).overflowY) && a.scrollHeight > a.clientHeight + 1) scrollers.push(a);
  }
  if (resetAll) scrollers.forEach(a => { a.scrollTop = 0; });
  const bar = document.getElementById('app-nav');
  const br = bar && !bar.hidden ? bar.getBoundingClientRect() : null;
  const barShown = br && br.top > 0 && br.width >= innerWidth - 1 && bar.contains(document.elementFromPoint(br.left + br.width / 2, br.top + br.height / 2));
  const limit = barShown ? br.top : innerHeight;
  const box = scrollers[0]?.getBoundingClientRect() || { left: 0, right: innerWidth, top: 0, bottom: innerHeight };
  const top = Math.max(box.top, 0), bottom = Math.min(box.bottom, limit);
  const r = el.getBoundingClientRect();
  return { x: Math.round((Math.max(box.left, 0) + Math.min(box.right, innerWidth)) / 2), y: Math.round(top + (bottom - top) / 2), half: Math.max(10, Math.floor((bottom - top) / 2) - 6), down: r.top >= top, scrollers: scrollers.length };
}, selector, reset);

// Scroll as a person would until the element can be seen and pressed: mouse
// wheel, or a touch drag. Fails if the content cannot be scrolled to it.
async function scrollToReach(selector, mode) {
  const start = await reach(selector);
  if (start.missing) return { ok: false, why: 'missing' };
  await scrollPoint(selector, true);
  await sleep(150);
  const first = await reach(selector);
  let last = first;
  let still = 0;
  for (let i = 0; i < 40 && !last.ok; i++) {
    const at = await scrollPoint(selector, false);
    if (mode === 'touch') {
      // A finger drag: start, small moves, lift. (Input.synthesizeScrollGesture
      // does not reach nested scroll areas in headless Chrome, so it reported
      // pages as unscrollable that scroll fine by touch.)
      // The drag stays inside the scroll area, however short it is.
      const dir = at.down ? -1 : 1;
      const reachY = Math.min(120, at.half);
      await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x, y: at.y - reachY * dir }] });
      for (let step = 1; step <= 12; step++) await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: at.x, y: Math.round(at.y - reachY * dir + (2 * reachY * dir * step) / 12) }] });
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else {
      await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: at.x, y: at.y, deltaX: 0, deltaY: at.down ? 250 : -250 });
    }
    await sleep(120);
    const now = await reach(selector);
    still = now.top === last.top ? still + 1 : 0;
    last = now;
    if (still >= 4) break;
  }
  // A finger drag leaves momentum; a tap during it only stops the scroll, as
  // on a phone. Let it settle before whatever is tapped next.
  if (mode === 'touch') await sleep(800);
  return { ok: last.ok, scrolled: first.top !== last.top, navStill: first.navTop === last.navTop, first, last };
}

async function expectReach(label, selector, { mustScroll = false } = {}) {
  const modes = current.mobile ? ['touch', 'wheel'] : ['wheel'];
  for (const mode of modes) {
    const r = await scrollToReach(selector, mode);
    check(r.ok && r.navStill && (!mustScroll || r.scrolled), `${label} (${mode})`,
      JSON.stringify({ ok: r.ok, scrolled: r.scrolled, navStill: r.navStill, why: r.why, first: r.first, last: r.last }));
  }
}

const LAST = {
  explore: '#udc-resource-list .udc-resource-item:last-child',
  network: '#udc-resource-list .udc-resource-item:last-child',
  met: '#messages-modal .inbox-met .ch-peer-card:last-child .ch-btn-peer-connect',
  inbox: '#conversations-list .conversation-item:last-child',
  you: '#btn-open-profile-editor',
};
const phoneLayout = () => current.width < 1024;

async function scrollChecks(P) {
  await step(`${P}: Home scrolls to its last item`, async () => {
    await go('home');
    await waitFor(`document.querySelector('${phoneLayout() ? '#mobile-you-content' : '#cd-home'} [data-home="goal"]')`, 'Home', 8000);
    // The idea form, not the whole section: with the Experience Presentation
    // the section also holds a photograph and can be taller than the screen.
    await expectReach(`${P}: Home scrolls to its last item`, `${phoneLayout() ? '#mobile-you-content' : '#cd-home'} [data-home="goal"] .home-idea-form`);
  });
  await step(`${P}: Explore scrolls to the last Skill`, async () => {
    await go('explore');
    await press('#udc-resource-tabs [data-resource="themes"]', 'Skills tab');
    await waitFor(`document.querySelectorAll('#udc-resource-list .udc-resource-item').length === 15`, 'Skills', 6000);
    await expectReach(`${P}: Explore scrolls to the last Skill`, LAST.explore, { mustScroll: phoneLayout() });
  });
  await step(`${P}: Network scrolls to its last person`, async () => {
    await go('network');
    await waitFor(`document.querySelector('${LAST.network}')`, 'your people', 8000);
    await expectReach(`${P}: Network scrolls to its last person`, LAST.network);
  });
  await step(`${P}: Inbox scrolls to the last person you met`, async () => {
    await openMet();
    await expectReach(`${P}: Inbox scrolls to the last person you met`, LAST.met);
    await closeMessages();
  });
  await step(`${P}: Inbox scrolls to the last conversation`, async () => {
    await press(NAV('inbox'), 'Inbox');
    await waitFor(`document.querySelectorAll('#conversations-list .conversation-item').length === 20`, 'conversations', 8000);
    await expectReach(`${P}: Inbox scrolls to the last conversation`, LAST.inbox, { mustScroll: true });
    await closeMessages();
  });
  await step(`${P}: You scrolls to its last action`, async () => {
    await press(NAV('you'), 'You');
    await waitFor(`document.getElementById('btn-open-profile-editor')?.getClientRects().length`, 'profile', 6000);
    await expectReach(`${P}: You scrolls to its last action`, LAST.you);
    await evaluate(`window.closeProfileModal?.(); true`);
    await sleep(300);
  });
}

// Scrolling keeps working after switching pages, closing a panel and
// resizing across the breakpoint.
async function scrollScenarioChecks() {
  await load(WIDTHS[0]);
  await step('scroll: after switching pages', async () => {
    for (const page of ['network', 'home', 'explore', 'network', 'explore']) await go(page);
    await press('#udc-resource-tabs [data-resource="themes"]', 'Skills tab');
    await waitFor(`document.querySelectorAll('#udc-resource-list .udc-resource-item').length === 15`, 'Skills', 6000);
    await expectReach('scroll: Explore after switching pages', LAST.explore, { mustScroll: true });
  });
  await step('scroll: after opening and closing a panel', async () => {
    await press('#udc-resource-tabs [data-resource="organizations"]', 'Organizations tab');
    await waitFor(`/Harbor Builders/.test(document.getElementById('udc-resource-list')?.innerText || '')`, 'organizations', 6000);
    await press('#udc-resource-list .udc-resource-item[data-id="30000000-0000-4000-8000-0000000000a1"] .udc-resource-show-btn', 'Harbor Builders');
    await waitFor(isOpen.panel, 'panel', 6000);
    await closePanel();
    await press('#udc-resource-tabs [data-resource="themes"]', 'Skills tab');
    await waitFor(`document.querySelectorAll('#udc-resource-list .udc-resource-item').length === 15`, 'Skills', 6000);
    await expectReach('scroll: Explore after closing a panel', LAST.explore, { mustScroll: true });
    await go('network');
    await waitFor(`document.querySelector('${LAST.network}')`, 'your people', 8000);
    await press(NAV('you'), 'You');
    await sleep(800);
    await evaluate(`window.closeProfileModal?.(); true`);
    await sleep(400);
    await expectReach('scroll: Network after closing You', LAST.network);
  });
  await step('scroll: after resizing', async () => {
    for (const w of [WIDTHS[2], { ...WIDTHS[0], name: 'phone-again' }, { ...WIDTHS[2], name: 'desktop-chrome-820', width: 820, height: 700, mobile: false }]) {
      current = w;
      await send('Emulation.setDeviceMetricsOverride', { width: w.width, height: w.height, deviceScaleFactor: 1, mobile: w.mobile });
      await send('Emulation.setTouchEmulationEnabled', { enabled: w.mobile, maxTouchPoints: w.mobile ? 5 : 1 });
      await sleep(900);
      await go('explore');
      await press('#udc-resource-tabs [data-resource="themes"]', 'Skills tab');
      await waitFor(`document.querySelectorAll('#udc-resource-list .udc-resource-item').length === 15`, 'Skills', 6000);
      await expectReach(`scroll: Explore after resizing to ${w.name} (${w.width}×${w.height})`, LAST.explore, { mustScroll: w.width < 1024 || w.height < 1000 });
    }
  });
  // A phone with a home indicator (34px bottom safe area): the bar grows by
  // the safe area and every surface ends at its top edge, so the last item
  // can still be reached above it.
  await load(WIDTHS[0]);
  await send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 47, bottom: 34, left: 0, right: 0 } });
  await sleep(600);
  try {
    const edges = () => callInPage(function () {
      const bottom = (sel) => { const e = document.querySelector(sel); return e && e.getClientRects().length ? Math.round(e.getBoundingClientRect().bottom) : null; };
      return { navTop: Math.round(document.getElementById('app-nav').getBoundingClientRect().top), home: bottom('#mobile-you-screen'), dashboard: bottom('#command-dashboard') };
    });
    await step('safe area: Home ends at the bottom bar', async () => {
      await go('home');
      const e = await edges();
      check(e.navTop === 844 - 60 - 34 && e.home === e.navTop, 'safe area: Home ends at the bottom bar', JSON.stringify(e));
      await waitFor(`document.querySelector('#mobile-you-content [data-home="goal"]')`, 'Home', 8000);
      await expectReach('safe area: Home scrolls to its last item', '#mobile-you-content [data-home="goal"] .home-idea-form');
    });
    await step('safe area: Explore ends at the bottom bar', async () => {
      await go('explore');
      const e = await edges();
      check(e.dashboard === e.navTop, 'safe area: Explore ends at the bottom bar', JSON.stringify(e));
      await press('#udc-resource-tabs [data-resource="themes"]', 'Skills tab');
      await waitFor(`document.querySelectorAll('#udc-resource-list .udc-resource-item').length === 15`, 'Skills', 6000);
      await expectReach('safe area: Explore scrolls to the last Skill', LAST.explore, { mustScroll: true });
    });
  } finally {
    await send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 0, bottom: 0, left: 0, right: 0 } });
  }

  // Sizes beyond the three full runs: a desktop Chrome window showing the
  // phone/tablet layout (mouse, no touch), a short phone, narrow desktop.
  for (const w of [
    { ...WIDTHS[2], name: 'desktop-chrome-820', width: 820, height: 700, mobile: false },
    { ...WIDTHS[0], name: 'short-phone', width: 390, height: 600 },
    { ...WIDTHS[2], name: 'narrow-desktop', width: 1200, height: 760 },
  ]) {
    await load(w);
    console.log(`\n${w.name} (${w.width}×${w.height})`);
    await scrollChecks(w.name);
  }
}


// ── Messages header under iOS safe areas ─────────────────────────────────
// Heading, unread badge, New and X: below the top safe area, in one row, not
// overlapping, the buttons at least 44px and clickable; the search below.
const messagesHeader = () => callInPage(function () {
  const q = (sel) => document.querySelector(sel);
  const box = (el) => { if (!el || !el.getClientRects().length) return null; const r = el.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right), w: Math.round(r.width), h: Math.round(r.height) }; };
  const owns = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!hit && (hit === el || el.contains(hit)); };
  const parts = { heading: q('#messages-container .conversations-header h3'), badge: q('#messages-container .conversations-header .unread-badge'), add: q('#messages-container .new-message-btn'), close: q('#messages-modal .modal-close'), search: q('#conv-search-input') };
  const g = Object.fromEntries(Object.entries(parts).map(([k, el]) => [k, box(el)]));
  const hit = (a, b) => a && b && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
  const names = ['heading', 'add', 'close', 'search'];
  const overlaps = [];
  for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) if (hit(g[names[i]], g[names[j]])) overlaps.push(names[i] + '/' + names[j]);
  if (g.badge && (hit(g.badge, g.add) || hit(g.badge, g.close))) overlaps.push('badge');
  const p = document.createElement('div'); p.style.cssText = 'position:fixed;top:0;height:env(safe-area-inset-top,0px)'; document.body.appendChild(p); const safe = Math.round(p.getBoundingClientRect().height); p.remove();
  return { safe, ...g, headingFont: parts.heading ? parseFloat(getComputedStyle(parts.heading).fontSize) : 0, overlaps, addOwns: owns(parts.add), closeOwns: owns(parts.close), addLabel: parts.add?.getAttribute('aria-label') || parts.add?.textContent.trim() || '', closeLabel: parts.close?.getAttribute('aria-label') || '', vw: innerWidth };
});

const msgsLabel = { add: 'New message', close: 'Close messages' };
// Below 1024px Messages is the Inbox page (the bottom bar is the way out, so
// there is no X); from 1024px it is a card with an X beside the side bar.
function headerProblems(g, safeTop, { aligned = false, oneLine = false, closeShown = true } = {}) {
  const bad = [];
  if (!g.heading || !g.add || !g.search) return ['missing'];
  if (closeShown && !g.close) return ['no X'];
  if (!closeShown && g.close) bad.push('X shown on the Inbox page');
  const close = closeShown ? g.close : g.add;
  if (Math.min(g.heading.top, g.add.top, close.top, g.badge ? g.badge.top : Infinity) < safeTop) bad.push('under the safe area');
  if (g.add.w < 44 || g.add.h < 44 || close.w < 44 || close.h < 44) bad.push('target under 44px');
  if (!g.addOwns || (closeShown && !g.closeOwns)) bad.push('not clickable');
  if (g.overlaps.length) bad.push('overlap ' + g.overlaps.join(','));
  if (g.search.top < Math.max(g.heading.bottom, g.add.bottom, close.bottom)) bad.push('search not below the header');
  if (close.right > g.vw || g.add.right > g.vw) bad.push('off screen');
  if (g.addLabel !== msgsLabel.add || (closeShown && g.closeLabel !== msgsLabel.close)) bad.push('labels');
  // The header row ends at the screen edge once there is no X beside New.
  if (aligned && !closeShown && g.vw - g.add.right > 24) bad.push('New not at the end of the header row');
  // "💬 Messages 3" stays on one line (New moves down instead of squeezing it).
  if (oneLine && g.heading.h > 1.8 * g.headingFont) bad.push('heading squeezed onto several lines');
  return bad;
}
const headerSummary = (g) => JSON.stringify({ safe: g.safe, heading: g.heading, badge: g.badge, add: g.add, close: g.close, search: g.search, overlaps: g.overlaps });

async function messagesHeaderChecks(P, safeTop) {
  const fullScreen = current.width < 1024;
  const leave = async (page) => {
    if (fullScreen) await press(NAV(page), page);
    else await press('#messages-modal .modal-close', 'Messages X');
    await waitFor(`!${isOpen.messages}`, 'messages to close', 4000);
  };
  const way = fullScreen ? 'the navigation' : 'X';
  // Network has no tab of its own (it is in You), so the navigation returns to Home and Explore.
  for (const page of ['home', 'explore']) {
    await step(`${P}: Inbox → Messages header, then ${way} returns to ${page}`, async () => {
      await go(page);
      await press(NAV('inbox'), 'Inbox');
      await waitFor(`${isOpen.messages} && document.querySelector('#messages-container .conversations-header .unread-badge')`, 'messages', 6000);
      await sleep(400);
      const g = await messagesHeader();
      const bad = headerProblems(g, safeTop, { aligned: fullScreen, oneLine: true, closeShown: !fullScreen });
      check(!bad.length, `${P}: Messages header (from ${page}) is below the safe area in one row; New${fullScreen ? '' : ' and X'} 44px, clickable and clear of the search`, bad.join('; ') + ' ' + headerSummary(g));
      // New opens the new-message picker.
      await press('#messages-container .new-message-btn', 'New');
      await waitFor(`document.getElementById('new-message-modal')?.classList.contains('active')`, 'new message', 4000);
      await evaluate(`window.MessagingModule.hideNewMessageModal(); true`);
      // Search filters the conversations, and clearing it restores them.
      await press('#conv-search-input', 'search conversations');
      await send('Input.insertText', { text: 'Contact 07' });
      await waitFor(`document.querySelectorAll('#conversations-list .conversation-item').length === 1`, 'filtered', 4000);
      await evaluate(`(() => { const i = document.getElementById('conv-search-input'); i.value = ''; window.MessagingModule.filterConversations(''); i.blur(); return true; })()`);
      await waitFor(`document.querySelectorAll('#conversations-list .conversation-item').length === 20`, 'all conversations', 4000);
      await sleep(400); // the bar returns once the search loses focus
      // The list scrolls under a header that stays put.
      const r = await scrollToReach(LAST.inbox, current.mobile ? 'touch' : 'wheel');
      const after = await messagesHeader();
      const fixed = fullScreen ? after.heading.top === g.heading.top : (after.close.top === g.close.top && after.closeOwns);
      check(r.ok && r.scrolled && fixed && after.add.top === g.add.top && after.addOwns,
        `${P}: New works, search filters, and the list scrolls with the header in place (${page})`, JSON.stringify({ reached: r.ok, scrolled: r.scrolled, before: [g.add.top, g.heading.top], after: [after.add.top, after.heading.top] }));
      await leave(page);
      check((await destination()) === page && (await current_()) === page, `${P}: ${way} returns from Inbox to ${page}`, await destination());
      // Reopen: the header is where it was, and the way out works again.
      await press(NAV('inbox'), 'Inbox');
      await waitFor(`${isOpen.messages} && document.querySelector('#messages-container .new-message-btn')`, 'messages', 6000);
      await sleep(400);
      const again = await messagesHeader();
      check(!headerProblems(again, safeTop, { aligned: fullScreen, closeShown: !fullScreen }).length && again.heading.top === g.heading.top && again.add.top === g.add.top && again.add.left === g.add.left,
        `${P}: reopened Messages has the same header (${page})`, headerSummary(again));
      await leave(page);
      check((await destination()) === page, `${P}: reopened Messages, ${way} returns to ${page}`);
    });
  }
  // Large text, a long heading and long unread counts: still no overlap.
  await step(`${P}: Messages header with large text, a long heading and unread counts`, async () => {
    await go('home');
    await evaluate(`window.openMessagesModal(); true`);
    await waitFor(`${isOpen.messages} && document.querySelector('#messages-container .conversations-header .unread-badge')`, 'messages', 6000);
    await sleep(400);
    const variants = [
      ['large text', `document.documentElement.style.fontSize = '150%'`],
      ['a long heading', `document.querySelector('#messages-container .conversations-header h3').firstChild.textContent = '💬 Messages from your community collaborators '`],
      ...['1', '12', '99+', '1234'].map(n => [`${n} unread`, `document.querySelector('#messages-container .conversations-header .unread-badge').textContent = '${n}'`]),
    ];
    try {
      for (const [name, js] of variants) {
        await evaluate(`${js}; true`);
        await sleep(250);
        const g = await messagesHeader();
        const bad = headerProblems(g, safeTop, { oneLine: name === 'large text', closeShown: current.width >= 1024 });
        check(!bad.length, `${P}: Messages header with ${name} (and the variants before it) stays clear and clickable`, bad.join('; ') + ' ' + headerSummary(g));
      }
    } finally {
      await evaluate(`document.documentElement.style.fontSize = ''; true`);
      await closeMessages();
    }
  });
  // Inside a conversation (phones: the chat replaces the list) the chat
  // header is the top row, below the safe area; a long name, email or
  // context wraps inside the screen; the composer sits above the bar.
  if (current.width <= 768) {
    await step(`${P}: in a conversation, a long name and context stay inside the header, above the composer and bar`, async () => {
      await go('home');
      await evaluate(`window.openMessagesModal(); true`);
      await waitFor(`${isOpen.messages} && document.querySelector('#conversations-list .conversation-item')`, 'messages', 6000);
      await sleep(400);
      await press('#conversations-list .conversation-item', 'conversation');
      await waitFor(`document.querySelector('#chat-panel .chat-header')?.getClientRects().length`, 'chat', 6000);
      await evaluate(`(() => {
        const h = document.querySelector('#chat-panel .chat-header');
        h.querySelector('.chat-header-name').textContent = 'Alexandria Montgomery-Fitzgerald of the Charleston Builders';
        // The header no longer shows an email (members' emails stay private).
        if (!h.querySelector('.chat-context')) { const c = document.createElement('div'); c.className = 'chat-context'; c.textContent = 'About: Waterfront sensor network for the Charleston harbor resilience project'; h.appendChild(c); }
        return true;
      })()`);
      try {
        for (const size of ['', '150%']) {
          await evaluate(`document.documentElement.style.fontSize = '${size}'; true`);
          await sleep(250);
          const g = await callInPage(function () {
            const head = document.querySelector('#chat-panel .chat-header');
            const h = head.getBoundingClientRect();
            const parts = [...head.querySelectorAll(':scope > *, .chat-header-name, .chat-header-status')].map(e => e.getBoundingClientRect()).filter(q => q.width && q.height);
            const composer = document.querySelector('#chat-panel .message-input-container').getBoundingClientRect();
            const nav = document.getElementById('app-nav').getBoundingClientRect();
            const back = document.querySelector('#chat-panel .mobile-back-btn');
            const b = back?.getBoundingClientRect();
            const hit = b && document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
            return { top: Math.round(Math.min(...[head.querySelector('.chat-header-name'), back].filter(Boolean).map(e => e.getBoundingClientRect().top))), fits: parts.every(q => q.right <= innerWidth + 1 && q.left >= -1), composerBottom: Math.round(composer.bottom), navTop: Math.round(nav.top), back: !!hit && back.contains(hit), x: !!document.querySelector('#messages-modal > .modal-content > .modal-close')?.getClientRects().length };
          });
          check(g.top >= safeTop && g.fits && g.back && !g.x && g.composerBottom <= g.navTop + 1,
            `${P}: in a conversation${size ? ' with large text' : ''}, the header fits with its back button and the composer sits above the bar`, JSON.stringify({ safeTop, ...g }));
        }
      } finally {
        await evaluate(`document.documentElement.style.fontSize = ''; true`);
      }
      await press(NAV('home'), 'Home');
      await waitFor(`!${isOpen.messages}`, 'messages to close', 4000);
      check((await destination()) === 'home', `${P}: Home in the bar leaves a conversation for Home`, await destination());
    });
  }
}

// ── Closing dialogs under iOS safe areas ─────────────────────────────────
const safeTopNow = () => evaluate(`(() => { const p = document.createElement('div'); p.style.cssText = 'position:fixed;top:0;height:env(safe-area-inset-top,0px)'; document.body.appendChild(p); const h = p.getBoundingClientRect().height; p.remove(); return Math.round(h); })()`);
const closeGeometry = (selector) => callInPage(function (sel) {
  const el = document.querySelector(sel);
  if (!el || !el.getClientRects().length) return { missing: true };
  const r = el.getBoundingClientRect();
  const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  const overlaps = [...document.querySelectorAll('#profile-modal .ch-profile-header *')].filter(o => { const q = o.getBoundingClientRect(); return q.width && q.height && q.left < r.right && q.right > r.left && q.top < r.bottom && q.bottom > r.top; }).length;
  return { top: Math.round(r.top), left: Math.round(r.left), w: Math.round(r.width), h: Math.round(r.height), owns: !!hit && (hit === el || el.contains(hit)), label: el.getAttribute('aria-label') || '', overlaps, onScreen: r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1 };
}, selector);
const profileOpen = `(() => { const m = document.getElementById('profile-modal'); return !!m && getComputedStyle(m).display !== 'none' && m.getClientRects().length > 0; })()`;

async function closeDialogChecks(P, safeTop, safeBottom) {
  const safe = await safeTopNow();
  check(safe === safeTop, `${P}: safe area applied (${safeTop}px)`, `${safe}`);
  const fullScreen = current.width < 1024;
  // Network has no tab of its own (it is in You), so the navigation returns to Home and Explore.
  for (const page of ['home', 'explore']) {
    await step(`${P}: You, then ${fullScreen ? 'the navigation' : 'X'} returns to ${page}`, async () => {
      await go(page);
      await press(NAV('you'), 'You');
      await waitFor(profileOpen, 'profile', 6000);
      await sleep(400);
      // Phones and tablets: the profile is the page above the bar, its
      // content below the top safe area (the bar keeps the bottom one).
      // Desktop: a card inside the window, with an X clear of the header.
      const win = await evaluate(`(() => { const r = document.querySelector('#profile-modal .modal-content').getBoundingClientRect(); const h = document.querySelector('#profile-modal .ch-profile-header').getBoundingClientRect(); const n = document.getElementById('app-nav').getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(innerHeight - r.bottom), header: Math.round(h.top), toBar: Math.round(n.top - r.bottom) }; })()`);
      const g = await closeGeometry('#profile-modal .modal-close');
      if (fullScreen) {
        check(win.header >= safeTop && Math.abs(win.toBar) <= 1 && g.missing, `${P}: the profile fills the screen above the bar, below the top safe area, with no X`, JSON.stringify({ safeTop, safeBottom, ...win, x: !g.missing }));
      } else {
        check(win.top >= safeTop && win.bottom >= safeBottom, `${P}: the profile window sits inside the safe areas`, JSON.stringify({ safeTop, safeBottom, ...win }));
        check(!g.missing && g.top >= safeTop && g.w >= 44 && g.h >= 44 && g.owns && g.onScreen && g.overlaps === 0 && g.label === 'Close profile',
          `${P}: the profile X is below the top safe area, at least 44px and clear of the header`, JSON.stringify({ safeTop, ...g }));
      }
      // Scroll the profile; the header area and the way out stay in place.
      // The last thing shown at every width (settings are on the Settings
      // screen; "Right now" is hidden on phones).
      const target = '#profile-modal #btn-profile-logout';
      const r = await scrollToReach(target, current.mobile ? 'touch' : 'wheel');
      if (fullScreen) {
        check(r.ok && await usable(NAV(page)), `${P}: the profile scrolls and the navigation stays usable`, JSON.stringify({ reached: r.ok }));
        await press(NAV(page), page);
      } else {
        const after = await closeGeometry('#profile-modal .modal-close');
        check(r.ok && after.top === g.top && after.owns, `${P}: the profile scrolls and the X stays in place`, JSON.stringify({ reached: r.ok, before: g.top, after: after.top, owns: after.owns }));
        await press('#profile-modal .modal-close', 'profile X');
      }
      await waitFor(`!${profileOpen}`, 'profile to close', 4000);
      check((await destination()) === page && (await current_()) === page && await usable(NAV(page)),
        `${P}: You, then ${fullScreen ? 'the navigation' : 'X'} returns to ${page}`, `${await destination()}`);
    });
  }
  // The other full-screen dialogs: their close control is below the top
  // safe area and a real tap closes them.
  // (Messages has one only on desktop, where it is a card.)
  const others = [
    ...(fullScreen ? [] : [['Messages', `window.openMessagesModal(); true`, '#messages-modal .modal-close', isOpen.messages]]),
    ['Settings', `window.SettingsModal.open(); true`, '#settings-close-btn', isOpen.settings],
    ['Actions', `window.UnifiedNotifications.showPanel('actions'); true`, '#close-unified-panel', `!!document.getElementById('close-unified-panel')?.getClientRects().length`],
  ];
  // Task assistance (a task's "Work on this or report progress"), opened
  // through the same task link the project's Work uses.
  if (current.width < 1024) others.push(['goal assistance', `(() => { window.viewProjectTask('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'); return true; })()`, '#mobile-task-assistance .mta-close', `!!document.querySelector('#mobile-task-assistance .mta-close')`]);
  for (const [name, open, selector, isShown] of others) {
    await step(`${P}: ${name} closes with its X below the safe area`, async () => {
      await go('home');
      if (name === 'goal assistance') await waitFor(`typeof window.viewProjectTask === 'function'`, 'task assistance', 8000);
      // Twice: a tap must not move the X for next time (a click effect once
      // made clicked buttons position: relative).
      const seen = [];
      for (let round = 0; round < 2; round++) {
        await evaluate(open);
        await waitFor(isShown, name, 8000);
        await sleep(400);
        seen.push(await closeGeometry(selector));
        await press(selector, `${name} close`);
        await waitFor(`!(${isShown})`, `${name} to close`, 4000);
      }
      const [g, again] = seen;
      check(!g.missing && g.top >= safeTop && g.owns && again.top === g.top && again.left === g.left && again.owns,
        `${P}: ${name} closes with its X below the safe area, in the same place every time`, JSON.stringify({ safeTop, first: g, again }));
    });
  }
}

async function closeDialogRuns() {
  for (const [w, insets] of [
    [WIDTHS[0], { top: 59, bottom: 34 }],
    [{ ...WIDTHS[0], name: 'short-phone', height: 600 }, { top: 59, bottom: 34 }],
    [{ ...WIDTHS[0], name: 'phone-notch', width: 375, height: 812 }, { top: 44, bottom: 34 }],
    [WIDTHS[1], { top: 24, bottom: 20 }],
    [{ ...WIDTHS[2], name: 'desktop-chrome-820', width: 820, height: 700, mobile: false }, { top: 0, bottom: 0 }],
    [{ ...WIDTHS[2], name: 'narrow-desktop', width: 1200, height: 760 }, { top: 0, bottom: 0 }],
    [WIDTHS[2], { top: 0, bottom: 0 }],
  ]) {
    await load(w);
    await send('Emulation.setSafeAreaInsetsOverride', { insets: { ...insets, left: 0, right: 0 } });
    await sleep(500);
    console.log(`\nclose: ${w.name} (${w.width}×${w.height}, safe top ${insets.top})`);
    try {
      await closeDialogChecks(`close ${w.name}`, insets.top, insets.bottom);
      await messagesHeaderChecks(`messages ${w.name}`, insets.top);
    }
    finally { await send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 0, bottom: 0, left: 0, right: 0 } }); }
  }
}

// ── Home during background unread refreshes ──────────────────────────────
// The unread count refreshes every 30 seconds (and when messages are read).
// Home keeps what the person is doing: expanded sections, unfinished text in
// "Have an idea?", focus and scroll; the Inbox badge still shows
// the new count, and "Waiting on you" follows it. (Each refresh once rebuilt
// Home from scratch.)
const homeState = () => callInPage(function () {
  const phone = !!document.getElementById('mobile-you-content')?.getClientRects().length;
  const root = document.getElementById(phone ? 'mobile-you-content' : 'cd-home');
  const input = document.getElementById('home-idea-input');
  const scroller = phone ? document.querySelector('#mobile-you-screen .mobile-you-scroll') : document.querySelector('#command-dashboard .cd-scroll-area');
  const badge = document.getElementById('app-nav-inbox-badge');
  const waiting = root?.querySelector('[data-home="attention"]');
  return {
    phone,
    waiting: waiting && !waiting.hidden ? waiting.innerText.replace(/\s+/g, ' ').trim() : '',
    open: [...root.querySelectorAll('details')].filter(d => d.open && d.getClientRects().length).map(d => d.querySelector('summary')?.textContent.trim()),
    value: input?.value ?? null,
    focused: !!input && document.activeElement === input,
    sameInput: !!input?.__homeRefreshMarker,
    scrollTop: Math.round(scroller?.scrollTop || 0),
    // Where the field being typed in sits on screen: a row added above it
    // (scroll anchoring) must not move it.
    inputTop: input && input.getClientRects().length ? Math.round(input.getBoundingClientRect().top) : null,
    badge: badge && !badge.hidden ? badge.textContent : '0',
  };
});
// An unread message from another member, as the 30-second refresh finds it.
const addUnread = (n) => callInPage(async function (n) {
  const me = window.__fixtureProfile.id;
  const { data: convs } = await window.supabase.from('conversations').select('*').or('participant_1_id.eq.' + me + ',participant_2_id.eq.' + me).limit(1);
  const c = convs[0];
  const other = c.participant_1_id === me ? c.participant_2_id : c.participant_1_id;
  await window.supabase.from('messages').insert({ conversation_id: c.id, sender_id: other, content: 'Unread ' + n, read: false, created_at: new Date().toISOString() });
  return true;
}, n);
// waitFor() for a page function: values go in as arguments, not into code.
async function waitUntil(fn, args, label, timeout = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeout) { if (await callInPage(fn, ...args).catch(() => false)) return true; await sleep(100); }
  throw new Error(`Timed out waiting for ${label}`);
}

async function homeRefreshChecks(P, { realTimer = false } = {}) {
  await step(`${P}: background unread refreshes keep Home as it is`, async () => {
    await go('home');
    const phone = current.width < 1024;
    const root = phone ? '#mobile-you-content' : '#cd-home';
    const input = '#home-idea-input';
    await waitUntil(function (sel) { return !!document.querySelector(sel); }, [input], 'Home input', 10000);
    await waitUntil(function (sel) { return !!document.querySelector(sel + ' [data-home="mine"] .home-mine-row'); }, [root], 'Home sections', 10000);
    await sleep(800);
    // Open every collapsed section on Home (Your community's "more projects",
    // when there are many) with a real tap or click.
    const count = await callInPage(function (sel) { const all = [...document.querySelectorAll(sel + ' details > summary')].filter(el => el.getClientRects().length); all.forEach((s, i) => { s.dataset.homeSection = String(i); }); return all.length; }, root);
    for (let i = 0; i < count; i++) {
      const summary = `${root} summary[data-home-section="${i}"]`;
      if (!(await callInPage(function (sel) { const el = document.querySelector(sel); return !!el && !el.parentElement.open; }, summary))) continue;
      // A person scrolls to a section before tapping it.
      await callInPage(function (sel) { document.querySelector(sel).scrollIntoView({ block: 'center' }); return true; }, summary);
      await sleep(150);
      await press(summary, `Home section ${i + 1}`);
    }
    const opened = (await homeState()).open;
    // Nothing else on Home is collapsed ("Have an idea?" is always open; Your
    // community folds only past four projects, and this member has two).
    check(opened.length === count, `${P}: Home sections open with a ${phone ? 'tap' : 'click'}`, JSON.stringify({ opened, count }));
    // A message arriving while Home is just being read is counted on the
    // Inbox badge straight away (Home is one question; unread messages are
    // not repeated as a Waiting on you row).
    {
      const base = Number((await homeState()).badge);
      await addUnread(0);
      await evaluate(`window.dispatchEvent(new CustomEvent('messages-updated')); true`);
      await waitUntil(function (n) { const b = document.getElementById('app-nav-inbox-badge'); return !b.hidden && b.textContent === n; }, [String(base + 1)], 'unread refresh', 8000);
      await sleep(300);
      const waiting = (await homeState()).waiting;
      check(!/unread message/.test(waiting), `${P}: a new unread message is counted on the Inbox badge, not repeated as a row`, waiting);
    }
    // Type an unfinished goal (not submitted) and scroll Home a little.
    const text = 'Find a co-founder for my harbor sensor';
    await press(input, 'Home input');
    await send('Input.insertText', { text });
    await callInPage(function (sel, phone) {
      document.querySelector(sel).__homeRefreshMarker = true;
      const s = phone ? document.querySelector('#mobile-you-screen .mobile-you-scroll') : document.querySelector('#command-dashboard .cd-scroll-area');
      if (s) s.scrollTop = Math.min(120, s.scrollHeight - s.clientHeight);
      return true;
    }, input, phone);
    await sleep(200);
    const before = await homeState();

    // A new unread message arrives; then the refresh runs: the real
    // 30-second timer, or the immediate refresh messaging.js triggers.
    // Wait for the badge to show the new count (a refresh already under way
    // when the message arrives can still report the old one).
    const expected = String(Number(before.badge) + 1);
    const badgeShows = function (n) { const b = document.getElementById('app-nav-inbox-badge'); return !b.hidden && b.textContent === n; };
    await addUnread(1);
    if (realTimer) {
      await waitUntil(badgeShows, [expected], '30-second unread refresh', 70000);
    } else {
      await evaluate(`window.dispatchEvent(new CustomEvent('messages-updated')); true`);
      await waitUntil(badgeShows, [expected], 'unread refresh', 8000);
    }
    await sleep(1500); // what a re-render would take (Home loads its data again)
    const after = await homeState();
    check(after.badge === expected, `${P}: the Inbox badge shows the new unread count after the ${realTimer ? '30-second ' : ''}refresh`, JSON.stringify({ before: before.badge, after: after.badge }));
    check(after.sameInput && after.value === text && after.focused,
      `${P}: unfinished text in the Home "Have an idea?" field stays, still focused`, JSON.stringify({ before, after }));
    check(JSON.stringify(after.open) === JSON.stringify(before.open) && Math.abs(after.inputTop - before.inputTop) <= 1,
      `${P}: expanded sections stay, and what is on screen does not move`, JSON.stringify({ before: [before.open, before.scrollTop, before.inputTop], after: [after.open, after.scrollTop, after.inputTop] }));
    check(after.waiting === before.waiting, `${P}: while typing, "Waiting on you" waits rather than move the field`, JSON.stringify([before.waiting, after.waiting]));

    // More refreshes in a row change nothing either, and typing continues.
    for (let i = 0; i < 3; i++) await evaluate(`window.dispatchEvent(new CustomEvent('messages-updated')); true`);
    await sleep(1500);
    await send('Input.insertText', { text: ' network' });
    const later = await homeState();
    check(later.sameInput && later.value === `${text} network` && JSON.stringify(later.open) === JSON.stringify(before.open),
      `${P}: repeated refreshes keep Home, and typing carries on`, JSON.stringify(later));

    // Reading the messages brings the count down (and still leaves Home alone).
    await evaluate(`(async () => { await window.supabase.from('messages').update({ read: true }).eq('read', false); window.dispatchEvent(new CustomEvent('messages-updated')); return true; })()`);
    await waitFor(`document.getElementById('app-nav-inbox-badge').hidden`, 'badge cleared', 8000);
    const read = await homeState();
    check(read.badge === '0' && read.sameInput && read.value === `${text} network`,
      `${P}: reading the messages clears the badge and Home stays`, JSON.stringify(read));
    await shot(`${current.name}-home-after-refresh`);
    await callInPage(function (sel) { const i = document.querySelector(sel); i.value = ''; i.blur(); return true; }, input);
    await sleep(300);
    const done = await homeState();
    check(!/unread message/.test(done.waiting), `${P}: after typing, "Waiting on you" catches up (nothing unread)`, done.waiting);
  });
}

async function homeRefreshRuns() {
  const ipad = WIDTHS[1].ua;
  for (const [w, opts] of [
    [WIDTHS[0], { realTimer: true }],                                                        // iPhone, the real 30-second timer
    [{ ...WIDTHS[0], name: 'phone-small', width: 375, height: 667 }, {}],                     // iPhone SE
    [{ ...WIDTHS[1], name: 'ipad-portrait' }, {}],                                            // 820×1180
    [{ name: 'ipad-landscape', width: 1180, height: 820, mobile: true, ua: ipad }, {}],
    [{ ...WIDTHS[2], name: 'desktop-window-900', width: 900, height: 760 }, {}],
    [WIDTHS[2], {}],                                                                          // 1366×900
  ]) {
    await load(w);
    console.log(`\nhome refresh: ${w.name} (${w.width}×${w.height}${w.mobile ? ', touch' : ''})`);
    await homeRefreshChecks(`home refresh ${w.name}`, opts);
  }
}

// ── Discovery suggestions in Settings ────────────────────────────────────
// Map discovery is turned on or off in one place: Settings → "Suggest
// people and projects on the map" (on by default), opened as Settings
// always is (Home → Account below 1024px, the identity bar from 1024px).
// The setting is kept on this device and announced to the map. There is no
// separate Discovery button or preferences dialog.
const DISCOVERY_SWITCH = '#settings-discovery-suggestions';
// Settings is in You (the profile) at every width.
const SETTINGS_OPENER = '#btn-profile-settings';
async function openYou() {
  await go('home');
  await press(NAV('you'), 'You');
  await waitFor(`${profileOpen} && document.querySelector('#btn-profile-settings')`, 'profile', 6000);
  await sleep(300);
}
async function openSettings() {
  await openYou();
  await press(SETTINGS_OPENER, 'Settings');
  await waitFor(isOpen.settings, 'settings', 5000);
  await sleep(200);
}
const discoverySwitch = () => callInPage(function (sel) {
  const input = document.querySelector(sel);
  if (!input) return { missing: true };
  const label = input.closest('label');
  const title = label?.querySelector('div > div');
  // Readable: the label's text colour differs clearly from what is behind it.
  const rgb = (c) => (c.match(/[\d.]+/g) || []).slice(0, 4).map(Number);
  const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  let bg = null;
  for (let el = title; el && !bg; el = el.parentElement) { const c = rgb(getComputedStyle(el).backgroundColor); if (c.length === 3 || c[3] > 0.5) bg = c; }
  const fg = rgb(getComputedStyle(title).color);
  const [hi, lo] = [lum(fg), lum(bg || [0, 0, 0])].sort((a, b) => b - a);
  return { checked: input.checked, title: title?.textContent.trim() || '', name: (label?.textContent || '').replace(/\s+/g, ' ').trim(), contrast: Math.round(((hi + 0.05) / (lo + 0.05)) * 10) / 10 };
}, DISCOVERY_SWITCH);
const storedDiscovery = () => evaluate(`localStorage.getItem('discovery-suggestions-enabled')`);
const discoveryUI = () => evaluate(`document.querySelectorAll('.unified-network-preferences-btn, .unified-network-preferences, #discovery-frequency').length`);

async function discoverySettingChecks(P, { legacy = false } = {}) {
  await step(`${P}: Settings has one "Map suggestions" switch, on by default, that saves`, async () => {
    await evaluate(`(() => { localStorage.removeItem('discovery-suggestions-enabled'); localStorage.removeItem('unified-network-preferences'); window.__discoveryEvents = []; if (!window.__discoveryListening) { window.__discoveryListening = true; window.addEventListener('discovery-suggestions-changed', (e) => window.__discoveryEvents.push(e.detail && e.detail.enabled)); } return true; })()`);
    check(await discoveryUI() === 0, `${P}: no separate Discovery button or preferences dialog`, String(await discoveryUI()));
    await openSettings();
    const before = await discoverySwitch();
    check(!before.missing && before.title === 'Map suggestions' && before.checked && before.contrast >= 4.5 && await usable(DISCOVERY_SWITCH),
      `${P}: the switch is labelled, on by default, readable and usable`, JSON.stringify(before));
    await shot(`${current.name}-settings-discovery`);

    // Turn it off with a real tap or click, and save.
    await press(DISCOVERY_SWITCH, 'Map suggestions switch');
    await press('#settings-save-btn', 'Save');
    await waitFor(`!${isOpen.settings}`, 'settings to close', 3000);
    const events = await evaluate(`window.__discoveryEvents`);
    check(await storedDiscovery() === 'false' && JSON.stringify(events) === '[false]', `${P}: turning it off saves it and tells the map`, JSON.stringify({ stored: await storedDiscovery(), events }));

    // Still off after a reload; turn it back on.
    await load(current);
    await openSettings();
    const reloaded = await discoverySwitch();
    check(!reloaded.missing && !reloaded.checked, `${P}: off is kept after a reload`, JSON.stringify(reloaded));
    await press(DISCOVERY_SWITCH, 'Map suggestions switch');
    await press('#settings-save-btn', 'Save');
    await waitFor(`!${isOpen.settings}`, 'settings to close', 3000);
    check(await storedDiscovery() === 'true', `${P}: turning it back on saves it`, String(await storedDiscovery()));

    // Saving Settings without changing the switch tells the map nothing.
    // (First let the "Settings saved" toast from the last save go: it sits
    // over Account and Save for a few seconds.)
    await waitUntil(function () { return ![...document.querySelectorAll('body *')].some(el => el.childElementCount === 0 && el.textContent.trim() === 'Settings saved' && el.getClientRects().length); }, [], 'the Settings saved toast to go', 10000);
    await evaluate(`(() => { window.__discoveryEvents = []; return true; })()`);
    await openSettings();
    await press('#settings-save-btn', 'Save');
    await waitFor(`!${isOpen.settings}`, 'settings to close', 3000);
    const unchanged = await evaluate(`window.__discoveryEvents`);
    check(unchanged.length === 0 && await storedDiscovery() === 'true', `${P}: saving without changing the switch sends nothing to the map`, JSON.stringify(unchanged));
  });
  if (legacy) {
    await step(`${P}: an earlier "off" in the old Discovery Preferences dialog is kept`, async () => {
      await evaluate(`(() => { localStorage.removeItem('discovery-suggestions-enabled'); localStorage.setItem('unified-network-preferences', JSON.stringify({ frequency: 'normal', enabled: false })); return true; })()`);
      await load(current);
      await openSettings();
      const s = await discoverySwitch();
      check(!s.missing && !s.checked, `${P}: an earlier "off" in the old Discovery Preferences dialog is kept`, JSON.stringify(s));
      // Turning it on replaces the old dialog's value.
      await press(DISCOVERY_SWITCH, 'Map suggestions switch');
      await press('#settings-save-btn', 'Save');
      await waitFor(`!${isOpen.settings}`, 'settings to close', 3000);
      const after = await evaluate(`({ stored: localStorage.getItem('discovery-suggestions-enabled'), legacy: localStorage.getItem('unified-network-preferences') })`);
      check(after.stored === 'true' && after.legacy === null, `${P}: turning it on replaces the old dialog's value`, JSON.stringify(after));
    });
  }
}

// ── Settings layout, accessibility and saving ────────────────────────────
// Measured where it opens, without scrolling anything.
const settingsLayout = () => callInPage(function () {
  const box = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, w: r.width, h: r.height }; };
  const owns = (el) => { const r = el.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!hit && (hit === el || el.contains(hit)); };
  const inView = (el) => { const r = box(el); return !!r && r.h > 0 && r.top >= -1 && r.bottom <= innerHeight + 1 && owns(el); };
  const modal = document.getElementById('settings-modal');
  const body = document.getElementById('settings-modal-body');
  const title = document.getElementById(modal.getAttribute('aria-labelledby') || '');
  const save = document.getElementById('settings-save-btn');
  const close = document.getElementById('settings-close-btn');
  // Settings' own rows (not what a closed disclosure, like the pilot's, holds).
  const rows = [...modal.querySelectorAll('#settings-modal-body label')].filter(l => !l.closest('details:not([open])')).map(l => box(l).h);
  return {
    modal: box(modal), body: { scrollable: body.scrollHeight > body.clientHeight + 1, scrollTop: body.scrollTop },
    pageScrolls: modal.scrollHeight > modal.clientHeight + 1,
    saveInView: inView(save), closeInView: inView(close), titleInView: !!title && inView(title),
    save: box(save), close: box(close), minRow: Math.min(...rows),
    role: modal.getAttribute('role'), modalFlag: modal.getAttribute('aria-modal'), name: title ? title.textContent.trim() : '',
    closeName: close.getAttribute('aria-label'), focusInside: modal.contains(document.activeElement),
  };
});

async function settingsLayoutChecks(P) {
  const touch = !!current.mobile;
  await step(`${P}: header and Save stay in view while Settings scrolls`, async () => {
    await openSettings();
    const open = await settingsLayout();
    check(open.saveInView && open.closeInView && open.titleInView && open.modal.top >= 0 && open.modal.bottom <= current.height + 1 && !open.pageScrolls,
      `${P}: Settings fits the screen, with its title, close and Save in view without scrolling`, JSON.stringify(open));
    // Scroll the body to the end (Privacy, the last section); then
    // a tap still toggles Map suggestions.
    const end = await callInPage(function () { const b = document.getElementById('settings-modal-body'); b.scrollTop = b.scrollHeight; return b.scrollTop; });
    await sleep(150);
    const scrolled = await settingsLayout();
    const steady = Math.abs(scrolled.save.top - open.save.top) < 1 && Math.abs(scrolled.close.top - open.close.top) < 1;
    // Notices (toast.js) sit above every layer for a few seconds, and one can
    // cover the last setting: the "BLE scanning isn't available" notice that
    // desktop browsers without Web Bluetooth show after load could land on a
    // setting (and Save) in a 900px window, and stays while a pointer rests on
    // it. A person closes it with its × or moves the pointer away and it
    // closes by itself; then a real tap on the switch must toggle it. (The ×
    // is an icon-font glyph the harness does not load, so the run moves the
    // pointer away.)
    const covered = () => callInPage(function () {
      const r = document.getElementById('settings-discovery-suggestions').getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      const toast = hit?.closest?.('#toast-container > *');
      return toast ? toast.innerText.trim().slice(0, 60) : '';
    });
    const notice = await covered();
    if (notice) {
      if (!current.mobile) await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 5, y: 5 });
      await waitUntil(function () { const r = document.getElementById('settings-discovery-suggestions').getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !hit?.closest?.('#toast-container'); }, [], 'the notice over Map suggestions to close by itself', 6000);
    }
    const before = await evaluate(`document.getElementById('settings-discovery-suggestions').checked`);
    await press('#settings-discovery-suggestions', 'Map suggestions');
    const toggled = await evaluate(`document.getElementById('settings-discovery-suggestions').checked`);
    await press('#settings-discovery-suggestions', 'Map suggestions');
    const restored = await evaluate(`document.getElementById('settings-discovery-suggestions').checked`);
    check(scrolled.saveInView && scrolled.closeInView && steady && (!open.body.scrollable || end > 0) && toggled === !before && restored === before,
      `${P}: after scrolling to the last setting, the header and Save haven't moved and a tap toggles Map suggestions${notice ? ' (once the notice over it is closed)' : ''}`, JSON.stringify({ end, open: open.save, scrolled: scrolled.save, steady, notice, before, toggled, restored }));
    if (current.height < 700) await shot(`${current.name}-settings-scrolled`);
    // Comfortable targets: every row is tappable, and on touch screens close
    // and Save are at least 44px.
    const big = (b) => b.w >= 43.5 && b.h >= 43.5;
    check(open.minRow >= 44 && (!touch || (big(open.close) && open.save.h >= 43.5)),
      `${P}: touch targets are comfortable (rows ≥44px${touch ? ', close and Save ≥44px' : ''})`, JSON.stringify({ minRow: open.minRow, close: open.close, save: open.save }));
    check(open.role === 'dialog' && open.modalFlag === 'true' && open.name === 'Settings' && open.closeName === 'Close settings' && open.focusInside,
      `${P}: Settings is a labelled dialog with a labelled close button, and focus moves into it`, JSON.stringify(open));
    await press('#settings-close-btn', 'Close settings');
    await waitFor(`!${isOpen.settings}`, 'settings to close', 3000);
  });

  await step(`${P}: only settings that work are shown, and saving keeps what the removed ones stored`, async () => {
    const kept = { 'quiet-mode-enabled': 'true', 'email-notifications-enabled': 'false', 'push-notifications-enabled': 'true', preferred_language: 'es' };
    await callInPage(function (kept) { Object.entries(kept).forEach(([k, v]) => localStorage.setItem(k, v)); localStorage.removeItem('DEBUG'); }, kept);
    await openSettings();
    const shown = await callInPage(function () {
      const m = document.getElementById('settings-modal');
      return { text: m.innerText, gone: ['settings-quiet-mode', 'settings-language', 'settings-email-notif', 'settings-push-notif', 'settings-debug-mode'].filter(id => document.getElementById(id)) };
    });
    check(!shown.gone.length && !/Quiet Mode|Coming soon|Language|Notifications|Debug Mode/.test(shown.text) && /Map suggestions/.test(shown.text) && /Your photo/.test(shown.text) && /Connected apps/.test(shown.text),
      `${P}: Settings shows Your photo, Map suggestions and Connected apps, with no Quiet Mode, language, email, push or Debug Mode`, JSON.stringify(shown));
    await press('#settings-save-btn', 'Save');
    await waitFor(`!${isOpen.settings}`, 'settings to close', 3000);
    const stored = await callInPage(function (keys) { return JSON.stringify(Object.fromEntries(keys.map(k => [k, localStorage.getItem(k)]))); }, Object.keys(kept));
    check(stored === JSON.stringify(kept), `${P}: saving leaves the stored Quiet Mode, email, push and language values as they were`, stored);
  });

  await step(`${P}: changes are saved only with Save, which confirms`, async () => {
    const reset = `(() => { localStorage.removeItem('discovery-suggestions-enabled'); window.dispatchEvent(new CustomEvent('discovery-suggestions-changed', { detail: { enabled: true } })); return true; })()`;
    await evaluate(reset);
    await waitUntil(function () { return ![...document.querySelectorAll('body *')].some(el => el.childElementCount === 0 && el.textContent.trim() === 'Settings saved' && el.getClientRects().length); }, [], 'the Settings saved toast to go', 10000);
    await openSettings();
    await press(DISCOVERY_SWITCH, 'Map suggestions switch');
    await press('#settings-close-btn', 'Close settings');
    await waitFor(`!${isOpen.settings}`, 'settings to close', 3000);
    const discarded = await storedDiscovery();
    await openSettings();
    const reopened = await evaluate(`document.getElementById('settings-discovery-suggestions').checked`);
    await press(DISCOVERY_SWITCH, 'Map suggestions switch');
    await press('#settings-save-btn', 'Save');
    await waitFor(`!${isOpen.settings}`, 'settings to close', 3000);
    const saved = await storedDiscovery();
    const toast = await callInPage(function () { return [...document.querySelectorAll('body *')].some(el => el.childElementCount === 0 && el.textContent.trim() === 'Settings saved' && el.getClientRects().length); });
    check(discarded === null && reopened === true && saved === 'false' && toast,
      `${P}: closing without Save discards a change; Save stores it and shows "Settings saved"`, JSON.stringify({ discarded, reopened, saved, toast }));
    // Put Map suggestions back, and let the toast (which sits over Account
    // and Save for a few seconds) go, for the checks that follow.
    await evaluate(reset);
    await waitUntil(function () { return ![...document.querySelectorAll('body *')].some(el => el.childElementCount === 0 && el.textContent.trim() === 'Settings saved' && el.getClientRects().length); }, [], 'the Settings saved toast to go', 10000);
  });

  if (!current.mobile) {
    await step(`${P}: keyboard focus stays in Settings and returns to the Settings button`, async () => {
      await openSettings();
      const opener = SETTINGS_OPENER;
      const tab = async (shift = false) => {
        const mod = shift ? 8 : 0;
        await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, modifiers: mod });
        await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, modifiers: mod });
        await sleep(60);
      };
      const focused = () => evaluate(`(() => { const m = document.getElementById('settings-modal'); return { inside: !!m && m.contains(document.activeElement), id: document.activeElement?.id || document.activeElement?.tagName }; })()`);
      const seen = [];
      for (let i = 0; i < 16; i++) { await tab(); seen.push(await focused()); }
      await tab(true);
      const back = await focused();
      check(seen.every(f => f.inside) && seen.some(f => f.id === 'settings-save-btn') && seen.filter(f => f.id === 'settings-close-btn').length >= 2 && back.inside
        && ['settings-photo-visible', 'settings-discovery-suggestions'].every(id => seen.some(f => f.id === id)),
        `${P}: Tab and Shift+Tab cycle through Settings only, reaching every control`, JSON.stringify(seen.map(f => f.id)));
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
      await waitFor(`!${isOpen.settings}`, 'settings to close', 3000);
      const returned = await callInPage(function (sel) { return document.activeElement === document.querySelector(sel); }, opener);
      check(returned, `${P}: Escape closes Settings and focus returns to the Settings button`, String(returned));
    });
  }
}

async function discoverySettingRuns() {
  const ipad = WIDTHS[1].ua;
  for (const [w, opts] of [
    [WIDTHS[0], { legacy: true }],                                                           // iPhone
    [{ ...WIDTHS[0], name: 'phone-small', width: 375, height: 667 }, {}],                     // iPhone SE
    [{ ...WIDTHS[0], name: 'phone-landscape', width: 844, height: 390 }, {}],                 // iPhone on its side
    [{ ...WIDTHS[1], name: 'ipad-portrait' }, {}],                                            // 820×1180
    [{ name: 'ipad-landscape', width: 1180, height: 820, mobile: true, ua: ipad }, {}],
    [{ ...WIDTHS[2], name: 'desktop-window-900', width: 900, height: 760 }, {}],
    [WIDTHS[2], { legacy: true }],                                                            // 1366×900
    [{ ...WIDTHS[2], name: 'laptop-short', width: 1280, height: 640 }, {}],                   // short laptop window
  ]) {
    await load(w);
    console.log(`\nsettings: ${w.name} (${w.width}×${w.height}${w.mobile ? ', touch' : ''})`);
    await settingsLayoutChecks(`settings ${w.name}`);
    await discoverySettingChecks(`discovery ${w.name}`, opts);
  }
}

// ── Opening a conversation ───────────────────────────────────────────────
// Below 1024px Messages is full screen and shows either the list or the
// chat; from 1024px both sit side by side. A real tap on a conversation
// always shows its chat, which can be written in, at every width (iPads and
// browser windows of 769–1023px once showed nothing).
const msgPane = () => callInPage(function () {
  const shown = (sel) => { const el = document.querySelector(sel); if (!el || !el.getClientRects().length) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.right > 0 && r.left < innerWidth; };
  return { list: shown('#messages-container .conversations-sidebar'), chat: shown('#chat-panel .chat-header'), name: shown('#chat-panel .chat-header-name') ? document.querySelector('#chat-panel .chat-header-name').textContent.trim() : '', back: shown('#chat-panel .mobile-back-btn') };
});
const conversationRow = (n) => `#conversations-list .conversation-item:nth-child(${n})`;

async function conversationChecks(P) {
  const fullScreen = current.width < 1024;
  const openChat = async (n) => {
    await press(conversationRow(n), `conversation ${n}`);
    const name = `Contact ${String(n).padStart(2, '0')}`;
    await waitFor(`document.querySelector('#chat-panel .chat-header-name')?.textContent.trim() === ${JSON.stringify(name)}`, name, 6000);
    await sleep(300);
    return name;
  };
  await step(`${P}: tapping a conversation opens its chat`, async () => {
    await go('home');
    await press(NAV('inbox'), 'Inbox');
    await waitFor(`${isOpen.messages} && document.querySelectorAll('#conversations-list .conversation-item').length === 20`, 'messages', 6000);
    await sleep(400);
    const name = await openChat(2);
    const v = await msgPane();
    // Full screen: the chat replaces the list and has a back button.
    // Side by side: the list stays and there is no back button.
    const layoutOk = fullScreen ? (v.chat && !v.list && v.back) : (v.chat && v.list && !v.back);
    // The composer can be tapped once the chat has settled (allow a moment
    // for anything still animating over it).
    let composer, composerOk = false;
    for (let i = 0; i < 10 && !composerOk; i++) {
      if (i) await sleep(300);
      composer = { input: await locate('#chat-panel .message-input'), send: await locate('#chat-panel .send-button') };
      composerOk = Object.values(composer).every(c => !c.missing && c.onScreen && c.clear && c.owns);
    }
    check(layoutOk && v.name === name && composerOk,
      `${P}: tapping a conversation shows its chat (${fullScreen ? 'full screen, with back' : 'beside the list'}) with the composer usable`, JSON.stringify({ ...v, composer }));
    await shot(`${current.name}-conversation`);

    // Write and send a message with real input.
    const text = `Hello from ${current.name}`;
    await press('#chat-panel .message-input', 'message input');
    await send('Input.insertText', { text });
    await press('#chat-panel .send-button', 'Send');
    await waitFor(`[...document.querySelectorAll('#messages-area .message.sent .message-bubble')].some(b => b.textContent.includes(${JSON.stringify(text)}) && b.getClientRects().length)`, 'sent message', 6000);
    check(true, `${P}: a message can be written and sent in the chat`);

    // Then another conversation: back to the list first when full screen.
    if (fullScreen) {
      await press('#chat-panel .mobile-back-btn', 'Back to conversations');
      const list = await msgPane();
      check(list.list && !list.chat && await usable(conversationRow(3)), `${P}: back returns to the conversation list`, JSON.stringify(list));
    }
    const other = await openChat(3);
    const v2 = await msgPane();
    check(v2.chat && v2.name === other && (fullScreen ? !v2.list : v2.list), `${P}: tapping another conversation switches the chat`, JSON.stringify(v2));

    // The way out: the navigation on the Inbox page, X on the desktop card.
    if (fullScreen) await press(NAV('home'), 'Home');
    else await press('#messages-modal .modal-close', 'Messages X');
    await waitFor(`!${isOpen.messages}`, 'messages to close', 4000);
    check((await destination()) === 'home', `${P}: ${fullScreen ? 'Home in the bar' : 'the X'} leaves Messages from a chat for Home`, await destination());
  });
}

async function conversationRuns() {
  const ipad = WIDTHS[1].ua;
  const mac = WIDTHS[2].ua;
  for (const w of [
    WIDTHS[0],                                                                                  // iPhone
    { ...WIDTHS[0], name: 'phone-small', width: 375, height: 667 },                             // iPhone SE
    { name: 'ipad-mini-portrait', width: 768, height: 1024, mobile: true, ua: ipad },           // the old breakpoint
    { ...WIDTHS[1], name: 'ipad-portrait' },                                                    // 820×1180
    { name: 'ipad-pro-portrait', width: 1000, height: 1366, mobile: true, ua: ipad },
    { name: 'ipad-landscape', width: 1180, height: 820, mobile: true, ua: ipad },
    { name: 'desktop-window-769', width: 769, height: 800, mobile: false, ua: mac },
    { name: 'desktop-window-900', width: 900, height: 760, mobile: false, ua: mac },
    { name: 'desktop-window-1023', width: 1023, height: 760, mobile: false, ua: mac },
    { name: 'desktop-window-1024', width: 1024, height: 760, mobile: false, ua: mac },
    WIDTHS[2],                                                                                  // 1366×900
  ]) {
    await load(w);
    console.log(`\nconversation: ${w.name} (${w.width}×${w.height}${w.mobile ? ', touch' : ''})`);
    await conversationChecks(`conversation ${w.name}`);
  }

  // Resizing across 1024px with a chat open (a desktop window, and an iPad
  // rotating): side by side with no back button from 1024px; below it,
  // exactly one of the list or the chat, never blank or both.
  for (const [name, start, sizes] of [
    ['desktop window', { name: 'desktop-window-900', width: 900, height: 760, mobile: false, ua: mac }, [[1366, 900], [900, 760], [1366, 900]]],
    ['iPad rotation', { name: 'ipad-portrait', width: 820, height: 1180, mobile: true, ua: ipad }, [[1180, 820], [820, 1180], [1180, 820]]],
  ]) {
    await step(`conversation resize (${name}): the chat stays usable across the breakpoint`, async () => {
      await load(start);
      await go('home');
      await press(NAV('inbox'), 'Inbox');
      await waitFor(`${isOpen.messages} && document.querySelector(${JSON.stringify(conversationRow(2))})`, 'messages', 6000);
      await sleep(400);
      await press(conversationRow(2), 'conversation 2');
      await waitFor(`document.querySelector('#chat-panel .chat-header-name')?.textContent.trim() === 'Contact 02'`, 'chat', 6000);
      const seen = [];
      for (const [width, height] of sizes) {
        await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: start.mobile });
        await sleep(600);
        seen.push({ width, ...(await msgPane()) });
      }
      const ok = seen.every(v => v.width >= 1024
        ? (v.list && v.chat && v.name === 'Contact 02' && !v.back)
        : (v.chat && !v.list && v.name === 'Contact 02' && v.back));
      check(ok, `conversation resize (${name}): both panes and no back button from 1024px, the same chat full screen below it`, JSON.stringify(seen));
      // Still works afterwards: back at full screen, a tap opens a chat.
      await send('Emulation.setDeviceMetricsOverride', { width: start.width, height: start.height, deviceScaleFactor: 1, mobile: start.mobile });
      current = start;
      await sleep(600);
      if ((await msgPane()).chat) await press('#chat-panel .mobile-back-btn', 'Back to conversations');
      await press(conversationRow(3), 'conversation 3');
      await waitFor(`document.querySelector('#chat-panel .chat-header-name')?.textContent.trim() === 'Contact 03'`, 'chat', 6000);
      const after = await msgPane();
      check(after.chat && !after.list && after.back, `conversation resize (${name}): after resizing back, tapping a conversation opens it full screen`, JSON.stringify(after));
      await closeMessages();
    });
  }

  // iPad portrait → landscape → portrait with a conversation open: the same
  // conversation is still open full screen, its back button and composer
  // work; and having gone back to the list, rotating keeps the list.
  const portrait = { name: 'ipad-portrait', width: 820, height: 1180, mobile: true, ua: ipad };
  const rotate = async (width, height) => {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true });
    await sleep(700);
    return { width, ...(await msgPane()) };
  };
  await step('conversation rotation: portrait → landscape → portrait keeps the open conversation', async () => {
    await load(portrait);
    await go('home');
    await press(NAV('inbox'), 'Inbox');
    await waitFor(`${isOpen.messages} && document.querySelectorAll('#conversations-list .conversation-item').length === 20`, 'messages', 6000);
    await sleep(400);
    await press(conversationRow(4), 'conversation 4');
    await waitFor(`document.querySelector('#chat-panel .chat-header-name')?.textContent.trim() === 'Contact 04'`, 'chat', 6000);
    const before = await msgPane();
    const landscape = await rotate(1180, 820);
    const back = await rotate(820, 1180);
    check(before.chat && !before.list && before.back
      && landscape.chat && landscape.list && landscape.name === 'Contact 04' && !landscape.back
      && back.chat && !back.list && back.name === 'Contact 04' && back.back,
      'conversation rotation: after portrait → landscape → portrait, the same conversation is open full screen with its back button', JSON.stringify({ before, landscape, back }));
    await shot('ipad-rotated-back-conversation');

    // The composer still works: write and send with real touch input.
    const text = 'Sent after rotating';
    await press('#chat-panel .message-input', 'message input');
    await send('Input.insertText', { text });
    await press('#chat-panel .send-button', 'Send');
    await waitFor(`[...document.querySelectorAll('#messages-area .message.sent .message-bubble')].some(b => b.textContent.includes(${JSON.stringify(text)}) && b.getClientRects().length)`, 'sent message', 6000);
    check((await msgPane()).name === 'Contact 04', 'conversation rotation: after rotating back, a message can be written and sent in that conversation');

    // The back button returns to the list; rotating then keeps the list.
    await press('#chat-panel .mobile-back-btn', 'Back to conversations');
    const list = await msgPane();
    const listLandscape = await rotate(1180, 820);
    const listBack = await rotate(820, 1180);
    check(list.list && !list.chat && listBack.list && !listBack.chat && listLandscape.list && await usable(conversationRow(5)),
      'conversation rotation: back returns to the list, and rotating there keeps the list', JSON.stringify({ list, listLandscape, listBack }));
    await press(conversationRow(5), 'conversation 5');
    await waitFor(`document.querySelector('#chat-panel .chat-header-name')?.textContent.trim() === 'Contact 05'`, 'chat', 6000);
    const next = await msgPane();
    check(next.chat && !next.list && next.back, 'conversation rotation: another conversation then opens full screen', JSON.stringify(next));

    await press(NAV('home'), 'Home');
    await waitFor(`!${isOpen.messages}`, 'messages to close', 4000);
    check((await destination()) === 'home', 'conversation rotation: Home in the bar leaves Messages for Home', await destination());
  });
}

// ── Inbox and You as destinations ────────────────────────────────────────
// Leaving Inbox or You and coming back finds them as they were (open
// conversation, unsent text, search, scroll, New Message, an unsaved Edit
// Profile); messages that arrive while Inbox is out of view, or the app is in
// the background, stay unread; a new-message notice says who, never what;
// Escape never blanks them; sign-out clears them.
const inboxScrolls = () => evaluate(`[...document.querySelectorAll('#messages-modal *')].filter(e => e.scrollHeight > e.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(e).overflowY) && e.getClientRects().length).map(e => Math.round(e.scrollTop)).join(',')`);
const blurNow = async () => { await evaluate(`document.activeElement?.blur?.(); true`); await sleep(450); };
const chatName = () => evaluate(`document.querySelector('#chat-panel .chat-header-name')?.getClientRects().length ? document.querySelector('#chat-panel .chat-header-name').textContent.trim() : ''`);
const composerText = () => evaluate(`document.querySelector('#chat-panel .message-input')?.value ?? null`);
const contactId = (n) => '51000000-0000-4000-8000-0000000000' + String(n).padStart(2, '0');
const conversationId = (n) => '52000000-0000-4000-8000-0000000000' + String(n).padStart(2, '0');
// A message from contact n arriving over the realtime channel Messages
// subscribes to (captured as the page set it up; the fake client has none).
const deliver = (n, text) => callInPage(async function (sender, conversation, text) {
  const msg = { id: 'rt-' + Math.random().toString(36).slice(2), conversation_id: conversation, sender_id: sender, content: text, read: false, created_at: new Date().toISOString() };
  (window.supabase.__db.messages = window.supabase.__db.messages || []).push(msg);
  await window.__rtInsert({ new: msg });
  return msg.id;
}, contactId(n), conversationId(n), text);
const isRead = (id) => callInPage(function (id) { return window.supabase.__db.messages.find(m => m.id === id)?.read; }, id);
const keyEscape = async () => {
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await sleep(300);
};
async function openInbox() {
  await press(NAV('inbox'), 'Inbox');
  await waitForPage('inbox');
  await waitFor(`${isOpen.messages} && document.querySelectorAll('#conversations-list .conversation-item').length`, 'messages', 6000);
  await sleep(300);
}
async function openChat(n) {
  if (current.width < 1024 && (await chatName())) { await press('#chat-panel .mobile-back-btn', 'Back to conversations'); await sleep(200); }
  // By name: new conversations (a Message button) move the others down.
  const name = `Contact ${String(n).padStart(2, '0')}`;
  await callInPage(function (name) {
    document.querySelectorAll('[data-test-chat]').forEach(el => el.removeAttribute('data-test-chat'));
    [...document.querySelectorAll('#conversations-list .conversation-item')].find(el => el.innerText.includes(name))?.setAttribute('data-test-chat', '');
    return true;
  }, name);
  await press('#conversations-list [data-test-chat]', `conversation ${n}`);
  await waitFor(`document.querySelector('#chat-panel .chat-header-name')?.textContent.trim() === 'Contact ${String(n).padStart(2, '0')}'`, `chat ${n}`, 6000);
  await sleep(300);
}

async function destinationChecks(P) {
  const fullScreen = current.width < 1024;
  const touch = current.mobile && fullScreen;
  // Capture the realtime handler Messages registers (before its first open).
  await evaluate(`(() => { const m = window.realtimeManager; const orig = m.subscribeOnce; m.subscribeOnce = (key, fn) => { if (key === 'messaging') window.__msgBuilder = fn; return orig.call(m, key, fn); }; return true; })()`);

  await step(`${P}: Inbox keeps search, scroll, the open conversation and unsent text across tabs`, async () => {
    await go('home');
    await openInbox();
    await evaluate(`window.__msgBuilder && window.__msgBuilder({ channel: () => { const ch = { on(e, f, cb) { window.__rtInsert = cb; return ch; }, subscribe() { return ch; } }; return ch; } }, {}); true`);
    // Search and scroll the list, then visit Explore and come back.
    await press('#conv-search-input', 'search conversations');
    await send('Input.insertText', { text: 'Contact' });
    await blurNow();
    const r = await scrollToReach(LAST.inbox, current.mobile ? 'touch' : 'wheel');
    const before = await inboxScrolls();
    await press(NAV('explore'), 'Explore');
    await waitForPage('explore');
    await openInbox();
    const list = await evaluate(`({ search: document.getElementById('conv-search-input').value, items: document.querySelectorAll('#conversations-list .conversation-item').length })`);
    const after = await inboxScrolls();
    check(r.ok && list.search === 'Contact' && list.items === 20 && after === before && /[1-9]/.test(before),
      `${P}: back in Inbox, the search and the list's scroll position are as left`, JSON.stringify({ reached: r.ok, list, before, after }));
    // A conversation with unsent text, then Network and back.
    await evaluate(`(() => { const i = document.getElementById('conv-search-input'); i.value = ''; window.MessagingModule.filterConversations(''); return true; })()`);
    await openChat(2);
    await press('#chat-panel .message-input', 'message input');
    await send('Input.insertText', { text: 'Draft for later' });
    if (touch) {
      const typing = await screenGeometry('inbox');
      check(!typing.navShown && Math.abs(typing.bottom - typing.vh) <= 1, `${P}: while typing (keyboard up) the bar steps aside and the composer reaches the bottom`, JSON.stringify(typing));
    } else {
      check((await screenGeometry('inbox')).navUsable, `${P}: typing with a physical keyboard keeps the navigation`);
    }
    await blurNow();
    const settled = await screenGeometry('inbox');
    check(!screenProblems(settled, 'inbox').length, `${P}: after typing, the bar is back and Inbox ends at it`, screenProblems(settled, 'inbox').join('; ') + ' ' + JSON.stringify(settled));
    await go('network');
    await openInbox();
    check((await chatName()) === 'Contact 02' && (await composerText()) === 'Draft for later' && (!fullScreen || !(await msgPane()).list),
      `${P}: back in Inbox, the same conversation is open with the unsent text`, JSON.stringify({ chat: await chatName(), text: await composerText() }));
    // Another conversation and back again: the first one's text is kept.
    await openChat(3);
    check((await composerText()) === '', `${P}: another conversation has its own (empty) composer`, String(await composerText()));
    await openChat(2);
    check((await composerText()) === 'Draft for later', `${P}: the unsent text is still there in the first conversation`, String(await composerText()));
    if (fullScreen) {
      // Inbox again from a conversation: the list (the chat is kept).
      await press(NAV('inbox'), 'Inbox');
      await sleep(300);
      const pane = await msgPane();
      check(pane.list && !pane.chat && (await destination()) === 'inbox', `${P}: Inbox again from a conversation shows the list`, JSON.stringify(pane));
      await openChat(2);
      check((await composerText()) === 'Draft for later', `${P}: reopening the conversation from the list keeps its unsent text`);
    }
  });

  await step(`${P}: New Message stays as it was across tabs; Escape closes it, not Inbox`, async () => {
    if (fullScreen && (await chatName())) await press('#chat-panel .mobile-back-btn', 'Back to conversations');
    await press('#messages-container .new-message-btn', 'New');
    await waitFor(`document.getElementById('new-message-modal')?.classList.contains('active')`, 'new message', 4000);
    await press('#new-message-modal .search-input', 'search people');
    await send('Input.insertText', { text: 'Sam' });
    await evaluate(`window.MessagingModule.filterUsers('Sam'); true`);
    await blurNow();
    const people = await evaluate(`document.querySelectorAll('#users-list .user-item').length`);
    // New Message covers the bar (a temporary overlay); leave by code, as a
    // notification link would.
    await evaluate(`window.AppNav.go('home'); true`);
    await waitForPage('home');
    await openInbox();
    const kept = await evaluate(`({ open: document.getElementById('new-message-modal').classList.contains('active'), query: document.querySelector('#new-message-modal .search-input').value, people: document.querySelectorAll('#users-list .user-item').length })`);
    check(kept.open && kept.query === 'Sam' && kept.people === people, `${P}: back in Inbox, New Message is still open with its search`, JSON.stringify({ people, kept }));
    await keyEscape();
    const after = await evaluate(`({ open: document.getElementById('new-message-modal').classList.contains('active') })`);
    const g = await screenGeometry('inbox');
    check(!after.open && !screenProblems(g, 'inbox').length && (await destination()) === 'inbox', `${P}: Escape closes New Message and leaves Inbox showing`, JSON.stringify({ after, g }));
  });

  await step(`${P}: Escape and overlay cleanup never blank Inbox or You`, async () => {
    for (const dest of ['inbox', 'you']) {
      if (dest === 'you') { await press(NAV('you'), 'You'); await waitForPage('you'); await waitFor(profileOpen, 'profile', 6000); }
      await evaluate(`document.querySelector('#${SCREEN_ID[dest]} > .modal-content').focus(); true`);
      await keyEscape();
      const g = await screenGeometry(dest);
      check(!screenProblems(g, dest).length && (await destination()) === dest, `${P}: Escape leaves ${dest === 'inbox' ? 'Inbox' : 'You'} showing`, screenProblems(g, dest).join('; '));
      // Leave and come back: still shows (Escape left no inline display:none).
      await go('explore');
      await press(NAV(dest), dest);
      await waitForPage(dest);
      await sleep(400);
      check(!screenProblems(await screenGeometry(dest), dest).length, `${P}: after Escape, ${dest === 'inbox' ? 'Inbox' : 'You'} opens again`);
    }
  });

  await step(`${P}: messages are read only while Inbox is in view and the app is in front`, async () => {
    await openInbox();
    await openChat(3);
    const seen = await deliver(3, 'Visible hello');
    check(await isRead(seen) === true && /Visible hello/.test(await visibleText('#messages-area')), `${P}: a message in the open conversation, in view, appears and is read`, String(await isRead(seen)));
    // The same message arriving again (your own, echoed back after sending
    // reloaded the thread) is not shown twice.
    const shown = () => evaluate(`[...document.querySelectorAll('#messages-area .message-bubble')].filter(b => b.textContent.includes('Visible hello')).length`);
    await callInPage(async function (id) { await window.__rtInsert({ new: window.supabase.__db.messages.find(m => m.id === id) }); return true; }, seen);
    check(await shown() === 1, `${P}: a message delivered twice shows once`, String(await shown()));
    // Out of view: Home.
    await blurNow();
    await press(NAV('home'), 'Home');
    await waitForPage('home');
    const away = await deliver(3, 'Secret plans for Friday');
    await sleep(500); // the notice slides in
    const toast = await evaluate(`(() => { const t = document.getElementById('msg-incoming-toast'); if (!t) return null; const r = t.getBoundingClientRect(); const n = document.getElementById('app-nav').getBoundingClientRect(); return { text: t.innerText, aboveBar: innerWidth >= 1024 || r.bottom <= n.top + 1, onScreen: r.left >= 0 && r.right <= innerWidth + 1 }; })()`);
    check(await isRead(away) === false, `${P}: a message arriving while Inbox is out of view stays unread`, String(await isRead(away)));
    check(!!toast && /New message/.test(toast.text) && /Contact 03/.test(toast.text) && !/Secret plans/.test(toast.text) && toast.aboveBar && toast.onScreen,
      `${P}: a discreet notice says who wrote, never what, above the bar`, JSON.stringify(toast));
    // Back to Inbox: now in view, it is read.
    await openInbox();
    await waitUntil(async function (id) { return window.supabase.__db.messages.find(m => m.id === id)?.read === true; }, [away], 'read on return', 4000).catch(() => {});
    check(await isRead(away) === true && (await chatName()) === 'Contact 03', `${P}: back in Inbox, what arrived meanwhile in the open conversation is read`);
    // In the background (another app, screen locked): unread until back.
    await evaluate(`Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); true`);
    const hidden = await deliver(3, 'While you were away');
    const stillUnread = await isRead(hidden) === false;
    await evaluate(`delete document.visibilityState; document.dispatchEvent(new Event('visibilitychange')); true`);
    await waitUntil(async function (id) { return window.supabase.__db.messages.find(m => m.id === id)?.read === true; }, [hidden], 'read on return', 4000).catch(() => {});
    check(stillUnread && await isRead(hidden) === true, `${P}: with the app in the background a message stays unread, and is read on return`, JSON.stringify({ stillUnread }));
    // The notice opens that conversation in Inbox.
    await press(NAV('home'), 'Home');
    await waitForPage('home');
    await evaluate(`document.getElementById('msg-incoming-toast')?.remove(); true`);
    await deliver(5, 'Another one');
    await waitFor(`document.getElementById('msg-incoming-toast')`, 'notice', 4000);
    await sleep(500);
    await press('#msg-incoming-toast', 'new message notice');
    await waitFor(`document.querySelector('#chat-panel .chat-header-name')?.textContent.trim() === 'Contact 05'`, 'chat 5', 6000);
    check((await destination()) === 'inbox' && !screenProblems(await screenGeometry('inbox'), 'inbox').length, `${P}: the notice opens that conversation in Inbox`);
  });

  await step(`${P}: message links land on Inbox with the conversation`, async () => {
    for (const [name, js] of [
      ['a notification', `window.openMessagingInterface('${conversationId(6)}'); true`],
      ['a Message button on a person', `window.openMessageForUser(window.supabase.__db.community[1].id); true`],
    ]) {
      await go('explore');
      await evaluate(js);
      await waitForPage('inbox', 6000);
      const want = name === 'a notification' ? 'Contact 06' : null;
      await waitFor(`document.querySelector('#chat-panel .chat-header')?.getClientRects().length${want ? ` && document.querySelector('#chat-panel .chat-header-name').textContent.trim() === '${want}'` : ''}`, 'chat', 6000);
      check(!screenProblems(await screenGeometry('inbox'), 'inbox').length, `${P}: ${name} lands on Inbox with the conversation open`);
    }
    // Leaving Inbox takes .active off Messages, which the project-request
    // Message flow watches to restore its panel.
    await go('home');
    check(await evaluate(`!document.getElementById('messages-modal').classList.contains('active')`), `${P}: leaving Inbox closes Messages for the project-request flow`);
    // Profile links land on You.
    await evaluate(`window.openProfileModal(); true`);
    await waitForPage('you');
    await waitFor(profileOpen, 'profile', 6000);
    check(!screenProblems(await screenGeometry('you'), 'you').length, `${P}: a profile link lands on You`);
  });

  await step(`${P}: You keeps an unsaved Edit Profile across tabs; Cancel discards, Save keeps`, async () => {
    const name = () => evaluate(`document.querySelector('#profile-modal .ch-profile-name')?.textContent.trim() || ''`);
    await go('home');
    await press(NAV('you'), 'You');
    await waitFor(`${profileOpen} && document.querySelector('#btn-open-profile-editor')`, 'profile', 6000);
    const original = await name();
    await press('#btn-open-profile-editor', 'Edit Profile');
    await waitFor(`document.getElementById('edit-name')`, 'editor', 6000);
    await press('#edit-name', 'name');
    if (touch) check(!(await screenGeometry('you')).navShown, `${P}: while typing in Edit Profile the bar steps aside`);
    await evaluate(`(() => { const i = document.getElementById('edit-name'); i.value = 'Unsaved Name'; return true; })()`);
    await blurNow();
    // You shows Edit Profile while it is open, so Network is reached another
    // way (as from Home's connections row).
    await evaluate(`window.AppNav.openNetwork(); true`);
    await waitForPage('network');
    await press(NAV('you'), 'You');
    await waitForPage('you');
    await sleep(300);
    const kept = await evaluate(`document.getElementById('edit-name')?.value ?? null`);
    check(kept === 'Unsaved Name' && !screenProblems(await screenGeometry('you'), 'you').length, `${P}: back in You, Edit Profile is open with the unsaved change`, String(kept));
    await press('#edit-cancel', 'Cancel');
    await waitFor(`document.querySelector('#profile-modal .ch-profile-name')`, 'profile view', 4000);
    check((await name()) === original && (await destination()) === 'you', `${P}: Cancel discards the change and returns to the profile`, await name());
    await press('#btn-open-profile-editor', 'Edit Profile');
    await waitFor(`document.getElementById('edit-name')`, 'editor', 6000);
    check(await evaluate(`document.getElementById('edit-name').value`) === original, `${P}: Edit Profile again starts from the saved profile`);
    await evaluate(`(() => { document.getElementById('edit-name').value = 'Saved Name'; return true; })()`);
    await press('#btn-save-profile', 'Save Changes');
    await waitFor(`document.querySelector('#profile-modal .ch-profile-name')?.textContent.trim() === 'Saved Name'`, 'saved profile', 6000);
    check((await destination()) === 'you' && !screenProblems(await screenGeometry('you'), 'you').length, `${P}: Save keeps the change and returns to the profile`);
  });

  await step(`${P}: Settings and Log out in You open over it and return to it`, async () => {
    await press(SETTINGS_OPENER, 'Settings');
    await waitFor(isOpen.settings, 'settings', 5000);
    check(await usable('#settings-close-btn'), `${P}: Settings opens over You`);
    await press('#settings-close-btn', 'Close settings');
    await waitFor(`!${isOpen.settings}`, 'settings to close', 3000);
    check(!screenProblems(await screenGeometry('you'), 'you').length, `${P}: closing Settings returns to You`);
    await evaluate(`window.__logoutCalls = 0; window.handleLogout = async () => { window.__logoutCalls += 1; }; true`);
    await press('#btn-profile-logout', 'Log out');
    await waitFor(isOpen.confirm, 'logout confirmation', 4000);
    check(await usable('#ds-confirm-cancel'), `${P}: Log out in You asks first, above it`);
    await press('#ds-confirm-cancel', 'Cancel');
    await waitFor(`!${isOpen.confirm}`, 'confirmation to close', 3000);
    check(await evaluate(`window.__logoutCalls === 0`) && (await destination()) === 'you', `${P}: Cancel stays signed in, in You`);
    // Home has no account controls of its own.
    check(await evaluate(`!document.querySelector('[data-profile-action], #cd-settings-btn, #cd-logout-btn')`), `${P}: Home has no duplicate account controls`);
  });

  await step(`${P}: sign-out clears conversations, drafts, the profile and the live subscription`, async () => {
    // Leave something behind: a draft and an unsaved edit.
    await openInbox();
    await openChat(4);
    await evaluate(`(() => { const i = document.querySelector('#chat-panel .message-input'); i.value = 'Private draft'; i.dispatchEvent(new Event('input')); return true; })()`);
    await press(NAV('you'), 'You');
    await waitForPage('you');
    await press('#btn-open-profile-editor', 'Edit Profile');
    await waitFor(`document.getElementById('edit-name')`, 'editor', 6000);
    // As doLogout does after signing out.
    await evaluate(`sessionStorage.clear(); window.dispatchEvent(new CustomEvent('user-logged-out')); true`);
    await sleep(500);
    const out = await evaluate(`(() => { const st = window.MessagingModule.getState(); return {
      nav: document.getElementById('app-nav').hidden, messages: document.getElementById('messages-container').innerHTML.trim().length, profile: document.getElementById('modal-profile-content').innerHTML.trim().length,
      shown: ['messages-modal', 'profile-modal'].filter(id => document.getElementById(id).classList.contains('active')).length,
      state: [st.initialized, st.conversations.length, st.messages.length, Object.keys(st.drafts || {}).length, !!st.activeConversation, !!st.currentUser].join(','),
      channel: !!window.realtimeManager?.isChannelActive?.('messaging'), destination: document.body.dataset.destination || '' };
    })()`);
    check(out.nav && out.messages === 0 && out.profile === 0 && out.shown === 0 && out.state === 'false,0,0,0,false,false' && !out.channel && !out.destination,
      `${P}: sign-out leaves no conversation, draft, profile or subscription behind`, JSON.stringify(out));
    // Signing in again starts on Home, with Inbox loaded afresh.
    await evaluate(`window.dispatchEvent(new CustomEvent('profile-loaded', { detail: { user: { id: 'auth-me' }, profile: window.__fixtureProfile } })); true`);
    await waitForPage('home', 6000);
    await openInbox();
    await openChat(4);
    check((await composerText()) === '', `${P}: after signing in again, Home opens and Inbox has no earlier draft`, String(await composerText()));
  });

  // Slow requests: hold the first call to an auth method until released.
  const holdFirst = (method) => evaluate(`(() => { const auth = window.supabase.auth; const real = auth.${method}.bind(auth); let held = true;
    window.__released = new Promise(r => { window.__release = r; });
    auth.${method} = async (...a) => { if (held) { held = false; await window.__released; } return real(...a); }; return true; })()`);
  const signOutAndIn = async () => {
    await evaluate(`sessionStorage.clear(); window.dispatchEvent(new CustomEvent('user-logged-out')); true`);
    await sleep(300);
    await evaluate(`window.dispatchEvent(new CustomEvent('profile-loaded', { detail: { user: { id: 'auth-me' }, profile: window.__fixtureProfile } })); true`);
    await waitForPage('home', 6000);
  };

  await step(`${P}: signing out while Inbox is still loading doesn't leave the next sign-in empty`, async () => {
    await signOutAndIn();
    await holdFirst('getSession');
    await press(NAV('inbox'), 'Inbox');
    await waitForPage('inbox');
    await sleep(300);
    await signOutAndIn();
    await openInbox();
    const before = await evaluate(`document.querySelectorAll('#conversations-list .conversation-item').length`);
    await evaluate(`window.__release(); true`);
    await sleep(500);
    const after = await evaluate(`document.querySelectorAll('#conversations-list .conversation-item').length`);
    check(before > 0 && after === before && (await destination()) === 'inbox',
      `${P}: after signing in again, Inbox loads although the earlier load was still running`, JSON.stringify({ before, after }));
  });

  await step(`${P}: leaving You while Edit Profile loads stays where you went`, async () => {
    await press(NAV('you'), 'You');
    await waitForPage('you');
    await waitFor(`document.querySelector('#btn-open-profile-editor')?.getClientRects().length`, 'profile', 6000);
    await holdFirst('getUser');
    await press('#btn-open-profile-editor', 'Edit Profile');
    await sleep(200);
    await press(NAV('home'), 'Home');
    await waitForPage('home');
    await evaluate(`window.__release(); true`);
    await sleep(600);
    const out = await evaluate(`({ destination: document.body.dataset.destination || '', editor: !!document.getElementById('edit-name'), you: document.getElementById('profile-modal').classList.contains('active') })`);
    check(out.destination === 'home' && !out.editor && !out.you, `${P}: a late Edit Profile load neither reopens You nor opens the editor`, JSON.stringify(out));
  });

  if (current.mobile && current.width >= 800) {
    // iPad rotation across 1024px with Inbox, then You, open.
    await step(`${P}: rotating across 1024px keeps Inbox and You beside the navigation`, async () => {
      const [w0, h0] = [current.width, current.height];
      for (const dest of ['inbox', 'you']) {
        await press(NAV(dest), dest);
        await waitForPage(dest);
        await sleep(400);
        const seen = [];
        for (const [width, height] of [[h0, w0], [w0, h0]]) {
          await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true });
          await sleep(700);
          const g = await screenGeometry(dest);
          seen.push({ width, bad: screenProblems(g, dest) });
        }
        check(seen.every(v => !v.bad.length) && (await destination()) === dest, `${P}: ${dest === 'inbox' ? 'Inbox' : 'You'} stays a destination beside the navigation through rotation`, JSON.stringify(seen));
      }
    });
  }
}

async function destinationRuns() {
  const ipad = WIDTHS[1].ua;
  for (const w of [
    WIDTHS[0],                                                                  // iPhone
    { ...WIDTHS[0], name: 'phone-small', width: 375, height: 667 },             // iPhone SE
    { ...WIDTHS[0], name: 'phone-landscape', width: 844, height: 390 },         // iPhone on its side
    { ...WIDTHS[1], name: 'ipad-portrait' },                                    // 820×1180
    { name: 'ipad-landscape', width: 1180, height: 820, mobile: true, ua: ipad },
    { ...WIDTHS[2], name: 'desktop-window-900', width: 900, height: 760 },
    WIDTHS[2],                                                                  // 1366×900
    { ...WIDTHS[2], name: 'laptop-short', width: 1280, height: 640 },
  ]) {
    await load(w);
    console.log(`\ndestinations: ${w.name} (${w.width}×${w.height}${w.mobile ? ', touch' : ''})`);
    await destinationChecks(`destinations ${w.name}`);
  }
}

async function navChecks(P) {
  const nav = await evaluate(`(() => {
    const bar = document.getElementById('app-nav');
    const r = bar.getBoundingClientRect();
    return {
      labels: [...bar.querySelectorAll('[data-destination]')].map(b => b.querySelector('span').textContent.trim()).join(' | '),
      bottom: r.top > 0 && r.width >= innerWidth - 1, side: r.left === 0 && r.height >= innerHeight - 1 && r.width < 120,
      old: [...document.querySelectorAll('#mobile-tab-bar, .buildspace-view-switcher, #cd-mobile-discover-mode, #btn-messages-mobile, #cd-messages-btn, [data-workspace-view]')].length,
      navs: document.querySelectorAll('nav[aria-label="Main navigation"]').length,
    };
  })()`);
  check(nav.labels === 'Home | Explore | Inbox | You', `${P}: one navigation reads Home | Explore | Inbox | You`, nav.labels);
  check(current.mobile ? nav.bottom : nav.side, `${P}: the navigation is a ${current.mobile ? 'bottom bar' : 'side bar'}`, JSON.stringify(nav));
  check(nav.old === 0 && nav.navs === 1, `${P}: no other navigation or Messages button remains`, JSON.stringify(nav));
}

async function pageChecks(P) {
  const historyBefore = await evaluate(`history.length + ' ' + location.href`);
  await step(`${P}: Home`, async () => {
    await go('home');
    const ok = current.mobile
      ? await evaluate(`!document.getElementById('mobile-you-screen').hidden && document.body.classList.contains('mobile-surface-you')`)
      : await evaluate(`document.body.classList.contains('buildspace-view-today') && getComputedStyle(document.getElementById('cd-focus')).display !== 'none'`);
    check(ok && (await current_()) === 'home', `${P}: Home shows the Home content and is marked current`);
    await shot(`${P}-home`);
  });
  await step(`${P}: Explore`, async () => {
    await go('explore');
    const ok = current.mobile
      ? await evaluate(`document.body.classList.contains('mobile-surface-discover')`)
      : await evaluate(`getComputedStyle(document.getElementById('cd-focus')).display === 'none' && getComputedStyle(document.getElementById('cd-explore')).display !== 'none'`);
    check(ok && (await current_()) === 'explore' && await usable('#global-search'), `${P}: Explore shows search and the Explore list and is marked current`);
    await shot(`${P}-explore`);
  });
  await step(`${P}: Network`, async () => {
    await go('network');
    const ok = current.mobile
      ? await evaluate(`document.body.classList.contains('mobile-surface-community') && document.querySelector('#cd-explore-toggle span')?.textContent === 'Your Network'`)
      : await evaluate(`document.body.classList.contains('buildspace-view-network') && getComputedStyle(document.getElementById('synapse-main-view')).display !== 'none'`);
    check(ok && (await current_()) === 'you', `${P}: Network shows your network, with You marked current`);
    await shot(`${P}-network`);
  });
  check((await evaluate(`history.length + ' ' + location.href`)) === historyBefore, `${P}: navigating adds no history entries and keeps the URL (Back behaves as before)`);
}

// Inbox and You are destinations: beside the navigation (above the bottom
// bar on phones and tablets, right of the side bar on desktop), never over
// it, with the page underneath out of reach.
const SCREEN_ID = { inbox: 'messages-modal', you: 'profile-modal' };
const screenGeometry = (dest) => callInPage(function (id) {
  const m = document.getElementById(id);
  const nav = document.getElementById('app-nav');
  const r = m.getBoundingClientRect();
  const n = nav.getBoundingClientRect();
  const cs = getComputedStyle(m);
  const buttons = [...nav.querySelectorAll('[data-destination]')].map(b => {
    const q = b.getBoundingClientRect();
    const hit = q.width && document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2);
    return !!hit && b.contains(hit);
  });
  const x = m.querySelector(':scope > .modal-content > .modal-close');
  return {
    shown: cs.display !== 'none' && cs.visibility !== 'hidden' && r.height > 0,
    top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right),
    navTop: Math.round(n.top), navRight: Math.round(n.right), navShown: !nav.hidden && getComputedStyle(nav).display !== 'none' && n.height > 0,
    navUsable: buttons.length === 4 && buttons.every(Boolean), x: (!!x && x.getClientRects().length > 0) || !!m.querySelector('.swipe-handle')?.getClientRects().length,
    vw: innerWidth, vh: innerHeight, current: nav.querySelector('[aria-current="page"]')?.dataset.destination || '',
    inert: ['main-content', 'mobile-header-actions'].every(i => document.getElementById(i)?.inert === true),
    focusInside: m.contains(document.activeElement),
  };
}, SCREEN_ID[dest]);
function screenProblems(g, dest) {
  const bad = [];
  if (!g.shown) bad.push('not shown');
  if (g.current !== dest) bad.push(`tab ${g.current || 'none'} selected`);
  if (!g.navShown || !g.navUsable) bad.push('navigation covered or hidden');
  if (!g.inert) bad.push('page underneath reachable');
  if (g.vw < 1024) {
    if (Math.abs(g.bottom - g.navTop) > 1 || g.top !== 0 || g.left !== 0 || g.right !== g.vw) bad.push(`not full screen above the bar (${g.top}-${g.bottom}, bar ${g.navTop})`);
    if (g.x) bad.push('close button or swipe-to-close handle shown');
  } else {
    if (g.left < g.navRight) bad.push(`over the side bar (${g.left} < ${g.navRight})`);
    if (!g.x) bad.push('no close button');
  }
  return bad;
}
const pageReachable = () => evaluate(`['main-content', 'mobile-header-actions'].every(i => document.getElementById(i)?.inert !== true)`);

async function inboxAndYou(P) {
  // Network has no tab of its own (it is in You), so the navigation returns to Home and Explore.
  for (const page of ['home', 'explore']) {
    for (const dest of ['inbox', 'you']) {
      await step(`${P} ${page}: ${dest} is a destination beside the navigation`, async () => {
        await go(page);
        await press(NAV(dest), dest);
        await waitForPage(dest);
        await waitFor(dest === 'inbox' ? `${isOpen.messages} && document.querySelector('#conversations-list .conversation-item')` : profileOpen, dest, 6000);
        await sleep(300);
        const g = await screenGeometry(dest);
        const bad = screenProblems(g, dest);
        check(!bad.length && g.focusInside, `${P} ${page}: ${dest === 'inbox' ? 'Inbox' : 'You'} shows beside the navigation, selected, with focus inside and the page out of reach`, bad.join('; ') + ' ' + JSON.stringify(g));
        if (page === 'home') await shot(`${P}-${dest}`);
        // The navigation is the way back, to any page.
        await press(NAV(page), page);
        await waitForPage(page);
        await sleep(300);
        const back = await screenGeometry(dest);
        check(!back.shown && back.current === page && await pageReachable() && !back.focusInside,
          `${P} ${page}: leaving ${dest === 'inbox' ? 'Inbox' : 'You'} hides it and gives the page back`, JSON.stringify(back));
      });
    }
  }
  await step(`${P}: the Inbox badge shows unread messages`, async () => {
    await evaluate(`window.dispatchEvent(new CustomEvent('total-unread-messages-updated', { detail: { count: 3 } })); true`);
    const badge = await callInPage(function (sel) { const b = document.getElementById('app-nav-inbox-badge'); return [b.hidden, b.textContent, document.querySelector(sel).getAttribute('aria-label')].join('|'); }, NAV('inbox'));
    check(badge === 'false|3|Inbox, 3 unread', `${P}: the Inbox badge shows unread messages`, badge);
    await evaluate(`window.dispatchEvent(new CustomEvent('total-unread-messages-updated', { detail: { count: 0 } })); true`);
  });
}

async function accessChecks(P) {
  // Actions (requests that need a response) are answered in Inbox's
  // "Waiting on you"; the lightning-bolt buttons that repeated them stay
  // hidden even with something pending.
  await step(`${P}: Actions are answered in Inbox, not a separate button`, async () => {
    await go('home');
    const hidden = await callInPage(function () {
      return ['btn-actions-mobile', 'cd-actions-btn'].every(id => { const b = document.getElementById(id); if (!b) return true; b.dataset.empty = 'false'; b.style.display = ''; const shown = getComputedStyle(b).display !== 'none' && b.getClientRects().length > 0; b.dataset.empty = 'true'; return !shown; });
    });
    check(hidden, `${P}: Actions are answered in Inbox, not a separate button`);
    await load(current); // the later steps start from a fresh page, as before
  });
  await step(`${P}: Admin is reachable for admins`, async () => {
    const id = current.mobile ? '#btn-admin-mobile' : '#cd-admin-btn';
    await callInPage(function (sel) { window.__admin = 0; window.openAdminPanel = () => { window.__admin += 1; }; document.querySelector(sel).style.display = 'flex'; return true; }, id);
    await press(id, 'Admin');
    // Either the stub or dashboard-actions.js's own openAdminPanel runs.
    await waitFor(`window.__admin === 1 || document.getElementById('admin-panel')`, 'admin panel', 4000);
    check(true, `${P}: Admin is reachable for admins`);
    await callInPage(function (sel) { document.getElementById('admin-panel')?.remove(); document.querySelector(sel).style.display = 'none'; return true; }, id);
  });
  await step(`${P}: a notification link opens the organization over the current page`, async () => {
    await go('network');
    await evaluate(`window.UnifiedNotifications.navigateNotification('?org=30000000-0000-4000-8000-0000000000a1', 'org_join_request', 'n1'); true`);
    await waitFor(`${isOpen.panel} && /Harbor Builders/.test(document.getElementById('node-side-panel').innerText)`, 'organization panel', 6000);
    check((await destination()) === 'network', `${P}: a notification link opens the organization over the current page`);
    await closePanel();
  });
}

// ── Home (home-view.js): one set of sections at every width ─────────────
// What is happening and people and possibilities first, then the member's
// community and "Have an idea?".
// Someone to meet is a new introduction only: never the member, an existing
// connection or someone with a request waiting.
async function homeChecks(P) {
  const root = current.width < 1024 ? '#mobile-you-content' : '#cd-home';
  // Discovery first: Picked for you (a person, then ways to join in) and
  // Happening in the community, then the curiosity invitation, then work.
  const homeLayout = () => callInPage(function (sel) {
    const host = document.querySelector(sel);
    const shown = (el) => !!el && !el.hidden && el.getClientRects().length > 0;
    const rect = (el) => el.getBoundingClientRect();
    const main = host?.querySelector('.home-main');
    const side = host?.querySelector('.home-side');
    const rail = document.getElementById('network-reflection');
    return {
      sections: [...(host?.querySelectorAll('[data-home]') || [])].filter(shown).map(el => el.dataset.home),
      text: host ? host.innerText : '',
      meet: host?.querySelector('[data-home="meet"] .network-reflection-concierge-title')?.textContent || '',
      columns: main && side ? Math.round(rect(side).left) >= Math.round(rect(main).right) : false,
      rail: shown(rail) && getComputedStyle(rail).display !== 'none',
      goalFields: document.querySelectorAll('#home-idea-input').length,
    };
  }, root);

  // Home is idea-first (decision 8: no person suggestions on Home; Explore
  // is the way to people). Its sections are covered in detail by the
  // run-home-*.mjs journeys; here, that every width shows the same order.
  await step(`${P}: Home leads with the idea`, async () => {
    await go('home');
    await waitFor(`document.querySelector('${root} #home-idea-input')`, 'Home', 10000);
    const h = await homeLayout();
    // Home leads with the question, then only the member's own things, in
    // one order at every width: what's waiting, steps, projects, activity.
    const order = [...await evaluate(`JSON.stringify([...document.querySelectorAll('${root} .home-grid > [data-home]')].filter(el => !el.hidden).map(el => el.dataset.home))`).then(JSON.parse)];
    const rank = ['goal', 'waitline', 'steps', 'mine', 'signals'];
    check(order[0] === 'goal' && order.every((p, i) => rank.includes(p) && (i === 0 || rank.indexOf(p) > rank.indexOf(order[i - 1]))), `${P}: Home leads with the question, then the member's own things in order`, JSON.stringify(order));
    check(!/\bMeet [A-Z]/.test(h.text) && !h.meet, `${P}: Home suggests no people`, h.text.slice(0, 300));
    check(h.goalFields === 1, `${P}: one goal field on the page`, String(h.goalFields));
    await shot(`${current.name}-home`);
  });

  await step(`${P}: a project in Your projects on Home opens it`, async () => {
    await go('home');
    await waitFor(`document.querySelector('${root} [data-home="mine"] .home-mine-row')?.getClientRects().length`, 'Your projects', 10000);
    const title = await evaluate(`document.querySelector('${root} [data-home="mine"] .home-mine-row strong')?.textContent.trim() || ''`);
    await evaluate(`document.querySelector(".home-project-list").open=true; true`);
    await callInPage(function (sel) { document.querySelector(sel).scrollIntoView({ block: 'center' }); return true; }, `${root} [data-home="mine"] .home-mine-row`);
    await sleep(150);
    await press(`${root} [data-home="mine"] .home-mine-row`, 'a project on Home');
    await waitFor(`document.getElementById('project-detail-overlay')`, 'project', 8000);
    await sleep(800);
    const text = await evaluate(`document.getElementById('project-detail-overlay')?.innerText || ''`);
    check(!!title && text.includes(title), `${P}: a project in Your projects on Home opens it`, title);
    await evaluate(`document.getElementById('pd-close-btn')?.click(); true`);
    await sleep(400);
  });

  // A sentence opens Discover (run-discover.mjs covers the flow); closing it
  // gives Home and the navigation back.
  await step(`${P}: an idea opens Discover, without the worksheet, and closes back to Home`, async () => {
    await go('home');
    await press('#home-idea-input', 'idea field');
    await send('Input.insertText', { text: 'Plan a neighborhood hackathon' });
    await press(`${root} .home-idea-form button[type="submit"]`, 'Discover');
    await waitFor(`document.querySelector('.dsc-overlay #dsc-title')`, 'Discover', 8000);
    const opened = !(await evaluate(`!!document.getElementById('mobile-task-assistance')`));
    await press('.dsc-overlay [data-dsc-close]', 'Close Discover');
    await waitFor(`!document.querySelector('.dsc-overlay')`, 'Discover closed', 5000);
    check(opened && await usable(NAV('explore')) && (await destination()) === 'home', `${P}: an idea opens Discover, without the worksheet, and closes back to Home`);
    await evaluate(`document.getElementById('home-idea-input').value = ''; true`);
  });

  // Codex review: the report (and tasks, suggestions) arriving late while the
  // member types must not push the field down; it shows once they leave it.
  await step(`${P}: updates that arrive while typing wait until the field is left`, async () => {
    await evaluate(`(() => {
      window.__realStartData = window.getStartSequenceData;
      const gate = new Promise(resolve => { window.__releaseStartData = resolve; });
      window.getStartSequenceData = async () => { await gate; return { has_profile: true, immediate_actions: { pending_requests: { count: 2 } } }; };
      return true;
    })()`);
    await go('home');
    await press('#home-idea-input', 'goal field');
    await send('Input.insertText', { text: 'Start a robotics club' });
    const fieldTop = () => evaluate(`Math.round(document.getElementById('home-idea-input').getBoundingClientRect().top)`);
    const waitingText = () => evaluate(`(() => { const el = document.querySelector('${root} [data-home="attention"]'); return el && !el.hidden ? el.innerText : ''; })()`);
    const before = await fieldTop();
    await evaluate(`window.__releaseStartData(); window.dispatchEvent(new CustomEvent('project-task-updated')); window.dispatchEvent(new CustomEvent('daily-brief-updated')); true`);
    await sleep(800);
    const during = { top: await fieldTop(), waiting: await waitingText(), focused: await evaluate(`document.activeElement?.id === 'home-idea-input'`) };
    check(during.top === before && !during.waiting && during.focused, `${P}: while typing, late updates do not move the field`, JSON.stringify({ before, during }));
    await evaluate(`document.getElementById('home-idea-input').blur(); true`);
    await sleep(400);
    const after = await waitingText();
    check(/2 people want to connect with you/.test(after), `${P}: after typing, "Waiting on you" shows what arrived`, after);
    await evaluate(`window.getStartSequenceData = window.__realStartData; document.getElementById('home-idea-input').value = ''; true`);
  });

  await step(`${P}: Home leads on to Explore`, async () => {
    await go('home');
    await press(NAV('explore'), 'Explore tab');
    await waitForPage('explore');
    check(true, `${P}: Home leads on to Explore`);
  });
}

// With nothing waiting, no one to suggest and no work, Home says so plainly
// and offers one small step (it changes the fixture, so it runs last).
async function homeQuietChecks(P) {
  const root = current.width < 1024 ? '#mobile-you-content' : '#cd-home';
  await step(`${P}: a quiet Home still offers the idea question`, async () => {
    await evaluate(`(async () => {
      const db = window.supabase.__db;
      const me = window.__fixtureProfile.id;
      // No work, and no open project a connection is on (that would be a
      // credible way to join in).
      db.projects = [];
      db.project_members = [];
      db.opportunities = [];
      db.community.find(row => row.id === me).skills = [];
      window.currentUserProfile.skills = [];
      window.dispatchEvent(new CustomEvent('total-unread-messages-updated', { detail: { count: 0 } }));
      await window.StartDailyDigest.renderNetworkReflection(window.currentUserProfile);
      return true;
    })()`);
    await go('explore');
    await go('home');
    await waitFor(`!document.querySelector('${root} [data-home="happening"] .home-invite')`, 'quiet Home', 10000);
    const sections = await callInPage(function (sel) { return [...document.querySelectorAll(sel + ' [data-home]')].filter(el => !el.hidden && el.getClientRects().length).map(el => el.dataset.home); }, root);
    check(sections.includes('goal') && !sections.includes('happening') && !sections.includes('mine'), `${P}: a quiet Home still offers the idea question, and invents nothing`, JSON.stringify(sections));
    await go('home');
  });
}

async function assistanceChecks(P) {
  if (!current.mobile) {
    await step(`${P}: a task link still opens the project's tasks`, async () => {
      await evaluate(`window.viewProjectTask('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'); true`);
      await waitFor(`document.getElementById('project-detail-overlay')`, 'project details', 6000);
      check(await evaluate(`!document.getElementById('mobile-task-assistance')`), `${P}: a task link still opens the project's tasks`);
      await evaluate(`document.getElementById('project-detail-overlay')?.remove(); true`);
    });
    return;
  }
  await step(`${P}: task assistance opens from a project's Work and closes when navigating away`, async () => {
    await go('home');
    // Home lists the member's projects; a task opens assistance from its
    // project's Work.
    await waitFor(`document.querySelector('#mobile-you-content [data-home="mine"] [data-project-id="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"]')?.getClientRects().length`, 'Your projects', 8000);
    await evaluate(`document.querySelector(".home-project-list").open=true; true`);
    await callInPage(function (sel) { document.querySelector(sel).scrollIntoView({ block: 'center' }); return true; }, '#mobile-you-content [data-home="mine"] [data-project-id="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"]');
    await sleep(150);
    await press('#mobile-you-content [data-home="mine"] [data-project-id="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"]', 'Harborhack');
    await waitFor(`document.querySelector('#pd-tabs [data-tab="work"]')`, 'project', 8000);
    await press('#pd-tabs [data-tab="work"]', 'Work');
    await waitFor(`document.querySelector('.pt-task[data-task-id="dddddddd-dddd-4ddd-8ddd-dddddddddddd"] .pt-row')`, 'tasks', 8000);
    await press('.pt-task[data-task-id="dddddddd-dddd-4ddd-8ddd-dddddddddddd"] .pt-row', 'select speaker(s)');
    await waitFor(`document.querySelector('.pt-task[data-task-id="dddddddd-dddd-4ddd-8ddd-dddddddddddd"] [data-action="work"]')?.getClientRects().length`, 'task actions', 8000);
    await press('.pt-task[data-task-id="dddddddd-dddd-4ddd-8ddd-dddddddddddd"] [data-action="work"]', 'Work on this or report progress');
    await waitFor(`document.querySelector('#mobile-task-assistance #mta-title')`, 'assistance', 8000);
    check(await usable(NAV('explore')), `${P}: the navigation stays reachable during assistance`);
    await press(NAV('explore'), 'Explore');
    await waitFor(`!document.getElementById('mobile-task-assistance')`, 'assistance to close', 4000);
    check((await destination()) === 'explore', `${P}: task assistance opens from a project's Work and closes when navigating away`);
  });
}

async function run(w) {
  const P = w.name;
  await load(w);
  console.log(`\n${P} (${w.width}×${w.height})`);
  await navChecks(P);
  await pageChecks(P);
  await inboxAndYou(P);
  await accessChecks(P);
  await homeChecks(P);
  await assistanceChecks(P);
  await contentChecks(P);
  await networkSearchChecks(P);
  await scrollChecks(P);

  // Phase 1 regressions: Explore categories, organization management and
  // search at this width.
  await go('explore');
  await exploreChecks(P);
  await searchChecks(P);

  await homeQuietChecks(P);

  // Settings and Log out are in You at every width.
  await settingsCheck(P, async () => { await openYou(); await press(SETTINGS_OPENER, 'Settings'); });
  await logoutChecks(P, async () => { await openYou(); await press('#btn-profile-logout', 'Log out'); });
}

async function resizeChecks() {
  await load(WIDTHS[2]);
  await step('resize: the current page survives crossing the desktop breakpoint', async () => {
    await go('network');
    current = WIDTHS[0];
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await waitFor(`document.body.classList.contains('mobile-surface-community')`, 'mobile Network', 5000);
    const phone = await evaluate(`(() => { const r = document.getElementById('app-nav').getBoundingClientRect(); return r.top > 0 && r.width >= innerWidth - 1; })()`);
    current = WIDTHS[2];
    await send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
    await send('Emulation.setTouchEmulationEnabled', { enabled: false });
    await waitFor(`document.body.classList.contains('buildspace-view-network')`, 'desktop Network', 5000);
    check(phone && (await destination()) === 'network' && (await current_()) === 'you', 'resize: the current page survives crossing the desktop breakpoint');
  });
  await step('resize: Home moves with the layout and is on the page once', async () => {
    await go('home');
    await waitFor(`document.querySelector('#cd-home .home-view')`, 'desktop Home', 8000);
    current = WIDTHS[0];
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await waitFor(`document.querySelector('#mobile-you-content .home-view')`, 'phone Home', 8000);
    // The question's Home view; Waiting on you and the participation settings
    // (.home-moved) are parts of Inbox and You.
    const phone = await evaluate(`[document.querySelectorAll('.home-view:not(.home-moved)').length, document.querySelectorAll('#home-idea-input').length, !!document.querySelector('#cd-home .home-view')].join()`);
    current = WIDTHS[2];
    await send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
    await send('Emulation.setTouchEmulationEnabled', { enabled: false });
    await waitFor(`document.querySelector('#cd-home .home-view')`, 'desktop Home again', 8000);
    const desktop = await evaluate(`[document.querySelectorAll('.home-view:not(.home-moved)').length, document.querySelectorAll('#home-idea-input').length, !!document.querySelector('#mobile-you-content .home-view')].join()`);
    check(phone === '1,1,false' && desktop === '1,1,false', 'resize: Home moves with the layout and is on the page once', JSON.stringify({ phone, desktop }));
  });
  // Every page keeps only its own content through phone, tablet, iPad
  // landscape (1180px, the desktop layout) and back.
  const resizeTo = async (w) => {
    current = w;
    await send('Emulation.setDeviceMetricsOverride', { width: w.width, height: w.height, deviceScaleFactor: 1, mobile: w.mobile });
    await send('Emulation.setTouchEmulationEnabled', { enabled: w.mobile, maxTouchPoints: w.mobile ? 5 : 1 });
    await sleep(900);
  };
  const landscape = { ...WIDTHS[1], name: 'tablet-landscape', width: 1180, height: 820, mobile: false };
  for (const page of ['home', 'explore', 'network']) {
    await load(WIDTHS[2]);
    await go(page);
    for (const w of [WIDTHS[0], WIDTHS[1], landscape, WIDTHS[0], WIDTHS[2]]) {
      await step(`resize: ${page} at ${w.name}`, async () => {
        await resizeTo(w);
        await expectPage('resize', page, `resize: ${page} keeps only its own content at ${w.name} (${w.width}px)`);
        if (page === 'network') await shot(`resize-network-${w.name}`);
      });
    }
    // The page still works after the round trip: its controls respond.
    await step(`resize: ${page} still responds after resizing`, async () => {
      const next = page === 'home' ? 'explore' : 'home';
      await go(next);
      await go(page);
      await expectPage('resize', page, `resize: ${page} still responds after resizing`);
    });
  }
}

async function signedOutChecks() {
  for (const w of [WIDTHS[0], WIDTHS[2]]) {
    await step(`${w.name}: signed out, only the sign-in screen shows`, async () => {
      current = w;
      await evaluate(`localStorage.setItem('__paritySignedOut', '1'); true`);
      await send('Emulation.setDeviceMetricsOverride', { width: w.width, height: w.height, deviceScaleFactor: 1, mobile: w.mobile });
      await send('Page.navigate', { url: `${base}/index.html` });
      await waitFor(`document.readyState === 'complete'`, 'page load', 20000);
      await sleep(3000);
      const state = await evaluate(`({ nav: document.getElementById('app-nav').hidden, login: !document.getElementById('login-section')?.classList.contains('hidden') })`);
      check(state.nav && state.login, `${w.name}: signed out, only the sign-in screen shows`, JSON.stringify(state));
      await evaluate(`localStorage.removeItem('__paritySignedOut'); true`);
    });
  }
}

try {
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: boot });
  // Each section reports when it ends, so a run stopped by a time limit
  // still shows what passed.
  const started = Date.now();
  // PARITY_SECTIONS="resize,scroll scenarios" runs only those sections.
  const onlySections = (process.env.PARITY_SECTIONS || '').split(',').map(x => x.trim()).filter(Boolean);
  const section = async (name, fn) => {
    if (onlySections.length && !onlySections.includes(name)) return;
    const from = results.length;
    const t = Date.now();
    await fn();
    const mine = results.slice(from);
    const failed = mine.filter(r => !r.ok).length;
    const total = results.filter(r => r.ok).length;
    console.log(`\n== section ${name}: ${mine.length - failed}/${mine.length} passed${failed ? ` (${failed} FAILED)` : ''} in ${Math.round((Date.now() - t) / 1000)}s; so far ${total}/${results.length} passed after ${Math.round((Date.now() - started) / 1000)}s ==`);
  };
  await section('main sizes', async () => { for (const w of WIDTHS) await run(w); });
  await section('resize', resizeChecks);
  await section('scroll scenarios', scrollScenarioChecks);
  await section('close and Messages header', closeDialogRuns);
  await section('conversations', conversationRuns);
  await section('Home refresh', homeRefreshRuns);
  await section('Settings', discoverySettingRuns);
  await section('Inbox and You destinations', destinationRuns);
  await section('signed out', signedOutChecks);
  // The network map is never initialized against the fake client (it has no
  // graph data), so Network-view calls into UnifiedNetworkAPI report that.
  // Production initializes the map; that message is a harness limitation.
  const harnessOnly = /UnifiedNetworkAPI not initialized/;
  const ours = pageErrors.filter(text => !harnessOnly.test(text) && /command-dashboard|mobile-nav|mobile-you|settings-modal|dashboardPane|node-panel|explorer-coordinator/.test(text));
  if (pageErrors.length) console.log(`\n  page errors (${pageErrors.length}): ${[...new Set(pageErrors)].slice(0, 4).join(' | ').slice(0, 600)}`);
  check(ours.length === 0, 'No uncaught errors from the navigation, Explore, search, settings or panel modules', ours.join(' | ').slice(0, 400));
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
  console.log(`\n${failed.length ? '❌' : '✅'} ${results.length - failed.length}/${results.length} responsive parity checks passed. Screenshots: ${outDir}`);
  process.exit(failed.length ? 1 : 0);
}
