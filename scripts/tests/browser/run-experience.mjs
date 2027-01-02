// Experience Presentation 0.3.3 (flag ExperiencePresentationV033), in
// headless Google Chrome against the synthetic community used by the
// Discover suite (fake client; nothing reaches a database), at 390, 320 and
// 1440 px. Off by default and for anyone not listed; for a listed member it
// restyles Home's composer, Explore and Discover without changing what they
// show or do: same destinations, results, sources and actions, no added
// requests. Checks typographic symbols (hidden from assistive technology),
// the shared-context disclosure, focus clearance under the sticky header and
// bottom bar, 44px targets, no sideways overflow, axe WCAG 2.2 AA on the
// Discover screens, and that turning it off restores everything.
//
//   node scripts/tests/browser/run-experience.mjs [outDir]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const root = path.resolve(process.env.HOME_TEST_ROOT || here);
const outDir = path.resolve(process.argv[2] || path.join(os.tmpdir(), 'ie-experience'));
fs.mkdirSync(outDir, { recursive: true });
const CHROME = process.env.CHROME_PATH || (process.platform === 'darwin'
  ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  : 'google-chrome');
const PHONE = { width: 390, height: 844, ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' };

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
// A reviewed inventory in the published file's shape, dated relative to now:
// two current Charleston pathways and one whose review has lapsed.
function inventory() {
  const day = 86400000, at = d => new Date(Date.now() + d * day).toISOString();
  const row = (pathwayId, title, organization, topics, reviewed, deadline, participationType = 'contribution') => ({ title, organization, sourceUrl: `https://provider.example/${pathwayId}`, pathwayId, deadline: at(deadline), reviewedAt: at(reviewed), status: 'published', participationType, geographicRelevance: 'charleston-sc', eligibility: 'adult_public', kind: 'recurring_program', deadlineMeaning: 'review expiry or earlier opportunity cutoff', topics, availability: 'provider confirmation required' });
  return { schemaVersion: 1, opportunities: [
    row('pantry-helper', 'Pantry helper', 'Fixture Shelter', ['food', 'volunteering'], -1, 6),
    row('food-sorting', 'Warehouse food sorting', 'Fixture Food Bank', ['food', 'volunteering'], -2, 5),
    row('old-meals', 'Lapsed meal service', 'Fixture Kitchen', ['food', 'volunteering'], -9, 30),
    row('book-sorting', 'Book sorting room', 'Fixture Library Friends', ['literacy', 'volunteering'], -1, 6),
  ] };
}
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname.endsWith('/supabaseClient.js')) { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end(stubClient); }
  if (url.pathname === '/sw.js') { res.writeHead(404); return res.end(); }
  if (url.pathname === '/data/hpe-published-opportunities.json') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(inventory())); }
  const file = path.join(root, decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname));
  if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
// Loopback avoids proxy-dependent DNS and never contacts production.
const base = `http://127.0.0.1:${server.address().port}`;

