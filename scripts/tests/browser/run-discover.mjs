// Discover, as members see it: real index.html in headless
// Google Chrome against the synthetic community of run-home-community.mjs
// (test-only fake client; nothing reaches a database), on iPhone and desktop.
// An idea's words are matched against what members list and what projects
// describe, each match with its reason, under Explore's rules: never the
// member or anyone hidden from discovery; anyone not connected is "First L."
// and matched only on the first three skills their limited profile shows.
// A person opens their profile (with Connect), a project its page (with
// Request to Join); with nothing to match, Home says so and offers Explore.
// The idea never opens the task-assistance worksheet.
//
//   node scripts/tests/browser/run-home-idea.mjs [outDir]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const here = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const root = path.resolve(process.env.HOME_TEST_ROOT || here);
const outDir = path.resolve(process.argv[2] || path.join(os.tmpdir(), 'ie-discover'));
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
// CharlestonHacks projects: rows as published_hackathon_projects() returns
// them, built from fictional records by the real publish() under a signed
// synthetic production authorization, plus a context-only project named for
// the platform.
const requireCjs = createRequire(import.meta.url);
const EK = (rel) => requireCjs(path.join(here, 'scripts/external-knowledge', rel));
function externalFixture() {
  const { publish } = EK('publish.js');
  const F = EK('fixtures/synthetic.js');
  const R = EK('records.js');
  const platform = R.importDevpostCsv('Project Title,Submission Url,Project Status,About The Project\n"Innovation Engine","https://innovation-engine.devpost.com/submissions/9-innovation-engine","Submitted (Gallery/Visible)","## What it does\n\nFlood sensors on every street, built by a past team."').records[0];
  const records = [...F.UNAUTHORIZED_RECORDS.filter(r => r.kind === 'historical-project'), platform];
  return publish({ records, authorization: { ...F.SYNTHETIC_AUTHORIZATION, scope: 'production', records: Object.fromEntries(records.map(r => [r.id, { reuse: true, aiProcessing: true, fields: ['title', 'summary', 'builtWith'] }])) } });
}
function externalRows(file = externalFixture()) {
  return file.records.map((r, i) => ({
    id: `0000000${i}-0000-4000-8000-00000000000${i}`, source_url: r.source.url, hackathon: r.source.name, submitted_at: r.facts?.submittedAt || null,
    title: r.title, summary: r.summary, built_with: r.builtWith || [], status: i === 0 ? 'open_to_help' : 'unknown',
    context_only: r.rights?.recommend === false, team: i === 0 ? [{ name: 'Ana Team' }] : [], can_message: i === 0,
  }));
}
// In the page: published_hackathon_projects() and hackathon_team_contacts()
// answer from window.__hp; every other call goes to the fake backend.
const projectsFake = `(() => {
  if (window.__hp) return true;
  window.__hp = { rows: [], delayMs: 0, error: null, calls: 0, contacts: [], contactCalls: [] };
  const rpc = window.supabase.rpc.bind(window.supabase);
  // Like the real client's query builder: thenable, with no catch().
  const thenable = (work) => ({ then: (ok, fail) => work().then(ok, fail) });
  window.supabase.rpc = (name, args) => {
    if (name === 'published_hackathon_projects') return thenable(async () => {
      window.__hp.calls++;
      if (window.__hp.delayMs) await new Promise(r => setTimeout(r, window.__hp.delayMs));
      return window.__hp.error ? { data: null, error: window.__hp.error } : { data: JSON.parse(JSON.stringify(window.__hp.rows)), error: null };
    });
    if (name === 'hackathon_team_contacts') return thenable(async () => { window.__hp.contactCalls.push(args); return { data: window.__hp.contacts, error: null }; });
    return rpc(name, args);
  };
  return true;
})()`;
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

