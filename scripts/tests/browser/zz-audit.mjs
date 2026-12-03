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
socket.addEventListener('message', event => {
  const msg = JSON.parse(event.data);
  if (msg.id && pending.has(msg.id)) { const { resolve, reject } = pending.get(msg.id); pending.delete(msg.id); msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result); }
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
  await waitFor(`document.querySelector('.dsc-overlay #dsc-title')?.textContent.includes('what I heard')`, 'Here’s what I heard', 10000);
  return overlay();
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
  await waitFor(`document.querySelector('.dsc-overlay #dsc-title')?.textContent.includes('what I heard')`, 'Here’s what I heard', 10000);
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

try {
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: boot });
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  const FLAG = process.env.AUDIT_FLAG !== 'off';
  const go = async (n, fn, wait = 1200) => { try { await callInPage(fn); } catch (e) { console.log('ERR', n, e.message); } await sleep(wait); };
  const snap = async (vp, n) => { if (vp === 'phone') await phoneShot(n); else await shot(n); };
  const info = () => callInPage(function () {
    const vis = el => el && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden';
    const open = ['messages-modal', 'profile-modal', 'settings-modal-overlay', 'node-panel', 'project-details-modal', 'projects-modal'].filter(id => vis(document.getElementById(id)));
    return { dest: document.body.dataset.destination, open, cls: document.body.className.slice(0, 160) };
  });
  for (const vp of (process.env.VPS || 'phone,desktop').split(',')) {
    const view = vp === 'desktop' ? { width: 1440, height: 900, mobile: false, top: 0, bottom: 0 } : vp === 'tablet' ? { width: 768, height: 1024, mobile: true, top: 20, bottom: 0 } : VIEWPORTS[vp];
    await loadHome('established', view);
    await callInPage(function (on) { window.ExperiencePresentationV033 = { members: on ? [String(window.__fixtureProfile.id)] : [] }; window.ExperiencePresentation.apply(); return true; }, FLAG);
    await sleep(500);
    await snap(vp, `${vp}-01-home`);
    await go('explore', function () { window.AppNav.go('explore'); return true; }, 1800);
    await snap(vp, `${vp}-02-explore`);
    console.log(vp, 'explore', JSON.stringify(await info()));
    const tabs = await callInPage(function () { return [...document.querySelectorAll('.udc-resource-tab')].filter(t => t.getClientRects().length).map(t => t.textContent.trim().replace(/\s+/g, ' ')); });
    console.log(vp, 'tabs', JSON.stringify(tabs));
    for (let i = 1; i < tabs.length; i++) {
      await go('tab' + i, new Function(`const t=[...document.querySelectorAll('.udc-resource-tab')].filter(t=>t.getClientRects().length)[${i}]; t&&t.click(); return true;`), 1200);
      await snap(vp, `${vp}-02-explore-tab${i}`);
    }
    await go('network', function () { window.AppNav.go('network'); return true; }, 2500);
    await snap(vp, `${vp}-03-network`);
    console.log(vp, 'network', JSON.stringify(await info()));
    await go('map', function () { window.AppNav.openNetwork?.({ map: true }); document.getElementById('btn-view-network-map')?.click(); return true; }, 3000);
    await snap(vp, `${vp}-04-map`);
    await go('inbox', function () { window.AppNav.go('inbox'); return true; }, 2000);
    await snap(vp, `${vp}-05-inbox`);
    console.log(vp, 'inbox', JSON.stringify(await info()), await evaluate(`document.querySelectorAll('#conversations-list .conversation-item').length`));
    await go('thread', function () { document.querySelector('#conversations-list .conversation-item')?.click(); return true; }, 1800);
    await snap(vp, `${vp}-06-thread`);
    await go('you', function () { window.AppNav.go('you'); return true; }, 2000);
    await snap(vp, `${vp}-07-you`);
    console.log(vp, 'you', JSON.stringify(await info()));
    await go('settings', function () { document.getElementById('btn-profile-settings')?.click(); return true; }, 1500);
    await snap(vp, `${vp}-08-settings`);
    await go('closeSettings', function () { document.querySelector('#settings-modal-overlay [aria-label*="lose"], #settings-modal-overlay .close, #settings-modal-overlay button')?.click(); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return true; }, 800);
    await go('home', function () { window.AppNav.go('home'); return true; }, 1200);
    const person = await callInPage(function () { const p = (window.__fixturePeople || window.__fixtureCommunity || [])[0]; return p ? { id: p.id, name: p.name } : null; });
    console.log(vp, 'person', JSON.stringify(person));
    await go('node', function () { const all = window.__fixtureCommunity || window.__fixturePeople || []; const p = all.find(x => x.id !== window.__fixtureProfile.id) || all[0]; window.openNodePanel?.({ id: p?.id, type: 'person', name: p?.name }); return true; }, 2000);
    await snap(vp, `${vp}-09-person-panel`);
    console.log(vp, 'node', JSON.stringify(await info()));
    await go('closeNode', function () { window.closeNodePanel?.(); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return true; }, 800);
    await go('project', function () { const pr = (window.__fixtureProjects || [])[0]; window.viewProjectDetails?.(pr?.id); return true; }, 2000);
    await snap(vp, `${vp}-10-project`);
    console.log(vp, 'project', JSON.stringify(await info()));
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
  console.log(`\n${failed.length ? '❌' : '✅'} ${results.length - failed.length}/${results.length} Experience checks passed. Screenshots: ${outDir}`);
  process.exit(failed.length ? 1 : 0);
}