const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ie-experience-chrome-'));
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
let brandRequests = null;
socket.addEventListener('message', event => {
  const msg = JSON.parse(event.data);
  if (msg.id && pending.has(msg.id)) { const { resolve, reject } = pending.get(msg.id); pending.delete(msg.id); msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result); }
  if (msg.method === 'Page.javascriptDialogOpening') send('Page.handleJavaScriptDialog', { accept: false }).catch(() => {});
  if (msg.method === 'Fetch.requestPaused') {
    const url = msg.params.request.url;
    if (/^https?:/.test(url)) brandRequests?.push(url);
    const local = url.startsWith(base);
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
async function callInPage(fn, ...args) {
  const global = (await send('Runtime.evaluate', { expression: 'globalThis' })).result;
  const result = await send('Runtime.callFunctionOn', { functionDeclaration: fn.toString(), objectId: global.objectId, arguments: args.map(value => ({ value })), awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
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
// Headless Chrome draws no status bar. For screenshots only, a see-through
// stand-in (clock, Dynamic Island, battery) is laid over the top safe area so
// anything that scrolls under the real one shows; it is removed afterwards.
async function phoneShot(name) {
  await evaluate(`(() => {
    const bar = document.createElement('div');
    bar.id = '__simulated-status-bar';
    bar.style.cssText = 'position:fixed;inset:0 0 auto 0;height:env(safe-area-inset-top,0px);z-index:2147483647;pointer-events:none;display:flex;align-items:center;justify-content:space-between;padding:0 34px;box-sizing:border-box;font:600 16px -apple-system,system-ui,sans-serif;color:#fff';
    bar.innerHTML = '<span>9:41</span><span style="position:absolute;left:50%;top:11px;transform:translateX(-50%);width:124px;height:36px;border-radius:18px;background:#000"></span><span style="width:26px;height:12px;border:1.5px solid #fff;border-radius:4px"></span>';
    document.body.appendChild(bar);
  })()`);
  await shot(name);
  await evaluate(`document.getElementById('__simulated-status-bar')?.remove()`);
}


// ---------------------------------------------------------------- fixtures
// A synthetic community, one seed per scenario (?scenario=…). Nothing here is
// production data. Names are placeholders.
const fixtures = fs.readFileSync(path.join(here, 'scripts/tests/fixtures/assistance-fixtures.js'), 'utf8');
const fake = fs.readFileSync(path.join(here, 'scripts/tests/fixtures/fake-supabase.js'), 'utf8');
const boot = `${fixtures}\n${fake}\n(() => {
  const scenario = new URLSearchParams(location.search).get('scenario') || 'established';
  const { ID } = window.AssistanceFixtures;
  const seed = window.AssistanceFixtures.seed();
  const me = ID.me;
  const day = 86400000;
  const now = new Date().toISOString();
  const soon = d => new Date(Date.now() + d * day).toISOString();
  const person = (id, name, skills, interests = [], extra = {}) => ({ id, user_id: 'auth-' + id, name, skills, interests, ...extra });
  const [, dana, sam, riley] = seed.community;
  Object.assign(riley, { skills: ['Public speaking', 'Python'], interests: ['HCD'] });
  // Members for "Find people by what they do": Design (6), Python (5 with
  // Riley), Woodworking (4 visible + 1 hidden, so below the threshold),
  // Beekeeping (1), Taxidermy (only Quinn). Quinn is hidden from discovery.
  seed.community.push(
    person('m-ana', 'Ana (fixture)', ['Design', 'Python', 'Woodworking']),
    person('m-bo', 'Bo (fixture)', ['Design', 'Python', 'Woodworking']),
    person('m-cy', 'Cy (fixture)', ['Design', 'Python', 'Woodworking']),
    person('m-dee', 'Dee (fixture)', ['Design', 'Python', 'Woodworking']),
    person('m-eli', 'Eli (fixture)', ['Design']),
    person('m-fay', 'Fay (fixture)', ['Design', 'Beekeeping']),
    person('m-quinn', 'Quinn (hidden fixture)', ['Woodworking', 'Python', 'Taxidermy'], ['HCD'], { is_hidden: true }),
  );
  seed.organizations = [{ id: 'org-schools', name: 'Tidewater Schools', status: 'active', created_by: riley.id, created_at: '2026-09-01T00:00:00Z' }];
  seed.organization_members = [];
  seed.active_themes_summary = [
    { id: 'th-climate', title: 'Climate resilience', participant_count: 14, created_at: soon(-1), expires_at: soon(30) },
    { id: 'th-civic', title: 'Civic tech', participant_count: 22, created_at: soon(-2), expires_at: soon(30) },
    { id: 'th-food', title: 'Food access', participant_count: 9, created_at: soon(-3), expires_at: soon(30) },
    { id: 'th-gone', title: 'Expired theme', participant_count: 40, created_at: soon(-4), expires_at: soon(-1) },
    // An administrator's bucket for unsorted projects, not a theme.
    { id: 'th-general', title: 'General Projects', participant_count: 6, origin_type: 'admin', created_at: soon(-1), expires_at: soon(300) },
  ];
  seed.theme_circles = seed.active_themes_summary.map(theme => ({ ...theme, status: 'active' }));
  // Historical theme rows stay in the database, but themes were replaced by
  // skills: none of these ever reaches Home or Explore.
  seed.theme_participants = [
    ...['m-ana', 'm-bo', 'm-cy', 'm-dee'].map(id => ({ theme_id: 'th-climate', community_id: id })),
    ...['m-ana', 'm-bo', riley.id].map(id => ({ theme_id: 'th-food', community_id: id })),
    ...['m-eli', 'm-fay', 'm-quinn'].map(id => ({ theme_id: 'th-civic', community_id: id })),
    ...['m-ana', 'm-bo', 'm-cy', 'm-dee', 'm-eli', 'm-fay'].map(id => ({ theme_id: 'th-general', community_id: id })),
    ...['m-ana', 'm-bo', 'm-cy', 'm-dee'].map(id => ({ theme_id: 'th-gone', community_id: id })),
  ];
  seed.projects.push(
    { id: 'p-hcd', title: 'HCD Event: redesigning the library card', description: 'A Saturday workshop', status: 'open', creator_id: dana.id, required_skills: ['Facilitation'], created_at: soon(-1), updated_at: now },
    { id: 'p-flood', title: 'Flood map for West Ashley', description: 'Mapping flood data', status: 'recruiting', creator_id: 'm-ana', required_skills: ['GIS', 'Python'], created_at: soon(-2), updated_at: now },
    { id: 'p-fridge', title: 'Community fridge network', description: 'Stocking neighborhood fridges', status: 'open', creator_id: 'm-bo', required_skills: ['Driving', 'Outreach'], created_at: soon(-3), updated_at: now },
    { id: 'p-done', title: 'Finished archive project', description: 'Done', status: 'completed', creator_id: 'm-cy', created_at: now, updated_at: now },
  );
  seed.project_members.push({ project_id: 'p-hcd', user_id: sam.id, role: 'member' });
  seed.opportunities = [
    { id: 'o-python', title: 'Python mentor for a coding club', description: 'Help students with Python', status: 'open', is_public: true, application_deadline: soon(14), organization_id: 'org-schools', posted_by: riley.id, created_at: now },
    { id: 'o-judge', title: 'Judge the spring pitch night', description: 'One evening', status: 'open', is_public: true, application_deadline: soon(18), organization_id: 'org-schools', posted_by: 'm-ana', created_at: now },
    { id: 'o-expired', title: 'Expired grant reviewer', description: 'Past deadline', status: 'open', is_public: true, application_deadline: soon(-1), organization_id: 'org-schools', posted_by: 'm-ana', created_at: now },
    { id: 'o-mine', title: 'My own posting', description: 'Posted by me', status: 'open', is_public: true, application_deadline: null, posted_by: me, created_at: now },
  ];
  Object.assign(seed.community[0], { skills: ['Python'], interests: ['Human-centered design', 'Civic tech'] });
  // Something genuinely waiting: Eli asked to connect (the real
  // get_start_sequence_data shape, and the pending row itself).
  seed.connections.push({ from_user_id: 'm-eli', to_user_id: me, status: 'pending' });
  window.__immediate = { pending_requests: { count: 1, items: [{ from_user_id: 'm-eli', name: 'Eli (fixture)' }] } };
  if (scenario === 'no-people') {
    // Nothing listed in common with anyone new; connections still bring an invitation.
    Object.assign(seed.community[0], { skills: ['Welding'], interests: ['Sailing'] });
    window.__immediate = {};
  }
  if (scenario === 'newcomer') {
    Object.assign(seed.community[0], { skills: [], interests: [] });
    seed.projects.forEach(project => { if (project.creator_id === me) project.creator_id = sam.id; });
    seed.project_members = seed.project_members.filter(row => row.user_id !== me);
    seed.connections = [];
    window.__immediate = {};
  }
  if (scenario === 'quiet-community') {
    // The member's own work and connections, and nothing open in the community.
    seed.community = seed.community.slice(0, 5);
    seed.active_themes_summary = [];
    seed.projects = seed.projects.filter(project => project.creator_id === me || project.id === ID.lab);
    seed.opportunities = [];
    Object.assign(seed.community[0], { skills: ['Welding'], interests: ['Sailing'] });
    window.__immediate = {};
  }
  seed.community_with_last_seen = seed.community.map(row => ({ ...row }));
  window.supabase = window.createFakeSupabase(seed, { session: { access_token: 'fixture', user: { id: 'auth-me', email: 'member@example.test' } } });
  const rpc = window.supabase.rpc;
  window.supabase.rpc = async (name, args) => {
    if (name === 'get_unread_count') return { data: Number(window.__immediate?.unread_messages?.count || 0), error: null };
    if (name === 'get_start_sequence_data') return { data: { has_profile: true, immediate_actions: window.__immediate || {} }, error: null };
    return rpc(name, args);
  };
  window.__fixtureProfile = seed.community[0];
  const toast = 'A critical error occurred. Please reload the page.';
  new MutationObserver(() => {
    document.querySelectorAll('body *').forEach(el => {
      if ((el.textContent || '').trim() === toast && (el.parentElement?.textContent || '').trim() !== toast) el.remove();
    });
  }).observe(document, { childList: true, subtree: true });
})();`;

const VIEWPORTS = {
  phone: { width: 390, height: 844, mobile: true, top: 59, bottom: 34 },
  'small-phone': { width: 375, height: 667, mobile: true, top: 20, bottom: 0 },
  'large-phone': { width: 430, height: 932, mobile: true, top: 59, bottom: 34 },
  tablet: { width: 820, height: 1180, mobile: true, top: 24, bottom: 20 },
  desktop: { width: 1366, height: 900, mobile: false, top: 0, bottom: 0 },
};
let view = VIEWPORTS.phone;
const rootSel = () => (view.width >= 1024 ? '#cd-home' : '#mobile-you-content');

async function loadHome(scenario, viewport = VIEWPORTS.phone) {
  view = viewport;
  await send('Emulation.setDeviceMetricsOverride', { width: view.width, height: view.height, deviceScaleFactor: 2, mobile: view.mobile });
  await send('Emulation.setTouchEmulationEnabled', view.mobile ? { enabled: true, maxTouchPoints: 5 } : { enabled: false });
  await send('Emulation.setUserAgentOverride', { userAgent: view.mobile ? PHONE.ua : 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36' });
  await send('Emulation.setSafeAreaInsetsOverride', { insets: { top: view.top, bottom: view.bottom, left: 0, right: 0 } });
  // Each scenario starts clean: no "Not now" or drafts from an earlier one.
  await evaluate(`(() => { try { localStorage.clear(); } catch (_) {} return true; })()`).catch(() => {});
  await send('Page.navigate', { url: `${base}/index.html?scenario=${scenario}` });
  await waitFor(`document.readyState === 'complete'`, 'page load', 20000);
  await sleep(2500);
  if (!(await evaluate(`!!window.currentUserProfile?.id`))) {
    await evaluate(`(() => { window.currentUserProfile = window.__fixtureProfile; document.querySelectorAll('#login-section, .login-overlay, #auth-container').forEach(el => el.style.display = 'none'); window.dispatchEvent(new CustomEvent('profile-loaded', { detail: { user: { id: 'auth-me' }, profile: window.__fixtureProfile } })); })()`);
  }
  await waitFor(`document.querySelector('${rootSel()} .home-view')`, 'Home', 15000);
  await waitFor(`window.StartDailyDigest?.homeSuggestions?.().status === 'ready'`, 'the brief', 15000);
  await sleep(1500);
}


const inOverlay = (fn, ...args) => callInPage(fn, ...args);
const overlay = () => callInPage(function () {
  const root = document.querySelector('.dsc-overlay');
  if (!root) return null;
  return { title: root.querySelector('#dsc-title')?.textContent.trim(), text: root.innerText.replace(/\s+/g, ' ').trim(),
    approaches: [...root.querySelectorAll('.dsc-approach strong')].map(el => el.textContent.trim()),
    cards: [...root.querySelectorAll('.dsc-card')].map(card => ({ kind: card.querySelector('.dsc-kind')?.textContent.trim(), title: card.querySelector('.dsc-card-title')?.textContent.trim(), why: card.querySelector('.dsc-why')?.innerText.replace(/\s+/g, ' ').trim() || '', source: card.querySelector('.dsc-source')?.textContent.trim(), actions: [...card.querySelectorAll('.dsc-actions a, .dsc-actions button')].map(el => el.textContent.trim()) })) };
});
async function discover(text) {
  await callInPage(function (root, value) {
    const s = document.querySelector(root + ' [data-home="goal"]');
    const input = s.querySelector('#home-idea-input');
    input.value = value;
    input.form.requestSubmit();
    return true;
  }, rootSel(), text);
  await toHeard();
  return overlay();
}
// The lighter path (presentation on) opens straight on the results with the
// idea and "Change what I heard" on top; these suites then step back to
// "Here's what I heard" so their checks of that screen still run.
const lighter = { seen: 0, heard: 0 };
async function toHeard() {
  await waitFor(`document.querySelector('.dsc-overlay #dsc-title')?.textContent.includes('what I heard') || document.querySelector('.dsc-overlay [data-dsc-heard]')`, 'Discover opened', 12000);
  if (await evaluate(`!!document.querySelector('.dsc-overlay [data-dsc-heard]') && !document.querySelector('.dsc-overlay #dsc-title')?.textContent.includes('what I heard')`)) {
    lighter.seen += 1;
    await sleep(250); // the presentation composes on the next frame
    if (process.env.LIGHTER_SHOTS && lighter.seen <= 12) await shot(`lighter-open-${lighter.seen}`);
    if (await evaluate(`(() => { const o = document.querySelector('.dsc-overlay'); const h = o.querySelector('[data-dsc-heard]'); const first = o.querySelector('.dsc-body :is(.dsc-section, .dsc-h2, .dsc-hero, [data-dsc-start])'); return /Change what I heard/.test(h?.querySelector('button')?.textContent || '') && (!!o.querySelector(':is(.xp-said, .dsc-quote)') || (h.querySelector('.dsc-heard-quote')?.textContent.startsWith('For “') && !!h.querySelector('.dsc-heard-quote').getClientRects().length)) && (!first || !!(h.compareDocumentPosition(first) & 4)); })()`)) lighter.heard += 1;
    await evaluate(`document.querySelector('.dsc-overlay [data-dsc-heard] button').click(); true`);
    await waitFor(`document.querySelector('.dsc-overlay #dsc-title')?.textContent.includes('what I heard')`, 'Here’s what I heard', 10000);
  }
}
// A real tap at the element's centre on screen (CDP Input), as a finger
// would: it lands on whatever is on top there, so a control under another
// layer can't be tapped. Returns where it tapped and what was on top.
async function tapReal(selector) {
  const at = await callInPage(function (sel) {
    const el = document.querySelector(sel);
    if (!el) return null;
    el.scrollIntoView({ block: 'center', inline: 'nearest' });
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    // Inert layers are skipped by hit-testing but still painted, so lift
    // inert for a moment to ask what is visibly on top there.
    const inert = [...document.querySelectorAll('[inert]')];
    inert.forEach(node => { node.inert = false; });
    const hit = document.elementFromPoint(x, y);
    inert.forEach(node => { node.inert = true; });
    return { x, y, top: !!hit && (hit === el || el.contains(hit)), hit: hit ? (hit.id || String(hit.className) || hit.tagName) : null };
  }, selector);
  if (!at) return { top: false, hit: 'missing' };
  for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: at.x, y: at.y, button: 'left', clickCount: 1 });
  await sleep(150);
  return at;
}

const click = (selector, label) => callInPage(function (sel, text) {
  const el = [...document.querySelectorAll(sel)].find(node => !text || node.textContent.trim().includes(text));
  if (!el) return false;
  el.click();
  return true;
}, selector, label || '');
async function toWays() {
  await click('[data-dsc-next]');
  await waitFor(`document.querySelector('.dsc-overlay .dsc-approach') || /didn’t find/.test(document.querySelector('.dsc-overlay')?.innerText || '')`, 'ways in', 10000);
  await sleep(200);
  return overlay();
}
async function chooseWay(title) {
  await click('.dsc-approach', title);
  await waitFor(`document.querySelector('.dsc-overlay .dsc-card')`, 'cards', 8000);
  return overlay();
}


const axeSource = fs.readFileSync(path.join(here, 'node_modules/axe-core/axe.min.js'), 'utf8');
const XP_VIEWPORTS = {
  phone: VIEWPORTS.phone,
  narrow: { width: 320, height: 640, mobile: true, top: 20, bottom: 0 },
  desktop: { width: 1440, height: 900, mobile: false, top: 0, bottom: 0 },
};
const IDEA = 'I want to help people get enough food to eat';
const setFlag = members => callInPage(function (value) { window.ExperiencePresentationV033 = { members: value }; return window.ExperiencePresentation.apply(); }, members);
const isOn = () => evaluate(`document.documentElement.classList.contains('xp-v033')`);
// What Discover shows and lets the member do, independent of presentation.
const signature = () => callInPage(function () {
  const root = document.querySelector('.dsc-overlay');
  // textContent, order-insensitive: the presentation may regroup and reorder
  // Discover's elements, but never change, add or remove what they say or do.
  const clean = el => { const c = el.cloneNode(true); c.querySelectorAll('[data-xp], .xp-symbol').forEach(x => x.remove()); return c.textContent.replace(/\s+/g, ' ').trim(); };
  const own = el => !el.closest('[data-xp]') || el.closest('summary') === null && !el.matches('[data-xp], [data-xp] > summary');
  return JSON.stringify({
    title: root.querySelector('#dsc-title')?.textContent.trim(),
    cards: [...root.querySelectorAll('.dsc-card, .dsc-person, .dsc-org')].map(clean).sort(),
    actions: [...root.querySelectorAll('.dsc-panel a, .dsc-panel button')].filter(el => !el.matches('[data-xp]')).map(el => JSON.stringify([el.textContent.trim(), el.getAttribute('href'), el.getAttribute('target'), el.getAttribute('rel')])).sort(),
  });
});
// Discover's own controls on this screen (not the presentation's), and
// whether each can be reached once every presentation disclosure is opened.
const controls = () => callInPage(function () {
  const panel = document.querySelector('.dsc-overlay .dsc-panel');
  const mine = [...panel.querySelectorAll('button, a[href], input, textarea, select, summary')].filter(el => !el.matches('[data-xp], [data-xp] > summary'));
  return mine.map(el => el.tagName + ':' + [...el.attributes].filter(a => a.name.startsWith('data-dsc') || a.name === 'role').map(a => a.name + '=' + a.value).join(',') + ':' + el.textContent.trim().slice(0, 30)).sort();
});
const reachable = () => callInPage(function () {
  const panel = document.querySelector('.dsc-overlay .dsc-panel');
  panel.querySelectorAll('details.xp-disclose').forEach(d => { d.open = true; });
  panel.querySelectorAll('.xp-more[aria-expanded="false"]').forEach(b => b.click());
  const areas = [...panel.querySelectorAll('details.dsc-areas')].map(d => [d, d.open]);
  areas.forEach(([d]) => { d.open = true; });
  const hidden = [...panel.querySelectorAll('button, a[href], input, textarea, select')].filter(el => !el.matches('[data-xp]') && !el.hidden && !el.closest('[hidden]') && !el.getClientRects().length);
  const out = hidden.map(el => el.textContent.trim().slice(0, 30) || el.tagName);
  panel.querySelectorAll('details.xp-disclose').forEach(d => { d.open = false; });
  panel.querySelectorAll('.xp-more[aria-expanded="true"]').forEach(b => b.click());
  areas.forEach(([d, open]) => { d.open = open; });
  return out;
});
const panelHTML = () => evaluate(`document.querySelector('.dsc-overlay .dsc-panel').innerHTML`);
// Any visible navy, cyan, yellow or purple (or gradient) in Discover. Green
// (the accent family) and the error text are the only colours allowed.
const legacyColours = () => callInPage(function () {
  const parse = v => { const m = /rgba?\(([^)]+)\)/.exec(v); if (!m) return null; const [r, g, b, a = 1] = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r, g, b, a }; };
  const hsl = ({ r, g, b }) => { r /= 255; g /= 255; b /= 255; const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2; if (max === min) return { h: 0, s: 0, l }; const d = max - min; const s = l > .5 ? d / (2 - max - min) : d / (max + min); const h = max === r ? ((g - b) / d + (g < b ? 6 : 0)) : max === g ? (b - r) / d + 2 : (r - g) / d + 4; return { h: h * 60, s, l }; };
  const bad = [];
  const overlay = document.querySelector('.dsc-overlay');
  for (const el of [overlay, ...overlay.querySelectorAll('*')]) {
    if (!el.getClientRects().length) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden') continue;
    if (el.closest('.xp-art')) continue; // labelled photographs are imagery
    if (/gradient/.test(cs.backgroundImage)) bad.push(el.className + ' gradient');
    for (const [prop, width] of [['color', null], ['backgroundColor', null], ['borderTopColor', 'borderTopWidth'], ['borderLeftColor', 'borderLeftWidth'], ['borderBottomColor', 'borderBottomWidth']]) {
      if (width && parseFloat(cs[width]) === 0) continue;
      const c = parse(cs[prop]);
      if (!c || c.a < .2) continue;
      const { h, s, l } = hsl(c);
      const accent = h >= 120 && h <= 170;
      const error = el.matches('.dsc-result') && (h < 15 || h > 345);
      if (s > .3 && l > .1 && l < .93 && !accent && !error) bad.push(`${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]} ${prop} ${cs[prop]}`);
    }
  }
  return [...new Set(bad)].slice(0, 8);
});
// Filled (green) primary buttons visible on the screen.
const filledPrimaries = () => callInPage(function () {
  return [...document.querySelectorAll('.dsc-overlay .dsc-panel button, .dsc-overlay .dsc-panel a')].filter(el => el.getClientRects().length && getComputedStyle(el).backgroundColor === 'rgb(128, 214, 163)').map(el => el.textContent.trim());
});
// Where a piece of text sits in reading order (document position), or -1.
const positionOf = (selectorOrText) => callInPage(function (q) {
  const panel = document.querySelector('.dsc-overlay .dsc-panel');
  const all = [...panel.querySelectorAll('*')];
  const el = q.startsWith('text:') ? all.find(x => [...x.childNodes].some(n => n.nodeType === 3 && n.textContent.includes(q.slice(5)))) : panel.querySelector(q);
  if (!el) return null;
  return { index: all.indexOf(el), visible: !!el.getClientRects().length, inClosed: !!el.closest('details:not([open])') };
}, selectorOrText);
const GEMINI_MOCK = `(() => {
  window.DiscoverIntelligence = true; window.__aiCalls = [];
  try { localStorage.setItem('discover-ai-consent:v1:' + window.__fixtureProfile.id, 'yes'); } catch (_) {}
  window.supabase.functions = { invoke: async (name) => {
    window.__aiCalls.push({ name });
    return { data: { source: 'gemini', verified: false, suggestions: {
      reflection: 'It sounds like you want to use what you know to help people nearby feel more connected.',
      approaches: [
        { title: 'Grow food together', why: 'Gardens turn neighbors into growers.', firstStep: 'List three spots that could host a raised bed.', searchTerms: ['gardening', 'soil testing'] },
        { title: 'Cook and share meals', why: 'Shared cooking builds skills and connections.', firstStep: 'Ask two neighbors about a monthly potluck.', searchTerms: ['potluck planning'] },
      ], searchTerms: ['nutrition', 'community engagement', 'social isolation', 'digital inclusion', 'human centered design', 'gerontology', 'volunteering'] } }, error: null };
  } };
  return true;
})()`;
async function discoverFromComposer(text) {
  await callInPage(function (root, value) {
    const input = document.querySelector(root + ' [data-home="goal"] #home-idea-input');
    input.focus();
    input.value = value;
    input.form.requestSubmit();
    return true;
  }, rootSel(), text);
  await toHeard();
}
async function journey() {
  const steps = {};
  await discover(IDEA); steps.reflect = await signature();
  const o = await toWays(); steps.ways = await signature();
  await chooseWay(o.approaches[0]); steps.cards = await signature();
  return steps;
}
function diffSig(a, b) {
  const x = JSON.parse(a), y = JSON.parse(b), out = [];
  for (const k of Object.keys(x)) {
    const xs = [].concat(x[k]), ys = [].concat(y[k]);
    for (let i = 0; i < Math.max(xs.length, ys.length); i++) if (JSON.stringify(xs[i]) !== JSON.stringify(ys[i])) out.push(`${k}[${i}]: ${JSON.stringify(xs[i])} → ${JSON.stringify(ys[i])}`);
  }
  return out.slice(0, 4).join(' | ');
}
const wide = () => callInPage(function () {
  const panel = document.querySelector('.dsc-overlay .dsc-panel');
  const limit = panel.getBoundingClientRect().right;
  return [...panel.querySelectorAll('*')].filter(el => el.getBoundingClientRect().right > limit + 1).slice(0, 5).map(el => el.tagName + '.' + el.className + ' ' + Math.round(el.getBoundingClientRect().right) + ' ' + el.textContent.trim().slice(0, 30));
});
const overflow = () => callInPage(function () {
  const panel = document.querySelector('.dsc-overlay .dsc-panel');
  const doc = document.scrollingElement;
  return { page: doc.scrollWidth - window.innerWidth, panel: panel ? panel.scrollWidth - panel.clientWidth : 0 };
});
const axeOverlay = async () => {
  if (!(await evaluate('!!window.axe'))) await evaluate(axeSource + ';true');
  return evaluate(`axe.run(document.querySelector('.dsc-overlay'), { runOnly: { type: 'tag', values: ['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa'] } }).then(r => r.violations.map(v => v.id + ':' + v.nodes.length))`);
};

async function verifyNearify() {
  const viewports = [...Object.values(XP_VIEWPORTS), { ...VIEWPORTS.tablet, width: 768 }];
  const setBrand = enabled => callInPage(function (value) {
    window.NearifyBranding = value;
    return window.ExperiencePresentation.apply();
  }, enabled);
  for (const viewport of viewports) {
    await loadHome('established', viewport);
    const width = viewport.width;
    const originalTitle = await evaluate('document.title');
    const brand = `${rootSel()} .xp-nearify`;
    const eyebrow = `${rootSel()} .xp-eyebrow`;
    const state = () => callInPage(function (sel) {
      const goal = document.querySelector(sel + ' [data-home="goal"]');
      const brand = goal.querySelector('.xp-nearify');
      const name = brand?.querySelector('.xp-nearify-name');
      const mark = name && getComputedStyle(name, '::before').backgroundImage;
      const form = goal.querySelector('.home-idea-form');
      const nav = document.querySelector('#app-nav').getBoundingClientRect();
      const submit = form.querySelector('button[type="submit"]');
      submit.scrollIntoView({ block: 'center' });
      submit.focus({ preventScroll: true });
      const rect = submit.getBoundingClientRect();
      const target = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
      return {
        title: document.title,
        text: goal.querySelector('.xp-eyebrow')?.textContent,
        mark: mark?.startsWith('url("data:image/png;'),
        fits: goal.scrollWidth <= goal.clientWidth + 1,
        clear: rect.bottom <= (nav.width > nav.height ? nav.top : innerHeight)
          && submit.contains(target) && document.activeElement === submit,
      };
    }, rootSel());

    check(await evaluate("(() => { const b = window.NearifyBranding; return Array.isArray(b?.members) && b.members.length === 1 && !b.members.includes(String(window.__fixtureProfile.id)) && !document.documentElement.classList.contains('xp-nearify-branding'); })()"),
      `${width}px: the shipped branding flag leaves unlisted members unbranded, with the presentation on`);
    await setFlag([]);
    await setBrand(true);
    check(!(await isOn()) && (await state()).title === originalTitle, `${width}px: branding does not enable Experience Presentation`);
    await setBrand(false);
    await setFlag([await evaluate('window.__fixtureProfile.id')]);
    await waitFor(`document.querySelector('${eyebrow}')`, 'unbranded Experience Presentation');
    const off = await state();
    check(off.title === originalTitle && off.text === 'CharlestonHacks · Innovation Engine' && off.clear && off.fits,
      `${width}px: branding off preserves the existing title, eyebrow and composer clearance`, JSON.stringify(off));

    // Let focus scrolling and Experience Presentation's lazy assets settle first.
    await sleep(500);
    brandRequests = [];
    await setBrand(true);
    await waitFor(`document.querySelector('${brand}')`, 'Nearify wordmark');
    await sleep(150);
    check(!brandRequests.length, `${width}px: applying branding makes no HTTP requests`, JSON.stringify(brandRequests));
    brandRequests = null;
    const actionsClear = await callInPage(function (selector) {
      const label = document.querySelector(selector);
      document.activeElement.blur();
      label.scrollIntoView({ block: 'start' });
      const admin = document.querySelector('#btn-admin-mobile');
      const actions = document.querySelector('#btn-actions-mobile');
      const attribution = document.createRange();
      attribution.selectNode(label.lastChild);
      const clears = button => {
        const rect = button.getBoundingClientRect();
        return !rect.width || [...attribution.getClientRects()].every(line =>
          line.right <= rect.left || line.top >= rect.bottom || line.bottom <= rect.top);
      };
      const actionsClear = clears(actions);
      const display = admin.style.display;
      admin.style.display = 'flex';
      const adminClear = clears(admin) && clears(actions);
      admin.style.display = display;
      return actionsClear && adminClear;
    }, brand);
    check(actionsClear, `${width}px: attribution clears floating Actions and Admin buttons`);
    const on = await state();
    check(on.title === 'Nearify | CharlestonHacks' && on.text.includes('Stewarded by CharlestonHacks, a nonprofit. Powered by Innovation Engine.') && on.mark && on.clear && on.fits,
      `${width}px: Nearify identity, attribution and composer clearance`, JSON.stringify(on));
    if (!(await evaluate('!!window.axe'))) await evaluate(axeSource + ';true');
    const violations = await evaluate(`axe.run(document.querySelector('${brand}'), {
      runOnly: { type: 'tag', values: ['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa'] }
    }).then(r => r.violations.map(v => v.id))`);
    check(!violations.length, `${width}px: Nearify attribution passes axe WCAG 2.2 AA`, JSON.stringify(violations));

    for (const destination of ['explore', 'inbox', 'you', 'home']) {
      await click(`#app-nav [data-destination="${destination}"]`);
      await waitFor(`document.body.dataset.destination === '${destination}'`, destination);
      check(await evaluate(`document.querySelector('#app-nav [aria-current="page"]').dataset.destination === '${destination}' && document.title === 'Nearify | CharlestonHacks'`),
        `${width}px: ${destination} opens with its original navigation control`);
    }

    await setBrand(false);
    await waitFor(`document.querySelector('${eyebrow}') && !document.querySelector('${brand}')`, 'branding rollback');
    check((await state()).title === originalTitle && await isOn(), `${width}px: branding rolls back independently`);
    await setBrand(true);
    await waitFor(`document.querySelector('${brand}')`, 'Nearify before logout');
    await evaluate("window.dispatchEvent(new Event('user-logged-out')); true");
    check(await evaluate(`document.title === ${JSON.stringify(originalTitle)} && !document.querySelector('.xp-nearify')`),
      `${width}px: sign-out removes Nearify`);
  }
}

try {
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: boot });
  // Behave like a focused tab, so focus events fire as they do for members.
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });

  await verifyNearify();

  for (const name of (process.env.XP_ONLY ? process.env.XP_ONLY.split(',') : ['phone', 'narrow', 'desktop'])) {
    console.log(`\nExperience Presentation, ${name}`);
    await loadHome('established', XP_VIEWPORTS[name]);
    const me = await evaluate('String(window.__fixtureProfile.id)');

    // Shipped: on for every signed-in member (owner decision, 2026-12-03),
    // with the original pilot member still listed. The checks below start
    // from the rollback (flag off) and turn it on for this member.
    check(await isOn() && (await evaluate(`(() => { const f = window.ExperiencePresentationV033; return f?.allMembers === true && Array.isArray(f.members) && f.members.length === 1 && !f.members.includes('${me}'); })()`)) && !!(await evaluate('window.ExperiencePresentation?.version')),
      `${name}: on for every signed-in member`);
    await setFlag([]);
    await sleep(300);
    const navOff = await evaluate(`JSON.stringify([...document.querySelectorAll('#app-nav .app-nav-btn')].map(b => [b.dataset.destination, b.textContent.trim()]))`);
    await evaluate('window.__aiCalls = window.__aiCalls || []; true');
    const callsBefore = await evaluate('window.__aiCalls.length');
    const off = await journey();
    const axeOff = await axeOverlay();
    await click('[data-dsc-close]');
    const callsOff = (await evaluate('window.__aiCalls.length')) - callsBefore;
    // Baseline: where focus goes when Discover closes, presentation off.
    await discoverFromComposer(IDEA);
    await click('[data-dsc-close]');
    await sleep(400);
    const focusOff = await evaluate(`!!document.activeElement?.closest?.('.home-idea')`);

    check(!(await setFlag(['someone-else'])) && !(await isOn()), `${name}: listing another member leaves it off`);
    check(!(await evaluate(`window.ExperiencePresentation.isEnabledFor({ members: ['${me}'] }, '')`)) && !(await evaluate(`window.ExperiencePresentation.isEnabledFor({ enabled: true }, '${me}')`)),
      `${name}: never on before sign-in, and only by listing the member`);

    // On for this member.
    check(await setFlag([me]) && await isOn(), `${name}: on for the listed member`);
    await sleep(300);
    const navOn = await evaluate(`JSON.stringify([...document.querySelectorAll('#app-nav .app-nav-btn')].map(b => [b.dataset.destination, b.textContent.trim()]))`);
    check(navOn === navOff && /home.*explore.*inbox.*you/.test(navOn), `${name}: same navigation destinations`, navOn);
    const home = await callInPage(function (sel) {
      const form = document.querySelector(sel + ' .home-idea-form');
      const btn = form?.querySelector('button[type="submit"]');
      const cs = btn && getComputedStyle(btn);
      return { bg: cs?.backgroundColor, color: cs?.color, h: btn?.getBoundingClientRect().height, heading: getComputedStyle(document.querySelector(sel + ' .home-idea .home-heading')).fontFamily };
    }, rootSel());
    check(home.bg === 'rgb(128, 214, 163)' && home.color === 'rgb(9, 36, 24)' && home.h >= 44 && !/serif/i.test(home.heading.replace(/sans-serif/gi, '')),
      `${name}: Home composer uses the approved accent, 44px target, no serif`, JSON.stringify(home));
    check((await overflow()).page <= 0, `${name}: Home has no sideways overflow`);
    if (name === 'phone') await phoneShot(`xp-${name}-home`); else await shot(`xp-${name}-home`);

    // Focus clearance: a control scrolled under the bottom bar is brought
    // clear when it receives focus (phones only). Checked in You, which
    // scrolls whatever the member has, on an enabled control (a disabled one
    // can't take focus).
    await callInPage(async function () { window.AppNav.go('you'); await new Promise(r => setTimeout(r, 600)); return true; });
    if (name !== 'desktop') {
      const focusClear = await callInPage(async function () {
        // You may fit on one screen now that Home holds the member's own
        // things; a spacer makes it scroll so the clearance can be checked.
        const spacer = document.createElement('div');
        spacer.id = '__xp-scroll-spacer';
        spacer.style.height = '1200px';
        spacer.style.flex = 'none'; // You is a flex column; an empty block would shrink away
        // Above the controls, so one can be scrolled down under the bar.
        document.querySelector('#profile-modal .ch-profile-top')?.prepend(spacer);
        const nav = document.getElementById('app-nav').getBoundingClientRect();
        const targets = [...document.querySelectorAll('#profile-modal .ch-profile-top button, #profile-modal .ch-profile-top a[href]')].filter(el => el.getBoundingClientRect().height > 0 && !el.disabled);
        const el = targets[Math.floor(targets.length / 2)];
        // Put it just under the bottom bar.
        const scroller = (function find(node) { for (let n = node.parentElement; n && n !== document.body; n = n.parentElement) { const s = getComputedStyle(n); if (/(auto|scroll)/.test(s.overflowY) && n.scrollHeight > n.clientHeight + 1) return n; } return document.scrollingElement; })(el);
        el.scrollIntoView({ block: 'end' });
        scroller.scrollBy(0, -(nav.height / 2) + 2 - (window.innerHeight - el.getBoundingClientRect().bottom));
        const before = el.getBoundingClientRect().bottom;
        el.focus();
        await new Promise(r => setTimeout(r, 900));
        const after = el.getBoundingClientRect();
        spacer.remove();
        return { before, after: after.bottom, limit: nav.top, label: el.textContent.trim().slice(0, 40) };
      });
      check(focusClear.before > focusClear.limit && focusClear.after <= focusClear.limit, `${name}: a focused control under the bottom bar is brought clear`, JSON.stringify(focusClear));
    }

    // Your steps (on Home): one current step by default. The history opens
    // and closes without losing saved steps; expanded action rows wrap as
    // whole buttons and never push a card past its section.
    await callInPage(function () { window.AppNav.go('home'); return true; });
    await waitFor("document.body.dataset.destination === 'home'", 'Home');
    const steps = await callInPage(async function () {
      const id = String(window.__fixtureProfile.id);
      const now = new Date().toISOString();
      localStorage.setItem('discover-steps:v1:' + id, JSON.stringify([
        { id: 'x1', kind: 'person', entityId: 'p1', title: 'Brian S.', action: 'Looked at their profile', status: 'started', at: now, updatedAt: now },
        { id: 'x2', kind: 'first-move', title: 'I like robots', action: 'Started a first move', status: 'started', at: now, updatedAt: now },
        { id: 'x3', kind: 'pathway', title: 'Supercalifragilisticexpialidociouscommunitygardenproject2026', action: 'Saved a pathway', status: 'not_yet', at: now, updatedAt: now },
        { id: 'x4', kind: 'project', entityId: 'p9', title: 'A project that worked out', action: 'Asked to join', status: 'done', at: now, updatedAt: now },
        { id: 'x5', kind: 'person', entityId: 'p8', title: 'Someone', action: 'Looked at their profile', status: 'didnt', at: now, updatedAt: now },
      ]));
      window.dispatchEvent(new CustomEvent('discover-steps-changed'));
      await new Promise(r => setTimeout(r, 600));
      const sec = [...document.querySelectorAll('[data-home="steps"]')].find(el => el.getClientRects().length);
      if (!sec) return { missing: true };
      const history = sec.querySelector('.home-step-history');
      // Native closed <details> can retain descendant layout rectangles in
      // Chrome even though its content-visibility hides them. Measure actual
      // rendering, and separately assert the native disclosure state.
      const visibleCount = () => [...sec.querySelectorAll('.home-step')].filter(li => li.checkVisibility()).length;
      const initiallyClosed = Boolean(history && !history.open);
      const defaultCount = visibleCount();
      if (history && !history.open) history.querySelector('summary').click();
      const expanded = Boolean(history?.open);
      const expandedCount = visibleCount();
      const inner = sec.getBoundingClientRect().right - parseFloat(getComputedStyle(sec).paddingRight) - parseFloat(getComputedStyle(sec).borderRightWidth);
      const cards = [...sec.querySelectorAll('.home-step')];
      const out = { initiallyClosed, defaultCount, expanded, expandedCount, cards: cards.length, over: cards.map(li => Math.round(li.getBoundingClientRect().right - inner)), spill: cards.filter(li => li.scrollWidth > li.clientWidth + 1).length, split: [...sec.querySelectorAll('.home-step button')].filter(b => b.getClientRects().length > 1 || b.getBoundingClientRect().height > 52).map(b => b.textContent.trim()) };
      if (history?.open) history.querySelector('summary').click();
      out.reclosed = Boolean(history && !history.open);
      out.reclosedCount = visibleCount();
      localStorage.removeItem('discover-steps:v1:' + id);
      window.dispatchEvent(new CustomEvent('discover-steps-changed'));
      return out;
    });
    check(steps.initiallyClosed && steps.defaultCount === 1 && steps.expanded && steps.expandedCount === 5 && steps.reclosed && steps.reclosedCount === 1 && steps.cards === 5,
      `${name}: one current step; saved history opens and closes with every step retained`, JSON.stringify(steps));
    check(steps.cards === 5 && steps.over.every(x => x <= 0) && !steps.spill && !steps.split.length,
      `${name}: expanded steps stay inside their section, each action on one line`, JSON.stringify(steps));

    // Explore keeps working, restyled.
    await callInPage(function () { document.querySelector('#app-nav .app-nav-btn[data-destination="explore"]').click(); return true; });
    await sleep(1500);
    const explore = await callInPage(function () {
      const tab = document.querySelector('#cd-explore .udc-resource-tab[aria-selected="true"]');
      const r = tab?.getBoundingClientRect();
      return { current: document.querySelector('#app-nav [aria-current="page"]')?.dataset.destination, border: tab && getComputedStyle(tab).borderTopColor, h: r?.height, rows: document.querySelectorAll('#cd-explore .udc-resource-item, #udc-resource-list li, #udc-resource-list [class*="item"]').length };
    });
    check(explore.current === 'explore' && explore.border === 'rgb(128, 214, 163)' && explore.h >= 44 && (await overflow()).page <= 0,
      `${name}: Explore opens, selected tab in the accent, 44px tabs, no sideways overflow`, JSON.stringify(explore));
    if (name === 'phone') await phoneShot(`xp-${name}-explore`); else await shot(`xp-${name}-explore`);
    await callInPage(function () { document.querySelector('#app-nav .app-nav-btn[data-destination="home"]').click(); return true; });
    await sleep(800);

    // Discover: identical content and actions, restyled.
    const callsStart = await evaluate('window.__aiCalls.length');
    await discoverFromComposer(IDEA);
    const reflectOn = await signature();
    const look = await callInPage(function () {
      const o = document.querySelector('.dsc-overlay'), p = o.querySelector('.dsc-primary');
      return { bg: getComputedStyle(o.querySelector('.dsc-panel')).backgroundColor, primary: getComputedStyle(p).backgroundColor, onAccent: getComputedStyle(p).color };
    });
    check(reflectOn === off.reflect, `${name}: Reflect shows the same words, choices and actions`);
    check(look.bg === 'rgb(8, 8, 8)' && look.primary === 'rgb(128, 214, 163)' && look.onAccent === 'rgb(9, 36, 24)', `${name}: Discover uses the approved canvas and accent`, JSON.stringify(look));
    // Composition runs on the next animation frame; wait for it (slower CI).
    await waitFor(`(() => { const p = document.querySelector('.dsc-overlay .dsc-panel'); const q = p?.querySelector('.dsc-quote'); return !!q && !!(q.compareDocumentPosition(p.querySelector('#dsc-title')) & 4); })()`, 'composed Reflect', 4000).catch(() => {});
    const turn = await callInPage(function () { const p = document.querySelector('.dsc-overlay .dsc-panel'); return { quotes: p.querySelectorAll('.dsc-quote, .xp-said').length, beforeTitle: p.querySelector('.dsc-quote')?.compareDocumentPosition(p.querySelector('#dsc-title')) & 4, thread: p.querySelector('.xp-thread')?.textContent }; });
    check(turn.quotes === 1 && !!turn.beforeTitle && turn.thread === 'Innovation Engine', `${name}: Reflect starts with the member’s words once, then who replies`, JSON.stringify(turn));
    if (name === 'phone') await phoneShot(`xp-${name}-reflect`); else await shot(`xp-${name}-reflect`);
    const o = await toWays();
    const waysOn = await signature();
    check(waysOn === off.ways, `${name}: ways in are unchanged`, diffSig(off.ways, waysOn));
    await waitFor(`!!document.querySelector('.dsc-overlay .dsc-panel > .xp-said')`, 'member’s words', 4000).catch(() => {});
    const said = await callInPage(function () { const p = document.querySelector('.dsc-overlay .dsc-panel'); const b = p.querySelector(':scope > .xp-said'); return b && { text: b.textContent, beforeTitle: !!(b.compareDocumentPosition(p.querySelector('#dsc-title')) & 4), count: p.querySelectorAll('.xp-said').length }; });
    check(!!said && said.text === `“${IDEA}”` && said.beforeTitle && said.count === 1, `${name}: later screens keep the member’s words at the top of the conversation`, JSON.stringify(said));
    await chooseWay(o.approaches[0]);
    await sleep(300);
    const cardsOn = await signature();
    check(cardsOn === off.cards, `${name}: results, sources, links and actions are unchanged`, diffSig(off.cards, cardsOn));
    const cards = await callInPage(function () {
      return [...document.querySelectorAll('.dsc-overlay .dsc-card, .dsc-overlay .dsc-person, .dsc-overlay .dsc-org')].map(card => {
        const mark = card.querySelector(':scope > .xp-symbol');
        return { symbol: card.dataset.xpSymbol, mark: mark?.textContent, hidden: mark?.getAttribute('aria-hidden'), w: mark && getComputedStyle(mark).width, copy: card.clientWidth - parseFloat(getComputedStyle(card).paddingLeft) };
      });
    });
    check(cards.length > 0 && cards.every(c => /^[\p{L}\p{N}•]$/u.test(c.symbol) && c.mark === c.symbol && c.hidden === 'true' && (name === 'narrow' ? c.w === '44px' : c.w === '60px')),
      `${name}: every result has a typographic symbol, hidden from assistive technology`, JSON.stringify(cards.slice(0, 2)));
    check(cards.every(c => c.copy >= 130), `${name}: result copy keeps at least 130px`, JSON.stringify(cards.map(c => c.copy)));
    const ov = await overflow();
    check(ov.page <= 0 && ov.panel <= 0, `${name}: Discover has no sideways overflow`, JSON.stringify(ov) + JSON.stringify(await wide()));
    const small = await callInPage(function () {
      return [...document.querySelectorAll('.dsc-overlay .dsc-panel button, .dsc-overlay .dsc-panel a.dsc-primary, .dsc-overlay .dsc-panel a.dsc-secondary, .dsc-overlay summary')]
        .filter(el => el.getBoundingClientRect().height > 0).filter(el => el.getBoundingClientRect().height < 44).map(el => el.textContent.trim().slice(0, 30) + ':' + Math.round(el.getBoundingClientRect().height));
    });
    check(!small.length, `${name}: Discover controls are at least 44px tall`, JSON.stringify(small));
    // Keyboard focus (Tab), as :focus-visible needs.
    await callInPage(function () { document.querySelector('.dsc-overlay #dsc-title').focus(); return true; });
    let focus = null;
    for (let i = 0; i < 40 && !focus; i++) {
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
      focus = await callInPage(function () {
        const el = document.activeElement;
        if (!el?.closest?.('.dsc-card .dsc-actions')) return null;
        const cs = getComputedStyle(el);
        return { style: cs.outlineStyle, width: cs.outlineWidth, color: cs.outlineColor, offset: cs.outlineOffset, label: el.textContent.trim() };
      });
    }
    focus = focus || {};
    check(focus.style === 'solid' && focus.width === '2px' && focus.color === 'rgb(128, 214, 163)' && focus.offset === '3px', `${name}: focus is a 2px accent ring with 3px offset`, JSON.stringify(focus));
    // A control scrolled under the sticky header is revealed on focus.
    const header = await callInPage(async function () {
      const panel = document.querySelector('.dsc-overlay .dsc-panel');
      const head = panel.querySelector('.dsc-header');
      // Test-only room below, so any control can be scrolled under the header.
      const spacer = document.createElement('div');
      spacer.style.height = '1500px'; spacer.className = 'xp-test-spacer';
      panel.append(spacer);
      const el = panel.querySelector('.dsc-card .dsc-actions a, .dsc-card .dsc-actions button');
      if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
      panel.scrollTop += el.getBoundingClientRect().top - head.getBoundingClientRect().bottom + el.getBoundingClientRect().height / 2;
      const before = el.getBoundingClientRect().top;
      el.focus();
      await new Promise(r => setTimeout(r, 900));
      const after = el.getBoundingClientRect().top;
      panel.scrollTop = 600;
      const headTop = head.getBoundingClientRect().top, panelTop = panel.getBoundingClientRect().top;
      const above = document.elementFromPoint(window.innerWidth / 2, Math.max(1, panelTop + 2));
      const out = { before, after, headerBottom: head.getBoundingClientRect().bottom, headerAtTop: Math.abs(headTop - panelTop) < 1, topIsHeader: !!above && (above === head || head.contains(above) || above === panel) };
      spacer.remove();
      return out;
    });
    check(header.before < header.headerBottom && header.after >= header.headerBottom, `${name}: a focused control under the sticky header is revealed`, JSON.stringify(header));
    check(header.headerAtTop && header.topIsHeader, `${name}: scrolled results never show above the sticky header (status-bar area)`, JSON.stringify(header));
    const axeOn = await axeOverlay();
    const added = axeOn.filter(v => !axeOff.some(x => x.split(':')[0] === v.split(':')[0]));
    check(!added.length, `${name}: axe WCAG 2.2 AA finds nothing new on the results screen`, JSON.stringify({ on: axeOn, off: axeOff }));
    check(!axeOn.some(v => v.startsWith('color-contrast')), `${name}: no contrast failures on the results screen`, JSON.stringify(axeOn));
    if (name === 'phone') await phoneShot(`xp-${name}-cards`); else await shot(`xp-${name}-cards`);
    check((await evaluate('window.__aiCalls.length')) - callsStart === callsOff, `${name}: no added Gemini requests`);
    // Closing returns focus to where Discover was opened from.
    await click('[data-dsc-close]');
    await sleep(400);
    check(await evaluate(`!!document.activeElement?.closest?.('.home-idea')`), `${name}: closing Discover returns focus to the Home composer (presentation off: ${focusOff ? 'also' : 'no'})`, await evaluate('document.activeElement?.tagName'));

    // Off again: everything restored.
    await discover(IDEA); await toWays();
    check(!(await setFlag([])) && !(await isOn()) && !(await evaluate(`!!document.querySelector('[data-xp], [data-xp-symbol], .xp-symbol')`)) && (await signature()) === off.ways,
      `${name}: turning it off restores the original presentation at once`);
    await click('[data-dsc-close]');
    await setFlag([me]);

    // An action that opens a profile or panel keeps focus there: closing
    // Discover that way never sends focus back behind it.
    await discoverFromComposer(IDEA);
    await toWays();
    const opened = await callInPage(async function () {
      const btn = [...document.querySelectorAll('.dsc-overlay .dsc-person button, .dsc-overlay .dsc-person a')].find(el => /View profile/.test(el.textContent));
      if (!btn) return { skipped: true };
      btn.click();
      await new Promise(r => setTimeout(r, 900));
      const a = document.activeElement;
      return { overlay: !!document.querySelector('.dsc-overlay'), behind: !!a?.closest?.('.home-idea'), active: a?.tagName + '.' + String(a?.className || '').slice(0, 30) };
    });
    check(!opened.skipped && !opened.overlay && !opened.behind, `${name}: opening a profile from Discover doesn't move focus behind it`, JSON.stringify(opened));
    await callInPage(function () { document.querySelectorAll('.node-panel-close, [data-close], .modal-close, #close-profile-modal').forEach(b => b.click?.()); document.body.classList.remove('node-panel-open'); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return true; });
    await sleep(500);
    await callInPage(function () { document.querySelector('#app-nav .app-nav-btn[data-destination="home"]').click(); return true; });
    await waitFor(`document.querySelector('${rootSel()} [data-home="goal"] #home-idea-input')?.getClientRects().length`, 'Home composer again', 10000);

    // Back to Listen: no shared-context box with old words.
    await discoverFromComposer(IDEA);
    await toWays();
    await click('[data-dsc-back]'); await sleep(300);
    await click('[data-dsc-back]'); await sleep(300);
    const listen = await callInPage(function () { return { listen: !!document.querySelector('.dsc-overlay .dsc-listen'), title: document.querySelector('#dsc-title')?.textContent, said: !!document.querySelector('.dsc-overlay .xp-said') }; });
    check(listen.listen && !listen.said, `${name}: going back to the start shows no out-of-date words`, JSON.stringify(listen));
    await click('[data-dsc-close]'); await sleep(300);

    // Pinch-zoom is not a keyboard: the bottom bar and Discover keep their size.
    if (name !== 'desktop') {
      await send('Emulation.setPageScaleFactor', { pageScaleFactor: 2 });
      await callInPage(function (sel) { document.querySelector(sel + ' #home-idea-input').focus(); window.dispatchEvent(new Event('resize')); return true; }, rootSel());
      await sleep(400);
      const zoom = await evaluate(`JSON.stringify({ kb: document.documentElement.classList.contains('xp-keyboard'), inset: getComputedStyle(document.documentElement).getPropertyValue('--xp-kb').trim(), nav: getComputedStyle(document.getElementById('app-nav')).visibility, scale: window.visualViewport.scale })`);
      await send('Emulation.setPageScaleFactor', { pageScaleFactor: 1 });
      await evaluate(`document.activeElement.blur(); window.dispatchEvent(new Event('resize')); true`);
      const z = JSON.parse(zoom);
      check(z.scale > 1.5 && !z.kb && z.inset === '0px' && z.nav === 'visible', `${name}: pinch-zoom isn't mistaken for the keyboard`, zoom);
    }

    // ---- Composition (Gemini mocked locally; nothing reaches a provider) ----
    await callInPage(function () { document.querySelector('#app-nav .app-nav-btn[data-destination="home"]').click(); return true; });
    await waitFor(`document.querySelector('${rootSel()} [data-home="goal"] #home-idea-input')?.getClientRects().length`, 'Home composer', 10000);
    await evaluate(GEMINI_MOCK);
    const aiBefore = await evaluate('window.__aiCalls.length');

    // Reflect, first exactly as Discover renders it, then composed.
    await setFlag([]);
    await discover('I need people who know Python for a design project');
    await waitFor(`document.querySelector('.dsc-overlay .dsc-ai-reflection')`, 'Gemini reading', 8000);
    const pristineReflect = await panelHTML();
    const reflectControlsOff = await controls();
    await setFlag([me]); await sleep(400);
    const reflectControlsOn = await controls();
    check(JSON.stringify(reflectControlsOn) === JSON.stringify(reflectControlsOff), `${name}: Reflect keeps every one of Discover’s controls`, JSON.stringify(reflectControlsOn.filter(x => !reflectControlsOff.includes(x))));
    const unreachable = await reachable();
    check(!unreachable.length, `${name}: … each reachable (correction, Gemini and search controls behind one disclosure at most)`, JSON.stringify(unreachable));
    const order = {
      gemini: await positionOf('.dsc-ai-reflection'), take: await positionOf('[data-dsc-understanding]'), next: await positionOf('[data-dsc-next]'),
      words: await positionOf('[data-dsc-term]'), geminiWords: await positionOf('[data-dsc-ai-term]'), areas: await positionOf('[data-dsc-add-theme]'), bring: await positionOf('[data-dsc-bring]'),
      correct: await positionOf('[data-dsc-ai-dismiss]'), aiOff: await positionOf('[data-dsc-ai-stop]'),
    };
    check(order.gemini.visible && order.take.visible && order.next.visible && order.gemini.index < order.take.index && order.take.index < order.next.index
      && [order.words, order.geminiWords, order.areas].every(x => x && x.inClosed && x.index > order.gemini.index),
      `${name}: Reflect shows the understanding first, then the one action; keywords and search details are behind disclosures`, JSON.stringify(order));
    check(order.correct?.visible && order.aiOff?.visible, `${name}: “That’s not what I meant” and turning Gemini off stay in view`, JSON.stringify([order.correct, order.aiOff]));
    check(JSON.stringify(await filledPrimaries()) === JSON.stringify(['That’s right, show me what could happen']), `${name}: Reflect has one primary action`, JSON.stringify(await filledPrimaries()));
    let legacy = await legacyColours();
    check(!legacy.length, `${name}: Reflect (with Gemini) has no navy, cyan, yellow, purple or gradients`, JSON.stringify(legacy));
    await setFlag([]);
    const restoredReflect = await panelHTML();
    const at = [...restoredReflect].findIndex((ch, i) => ch !== pristineReflect[i]);
    check(restoredReflect === pristineReflect, `${name}: turning it off puts Reflect back exactly as Discover rendered it`, at < 0 ? '' : JSON.stringify([pristineReflect.slice(Math.max(0, at - 80), at + 120), restoredReflect.slice(Math.max(0, at - 80), at + 120)]));
    const legacyOff = await legacyColours();
    check(legacyOff.length > 0, `${name}: (the colour audit does flag the legacy palette when off)`, JSON.stringify(legacyOff.slice(0, 3)));
    await setFlag([me]); await sleep(300);
    if (name === 'phone') await phoneShot(`xp-${name}-reflect-gemini`); else await shot(`xp-${name}-reflect-gemini`);
    // Discover's own focus moves survive composition.
    const focusKept = await callInPage(async function () {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      const panel = () => document.querySelector('.dsc-overlay .dsc-panel');
      panel().querySelector('details.xp-disclose-gemini').open = true;
      // Wait for Gemini's list (and the composition around it) to settle
      // before pressing Show more, then for Discover to move focus.
      for (let i = 0; i < 40 && !panel().querySelector('[data-dsc-ai-more]'); i++) await wait(100);
      await wait(200);
      panel().querySelector('[data-dsc-ai-more]')?.click();
      let afterMore = false;
      for (let i = 0; i < 15 && !afterMore; i++) { await wait(100); afterMore = document.activeElement?.matches?.('[data-dsc-ai-more]') || false; }
      // Open it as a member would (click), and let the toggle register first.
      panel().querySelector('details.xp-disclose-refine > summary').click();
      await wait(150);
      const input = panel().querySelector('#dsc-word');
      input.value = 'mentoring';
      input.form.requestSubmit();
      await wait(600);
      return { afterMore, afterAdd: document.activeElement?.id || document.activeElement?.tagName, added: !!panel().querySelector('[data-dsc-term="mentoring"]'), refineOpen: panel().querySelector('details.xp-disclose-refine')?.open };
    });
    check(focusKept.afterMore && focusKept.afterAdd === 'dsc-word' && focusKept.added && focusKept.refineOpen,
      `${name}: focus stays where Discover puts it (Gemini “Show more”, Add a word), and an open disclosure stays open`, JSON.stringify(focusKept));
    const described = await callInPage(function () { const h = document.querySelector('.dsc-overlay #dsc-title'); const id = h.getAttribute('aria-describedby'); return id && document.getElementById(id)?.textContent; });
    check(/Python for a design project/.test(described || ''), `${name}: the heading Discover focuses is described by the member’s words`, described);

    // Reframe with real possibilities.
    let ow = await toWays();
    await sleep(300);
    legacy = await legacyColours();
    check(!legacy.length, `${name}: Reframe has no legacy colours`, JSON.stringify(legacy));
    check((await filledPrimaries()).length <= 1, `${name}: Reframe has at most one primary action`, JSON.stringify(await filledPrimaries()));
    const missing = await positionOf('.dsc-gaps');
    check(!missing || missing.inClosed, `${name}: what’s still missing is one disclosure away, not in the way`, JSON.stringify(missing));
    if (name === 'phone') await phoneShot(`xp-${name}-reframe`); else await shot(`xp-${name}-reframe`);
    await chooseWay('Find people who could help'); await sleep(300);
    legacy = await legacyColours();
    check(!legacy.length, `${name}: results have no legacy colours`, JSON.stringify(legacy));
    const people = await callInPage(function () { const list = document.querySelector('.dsc-overlay ul.dsc-cards'); const items = [...list.children]; return { total: items.length, shown: items.filter(li => li.getClientRects().length).length, more: document.querySelector('.dsc-overlay .xp-more')?.textContent }; });
    check(people.total <= 5 || (people.shown === 4 && /Show \d+ more results/.test(people.more || '')), `${name}: long result lists show a few, then “Show more”`, JSON.stringify(people));
    await click('[data-dsc-close]'); await sleep(300);

    // Nothing here does this yet: exploration before starting a project.
    await setFlag([]);
    await discover('quantum chromodynamics lattice');
    await toWays(); await sleep(300);
    // Where #472 places past projects (after Who could help), simulated here.
    await callInPage(function () {
      const team = document.querySelector('.dsc-overlay #dsc-team-title').closest('section');
      const past = document.createElement('section');
      past.className = 'dsc-section'; past.setAttribute('data-dsc-external', '');
      past.innerHTML = '<h2 class="dsc-h2">From past CharlestonHacks projects</h2><ul class="dsc-orgs"><li class="dsc-org dsc-past"><strong>Example</strong></li><li class="dsc-org dsc-past"><strong>Example 2</strong></li><li class="dsc-org dsc-past"><strong>Example 3</strong></li></ul>';
      team.after(past);
      return true;
    });
    const pristineStart = await panelHTML();
    const startControlsOff = await controls();
    await setFlag([me]); await sleep(400);
    check(JSON.stringify(await controls()) === JSON.stringify(startControlsOff) && !(await reachable()).length, `${name}: the start screen keeps every control, each reachable`);
    const start = { past: await positionOf('[data-dsc-external]'), picks: await positionOf('[data-dsc-way="proposal"]'), pastMore: await evaluate(`!!document.querySelector('.dsc-overlay [data-dsc-external] .xp-more')`), help: await positionOf('#dsc-team-title'), alt: await positionOf('[data-dsc-way="alternative"]'), hero: await positionOf('.dsc-start'), project: await positionOf('[data-dsc-start-project]'), invite: await positionOf('[data-dsc-way="invite"]'), gaps: await positionOf('#dsc-gaps-title'), edit: await positionOf('[data-dsc-edit]') };
    check(start.help.index < start.past.index && start.past.index < start.hero.index && !start.pastMore && start.picks.visible && start.picks.index > start.hero.index
      && start.help.index < start.hero.index && (!start.alt || start.alt.index < start.hero.index) && start.project.visible && start.invite.inClosed && start.gaps.inClosed && start.edit.visible,
      `${name}: people, past projects (unshortened) and other approaches come before “Start it as a project”, its proposal picks stay in view; more ways in and gaps are one disclosure away`, JSON.stringify(start));
    // Discover's start screen, 2026-12-10: the hackathon galleries (general links) are
    // with the other ways in, not above the people; Gemini's status line follows the
    // action; link buttons centre their text; no doubled rule above "More ways in".
    const startLayout = JSON.parse(await evaluate(`(() => {
      const b = document.querySelector('.dsc-overlay .dsc-body');
      const galleries = b.querySelector('#dsc-galleries-title')?.closest('section');
      const team = b.querySelector('#dsc-team-title').closest('section');
      const hero = b.querySelector('.dsc-start');
      const statusNotes = [...b.querySelectorAll(':scope > p[role="status"]')];
      const centred = [...b.querySelectorAll('a.dsc-a.dsc-secondary')].map(a => {
        const was = a.closest('details')?.open; const box = a.closest('details'); if (box) box.open = true;
        const x = a.getBoundingClientRect(); const range = document.createRange(); range.selectNodeContents(a); const t = range.getBoundingClientRect();
        const off = Math.abs((t.top + t.bottom) / 2 - (x.top + x.bottom) / 2);
        if (box) box.open = !!was; return off <= 2;
      });
      const lastPick = hero.querySelector('.dsc-picks > li:last-child .dsc-pick');
      return JSON.stringify({
        galleries: !!galleries, inMore: !!galleries?.closest('.xp-disclose-more'),
        beforeTeam: !!galleries && !!(galleries.compareDocumentPosition(team) & 4),
        notesAfterHero: statusNotes.every(n => !!(hero.compareDocumentPosition(n) & 4)),
        centred, lastPickRule: lastPick ? getComputedStyle(lastPick).borderBottomWidth : null,
        kicker: hero.querySelector('.dsc-hero-kicker')?.textContent,
        pickFrom: [...hero.querySelectorAll('.dsc-pick-from')].map(el => el.textContent),
      });
    })()`));
    check(startLayout.galleries && startLayout.inMore && !startLayout.beforeTeam && startLayout.notesAfterHero && startLayout.centred.length && startLayout.centred.every(Boolean)
      && (startLayout.lastPickRule === null || startLayout.lastPickRule === '0px') && startLayout.kicker === 'No project does this yet' && !startLayout.pickFrom.includes('Checked'),
      `${name}: hackathon galleries sit in “More ways in”, Gemini’s status follows the action, link buttons centre their text, no doubled rule, plain labels`, JSON.stringify(startLayout));
    check(JSON.stringify(await filledPrimaries()) === JSON.stringify(['Start it as a project']), `${name}: the start screen has one primary action`, JSON.stringify(await filledPrimaries()));
    const starts = await evaluate(`JSON.stringify([...document.querySelectorAll('.dsc-overlay [data-dsc-start-project]')].map(b => ({ shown: !!b.getClientRects().length, dup: b.hasAttribute('data-xp-duplicate'), inHero: !!b.closest('.dsc-start'), hidden: b.hidden })))`);
    const startList = JSON.parse(starts);
    check(startList.filter(b => b.shown).length === 1 && startList.filter(b => !b.shown).every(b => b.dup && b.hidden) && startList.find(b => b.shown).inHero,
      `${name}: one “Start it as a project” is shown, inside the start section with the proposal picks; duplicates are hidden, not removed`, starts);
    legacy = await legacyColours();
    check(!legacy.length, `${name}: the start screen has no legacy colours`, JSON.stringify(legacy));
    const axeStart = await axeOverlay();
    check(!axeStart.length, `${name}: axe WCAG 2.2 AA finds nothing on the composed start screen`, JSON.stringify(axeStart));
    if (name === 'phone') await phoneShot(`xp-${name}-start`); else await shot(`xp-${name}-start`);
    await setFlag([]);
    check((await panelHTML()) === pristineStart, `${name}: turning it off puts the start screen back exactly`);
    await setFlag([me]);
    await click('[data-dsc-close]'); await sleep(300);
    check((await evaluate('window.__aiCalls.length')) - aiBefore === 2, `${name}: composing adds no Gemini requests (one per idea, as before)`, String((await evaluate('window.__aiCalls.length')) - aiBefore));

    // Last: signing out removes it.
    await evaluate(`window.dispatchEvent(new CustomEvent('user-logged-out')); true`);
    check(!(await isOn()), `${name}: signing out removes it`);
  }

  // Lifecycle: a restored session where profile-loaded never reaches the
  // presentation (Discover's other profile source only), and sign-out then
  // a silent restore (the deduplicated event isn't fired again).
  await loadHome('established', XP_VIEWPORTS.desktop);
  const me2 = await evaluate('String(window.__fixtureProfile.id)');
  // A restored session where profile-loaded has already gone (or is
  // swallowed as a duplicate): the profile appears later, with no event.
  const profile2 = await evaluate('JSON.stringify(window.currentUserProfile)');
  await callInPage(function (id) {
    if (window.CHProfile) window.CHProfile.state = undefined;
    window.currentUserProfile = null;
    window.ExperiencePresentationV033 = { members: [id] };
    window.ExperiencePresentation.apply();
    return true;
  }, me2);
  check(!(await isOn()), 'lifecycle: off while no one is signed in');
  await callInPage(function (json) { window.currentUserProfile = JSON.parse(json); return true; }, profile2);
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 5, y: 400, button: 'left', clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 5, y: 400, button: 'left', clickCount: 1 });
  await sleep(300);
  check(await isOn(), 'lifecycle: on as soon as the profile is there, without a profile-loaded event');
  // Sign-out clears the profile (auth.js); a later silent restore sets it again.
  await callInPage(function () { window.currentUserProfile = null; window.dispatchEvent(new CustomEvent('user-logged-out')); return true; });
  check(!(await isOn()), 'lifecycle: off on sign-out');
  await sleep(1700);
  check(!(await isOn()), 'lifecycle: stays off while signed out (no stale profile turns it back on)');
  await callInPage(function (json) { window.currentUserProfile = JSON.parse(json); return true; }, profile2);
  await sleep(1700);
  check(await isOn(), 'lifecycle: back on when the session is restored without a new profile-loaded event');
  const st = JSON.parse(await evaluate('JSON.stringify(window.ExperiencePresentation.status())'));
  check(st.on && st.signedIn && st.listed && st.flagListsAnyone && st.stylesheetLoaded && /^0\.3\.[34]/.test(st.version) && !JSON.stringify(st).includes(me2),
    'status() explains whether it is on, without revealing any identifier', JSON.stringify(st));

  // Pure helpers.
  const kb = await evaluate(`JSON.stringify([window.ExperiencePresentation.keyboardInset(844, { height: 844, offsetTop: 0 }), window.ExperiencePresentation.keyboardInset(844, { height: 500, offsetTop: 0 }), window.ExperiencePresentation.keyboardInset(844, { height: 790, offsetTop: 0 }), window.ExperiencePresentation.keyboardInset(844, null)])`);
  check(kb === '[0,344,0,0]', 'keyboard inset: measured from the visual viewport, toolbars ignored', kb);
  check((await evaluate(`[window.ExperiencePresentation.symbolFor('“élan” lab'), window.ExperiencePresentation.symbolFor('42 things'), window.ExperiencePresentation.symbolFor('')].join('')`)) === 'É4•', 'symbols: first letter or digit, a dot otherwise');
  check(lighter.seen > 0 && lighter.heard === lighter.seen, 'lighter path: an idea from Home opens straight on what could happen, with the member’s words and "Change what I heard" first', JSON.stringify(lighter));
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
  console.log(`\n${failed.length ? '❌' : '✅'} ${results.length - failed.length}/${results.length} Experience checks passed. Screenshots: ${outDir}`);
  process.exit(failed.length ? 1 : 0);
}