const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ie-discover-chrome-'));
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
async function press(key) { for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: { Escape: 27 }[key] }); }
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
// Discover's own behaviour is checked with the Experience Presentation off
// (its rollback path): the shipped flag line in index.html is ignored, and
// the checks that want the presentation turn it on themselves.
// run-experience.mjs covers Discover with the presentation on.
const pinPresentationOff = `(() => { let value, first = true; Object.defineProperty(window, 'ExperiencePresentationV033', { configurable: true, get: () => value, set: next => { if (first) { first = false; value = { members: [] }; return; } value = next; } }); })();`;
// External pathways are retired by default (index.html leaves the switch
// unset); this suite checks them switched back on.
const boot = `window.HPEExternalPathways = true;\n${pinPresentationOff}\n${fixtures}\n${fake}\n(() => {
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

try {
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: boot });

  for (const name of ['phone', 'desktop']) {
    console.log(`\nDiscover, ${name}`);
    await loadHome('established', VIEWPORTS[name]);

    // Listen and Reflect: the member's words, suggested topics marked as suggestions, all editable.
    let o = await discover('I want to help people get enough food to eat');
    check(/“I want to help people get enough food to eat”/.test(o.text) && /Related areas optional/.test(o.text) && /Areas your words seem to touch/.test(o.text) && /Food and hunger/.test(o.text),
      `${name}: Reflect shows the member’s words, with suggested areas marked optional`, o.text.slice(0, 300));
    check(await callInPage(function () { return document.querySelector('[data-dsc-intent="help"]')?.getAttribute('aria-checked') === 'true'; }),
      `${name}: “help” is read as wanting to help, and can be changed`);
    check(await callInPage(function () { return [...document.querySelectorAll('[data-dsc-bring]')].map(b => b.textContent.trim()).join() === 'Python'; }),
      `${name}: what you bring is your listed skills`);
    await phoneShot(`reflect-${name}`).catch(() => {});

    // Reframe: real ways in, with counts.
    o = await toWays();
    check(o.approaches[0] === 'Join people already doing this' && /2 real possibilities/.test(o.text) && o.approaches.some(a => /Start/.test(a)),
      `${name}: ways in lead with joining, backed by 2 real possibilities`, JSON.stringify(o.approaches) + ' ' + o.text.slice(0, 200));

    // Discover: only current reviewed pathways, with source and real action.
    o = await chooseWay('Join people already doing this');
    const titles = o.cards.map(c => c.title);
    check(titles.includes('Pantry helper') && titles.includes('Warehouse food sorting') && !titles.includes('Lapsed meal service') && !titles.includes('Book sorting room'),
      `${name}: current food pathways only, never a lapsed review or an unrelated one`, JSON.stringify(titles));
    const pantry = o.cards.find(c => c.title === 'Pantry helper');
    check(/Fixture Shelter · Official page checked/.test(pantry?.source || '') && /Adults; they confirm openings/.test(pantry.source) && pantry.actions[0] === 'Sign up on their site (new tab)',
      `${name}: each pathway says where it comes from, and its action is the provider’s sign-up`, JSON.stringify(pantry));
    await phoneShot(`cards-${name}`).catch(() => {});

    // Act: the sign-up opens; the step is recorded.
    await callInPage(function () {
      const link = [...document.querySelectorAll('.dsc-card')].find(c => c.querySelector('.dsc-card-title')?.textContent.trim() === 'Pantry helper').querySelector('a[data-dsc-act]');
      link.addEventListener('click', event => event.preventDefault(), { once: true });
      link.click();
      return true;
    });
    await waitFor(`/took a real step/.test(document.querySelector('.dsc-overlay #dsc-title')?.textContent || '')`, 'Act confirmation', 5000);
    check(true, `${name}: taking the action confirms what happens next`);
    await click('[data-dsc-home]');
    await waitFor(`!document.querySelector('.dsc-overlay')`, 'Discover closed', 5000);

    // Evolve: Your steps on Home; the member says whether it happened.
    await waitFor(`document.querySelector('${rootSel()} [data-home="steps"]:not([hidden]) .home-step')`, 'Your steps', 8000);
    await evaluate(`document.querySelector(".home-step-history").open=true; true`);
    let steps = await callInPage(function (root) { return document.querySelector(root + ' [data-home="steps"]').innerText.replace(/\s+/g, ' '); }, rootSel());
    check(/Saved steps/.test(steps) && /Pantry helper/.test(steps) && /Opened their sign-up page/.test(steps) && /Waiting to hear how it went/.test(steps),
      `${name}: the step appears under Your steps on Home`, steps);
    check(!(await evaluate(`!!document.querySelector('${rootSel()} [data-step="pathway:pantry-helper"] [data-step-continue]')`)),
      `${name}: a Charleston pathway step has no Continue (no in-app page)`);
    await click(`${rootSel()} [data-step-status="done"]`);
    await sleep(500);
    await evaluate(`document.querySelector(".home-step-history").open=true; true`);
    steps = await callInPage(function (root) { return document.querySelector(root + ' [data-home="steps"]').innerText.replace(/\s+/g, ' '); }, rootSel());
    check(/You said it happened/.test(steps) && /Build on this/.test(steps) && /self-reported/.test(steps),
      `${name}: “It happened” is recorded as the member’s own report, with a way to build on it`, steps);

    // Use what you know: a project needing your listed skill; Ask to join writes a pending request.
    o = await discover('I want to use Python for flood mapping');
    o = await toWays();
    check(o.approaches.includes('Use what you already know'), `${name}: a project that needs your skill is offered`, JSON.stringify(o.approaches));
    o = await chooseWay('Use what you already know');
    const flood = o.cards.find(c => c.title === 'Flood map for West Ashley');
    check(/You list Python/.test(flood?.why || '') && flood.actions[0] === 'Ask to join', `${name}: it says why it fits and offers Ask to join`, JSON.stringify(flood));
    await click('.dsc-card [data-dsc-act]', 'Ask to join');
    await waitFor(`/took a real step/.test(document.querySelector('.dsc-overlay #dsc-title')?.textContent || '')`, 'join confirmation', 5000);
    const pending = await evaluate(`window.supabase.__db.project_members.filter(r => r.project_id === 'p-flood' && r.user_id === window.__fixtureProfile.id).map(r => r.role).join()`);
    check(pending === 'pending', `${name}: Ask to join sends a real pending request`, pending);
    await click('[data-dsc-close]');
    await waitFor(`document.querySelector('${rootSel()} [data-step="project:p-flood"] [data-step-continue]')`, 'Continue on the join step', 8000);
    await evaluate(`document.querySelector(".home-step-history").open=true; true`);
    const cont = await callInPage(function (root) { return document.querySelector(root + ' [data-step="project:p-flood"] [data-step-continue]').textContent.trim(); }, rootSel());
    check(cont === 'Open the project', `${name}: Your steps offers Open the project to continue`, cont);
    await click(`${rootSel()} [data-step="project:p-flood"] [data-step-continue]`);
    await waitFor(`/Flood map for West Ashley/.test(document.getElementById('project-detail-overlay')?.innerText || '')`, 'project page from Continue', 8000);
    check(true, `${name}: Open the project opens that project’s page`);
    await evaluate(`(() => { const o = document.getElementById('project-detail-overlay'); const close = o && [...o.querySelectorAll('button')].find(b => /close|back/i.test(b.getAttribute('aria-label') || b.textContent)); if (close) close.click(); else o?.remove(); return true; })()`);
    await waitFor(`!document.getElementById('project-detail-overlay')`, 'project page closed', 5000);
    await sleep(400);

    // An opportunity: I'm interested shares interest privately.
    o = await discover('Mentor students in a Python coding club');
    o = await toWays();
    o = await chooseWay('Join people already doing this');
    const mentor = o.cards.find(c => c.title === 'Python mentor for a coding club');
    check(mentor?.actions[0] === 'I’m interested' && /Closes/.test(mentor.source), `${name}: an open opportunity offers I’m interested`, JSON.stringify(o.cards));
    check(/Shares your profile privately/.test(o.text), `${name}: it discloses what interest shares`);
    await click('.dsc-card [data-dsc-act]', 'I’m interested');
    await waitFor(`/took a real step/.test(document.querySelector('.dsc-overlay #dsc-title')?.textContent || '')`, 'interest confirmation', 5000);
    const interest = await evaluate(`(window.supabase.__db.opportunity_interests || []).filter(r => r.opportunity_id === 'o-python' && r.community_id === window.__fixtureProfile.id).length`);
    check(interest === 1, `${name}: I’m interested records the interest`, String(interest));
    await click('[data-dsc-close]');
    await waitFor(`document.querySelector('${rootSel()} [data-step="opportunity:o-python"] [data-step-continue]')`, 'Continue on the interest step', 8000);
    await evaluate(`document.querySelector(".home-step-history").open=true; true`);
    const oppCont = await callInPage(function (root) { return document.querySelector(root + ' [data-step="opportunity:o-python"] [data-step-continue]').textContent.trim(); }, rootSel());
    check(oppCont === 'See the opportunity', `${name}: Your steps offers See the opportunity`, oppCont);
    await click(`${rootSel()} [data-step="opportunity:o-python"] [data-step-continue]`);
    await waitFor(`/Python mentor for a coding club/.test(document.getElementById('node-side-panel')?.innerText || '') && document.querySelector('#opportunity-interest-toggle')`, 'opportunity panel from Continue', 8000);
    const toggle = await evaluate(`document.querySelector('#opportunity-interest-toggle').textContent.trim()`);
    check(toggle === 'Withdraw interest', `${name}: See the opportunity opens its details, showing the interest already shared`, toggle);
    await evaluate(`window.closeNodePanel?.(); true`);
    await sleep(400);

    // Review fix 1: the member's own posting is never offered as "I'm interested".
    await evaluate(`window.supabase.__db.opportunities.push({ id: 'o-own-python', title: 'Python study night', description: 'Students learn Python together', status: 'open', is_public: true, application_deadline: null, posted_by: window.__fixtureProfile.id, created_at: new Date().toISOString() }); true`);
    o = await discover('Mentor students in a Python coding club');
    o = await toWays();
    const ways = o.approaches.filter(a => !/Start/.test(a));
    check(ways.length > 0, `${name}: there are ways in to check`, JSON.stringify(o.approaches));
    for (const way of ways) {
      o = await chooseWay(way);
      check(!o.cards.some(c => c.title === 'Python study night'), `${name}: own posting never offered under “${way}”`, JSON.stringify(o.cards.map(c => c.title)));
      await click('[data-dsc-other]');
      await waitFor(`document.querySelector('.dsc-overlay .dsc-approach')`, 'ways in again', 5000);
    }
    await click('[data-dsc-close]');

    // Review fix 2: a slow request survives closing (and reopening) Discover.
    await evaluate(`(() => {
      const db = window.supabase.__db;
      db.projects.push({ id: 'p-slow', title: 'Slow soil testing lab', description: 'Testing soil for gardens', status: 'open', creator_id: 'm-ana', required_skills: ['Gardening'] });
      const from = window.supabase.from.bind(window.supabase);
      window.__slowFrom = window.supabase.from;
      window.supabase.from = (table) => {
        const api = from(table);
        if (table !== 'project_members') return api;
        const insert = api.insert.bind(api);
        api.insert = (row) => { const q = insert(row); const then = q.then.bind(q); q.then = (ok, bad) => new Promise(r => setTimeout(r, 1500)).then(() => then(ok, bad)); return q; };
        return api;
      };
      return true;
    })()`);
    o = await discover('Soil testing for community gardens');
    o = await toWays();
    o = await chooseWay('Join people already doing this');
    check(o.cards.some(c => c.title === 'Slow soil testing lab'), `${name}: slow project offered`, JSON.stringify(o.cards.map(c => c.title)));
    await callInPage(function () { const card = [...document.querySelectorAll('.dsc-card')].find(c => c.querySelector('.dsc-card-title').textContent.trim() === 'Slow soil testing lab'); card.querySelector('[data-dsc-act]').click(); return true; });
    await click('[data-dsc-close]');
    // Reopen at once with something else: the old request must not take over this screen.
    o = await discover('I want to help animals');
    await sleep(2200);
    o = await overlay();
    check(/what I heard/.test(o?.title || '') && /help animals/.test(o.text), `${name}: a request finishing later does not replace a newer Discover screen`, o?.title);
    const slowRole = await evaluate(`window.supabase.__db.project_members.filter(r => r.project_id === 'p-slow' && r.user_id === window.__fixtureProfile.id).map(r => r.role).join()`);
    const slowStep = await evaluate(`window.Discover.readSteps().some(s => s.id === 'project:p-slow' && s.action === 'Asked to join')`);
    check(slowRole === 'pending' && slowStep, `${name}: a request that succeeds after Discover closed is kept and recorded in Your steps`, `${slowRole} ${slowStep}`);
    await click('[data-dsc-close]');
    await evaluate(`window.supabase.from = window.__slowFrom; true`);

    // Review fix 3: a pathway whose review lapses while Discover is open is not followed or recorded.
    o = await discover('I want to help people get enough food to eat');
    o = await toWays();
    o = await chooseWay('Join people already doing this');
    const stepsBefore = await evaluate(`window.Discover.readSteps().length`);
    const lapsed = await callInPage(function () {
      const realNow = Date.now;
      window.__realNow = realNow;
      Date.now = () => realNow() + 8 * 86400000;
      const link = [...document.querySelectorAll('.dsc-card')].find(c => c.querySelector('.dsc-card-title')?.textContent.trim() === 'Warehouse food sorting').querySelector('a[data-dsc-act]');
      let prevented = null;
      document.addEventListener('click', event => { prevented = event.defaultPrevented; event.preventDefault(); }, { once: true });
      link.click();
      return prevented;
    });
    await sleep(800);
    o = await overlay();
    const stepsAfter = await evaluate(`window.Discover.readSteps().length`);
    check(lapsed === true && stepsAfter === stepsBefore && !/took a real step/.test(o?.title || ''), `${name}: a lapsed pathway is not followed or recorded at click time`, JSON.stringify({ lapsed, stepsBefore, stepsAfter, title: o?.title }));
    check(!(o?.cards || []).some(c => /Warehouse food sorting|Pantry helper/.test(c.title)) && /What could happen/.test(o?.title || ''), `${name}: after a lapse it shows what is current now`, o?.title);
    await evaluate(`Date.now = window.__realNow; true`);
    await click('[data-dsc-close]');

    // People: limited names for anyone not connected.
    o = await discover('I need people who know Python for a design project');
    o = await toWays();
    if (o.approaches.includes('Find people who could help')) {
      o = await chooseWay('Find people who could help');
      check(!o.cards.some(c => /\(fixture\)|Quinn/.test(c.title)), `${name}: never a full name of someone not connected, never someone hidden`, JSON.stringify(o.cards.map(c => c.title)));
      const personTitle = o.cards[0].title;
      await click('.dsc-card [data-dsc-act]', 'View profile');
      await waitFor(`!document.querySelector('.dsc-overlay') && document.getElementById('node-side-panel')?.innerText`, 'profile from Discover', 8000);
      await evaluate(`window.closeNodePanel?.(); true`);
      await sleep(400);
      const personStep = await evaluate(`(window.Discover.readSteps().find(s => s.kind === 'person') || {}).id || ''`);
      await waitFor(`document.querySelector('${rootSel()} [data-step="${personStep}"] [data-step-continue]')`, 'Continue on the person step', 8000);
      await evaluate(`document.querySelector(".home-step-history").open=true; true`);
      const personCont = await callInPage(function (root, id) { return document.querySelector(root + ' [data-step="' + id + '"] [data-step-continue]').textContent.trim(); }, rootSel(), personStep);
      await click(`${rootSel()} [data-step="${personStep}"] [data-step-continue]`);
      await waitFor(`(document.getElementById('node-side-panel')?.innerText || '').includes(${JSON.stringify(personTitle.split(' ')[0])})`, 'profile from Continue', 8000);
      check(personCont === 'View profile', `${name}: View profile on a person step opens that member’s profile`, personCont);
      await evaluate(`window.closeNodePanel?.(); true`);
      await sleep(400);
    } else check(false, `${name}: people who list a related skill are offered`, JSON.stringify(o.approaches));
    await click('[data-dsc-close]');

    // (Last use of Your steps in this flow.)
    // Build on this opens Discover for the same idea, on top of whatever screen
    // Your steps is on (on phones that's You, which sits above Home).
    await evaluate(`window.AppNav.go('home'); true`);
    await sleep(500);
    await evaluate(`(() => { const history=document.querySelector('.home-step-history'); if(history && !history.open) history.querySelector('summary').click(); return true; })()`);
    await waitFor(`[...document.querySelectorAll('[data-step-build]')].some(b => b.getClientRects().length)`, 'Build on this in saved steps', 8000);
    await evaluate(`[...document.querySelectorAll('[data-step-build]')].find(b => b.getClientRects().length).click(); true`);
    await waitFor(`(() => { const o = document.querySelector('.dsc-overlay'); if (!o || !/What could happen|Here’s what I heard/.test(o.querySelector('#dsc-title')?.textContent || '')) return false; const hit = document.elementFromPoint(innerWidth / 2, innerHeight / 3); return !!hit?.closest('.dsc-overlay'); })()`, 'Build on this opens Discover on top', 8000);
    check(true, `${name}: Build on this opens Discover for that idea, visible on top`);
    await click('[data-dsc-close]');
    await waitFor(`!document.querySelector('.dsc-overlay')`, 'Discover closed after Build on this', 5000);
    await evaluate(`window.AppNav.go('home'); true`);
    await sleep(300);

    // Nothing real: it says so and offers only a first move, shown in Discover.
    o = await discover('quantum chromodynamics lattice');
    check(/Nothing in your words points to a particular kind of help yet/.test(o.text) && !/Organizing and coordinating|Outreach and bringing people in/.test(o.text.split('Add another kind of help')[0]),
      `${name}: an unrelated idea gets no roles made up to fill a quota`, o.text.slice(0, 500));
    o = await toWays();
    check(/No project does this yet/i.test(o.text) && /Start it as a project/.test(o.text) && /No member you can see lists what this needs yet/.test(o.text) && !(await evaluate(`document.querySelectorAll('.dsc-overlay .dsc-person').length`)) && o.approaches.length === 1 && /Start/.test(o.approaches[0]),
      `${name}: with nothing real it says so and invents nothing`, JSON.stringify(o.approaches));
    await click('.dsc-approach');
    await waitFor(`document.querySelector('.dsc-overlay .dsc-card')`, 'first move', 5000);
    await click('.dsc-card [data-dsc-act]', 'Start the first move');
    await waitFor(`document.querySelector('.dsc-overlay #dsc-title')?.textContent === 'Your first move'`, 'first move in Discover', 5000);
    check(!(await evaluate(`!!document.querySelector('.mta-overlay')`)) && /Write two sentences on who this is for/.test(await evaluate(`document.querySelector('.dsc-overlay').innerText`)),
      `${name}: Start the first move shows the first move in Discover (no separate worksheet)`);
    await click('[data-dsc-close]');
    await waitFor(`!document.querySelector('.dsc-overlay')`, 'Discover closed after the first move', 5000);
    await sleep(300);

    // Start it as a project, tapped for real: the Projects form must open on
    // top of Home and be usable, and closing it must give Home back. On phones
    // it used to open under Home while the focus trap made Home inert.
    o = await discover('quantum chromodynamics lattice');
    o = await toWays();
    const projectsBefore0 = await evaluate('window.supabase.__db.projects.length');
    const startTap = await tapReal('.dsc-hero [data-dsc-start-project]');
    check(startTap.top, `${name}: Start it as a project is tapped for real`, JSON.stringify(startTap));
    await waitFor(`document.getElementById('projects-modal')?.classList.contains('active') && getComputedStyle(document.getElementById('project-form')).display !== 'none'`, 'Projects form', 5000);
    await sleep(500); // the modal fades in
    const layer = await callInPage(function () {
      const onTop = (el) => {
        if (!el) return false;
        el.scrollIntoView({ block: 'center', inline: 'nearest' });
        const r = el.getBoundingClientRect();
        // What is painted on top: inert layers are skipped by hit-testing
        // but still drawn, so lift inert for the question.
        const inert = [...document.querySelectorAll('[inert]')];
        inert.forEach(node => { node.inert = false; });
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        inert.forEach(node => { node.inert = true; });
        return !!hit && (hit === el || el.contains(hit));
      };
      const modal = document.getElementById('projects-modal');
      const home = document.getElementById('mobile-you-screen');
      const homeShown = !!home && getComputedStyle(home).display !== 'none' && home.getClientRects().length > 0;
      return {
        modalZ: Number(getComputedStyle(modal).zIndex) || 0,
        homeZ: homeShown ? Number(getComputedStyle(home).zIndex) || 0 : null,
        opacity: getComputedStyle(modal).opacity, visibility: getComputedStyle(modal).visibility,
        fields: ['project-name', 'project-description', 'project-skills'].map(id => onTop(document.getElementById(id))),
        cancel: onTop(document.querySelector('#project-form button[onclick*="hideCreateProjectForm"]')),
        close: onTop(document.querySelector('#projects-modal > .modal-content > .modal-close')),
        // Any open dialog that isn't actually on top is an invisible blocker.
        hidden: [...document.querySelectorAll('.modal.active')].filter(m => !onTop(m.querySelector('.modal-content'))).map(m => m.id),
        prefilled: document.getElementById('project-description').value.startsWith('quantum chromodynamics lattice'),
      };
    });
    check(layer.visibility === 'visible' && Number(layer.opacity) === 1 && layer.fields.every(Boolean) && layer.cancel && layer.close && layer.prefilled,
      `${name}: the Projects form is visibly on top, prefilled, with every field and control reachable`, JSON.stringify(layer));
    if (name === 'phone') check(layer.homeZ !== null && layer.modalZ > layer.homeZ, `${name}: the Projects dialog is layered above the Home screen`, JSON.stringify(layer));
    else check(layer.homeZ === null && layer.modalZ !== 10001, `${name}: desktop layering is unchanged`, JSON.stringify(layer));
    check(layer.hidden.length === 0, `${name}: no open dialog is hidden under another layer`, JSON.stringify(layer.hidden));
    const nameTap = await tapReal('#project-name');
    await send('Input.insertText', { text: '!' });
    check(nameTap.top && (await evaluate(`document.activeElement?.id === 'project-name' && document.getElementById('project-name').value.includes('!')`)),
      `${name}: a real tap reaches the project name field and typing works`, JSON.stringify(nameTap));
    const closeTap = await tapReal('#projects-modal > .modal-content > .modal-close');
    await waitFor(`!document.getElementById('projects-modal').classList.contains('active')`, 'Projects closed', 5000);
    await sleep(400);
    const after = await callInPage(function (root) {
      const home = document.querySelector(root);
      return { blocked: !!home?.closest('[inert]'), anyInert: document.querySelectorAll('body [inert]').length, active: document.querySelectorAll('.modal.active').length };
    }, rootSel());
    const homeTap = await tapReal(`${rootSel()} #home-idea-input`);
    check(closeTap.top && !after.blocked && after.active === 0 && homeTap.top && (await evaluate(`document.activeElement?.id === 'home-idea-input'`)),
      `${name}: closing the form gives Home back: nothing inert, and a real tap reaches Home`, JSON.stringify([closeTap, after, homeTap]));
    check((await evaluate('window.supabase.__db.projects.length')) === projectsBefore0, `${name}: no project was created`);

    // CharlestonHacks projects that teams published (published_hackathon_projects).
    const pastSection = () => callInPage(function () {
      const sec = document.querySelector('.dsc-overlay [data-dsc-external]');
      if (!sec) return null;
      const order = [...document.querySelectorAll('.dsc-overlay .dsc-section, .dsc-overlay .dsc-hero')].map(el => el.matches('[data-dsc-external]') ? 'external' : (el.querySelector('.dsc-h2, .dsc-hero-title')?.textContent || '').trim());
      return { text: sec.innerText.replace(/\s+/g, ' '), titles: [...sec.querySelectorAll('strong')].map(s => s.textContent), links: [...sec.querySelectorAll('a')].map(a => [a.getAttribute('href'), a.target, a.rel]), order };
    });
    await evaluate(projectsFake);
    await evaluate(`(() => { window.__invokes = 0; const f = window.supabase.functions; if (f && typeof f.invoke === 'function' && !f.__counted) { const inv = f.invoke.bind(f); f.invoke = (...a) => { window.__invokes++; return inv(...a); }; f.__counted = true; } return true; })()`);
    const me = await evaluate('String(window.__fixtureProfile.id)');
    const pilotQuery = 'Build flood sensors for my street';
    const good = externalRows();
    // Data goes into the page as one escaped string literal, parsed there.
    const UNSAFE = { '<': '\\u003C', '>': '\\u003E', '/': '\\u002F', '\u2028': '\\u2028', '\u2029': '\\u2029' };
    const literal = text => JSON.stringify(String(text)).replace(/[<>/\u2028\u2029]/g, ch => UNSAFE[ch]);
    const setRows = (rows, over = {}) => evaluate(`(() => { Object.assign(window.__hp, { rows: JSON.parse(${literal(JSON.stringify(rows))}), delayMs: 0, error: null, calls: 0 }, JSON.parse(${literal(JSON.stringify(over))})); window.DiscoverExternalPilot.refresh(); return true; })()`);
    // Nothing published yet: nothing shown, no errors.
    await setRows([]);
    await evaluate('window.__errors = []; true');
    o = await discover(pilotQuery); o = await toWays();
    check(!(await pastSection()) && (await evaluate('window.__hp.calls')) === 1 && (await evaluate('window.__errors.length')) === 0, `${name}: nothing published: nothing shown, no errors`);
    const galleries = () => callInPage(function () {
      return [...document.querySelectorAll('.dsc-overlay section[aria-labelledby="dsc-galleries-title"] a')].map(a => [
        a.textContent, a.href, a.target, a.rel,
      ]);
    });
    const galleryLinks = [
      ['Innovation Engine 2025 · 5 projects', 'https://innovation-engine.devpost.com/project-gallery', '_blank', 'noopener noreferrer'],
      ['HarborHack 2026 · 10 projects', 'https://harborhack-2026.devpost.com/project-gallery', '_blank', 'noopener noreferrer'],
    ];
    check(JSON.stringify(await galleries()) === JSON.stringify(galleryLinks),
      `${name}: both Devpost galleries are available with no published projects`);
    await click('[data-dsc-close]');
    // A failed read: nothing shown, no errors.
    await setRows(good, { error: { message: 'permission denied' } });
    o = await discover(pilotQuery); o = await toWays();
    check(!(await pastSection()) && (await evaluate('window.__errors.length')) === 0, `${name}: a failed read shows nothing and raises no error`);
    await click('[data-dsc-close]');
    // A stalled read never holds up native results for long.
    await setRows(good, { delayMs: 10000 });
    o = await discover(pilotQuery);
    const stalledAt = Date.now();
    await click('[data-dsc-next]');
    await waitFor(`/Who could help|Already happening|Start it as a project/i.test(document.querySelector('.dsc-overlay .dsc-body')?.innerText || '') && !/Looking across the community/.test(document.querySelector('.dsc-overlay .dsc-body')?.innerText || '')`, 'native results despite a stalled read', 8000);
    const stalledMs = Date.now() - stalledAt;
    check(stalledMs < 6000 && !(await pastSection()), `${name}: a stalled read doesn't hold up native results (shown in ${stalledMs} ms)`);
    await click('[data-dsc-close]');
    // Published projects appear after native results, from the same search.
    await setRows(good);
    await evaluate(`window.__invokes = 0; window.localStorage.removeItem('discover-external-pilot:v1:${me}'); true`);
    const invokesBefore = 0;
    o = await discover(pilotQuery); o = await toWays();
    const past = await pastSection();
    check(JSON.stringify(await galleries()) === JSON.stringify(galleryLinks),
      `${name}: both Devpost galleries remain available beside published matches`);
    check(!!past && past.titles.includes('TideWatch') && /From CharlestonHacks projects/.test(past.text) && /Built at /.test(past.text) && /shared by their teams/.test(past.text)
      && past.links.some(([href, target, rel]) => href === 'https://devpost.com/software/tidewatch' && target === '_blank' && /noopener/.test(rel)),
      `${name}: a published project: labelled with its event, attributed, with its Devpost link`, JSON.stringify(past));
    check(!!past && !past.titles.includes('Innovation Engine') && !/Innovation Engine/.test(past.text), `${name}: the context-only project is never shown`, JSON.stringify(past?.titles));
    const photos = await callInPage(function () {
      return [...document.querySelectorAll('.dsc-overlay .dsc-past > .xp-art')].map(a => ({ caption: a.querySelector('figcaption')?.textContent || '', alt: a.querySelector('img')?.getAttribute('alt'),
        people: window.EditorialPhotos?.PHOTOS.find(p => p.id === a.dataset.xpPhoto)?.people }));
    });
    check(photos.length === 0, `${name}: published projects do not show unrelated stock imagery`, JSON.stringify(photos));
    const ext = past?.order.indexOf('external') ?? -1;
    check(ext > 0 && past.order.slice(0, ext).some(t => /Who could help|Already happening|Build on|Start it as a project/i.test(t)), `${name}: native results come first`, JSON.stringify(past?.order));
    check((await evaluate('window.__invokes')) === invokesBefore, `${name}: projects add no Gemini request`, `${await evaluate('window.__invokes')}`);
    const tideIndex = good.findIndex(r => r.title === 'TideWatch');
    const tideText = await callInPage(function () { return [...document.querySelectorAll('.dsc-overlay [data-dsc-past]')].find(li => li.querySelector('strong').textContent === 'TideWatch')?.innerText || ''; });
    const tideAsk = await callInPage(function () { return !![...document.querySelectorAll('.dsc-overlay [data-dsc-past]')].find(li => li.querySelector('strong').textContent === 'TideWatch')?.querySelector('[data-dsc-ask-team]'); });
    check(tideIndex === 0 ? (/Open to help · Team: Ana Team/.test(tideText) && tideAsk) : (/Status not given/.test(tideText) && !/Team:/.test(tideText) && !tideAsk),
      `${name}: status, names and Ask the team only as the team chose`, tideText.replace(/\n/g, ' / '));
    await callInPage(function () { document.querySelector('.dsc-overlay [data-dsc-past] [data-dsc-past-feedback="useful"]').click(); return true; });
    const rep = JSON.parse(await evaluate('JSON.stringify(window.DiscoverExternalPilot.report())'));
    check(rep.searches === 1 && rep.shown >= 1 && rep.useful === 1 && rep.geminiRequestsAdded === 0 && Number.isFinite(rep.medianLatencyMs) && rep.log[0].text === pilotQuery,
      `${name}: monitoring on this device: what was shown, latency and feedback`, JSON.stringify(rep).slice(0, 300));
    await click('[data-dsc-close]');
    // Ask the team: names only on request; one contact opens Inbox with an editable first message; several offer a choice.
    const asker = good.map((r, i) => ({ ...r, can_message: r.title === 'TideWatch', team: r.title === 'TideWatch' ? [{ name: 'Ana Team' }] : [], status: r.title === 'TideWatch' ? 'open_to_help' : 'unknown' }));
    await setRows(asker);
    await evaluate(`window.__hp.contacts = [{ member_id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', name: 'Ben Team' }, { member_id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', name: 'Cy <b>Team</b>' }]; window.__hp.contactCalls = []; true`);
    o = await discover(pilotQuery); o = await toWays();
    check((await evaluate('window.__hp.contactCalls.length')) === 0, `${name}: who allows messages is not asked for until Ask the team is pressed`);
    await callInPage(function () { [...document.querySelectorAll('.dsc-overlay [data-dsc-past]')].find(li => li.querySelector('strong').textContent === 'TideWatch').querySelector('[data-dsc-ask-team]').click(); return true; });
    await waitFor(`document.querySelectorAll('.dsc-overlay [data-dsc-ask-one]').length === 2`, 'contact choice', 5000);
    const choice = await callInPage(function () { const b = [...document.querySelectorAll('.dsc-overlay [data-dsc-ask-one]')]; return { labels: b.map(x => x.textContent), focused: document.activeElement === b[0], markup: !!document.querySelector('.dsc-overlay [data-dsc-ask-choices] b') }; });
    check(choice.labels.join('|') === 'Ask Ben Team|Ask Cy <b>Team</b>' && choice.focused && !choice.markup, `${name}: several contacts: a choice, names as text, first focused`, JSON.stringify(choice));
    await evaluate(`(() => { window.__startedWith = null; window.MessagingModule = window.MessagingModule || {}; window.__realStart = window.MessagingModule.startConversationWith; window.__realState = window.MessagingModule.getState;
      window.MessagingModule.startConversationWith = async (id) => { window.__startedWith = id;
        if (window.__failOpen) return null;
        const panel = document.querySelector('#messages-modal #chat-panel') || (() => { const p = document.createElement('div'); p.id = 'chat-panel'; document.querySelector('#messages-modal .modal-content').append(p); return p; })();
        const box = document.createElement('textarea'); box.className = 'message-input'; box.id = 'zz-test-message'; panel.append(box);
        window.MessagingModule.getState = () => ({ activeConversation: { id: 'conv-' + id } });
        return 'conv-' + id; }; return true; })()`);
    await callInPage(function () { document.querySelector('.dsc-overlay [data-dsc-ask-one="0"]').click(); return true; });
    await waitFor(`window.__startedWith === 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' && document.body.dataset.destination === 'inbox'`, 'conversation opened', 5000);
    await waitFor(`document.getElementById('zz-test-message')?.value`, 'first message', 5000);
    const draft = await evaluate(`({ value: document.getElementById('zz-test-message').value, focused: document.activeElement.id === 'zz-test-message' })`);
    check(/^Hi Ben, I found TideWatch in Discover\. I'm working on: “Build flood sensors for my street”\./.test(draft.value) && draft.focused,
      `${name}: Ask opens Inbox with the chosen team member and an editable first message, not sent`, JSON.stringify(draft));
    await evaluate(`document.getElementById('zz-test-message')?.remove(); true`);
    // Opening that conversation fails: nothing goes into another conversation's box.
    await evaluate(`(() => { window.AppNav.go('home'); window.__failOpen = true; window.MessagingModule.getState = () => ({ activeConversation: { id: 'conv-other' } });
      const p = document.querySelector('#messages-modal #chat-panel'); const other = document.createElement('textarea'); other.className = 'message-input'; other.id = 'zz-other'; p.append(other); return true; })()`);
    o = await discover(pilotQuery); o = await toWays();
    await callInPage(function () { [...document.querySelectorAll('.dsc-overlay [data-dsc-past]')].find(li => li.querySelector('strong').textContent === 'TideWatch').querySelector('[data-dsc-ask-team]').click(); return true; });
    await waitFor(`document.querySelectorAll('.dsc-overlay [data-dsc-ask-one]').length === 2`, 'contact choice again', 5000);
    await callInPage(function () { document.querySelector('.dsc-overlay [data-dsc-ask-one="1"]').click(); return true; });
    await waitFor(`window.__startedWith === 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'`, 'failed open', 5000);
    await sleep(800);
    check((await evaluate(`document.getElementById('zz-other').value`)) === '', `${name}: when the conversation fails to open, no draft goes into another conversation`);
    await evaluate(`(() => { document.getElementById('zz-other')?.remove(); window.__failOpen = false; return true; })()`);
    await evaluate(`(() => { if (window.__realStart) window.MessagingModule.startConversationWith = window.__realStart; if (window.__realState) window.MessagingModule.getState = window.__realState; window.AppNav.go('home'); return true; })()`);
    // A crafted response: text escaped, only canonical Devpost links, malformed rows dropped.
    const tide = good.find(r => r.title === 'TideWatch');
    const evil = (over) => ({ ...tide, id: 'eeeeeeee-0000-4000-8000-' + Math.random().toString(16).slice(2, 14).padEnd(12, '0'), ...over });
    await setRows([...good.filter(r => r.title !== 'TideWatch'),
      evil({ title: 'TideWatch <img src=x onerror="window.__pwned=1">', summary: 'Flood sensors <script>window.__pwned=2</script> on every street', team: [{ name: 'Ana <img src=x onerror="window.__pwned=4">' }] }),
      evil({ title: 'Flood sensors evil link', source_url: 'javascript:window.__pwned=3' }),
      evil({ title: 'Flood sensors other host', source_url: 'https://evil.example/software/tidewatch' }),
      evil({ title: 'Flood sensors malformed', built_with: 'not-an-array', summary: ['x'] }),
    ]);
    await evaluate('window.__pwned = 0; window.__errors = []; true');
    o = await discover(pilotQuery); o = await toWays();
    const adv = await pastSection();
    check(!!adv && (await evaluate('window.__pwned')) === 0 && (await evaluate("document.querySelectorAll('.dsc-overlay [data-dsc-external] img, .dsc-overlay [data-dsc-external] script').length")) === 0
      && adv.titles.some(t => t.includes('<img')) && adv.links.every(([href]) => /^https:\/\/(devpost\.com\/software|innovation-engine\.devpost\.com\/submissions)\//.test(href))
      && !/evil link|other host|malformed/.test(adv.text) && (await evaluate('window.__errors.length')) === 0,
      `${name}: a crafted response: text escaped, no script runs, only canonical Devpost links, malformed rows dropped`, JSON.stringify(adv));
    await click('[data-dsc-close]');
    await setRows(good);
    // Unrelated idea: abstains (no section), still logged.
    const searchesBefore = JSON.parse(await evaluate('JSON.stringify(window.DiscoverExternalPilot.report())')).searches;
    o = await discover('Write a fantasy novel'); o = await toWays();
    check(!(await pastSection()) && JSON.parse(await evaluate('JSON.stringify(window.DiscoverExternalPilot.report())')).searches === searchesBefore + 1, `${name}: an unrelated idea shows no projects`);
    await click('[data-dsc-close]');
    await setRows([]);
    // The app keeps the form's fields when it closes; clear them for the next run.
    await evaluate(`(() => { ['project-name','project-description','project-skills'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; }); const i = document.querySelector('${rootSel()} #home-idea-input'); if (i) i.value = ''; document.activeElement?.blur?.(); return true; })()`);

    // Intention first: Listen asks for their words only, with no topic list.
    await callInPage(function (root) { const i = document.querySelector(root + ' #home-idea-input'); i.value = ''; i.form.requestSubmit(); return true; }, rootSel());
    await waitFor(`document.querySelector('.dsc-overlay #dsc-text')`, 'Listen', 5000);
    const listen = await callInPage(function () { const root = document.querySelector('.dsc-overlay'); return { title: root.querySelector('#dsc-title').textContent.trim(), chips: root.querySelectorAll('.dsc-chip, select').length }; });
    check(listen.title === 'What would you like to make possible?' && listen.chips === 0, `${name}: Listen asks in the person’s own words, with no topics to choose`, JSON.stringify(listen));
    // An unusual intention that fits no area: continue without choosing one.
    await callInPage(function () { document.querySelector('#dsc-text').value = 'I want to start a repair café where neighbors fix broken things together'; document.querySelector('.dsc-listen').requestSubmit(); return true; });
    await waitFor(`/what I heard/.test(document.querySelector('.dsc-overlay #dsc-title')?.textContent || '')`, 'Reflect', 5000);
    o = await overlay();
    check(/“I want to start a repair café where neighbors fix broken things together”/.test(o.text) && /No area needed/.test(o.text) && !/Choose a topic/.test(o.text) && /Related areas optional/.test(o.text),
      `${name}: an intention outside every area keeps its exact words and needs no area`, o.text.slice(0, 300));
    // Their own word added as theirs; "Something else" keeps going without an area.
    await callInPage(function () { const f = document.querySelector('[data-dsc-add-word]'); f.querySelector('input').value = 'tool library'; f.requestSubmit(); return true; });
    await sleep(200);
    const words = await callInPage(function () { return [...document.querySelectorAll('[data-dsc-term]')].map(b => b.dataset.dscTerm); });
    check(words.includes('tool') && words.includes('library'), `${name}: the person can add their own words to look for`, JSON.stringify(words));
    await callInPage(function () { document.querySelector('.dsc-areas').open = true; document.querySelector('[data-dsc-no-area]').click(); return true; });
    await sleep(200);
    check(/None of these: fine/.test((await overlay()).text), `${name}: “Something else” is accepted without picking an area`);
    o = await toWays();
    check(o.approaches.length > 0 && o.approaches.some(a => /Start/.test(a)), `${name}: ways in are offered with no area chosen`, JSON.stringify(o.approaches));
    await click('[data-dsc-close]');
    // An intention across several areas keeps all of them, none forced.
    o = await discover('I want to teach kids to read and to cook healthy food');
    const areas = await callInPage(function () { return [...document.querySelectorAll('[data-dsc-theme]')].filter(b => b.getAttribute('aria-checked') === 'true').map(b => b.textContent.trim()); });
    check(['Food and hunger', 'Children and young people', 'Teaching and mentoring', 'Reading and literacy'].every(a => areas.includes(a)), `${name}: an intention spanning several areas keeps them all`, JSON.stringify(areas));
    o = await toWays();
    check(o.approaches.length > 0, `${name}: and continues to ways in`, JSON.stringify(o.approaches));
    await click('[data-dsc-close]');

    // Acceptance: community intelligence, without Gemini. Newcomers to
    // Charleston: what it would take, a team of real members by evidence, a
    // local organization, a gap, a connection request with a note the member
    // approves, and a project started from their own words.
    await evaluate(`(() => {
      const db = window.supabase.__db;
      for (const t of ['endorsements', 'organizations', 'organization_members', 'project_members', 'connections']) db[t] = db[t] || [];
      const person = (id, name, skills) => db.community.push({ id, user_id: 'auth-' + id, name, skills, interests: [], bio: '', is_hidden: false });
      person('nc-olivia', 'Olivia Organizer', ['Community Organizing', 'Event Planning', 'Cooking']);
      person('nc-owen', 'Owen Other', ['Event Planning']);
      person('nc-dana', 'Dana Designer', ['UX Design', 'Figma']);
      person('nc-lena', 'Lena Local', ['Accounting']);
      db.projects.push({ id: 'p-welcome', title: 'Neighbor welcome nights', description: 'Monthly dinners for newcomers', status: 'active', creator_id: 'nc-owen', required_skills: ['Event Planning'], tags: [] });
      db.project_members.push({ id: 'pm-olivia', project_id: 'p-welcome', user_id: 'nc-olivia', role: 'member', left_at: null });
      db.endorsements.push({ id: 'e1', endorsed_community_id: 'nc-olivia', skill: 'Community Organizing' }, { id: 'e2', endorsed_community_id: 'nc-olivia', skill: 'Community Organizing' });
      db.organizations.push({ id: 'org-nc', name: 'Lowcountry Newcomers Network', description: 'Helping newcomers settle in Charleston', industry: 'Nonprofit', status: 'active' });
      db.organization_members.push({ id: 'om1', organization_id: 'org-nc', community_id: 'nc-lena', title: 'Volunteer lead', status: 'active' });
      // Participation without a matching listed skill: one active member of a
      // directly relevant project, plus a former member, a pending one and a
      // member of a finished project, none of whom may be offered.
      person('nc-paul', 'Paul Participant', ['Pottery']);
      person('nc-fran', 'Fran Former', ['Pottery']);
      person('nc-pete', 'Pete Pending', ['Pottery']);
      person('nc-cody', 'Cody Closed', ['Pottery']);
      db.projects.push({ id: 'p-circle', title: 'Newcomer welcome circle', description: 'Helping newcomers find friends', status: 'active', creator_id: 'nc-owen', required_skills: ['Community Outreach'], tags: [] });
      db.projects.push({ id: 'p-coffee', title: 'Newcomer coffee hour', description: 'Welcoming newcomers', status: 'completed', creator_id: 'nc-owen', required_skills: ['Community Outreach'], tags: [] });
      db.project_members.push(
        { id: 'pm-paul', project_id: 'p-circle', user_id: 'nc-paul', role: 'member', left_at: null },
        { id: 'pm-fran', project_id: 'p-circle', user_id: 'nc-fran', role: 'member', left_at: '2026-10-01T00:00:00Z' },
        { id: 'pm-pete', project_id: 'p-circle', user_id: 'nc-pete', role: 'pending', left_at: null },
        { id: 'pm-cody', project_id: 'p-coffee', user_id: 'nc-cody', role: 'member', left_at: null });
      return true;
    })()`);
    const newcomerText = 'I want to coordinate a way to help newcomers to Charleston find their place and start contributing';
    o = await discover(newcomerText);
    check(/What it would take/.test(o.text) && /Outreach and bringing people in/.test(o.text) && /you said “newcomers”/.test(o.text) && /Who it’s for/.test(o.text) && /Newcomers/.test(o.text),
      `${name}: newcomers: Reflect shows what it would take and who it’s for, from their words`, o.text.slice(0, 600));
    o = await toWays();
    const ci = await callInPage(function () {
      const root = document.querySelector('.dsc-overlay');
      const text = (sel) => [...root.querySelectorAll(sel)].map(el => el.innerText.replace(/\s+/g, ' ').trim());
      const top = (sel) => Math.round(root.querySelector(sel)?.getBoundingClientRect().top ?? -1);
      return { title: root.querySelector('#dsc-title').textContent, hero: text('.dsc-hero')[0] || '', team: text('.dsc-person'), orgs: text('.dsc-org'), gaps: text('.dsc-missing li'),
        headings: [...text('.dsc-hero-title'), ...text('.dsc-section > .dsc-h2')], ways: text('.dsc-way > .dsc-h3'), missingGroups: text('.dsc-section .dsc-missing ~ .dsc-h3, .dsc-section > .dsc-h3'),
        order: ['.dsc-hero', '#dsc-team-title', '#dsc-gaps-title', '#dsc-ways-title'].map(top), primary: root.querySelector('.dsc-hero .dsc-primary')?.textContent.trim(),
        idea: root.querySelector('[data-dsc-idea]')?.value, steps: text('.dsc-start-steps li'), invites: text('[data-dsc-invite]'), panels: root.querySelectorAll('.dsc-panel').length };
    });
    await phoneShot(`community-${name}`).catch(() => {});
    for (const [part, sel] of [['help', '#dsc-team-title'], ['missing', '#dsc-gaps-title'], ['ways', '#dsc-ways-title']]) {
      await evaluate(`(() => { const panel = document.querySelector('.dsc-panel'); const head = document.querySelector('.dsc-header')?.offsetHeight || 0; panel.scrollTop += document.querySelector('${sel}').getBoundingClientRect().top - panel.getBoundingClientRect().top - head - 12; return true; })()`);
      await sleep(150);
      await phoneShot(`community-${name}-${part}`).catch(() => {});
    }
    await evaluate(`document.querySelector('.dsc-panel').scrollTop = 0; true`);
    check(ci.title === 'What could happen' && ci.primary === 'Start it as a project' && ci.idea === newcomerText && ci.steps.length >= 3 && !ci.steps.some(s => /Olivia|Lena|Paul/.test(s)),
      `${name}: newcomers: Start it as a project leads, with their idea intact and editable and first steps that name no one`, JSON.stringify([ci.primary, ci.idea, ci.steps]));
    check(JSON.stringify(ci.headings) === JSON.stringify(['Start it as a project', 'Who could help', 'What’s missing so far', 'More ways in', 'Hackathon galleries']) && ci.order.every((y, i) => y >= 0 && (i === 0 || y > ci.order[i - 1])) && ci.panels === 1,
      `${name}: newcomers: the core sections lead and the galleries follow on the same screen`, JSON.stringify([ci.headings, ci.order]));
    check(JSON.stringify(ci.ways) === JSON.stringify(['Find related projects', 'Explore relevant organizations', 'Invite someone found', 'Break it into smaller challenges', 'Explore an alternative approach']),
      `${name}: newcomers: more ways in lists each real path`, JSON.stringify(ci.ways));
    const olivia = ci.team.find(t => /Olivia O\./.test(t)) || '';
    check(/Takes part in “Neighbor welcome nights”/.test(olivia) && /Endorsed for Community Organizing by 2 members/.test(olivia) && !/Could bring/.test(olivia) && !ci.team.some(t => /Dana D\./.test(t)),
      `${name}: newcomers: a real organizer, ranked by participation and endorsements, never a designer`, JSON.stringify(ci.team));
    check(ci.team.some(t => /Lena L\./.test(t) && /Member of Lowcountry Newcomers Network/.test(t)) && ci.orgs.some(t => /Lowcountry Newcomers Network/.test(t) && /Lena L\. \(Volunteer lead\)/.test(t)),
      `${name}: newcomers: local knowledge through a real organization and its member`, JSON.stringify([ci.team, ci.orgs]));
    const paul = ci.team.find(t => /Paul P\./.test(t)) || '';
    check(/^Outreach and bringing people in Paul P\./i.test(paul) && /Takes part in “Newcomer welcome circle”/.test(paul) && !/Lists|Endorsed|Member of/.test(paul) && !ci.gaps.some(g => /Outreach/.test(g)),
      `${name}: newcomers: an active participant in a directly relevant project is offered on that basis alone, shown as participation only`, JSON.stringify([paul, ci.gaps]));
    const overlayText = await evaluate(`document.querySelector('.dsc-overlay').innerText`);
    check(!/Fran|Pete|Cody/.test(overlayText), `${name}: newcomers: former, pending and finished-project members are not offered`, overlayText.slice(0, 1500));
    check(!/\b(agreed|has committed|is available|will help|confirmed)\b/i.test(overlayText), `${name}: newcomers: nobody is presented as having agreed, committed or being available`);
    // Missing: everything is covered here, so only open questions remain, labelled as such.
    check(/Still to find out/.test(overlayText) && /Who would use this first, and what do they need most\?/.test(overlayText) && !/Checked against Innovation Engine/.test(overlayText),
      `${name}: newcomers: nothing is called missing when someone was found for it; open questions stay open`, JSON.stringify(ci.gaps));
    // Invite someone found: opens that person's request note in place; nothing is sent.
    check(ci.invites.includes('Invite Lena L.') && ci.invites.includes('Invite Olivia O.'), `${name}: newcomers: identified people can be invited`, JSON.stringify(ci.invites));
    await click('[data-dsc-invite]', 'Invite Lena L.');
    await waitFor(`[...document.querySelectorAll('.dsc-person')].find(r => /Lena L\./.test(r.innerText))?.querySelector('[data-dsc-note]')`, 'note for Lena', 5000);
    check((await evaluate(`window.supabase.__db.connections.filter(c => c.to_user_id === 'nc-lena').length`)) === 0 && (await evaluate(`document.activeElement?.matches?.('[data-dsc-note]')`)),
      `${name}: newcomers: Invite opens an editable note in place and sends nothing yet`);
    await callInPage(function () { [...document.querySelectorAll('.dsc-person')].find(r => /Lena L\./.test(r.innerText)).querySelector('[data-dsc-cancel]').click(); return true; });
    // Organizations open the existing organization panel.
    check(await evaluate(`!!document.querySelector('[data-dsc-way="organizations"] [data-dsc-org]')`), `${name}: newcomers: a relevant organization can be opened`);
    // Ask to connect: the member sees and edits the note before anything is sent.
    await callInPage(function () { const row = [...document.querySelectorAll('.dsc-person')].find(r => /Olivia O\./.test(r.innerText)); row.querySelector('[data-dsc-connect]').click(); return true; });
    await waitFor(`document.querySelector('.dsc-person [data-dsc-note]')`, 'connection note', 5000);
    const requestsBefore = await evaluate(`window.supabase.__db.connections.filter(c => c.to_user_id === 'nc-olivia').length`);
    const note = await callInPage(function () { const t = document.querySelector('.dsc-person [data-dsc-note]'); t.value = t.value + ' Thank you!'; return t.value; });
    check(requestsBefore === 0 && note.includes(newcomerText) && /help with organizing and coordinating/.test(note), `${name}: newcomers: nothing is sent until the member reviews the note`, note);
    await click('.dsc-person [data-dsc-send]');
    await waitFor(`/Connection request sent/.test([...document.querySelectorAll('.dsc-person')].find(r => /Olivia O\./.test(r.innerText))?.innerText || '')`, 'request sent', 5000);
    const row = await evaluate(`JSON.stringify(window.supabase.__db.connections.filter(c => c.to_user_id === 'nc-olivia').map(c => ({ from: c.from_user_id === window.__fixtureProfile.id, status: c.status, type: c.type, context_type: c.context_type, context_status: c.context_status, reason: c.context_reason })))`);
    check(row === JSON.stringify([{ from: true, status: 'pending', type: 'collaborator', context_type: 'collaboration_concierge', context_status: 'pending', reason: note.replace(/\s+/g, ' ').trim() }]),
      `${name}: newcomers: one pending request with exactly the note they approved`, row);
    check(await evaluate(`window.Discover.readSteps().some(s => s.id === 'person:nc-olivia' && s.action === 'Asked to connect')`), `${name}: newcomers: the request is in Your steps`);
    // Paul: the note names the project he takes part in, not a skill he doesn't list.
    await callInPage(function () { const row = [...document.querySelectorAll('.dsc-person')].find(r => /Paul P\./.test(r.innerText)); row.querySelector('[data-dsc-connect]').click(); return true; });
    await waitFor(`[...document.querySelectorAll('.dsc-person')].find(r => /Paul P\./.test(r.innerText))?.querySelector('[data-dsc-note]')`, 'note for Paul', 5000);
    const paulNote = await evaluate(`[...document.querySelectorAll('.dsc-person')].find(r => /Paul P\./.test(r.innerText)).querySelector('[data-dsc-note]').value`);
    check(/because you take part in “Newcomer welcome circle”/.test(paulNote) && !/you list/.test(paulNote), `${name}: newcomers: the note for a participant names the project, not a skill`, paulNote);
    // A send that fails keeps the member's edited note and lets them retry;
    // pressing Send again while it is in flight sends nothing more.
    const paulEdited = await callInPage(function () { const t = [...document.querySelectorAll('.dsc-person')].find(r => /Paul P\./.test(r.innerText)).querySelector('[data-dsc-note]'); t.value = t.value + ' I edited this myself.'; return t.value; });
    await evaluate(`(() => {
      const from = window.supabase.from.bind(window.supabase);
      window.__failFrom = window.supabase.from;
      window.__failInserts = 0;
      window.supabase.from = (table) => { const api = from(table); if (table === 'connections') api.insert = () => { window.__failInserts += 1; return new Promise(r => setTimeout(() => r({ data: null, error: { code: '08006', message: 'network' } }), 400)); }; return api; };
      return true;
    })()`);
    const inFlight = await callInPage(function () {
      const row = [...document.querySelectorAll('.dsc-person')].find(r => /Paul P\./.test(r.innerText));
      const button = row.querySelector('[data-dsc-send]');
      button.click(); button.click();
      button.disabled = false; button.click(); // even a re-enabled button must not send twice
      return { disabled: row.querySelector('[data-dsc-send]')?.disabled, status: row.querySelector('.dsc-result').textContent };
    });
    await waitFor(`/didn’t go through/.test([...document.querySelectorAll('.dsc-person')].find(r => /Paul P\./.test(r.innerText))?.querySelector('.dsc-result')?.textContent || '')`, 'send failure', 5000);
    const failed = await callInPage(function () {
      const row = [...document.querySelectorAll('.dsc-person')].find(r => /Paul P\./.test(r.innerText));
      const send = row.querySelector('[data-dsc-send]');
      return { note: row.querySelector('[data-dsc-note]')?.value, sendEnabled: !!send && !send.disabled, cancel: !!row.querySelector('[data-dsc-cancel]'), connect: !!row.querySelector('[data-dsc-connect]'), sent: /Connection request sent/.test(row.innerText), inserts: window.__failInserts };
    });
    await evaluate('window.supabase.from = window.__failFrom; true');
    check(failed.inserts === 1 && /Sending/.test(inFlight.status), `${name}: newcomers: pressing Send repeatedly while sending makes one request`, JSON.stringify({ inFlight, inserts: failed.inserts }));
    check(failed.note === paulEdited && failed.sendEnabled && failed.cancel && !failed.sent, `${name}: newcomers: a failed send keeps the edited note and Send request can be pressed again`, JSON.stringify(failed));
    check((await evaluate(`window.supabase.__db.connections.filter(c => c.to_user_id === 'nc-paul').length`)) === 0 && !(await evaluate(`window.Discover.readSteps().some(s => s.id === 'person:nc-paul')`)),
      `${name}: newcomers: a failed send saves nothing and records no step`);
    // The database's unique constraint (23505) is reported as already asked: no new row, no step.
    // (This retry goes through the composer kept open after the failure.)
    await evaluate(`(() => {
      const from = window.supabase.from.bind(window.supabase);
      window.__dupFrom = window.supabase.from;
      window.supabase.from = (table) => { const api = from(table); if (table === 'connections') api.insert = () => Promise.resolve({ data: null, error: { code: '23505' } }); return api; };
      return true;
    })()`);
    await callInPage(function () { [...document.querySelectorAll('.dsc-person')].find(r => /Paul P\./.test(r.innerText)).querySelector('[data-dsc-send]').click(); return true; });
    await waitFor(`/You’ve already asked to connect/.test([...document.querySelectorAll('.dsc-person')].find(r => /Paul P\./.test(r.innerText))?.innerText || '')`, 'already asked', 5000);
    await evaluate('window.supabase.from = window.__dupFrom; true');
    check((await evaluate(`window.supabase.__db.connections.filter(c => c.to_user_id === 'nc-paul').length`)) === 0 && !(await evaluate(`window.Discover.readSteps().some(s => s.id === 'person:nc-paul')`)),
      `${name}: newcomers: a duplicate request is reported as already asked, with nothing new saved`);
    // Start it as a project: the form opens with their words; nothing is created.
    const projectsBefore = await evaluate('window.supabase.__db.projects.length');
    await click('[data-dsc-start-project]');
    await sleep(500);
    const form = await evaluate(`JSON.stringify({ name: document.getElementById('project-name')?.value, description: document.getElementById('project-description')?.value, skills: document.getElementById('project-skills')?.value })`);
    const parsed = JSON.parse(form);
    check(parsed.description.startsWith(newcomerText + '\n\nWho it would help: Newcomers\n\nFirst steps:\n1. ') && !/Olivia|Lena|Paul/.test(parsed.description) && parsed.name === 'Coordinate a way to help newcomers to Charleston find their…' && /community organizing/.test(parsed.skills) && (await evaluate('window.supabase.__db.projects.length')) === projectsBefore,
      `${name}: newcomers: Start it as a project fills the form with their words and creates nothing`, form);
    // Opening the form records nothing: Your steps only hears about a project that exists.
    check(!(await evaluate(`window.Discover.readSteps().some(s => s.aspiration === ${JSON.stringify(newcomerText)} && /Started a project/.test(s.action))`)),
      `${name}: newcomers: opening the project form adds nothing to Your steps`);
    // Cancel: still nothing, and the form is emptied for next time.
    await click('#project-form button[onclick*="hideCreateProjectForm"]');
    await sleep(300);
    check(!(await evaluate(`window.Discover.readSteps().some(s => /Started a project/.test(s.action) && s.aspiration === ${JSON.stringify(newcomerText)})`))
      && (await evaluate(`['project-name','project-description','project-skills'].every(id => !document.getElementById(id).value)`)),
      `${name}: newcomers: Cancel records no step and empties the form`);
    // Escape out of Projects also ends the start: a later, unrelated project is not linked to it.
    await evaluate(`window.closeProjectsModal?.(); true`);
    await sleep(300);
    o = await discover('I want to catalogue rare moss species in vacant lots.');
    o = await toWays();
    await click('.dsc-hero [data-dsc-start-project]');
    await sleep(500);
    await press('Escape');
    await sleep(400);
    await evaluate(`window.openProjectsModal(); true`);
    await sleep(500);
    await evaluate(`window.showCreateProjectForm(); document.getElementById('project-name').value = 'Unrelated garden club'; document.getElementById('project-description').value = 'Something else'; true`);
    await click('#project-form button[type="submit"]');
    await waitFor(`window.supabase.__db.projects.some(p => p.title === 'Unrelated garden club')`, 'unrelated project created', 8000);
    check(!(await evaluate(`window.Discover.readSteps().some(s => /rare moss/.test(s.aspiration) || s.title === 'Unrelated garden club')`)),
      `${name}: after Escape out of Projects, a later unrelated project is not added to Your steps`);
    await evaluate(`window.closeProjectsModal?.(); true`);
    await sleep(300);
    // Left-over text never wins over the idea being started.
    await evaluate(`document.getElementById('project-name').value = 'An old draft'; true`);
    await evaluate(`window.closeProjectsModal?.(); true`);
    await sleep(300);
    o = await discover('I want to model quantum chromodynamics lattice gauge fields.');
    o = await toWays();
    await evaluate(`document.getElementById('project-name').value = 'An old draft'; document.getElementById('project-description').value = 'Old words'; true`);
    await click('.dsc-hero [data-dsc-start-project]');
    await sleep(500);
    const fresh = JSON.parse(await evaluate(`JSON.stringify({ name: document.getElementById('project-name').value, description: document.getElementById('project-description').value })`));
    check(fresh.name === 'Model quantum chromodynamics lattice gauge fields' && fresh.description.startsWith('I want to model quantum chromodynamics lattice gauge fields.'),
      `${name}: Start it as a project names the project from the idea (no "I want to"), over any left-over text`, JSON.stringify(fresh));
    // Create Project: the project exists, with its skills, and only now is it a step, opening the project.
    await evaluate(`document.getElementById('project-skills').value = 'Woodworking, Logistics'; true`);
    await click('#project-form button[type="submit"]');
    await waitFor(`window.supabase.__db.projects.some(p => p.title === 'Model quantum chromodynamics lattice gauge fields')`, 'project created', 8000);
    const made = JSON.parse(await evaluate(`JSON.stringify((() => { const p = window.supabase.__db.projects.find(p => p.title === 'Model quantum chromodynamics lattice gauge fields'); const step = window.Discover.readSteps().find(s => s.entityId === p.id); return { skills: p.required_skills, step }; })())`));
    check(JSON.stringify(made.skills) === '["Woodworking","Logistics"]' && made.step?.kind === 'project' && made.step.action === 'Started a project' && made.step.title === 'Model quantum chromodynamics lattice gauge fields',
      `${name}: Create Project saves the required skills and records the step, linked to the new project`, JSON.stringify(made));
    // The card: the title reads as a line, marked as theirs, with its skills.
    const card = JSON.parse(await evaluate(`JSON.stringify((() => { const h = [...document.querySelectorAll('#projects-list h3')].find(h => h.textContent.includes('Model quantum chromodynamics')); const card = h?.closest('#projects-list > div'); const r = h?.getBoundingClientRect(); return { badge: card?.innerText.includes('YOUR PROJECT'), member: /\bMEMBER\b/.test(card?.innerText || ''), skills: /Woodworking/.test(card?.innerText || ''), width: Math.round(r?.width || 0), cardWidth: Math.round(card?.getBoundingClientRect().width || 0), listScroll: getComputedStyle(document.getElementById('projects-list')).overflowY }; })())`));
    check(card.badge && !card.member && card.skills && card.width >= card.cardWidth * 0.5 && card.listScroll !== 'auto',
      `${name}: the new project card is marked Your project, shows its skills, its title has room, and the list doesn't scroll on its own`, JSON.stringify(card));
    await evaluate(`window.closeProjectsModal?.(); true`);
    await sleep(300);
    // Publish a Community Need, from the Projects dialog: it must be the dialog on top, usable.
    await evaluate(`window.openProjectsModal(); true`);
    await sleep(500);
    await click('#community-need-publish-open');
    await sleep(500);
    const need = await callInPage(function () {
      const d = document.getElementById('community-need-manager');
      const t = document.getElementById('cnm-title');
      const r = t.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + 10, r.top + r.height / 2);
      return { shown: !d.hidden, inert: !!d.closest('[inert]'), hit: hit === t, focused: document.activeElement === t };
    });
    check(need.shown && !need.inert && need.hit && need.focused, `${name}: Publish a Community Need opens on top of Projects and takes taps and focus`, JSON.stringify(need));
    await click('#community-need-manager .cnm-close');
    await sleep(400);
    check(await evaluate(`document.getElementById('community-need-manager').hidden && !document.getElementById('projects-modal').closest('[inert]') && !document.querySelector('#projects-modal .modal-content').closest('[inert]')`),
      `${name}: closing it gives the Projects dialog back`);
    await evaluate(`window.closeProjectsModal?.(); true`);
    await sleep(300);
    // Roles come only from what the idea calls for, in the real flow (areas included).
    const teamOf = () => callInPage(function () { return [...document.querySelectorAll('.dsc-overlay .dsc-person')].map(el => el.innerText.replace(/\s+/g, ' ').trim()); });
    o = await discover('Organize a neighborhood festival');
    o = await toWays();
    const festival = await teamOf();
    check(festival.some(t => /^Organizing and coordinating (Olivia|Owen) O\./i.test(t) && /Event Planning|Community Organizing/.test(t)),
      `${name}: a festival still finds a real organizer`, JSON.stringify(festival));
    o = await discover('Build an app for local food access');
    o = await toWays();
    const foodApp = await teamOf();
    check(!foodApp.some(t => /Olivia|Owen|^Organizing and coordinating/i.test(t)), `${name}: a food access app doesn’t bring in organizers by default`, JSON.stringify(foodApp));
    await click('[data-dsc-close]');
    // Plan the first steps: what done looks like depends only on the member; nobody has agreed.
    o = await discover(newcomerText);
    o = await toWays();
    await click('[data-dsc-plan]');
    await waitFor(`document.querySelector('.mta-overlay [data-ai-key="plan.s1"]')`, 'team plan worksheet', 8000);
    const teamSheet = await evaluate(`(() => { const v = k => document.querySelector('.mta-overlay [data-ai-key="' + k + '"]')?.value || ''; return { done: v('shape.done'), steps: [1,2,3,4,5].map(i => v('plan.s' + i)).filter(Boolean) }; })()`);
    check(teamSheet.done === 'You’ve asked a few people who might help and tried one small first version, whatever they decide.'
      && teamSheet.steps.some(s => /Ask Olivia O\. whether they’d help/.test(s)) && !/\b(agreed|committed|available|confirmed)\b/i.test(JSON.stringify(teamSheet)),
      `${name}: newcomers: the plan's outcome is prospective and nobody is said to have agreed`, JSON.stringify(teamSheet));
    await evaluate('window.MobileTaskAssistance.close(); true');
    await sleep(300);
    // The idea stays editable on the same screen; Look again re-reads it in place.
    o = await discover(newcomerText);
    o = await toWays();
    const edited = newcomerText + ', on a budget in our spare time';
    check(await evaluate(`document.querySelector('[data-dsc-relook]').hidden`), `${name}: newcomers: Look again only appears after an edit`);
    await callInPage(function (value) { const t = document.querySelector('[data-dsc-idea]'); t.value = value; t.dispatchEvent(new Event('input', { bubbles: true })); return true; }, edited);
    await click('[data-dsc-relook]');
    await waitFor(`document.querySelector('[data-dsc-pick="need:Little or no money"]')`, 'missing list for the edited idea', 8000);
    const relook = await callInPage(function () {
      const root = document.querySelector('.dsc-overlay');
      return { idea: root.querySelector('[data-dsc-idea]').value, inferred: [...root.querySelectorAll('.dsc-missing-inferred li')].map(li => li.innerText.replace(/\s+/g, ' ').trim()),
        groups: [...root.querySelectorAll('#dsc-gaps-title ~ .dsc-h3')].map(h => h.textContent), picks: [...root.querySelectorAll('[data-dsc-pick]')].map(b => [b.dataset.dscPick, b.checked]) };
    });
    check(relook.idea === edited && relook.groups.includes('Possible, from your words (not checked)') && relook.inferred.includes('Money or free resources You said “on a budget”') && relook.inferred.includes('More hands to share the work You said “spare time”') && relook.picks.every(([key, on]) => !key.startsWith('need:') || !on),
      `${name}: newcomers: needs read from their words are marked unchecked and are not added unless ticked`, JSON.stringify(relook));
    await evaluate(`(() => { const panel = document.querySelector('.dsc-panel'); const head = document.querySelector('.dsc-header')?.offsetHeight || 0; panel.scrollTop += document.querySelector('#dsc-gaps-title').getBoundingClientRect().top - panel.getBoundingClientRect().top - head - 12; return true; })()`);
    await sleep(150);
    await phoneShot(`community-${name}-gaps-edited`).catch(() => {});
    await click('[data-dsc-pick="need:Little or no money"]');
    const projectsBefore2 = await evaluate('window.supabase.__db.projects.length');
    await click('[data-dsc-way="proposal"] [data-dsc-start-project]');
    await sleep(500);
    const form2 = JSON.parse(await evaluate(`JSON.stringify({ name: document.getElementById('project-name')?.value, description: document.getElementById('project-description')?.value })`));
    check(form2.description.startsWith(edited) && /\n\nStill needed: (.*; )?Money or free resources/.test(form2.description) && !/More hands/.test(form2.description) && (await evaluate('window.supabase.__db.projects.length')) === projectsBefore2,
      `${name}: newcomers: ticked needs go into the proposal, with their edited words, and nothing is created`, JSON.stringify(form2));
    await evaluate(`['project-name','project-description','project-skills'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; }); window.hideCreateProjectForm?.(); window.closeProjectsModal?.(); true`);
    await sleep(300);

    // Gemini ideas (mocked function; nothing reaches a provider).
    await evaluate(`(() => {
      window.DiscoverIntelligence = true; window.__aiCalls = []; window.__aiFail = false;
      try { localStorage.removeItem('discover-ai-consent:v1:' + window.__fixtureProfile.id); } catch (_) {}
      window.supabase.functions = { invoke: async (name, options) => {
        window.__aiCalls.push({ name, body: options.body });
        if (window.__aiFail) return { data: null, error: { message: 'unavailable' } };
        return { data: { source: 'gemini', verified: false, suggestions: {
          reflection: 'It sounds like you want to make fresh food easier to get in your neighborhood.',
          approaches: [
            { title: 'Grow food together', why: 'Gardens turn neighbors into growers.', firstStep: 'List three spots that could host a raised bed.', searchTerms: ['gardening', 'soil testing'] },
            { title: 'Cook and share meals', why: 'Shared cooking builds skills and connections.', firstStep: 'Ask two neighbors about a monthly potluck.', searchTerms: ['potluck planning'] },
          ], searchTerms: ['nutrition'] } }, error: null };
      } };
      return true;
    })()`);
    o = await discover('I want to help people get enough food to eat');
    check(/Get more ideas from Google Gemini\?/.test(o.text) && /Only that sentence is sent/.test(o.text) && /Google may use it to improve its products/.test(o.text) && /don’t include anything sensitive or private/.test(o.text) && (await evaluate('window.__aiCalls.length')) === 0,
      `${name}: Gemini is offered with a plain disclosure, and nothing is sent before the member says yes`);
    await click('[data-dsc-ai-yes]');
    await waitFor(`document.querySelector('.dsc-overlay .dsc-ai-reflection')`, 'Gemini reading', 8000);
    const call = await evaluate('JSON.stringify(window.__aiCalls)');
    check(call === JSON.stringify([{ name: 'discover-intelligence', body: { aspiration: 'I want to help people get enough food to eat', consent: 'discover-ai-v1' } }]),
      `${name}: only the aspiration and the consent version are sent`, call);
    o = await overlay();
    check(/How Gemini understood it/i.test(o.text) && /make fresh food easier/.test(o.text) && /gardening/.test(o.text) && /That’s not what I meant/.test(o.text),
      `${name}: Gemini’s reading is labelled a suggestion, with ideas the member can turn off`, o.text.slice(0, 400));
    o = await toWays();
    const angleCounts = await callInPage(function () { return [...document.querySelectorAll('.dsc-approach')].filter(b => b.querySelector('.dsc-ai-tag')).map(b => b.querySelector('em')?.textContent.trim() || ''); });
    check(o.approaches.includes('Grow food together') && angleCounts.length === 2 && angleCounts.every(t => /^\d+ real listings? fits?$|^No listings fit yet/.test(t)),
      `${name}: Gemini’s angles become ways in, counting only real listings`, JSON.stringify([o.approaches, angleCounts]));
    o = await chooseWay('Grow food together');
    const grow = o.cards.map(c => c.title);
    check(grow.includes('Slow soil testing lab') && grow.includes('Shape this first step') && /A good first step: List three spots/.test(o.text) && /Each listing below is real/.test(o.text),
      `${name}: an angle shows real listings found for it, and its first step`, JSON.stringify(grow));
    await click('[data-dsc-close]');
    // The lighter path (presentation on) skips Reflect, so Gemini is asked
    // about and started from the results screen instead.
    await evaluate(`(() => { try { localStorage.removeItem('discover-ai-consent:v1:' + window.__fixtureProfile.id); } catch (_) {} window.__aiCalls = []; window.ExperiencePresentationV033 = { members: [String(window.__fixtureProfile.id)] }; window.ExperiencePresentation?.apply(); return true; })()`);
    const lightSubmit = text => callInPage(function (root, value) { const input = document.querySelector(root + ' [data-home="goal"] #home-idea-input'); input.value = value; input.form.requestSubmit(); return true; }, rootSel(), text);
    await lightSubmit('I want to help people get enough food to eat');
    await waitFor(`document.querySelector('.dsc-overlay [data-dsc-heard]')`, 'lighter results', 12000);
    await sleep(300);
    o = await overlay();
    check(/Get more ideas from Google Gemini\?/.test(o.text) && /Only that sentence is sent/.test(o.text) && (await evaluate('window.__aiCalls.length')) === 0,
      `${name}: lighter path: the Gemini question is asked on the results screen, and nothing is sent before yes`);
    await click('[data-dsc-ai-yes]');
    await waitFor(`document.querySelector('.dsc-overlay [data-dsc-ai-show]')`, 'Gemini offer on results', 8000);
    const lightCall = await evaluate('JSON.stringify(window.__aiCalls)');
    check(lightCall === JSON.stringify([{ name: 'discover-intelligence', body: { aspiration: 'I want to help people get enough food to eat', consent: 'discover-ai-v1' } }]),
      `${name}: lighter path: after yes, only the aspiration is sent, once`, lightCall);
    await click('[data-dsc-ai-show]');
    await waitFor(`/Idea from Gemini/.test(document.querySelector('.dsc-overlay')?.innerText || '')`, 'Gemini ways', 8000);
    check(true, `${name}: lighter path: Gemini's ideas join the results when the member adds them`);
    await click('[data-dsc-close]');
    // Already said yes: Gemini starts on opening, with no question.
    await lightSubmit('I want to help kids read more books');
    await waitFor(`document.querySelector('.dsc-overlay [data-dsc-heard]')`, 'lighter results', 12000);
    await sleep(300);
    o = await overlay();
    check((await evaluate('window.__aiCalls.length')) === 2 && !/Get more ideas from Google Gemini\?/.test(o.text),
      `${name}: lighter path: with a yes already given, Gemini starts on opening without asking again`, String(await evaluate('window.__aiCalls.length')));
    await click('[data-dsc-close]');
    await evaluate(`(() => { window.ExperiencePresentationV033 = { members: [] }; window.ExperiencePresentation?.apply(); return true; })()`);

    // Unavailable: said plainly; everything else still works.
    await evaluate('window.__aiFail = true; true');
    o = await discover('I want to help kids read more books');
    await waitFor(`/aren’t available right now/.test(document.querySelector('.dsc-overlay')?.innerText || '')`, 'Gemini unavailable note', 8000);
    o = await toWays();
    check(o.approaches[0] === 'Join people already doing this' && !/Idea from Gemini/.test(o.text), `${name}: when Gemini is unavailable Discover works as before`, JSON.stringify(o.approaches));
    await click('[data-dsc-close]');
    // Google overloaded (502 marked retryable): a plain "busy" note, fallback intact.
    await evaluate(`(() => {
      window.__mockInvoke = window.supabase.functions.invoke;
      window.supabase.functions.invoke = async (name, options) => {
        window.__aiCalls.push({ name, body: options.body });
        return { data: null, error: { message: 'Edge Function returned a non-2xx status code', context: new Response(JSON.stringify({ error: 'Unavailable', retryable: true }), { status: 502 }) } };
      };
      return true;
    })()`);
    const busyBefore = await evaluate('window.__aiCalls.length');
    o = await discover('I want to help my neighbors get to medical appointments');
    await waitFor(`/Gemini is busy right now/.test(document.querySelector('.dsc-overlay')?.innerText || '')`, 'busy note', 8000);
    o = await toWays();
    check(/Gemini was busy, so these come from Innovation Engine alone/.test(o.text) && o.approaches.length > 0 && !/Idea from Gemini/.test(o.text) && (await evaluate('window.__aiCalls.length')) === busyBefore + 1,
      `${name}: when Gemini is overloaded it says so once, makes no retry, and Discover still works`, JSON.stringify(o.approaches));
    await click('[data-dsc-close]');
    // A slow answer: the member carries on; Gemini's ideas join Reframe when they arrive.
    await evaluate(`(() => {
      window.__aiFail = false;
      window.supabase.functions.invoke = (name, options) => { window.__aiCalls.push({ name, body: options.body }); return new Promise(resolve => setTimeout(() => resolve(window.__mockInvoke(name, options).then(r => { window.__aiCalls.pop(); return r; })), 2500)); };
      return true;
    })()`);
    const slowBefore = await evaluate('window.__aiCalls.length');
    o = await discover('I want to help people get enough food to eat');
    o = await toWays();
    check(/Gemini is still thinking about other ways in/.test(o.text) && !o.approaches.includes('Grow food together'), `${name}: while Gemini is slow, ways in appear at once with a “still thinking” note`, JSON.stringify(o.approaches));
    // Where the member is and what they've done stays put while Gemini answers.
    const place = await evaluate(`(() => { const panel = document.querySelector('.dsc-panel'); document.querySelector('.dsc-body').dataset.place = 'kept'; panel.scrollTop = 160; return panel.scrollTop; })()`);
    await waitFor(`document.querySelector('.dsc-overlay [data-dsc-ai-show]')`, 'late Gemini note on Reframe', 8000);
    const late = await callInPage(function () {
      const panel = document.querySelector('.dsc-panel');
      return { kept: document.querySelector('.dsc-body')?.dataset.place === 'kept', scroll: panel.scrollTop, text: document.querySelector('[data-dsc-ai-note]')?.innerText,
        approaches: [...document.querySelectorAll('.dsc-overlay .dsc-approach strong')].map(s => s.textContent.trim()) };
    });
    check(late.kept && late.scroll === place && /Gemini has more ideas for this/.test(late.text) && !late.approaches.includes('Grow food together'),
      `${name}: when the slow answer arrives, nothing is redrawn under the member: the note offers the ideas`, JSON.stringify(late));
    await click('[data-dsc-ai-show]');
    await waitFor(`[...document.querySelectorAll('.dsc-overlay .dsc-approach strong')].some(s => s.textContent.trim() === 'Grow food together')`, 'Gemini ideas added', 8000);
    o = await overlay();
    check(!/still thinking|Gemini has more ideas/.test(o.text) && o.approaches.includes('Grow food together') && (await evaluate('window.__aiCalls.length')) === slowBefore + 1,
      `${name}: Add them adds Gemini’s ideas to the list (still one request)`, JSON.stringify(o.approaches));
    await click('[data-dsc-close]');
    // A slow failure only changes the note, too.
    await evaluate('window.__aiFail = true; true');
    o = await discover('I want to help people grow vegetables at home');
    o = await toWays();
    await evaluate(`document.querySelector('.dsc-body').dataset.place = 'kept'; true`);
    await waitFor(`/Gemini (was busy|ideas aren’t available)/.test(document.querySelector('[data-dsc-ai-note]')?.innerText || '')`, 'late Gemini failure note', 8000);
    check(await evaluate(`document.querySelector('.dsc-body')?.dataset.place === 'kept'`), `${name}: a slow failure changes only the note, without redrawing`);
    await evaluate('window.__aiFail = false; true');
    await click('[data-dsc-close]');
    // Gemini answers while the results are still loading: when they appear
    // they offer its ideas instead of losing them.
    await evaluate(`(() => {
      window.supabase.functions.invoke = (name, options) => { window.__aiCalls.push({ name, body: options.body }); return new Promise(resolve => setTimeout(() => resolve(window.__mockInvoke(name, options).then(r => { window.__aiCalls.pop(); return r; })), 800)); };
      const from = window.supabase.from.bind(window.supabase);
      window.__quickFrom = window.supabase.from;
      const slow = (q) => new Proxy(q, { get(t, k) {
        const v = t[k];
        if (k === 'then') return (ok, bad) => new Promise(r => setTimeout(r, 3500)).then(() => v.call(t, ok, bad));
        if (typeof v === 'function') return (...args) => { const out = v.apply(t, args); return out && typeof out === 'object' ? slow(out) : out; };
        return v;
      } });
      window.supabase.from = (table) => (table === 'community' ? slow(from(table)) : from(table));
      return true;
    })()`);
    const midBefore = await evaluate('window.__aiCalls.length');
    o = await discover('I want to help people get enough food to eat');
    await click('[data-dsc-next]');
    await waitFor(`document.querySelector('.dsc-overlay [data-dsc-ai-show]')`, 'Gemini offered once the results load', 12000);
    const mid = await callInPage(function () {
      return { approaches: [...document.querySelectorAll('.dsc-overlay .dsc-approach strong')].map(s => s.textContent.trim()), note: document.querySelector('[data-dsc-ai-note]')?.innerText };
    });
    check(/Gemini has more ideas for this/.test(mid.note) && !mid.approaches.includes('Grow food together'),
      `${name}: an answer that arrives while results load is offered when they appear`, JSON.stringify(mid));
    await evaluate('window.supabase.from = window.__quickFrom; true');
    await click('[data-dsc-ai-show]');
    await waitFor(`[...document.querySelectorAll('.dsc-overlay .dsc-approach strong')].some(s => s.textContent.trim() === 'Grow food together')`, 'Gemini ideas added after loading', 8000);
    check((await evaluate('window.__aiCalls.length')) === midBefore + 1, `${name}: … and Add them adds them, still with one request`);
    await click('[data-dsc-close]');
    await evaluate('window.supabase.functions.invoke = window.__mockInvoke; true');

    // The original intention reaches Gemini exactly as written, with no area.
    await evaluate('window.__aiFail = false; true');
    const exact = 'I want to turn empty lots into places where elders teach woodworking & music';
    o = await discover(exact);
    await waitFor(`document.querySelector('.dsc-overlay .dsc-ai-reflection')`, 'Gemini reading for an unusual intention', 8000);
    const lastBody = await evaluate('JSON.stringify(window.__aiCalls[window.__aiCalls.length - 1].body)');
    check(lastBody === JSON.stringify({ aspiration: exact, consent: 'discover-ai-v1' }), `${name}: Gemini gets the original wording, unchanged, with no category`, lastBody);
    await click('[data-dsc-close]');
    // Turned off: no further requests.
    await evaluate('window.__aiFail = false; true');
    o = await discover('I want to teach coding to teenagers');
    await waitFor(`document.querySelector('.dsc-overlay [data-dsc-ai-stop]')`, 'turn off control', 8000);
    await click('[data-dsc-ai-stop]');
    const before = await evaluate('window.__aiCalls.length');
    await click('[data-dsc-close]');
    o = await discover('I want to start a repair cafe');
    await sleep(600);
    check((await evaluate('window.__aiCalls.length')) === before && /Gemini ideas are off/.test((await overlay()).text), `${name}: turned off, nothing more is sent`);
    await click('[data-dsc-close]');
    // Acceptance: the Charleston aspiration. Designers are never offered for a
    // public-space idea; every card says why; the plan prefills the worksheet.
    await evaluate(`(() => {
      const db = window.supabase.__db;
      const person = (id, name, skills) => db.community.push({ id, user_id: 'auth-' + id, name, skills, interests: [], is_hidden: false });
      person('cd-ux', 'Uma Ux', ['UX Design', 'Figma', 'Prototyping']);
      person('cd-gr', 'Gale Graphic', ['Graphic Design', 'Branding', 'Illustration']);
      person('cd-in', 'Ivy Interior', ['Interior Design', 'Space Planning', 'Public Speaking']);
      person('cd-web', 'Wes Web', ['Web Design', 'CSS', 'Accessibility']);
      person('cd-place', 'Pia Placemaker', ['Placemaking', 'Grant Writing', 'Photography']);
      db.projects.push({ id: 'p-block', title: 'Neighborhood block party network', description: 'Helping streets host gatherings', status: 'open', creator_id: 'm-ana', required_skills: ['Community Events'] });
      try { localStorage.setItem('discover-ai-consent:v1:' + window.__fixtureProfile.id, 'yes'); } catch (_) {}
      window.__aiFail = false;
      window.supabase.functions = { invoke: async (name, options) => {
        window.__aiCalls.push({ name, body: options.body });
        return { data: { source: 'gemini', verified: false, suggestions: {
          reflection: 'It sounds like you want to help Charleston neighbors know and rely on each other.',
          approaches: [
            { title: 'Public Space Activation', why: 'Shared places give neighbors easy reasons to meet.', firstStep: 'Pick one public spot neighbors already pass through.',
              searchTerms: ['placemaking', 'public space programming', 'community events', 'design'],
              plan: { success: 'Neighbors have met at one shared spot and want to do it again.', question: 'Which nearby spot do neighbors already use and feel safe in?',
                steps: ['Walk your area and list three spots people pass through', 'Ask five neighbors which spot they would use', 'Plan one small, free gathering there', 'Ask who would help next time'] } },
            { title: 'Neighbor skill swaps', why: 'People connect when they trade what they know.', firstStep: 'Ask three neighbors what they could teach.',
              searchTerms: ['skill sharing', 'mutual aid'], plan: null },
          ], searchTerms: ['neighborhood gatherings'] } }, error: null };
      } };
      return true;
    })()`);
    const callsBefore = await evaluate('window.__aiCalls.length');
    o = await discover('I want to bring people together to make Charleston a more connected and resilient community');
    await waitFor(`document.querySelector('.dsc-overlay .dsc-ai-reflection')`, 'Charleston reading', 8000);
    o = await toWays();
    check(o.approaches.includes('Public Space Activation'), `${name}: Charleston: Gemini’s Public Space Activation is offered`, JSON.stringify(o.approaches));
    const tag = await callInPage(function () {
      const card = [...document.querySelectorAll('.dsc-approach')].find(b => b.querySelector('strong')?.textContent.trim() === 'Public Space Activation');
      const label = card.querySelector('.dsc-ai-tag');
      const lum = (c) => { const [r, g, b] = c.match(/\d+/g).slice(0, 3).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
      const style = getComputedStyle(label);
      const [a, b] = [lum(style.color), lum(style.backgroundColor)].sort((x, y) => y - x);
      return { ratio: (a + 0.05) / (b + 0.05), narrow: label.getBoundingClientRect().width < card.getBoundingClientRect().width * 0.6 };
    });
    check(tag.narrow && tag.ratio >= 4.5, `${name}: Charleston: the Gemini label is compact and readable (contrast ${tag.ratio.toFixed(1)}:1)`, JSON.stringify(tag));
    o = await chooseWay('Public Space Activation');
    const listings = o.cards.filter(c => c.kind !== 'First move');
    check(!o.cards.some(c => /^(Uma U\.|Gale G\.|Ivy I\.|Wes W\.)$/.test(c.title)), `${name}: Charleston: no designers are suggested for a public-space idea`, JSON.stringify(o.cards.map(c => c.title)));
    check(listings.some(c => c.title === 'Neighborhood block party network' && /Needs “Community Events”/.test(c.why)) && listings.some(c => c.title === 'Pia P.' && /Lists “Placemaking” as a skill/.test(c.why)),
      `${name}: Charleston: directly relevant listings, each saying why`, JSON.stringify(listings));
    check(listings.every(c => c.why), `${name}: Charleston: every listing explains its match`);
    check((await evaluate('window.__aiCalls.length')) === callsBefore + 1, `${name}: Charleston: one Gemini request for the whole flow`);
    const tasksBefore = await evaluate('(window.supabase.__db.project_tasks || []).length');
    await click('.dsc-card [data-dsc-act]', 'Start the first move');
    await waitFor(`document.querySelector('.dsc-overlay #dsc-title')?.textContent === 'Your first move'`, 'first move with the plan', 8000);
    const sheet = await evaluate(`(() => { const o = document.querySelector('.dsc-overlay'); return { text: o.innerText, steps: [...o.querySelectorAll('.dsc-start-steps li')].map(li => li.textContent), tag: !!o.querySelector('.dsc-ai-tag'), worksheet: !!document.querySelector('.mta-overlay') }; })()`);
    check(!sheet.worksheet && sheet.tag && sheet.steps.length === 4 && sheet.text.includes('Start with: Pick one public spot neighbors already pass through.') && !/For “Pick one public spot/.test(sheet.text)
      && sheet.text.includes('Neighbors have met at one shared spot and want to do it again.') && sheet.text.includes('Which nearby spot do neighbors already use and feel safe in?') && !/deadline|due by/i.test(sheet.text),
      `${name}: Charleston: the first move shows Gemini's plan in Discover, labelled: what done looks like, the open question and its 4 steps, no deadline`, JSON.stringify(sheet));
    check((await evaluate('window.__aiCalls.length')) === callsBefore + 1 && (await evaluate('(window.supabase.__db.project_tasks || []).length')) === tasksBefore,
      `${name}: Charleston: no extra Gemini request and nothing saved until the member chooses`);
    await click('[data-dsc-close]');
    await waitFor(`!document.querySelector('.dsc-overlay')`, 'Discover closed after the plan', 5000);
    await sleep(300);

    // Every concept that shapes matching can be reviewed: one beyond the first
    // five, deselected after Show more, stops matching; choices persist.
    await evaluate(`(() => {
      window.supabase.__db.community.push({ id: 'cq-ola', user_id: 'auth-cq-ola', name: 'Ola Quilter', skills: ['Quilting Circles', 'Sewing', 'Knitting'], interests: [], is_hidden: false });
      window.supabase.functions = { invoke: async (name, options) => {
        window.__aiCalls.push({ name, body: options.body });
        return { data: { source: 'gemini', verified: false, suggestions: {
          reflection: 'It sounds like you want neighbors to share crafts and stories.',
          approaches: [
            { title: 'Story circles', why: 'Stories help neighbors see what they share.', firstStep: 'Ask two neighbors to swap one story over coffee.', searchTerms: ['oral history', 'story circles'], plan: null },
            { title: 'Craft nights', why: 'Making things side by side is an easy way to meet.', firstStep: 'Ask three neighbors which craft they would teach.', searchTerms: ['craft workshops'], plan: null },
          ], searchTerms: ['neighborhood gatherings', 'mutual aid', 'tenant organizing', 'intergenerational programs', 'repair cafes', 'quilting circles'] } }, error: null };
      } };
      return true;
    })()`);
    const callsMore = await evaluate('window.__aiCalls.length');
    o = await discover('I want neighbors to share crafts and stories');
    await waitFor(`document.querySelector('.dsc-overlay [data-dsc-ai-more]')`, 'Show more control', 8000);
    const chipsNow = () => callInPage(function () { return [...document.querySelectorAll('[data-dsc-ai-term]')].map(b => ({ t: b.dataset.dscAiTerm, on: b.getAttribute('aria-checked') === 'true' })); });
    const moreState = () => callInPage(function () { const b = document.querySelector('[data-dsc-ai-more]'); return { text: b.textContent.trim(), expanded: b.getAttribute('aria-expanded') }; });
    let chips = await chipsNow();
    let more = await moreState();
    check(chips.length === 5 && !chips.some(c => c.t === 'quilting circles') && more.text === 'Show 4 more' && more.expanded === 'false',
      `${name}: five concepts show by default; a sixth (quilting circles) is behind Show 4 more`, JSON.stringify({ chips, more }));
    o = await toWays();
    if (o.approaches.includes('Find people who could help')) o = await chooseWay('Find people who could help');
    check(o.cards.some(c => c.title === 'Ola Q.' && /Lists “Quilting Circles” as a skill/.test(c.why)), `${name}: a hidden concept still shapes matching until it is turned off`, JSON.stringify(o.cards.map(c => c.title)));
    // Back to Reflect, open the rest, turn the hidden concept off, collapse and reopen.
    while (!/what I heard/.test((await overlay()).title || '')) { await click('[data-dsc-back]'); await sleep(250); }
    await click('[data-dsc-ai-more]');
    more = await moreState();
    chips = await chipsNow();
    check(more.text === 'Show fewer' && more.expanded === 'true' && chips.length === 9 && chips.every(c => c.on) && chips.findIndex(c => c.t === 'quilting circles') === 5, `${name}: Show more reveals every concept`, JSON.stringify({ chips, more }));
    await click('[data-dsc-ai-term="quilting circles"]');
    await click('[data-dsc-ai-more]');
    await click('[data-dsc-ai-more]');
    chips = await chipsNow();
    check(chips.find(c => c.t === 'quilting circles')?.on === false && chips.filter(c => c.on).length === 8, `${name}: a deselection survives Show fewer and Show more`, JSON.stringify(chips));
    o = await toWays();
    let olaAfter = false;
    if (o.approaches.includes('Find people who could help')) { o = await chooseWay('Find people who could help'); olaAfter = o.cards.some(c => c.title === 'Ola Q.'); }
    check(!olaAfter, `${name}: turning off a concept beyond the first five removes the match it alone supported`, JSON.stringify(o.cards?.map(c => c.title) || o.approaches));
    check((await evaluate('window.__aiCalls.length')) === callsMore + 1, `${name}: still one Gemini request`);
    await click('[data-dsc-close]');
    await evaluate('window.DiscoverIntelligence = false; true');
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
  console.log(`\n${failed.length ? '❌' : '✅'} ${results.length - failed.length}/${results.length} Discover checks passed. Screenshots: ${outDir}`);
  process.exit(failed.length ? 1 : 0);
}
