#!/usr/bin/env node
// Run the real auth bridge with controlled Supabase completions and event timers.
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const source = fs.readFileSync(require('node:path').join(__dirname, '../../auth.js'), 'utf8');
const gate = fs.readFileSync(require('node:path').join(__dirname, '../../assets/js/boot-gate.js'), 'utf8');
const flush = () => new Promise(resolve => setImmediate(resolve));
function harness() {
  const timers = [], events = [], listeners = {}, elements = {};
  let callback, session, request, release;
  const document = { body: { style: {} }, querySelector() {}, getElementById(id) {
    const classes = new Set();
    return elements[id] ||= { style: {}, dataset: {}, classList: {
      add: k => classes.add(k), remove: k => classes.delete(k), contains: k => classes.has(k)
    }, addEventListener() {} };
  }};
  const parent = { postMessage(msg) { if (msg.type === 'REQUEST') request = msg; } };
  const wait = () => new Promise(resolve => { release = resolve; });
  const auth = {
    onAuthStateChange(fn) { callback = fn; return { data: {} }; },
    async setSession({access_token: token}) {
      if (token === 'slow') await wait();
      if (token === 'fail') return { error: Error('failed') };
      session = { user: { id: token, email: token + '@example.test' } };
      callback('SIGNED_IN', session);
      return { data: {session} };
    },
    async getUser() {
      const user = session.user;
      if (user.id === 'validate') await wait();
      return {data: {user}};
    },
    async stopAutoRefresh() {},
    async signOut() { session = null; callback('SIGNED_OUT', null); return {}; },
  };
  const window = {parent, location: new URL('https://deckerd451.github.io/innovation-engine/'),
    async refreshProfilePhotoUrl(profile) { if (profile.id === 'photo') await wait(); },
    BuildspaceProfileColumns:{own:'id,user_id'}, addEventListener(type, fn) { listeners[type] = fn; },
    dispatchEvent(e) { listeners[e.type]?.(e); events.push([e.type, e.detail?.user?.id]); },
    supabase: { auth, async rpc() {
      if (session.user.id === 'claim') { await wait(); return { data: 'old-link' }; }
      return {};
    }, from() { return {
      select() { return this; }, eq(key, id) { this.id = id; return this; },
      async limit() {
        if (this.id === 'claim') return { data: [] };
        if (this.id === 'error') { await wait(); throw Error('old failure'); }
        if (this.id === 'profile') await wait();
        return {data: [{ user_id: this.id, name: this.id, id: this.id }]};
      }
    }; } }
  };
  vm.runInNewContext(gate + "\n" + source, {window, document, URL, crypto:require('node:crypto').webcrypto,
    CustomEvent: class { constructor(type, opts) { this.type = type; this.detail = opts?.detail; } },
    console: { log(){}, warn(){}, error(){} }, clearTimeout(){},
    setTimeout(fn,ms) { timers.push({fn,ms}); return timers.length; }});
  window.setupLoginDOM();
  window.initLoginSystem();
  return { window, events, get stored() { return session; }, async send(token) {
    if (token === 'logout') await auth.signOut();
    else listeners.message({ origin:'https://charlestonhacks.com', source:parent, data: {
      ...request, type: token ? 'SESSION' : 'AUTH_REQUIRED', tokens:{access_token:token, refresh_token:'test'}
    }});
    await flush();
  }, async release() { assert.ok(release); release(); await flush(); },
  async tick(ms) { for (const t of timers.filter(t => t.ms === ms && !t.done)) { t.done = true; t.fn(); await flush(); } },
  visible() { return !elements['main-content'].classList.contains('hidden'); }};
}
(async () => {
  let failed = 0;
  const delayed = ['profile','validate','slow','claim','photo','error'];
  for (const phase of [...delayed,'queued','timer','published']) {
    for (const next of [null,'logout','fail','bob']) {
      const h = harness();
      await flush();
      await h.send(phase);
      if (phase !== 'timer') await h.tick(100);
      if (phase === 'published') { await h.tick(50); await h.tick(10); }
      h.events.length = 0;
      await h.send(next);
      if (delayed.includes(phase)) await h.release();
      for (const ms of [50,100,10]) await h.tick(ms);
      const expected = next === 'bob' ? next : null;
      const state = [h.window.currentAuthUser?.id ?? null, h.window.currentUserProfile?.user_id ?? null,
        h.visible(), h.events.filter(([,id]) => id && id !== expected)];
      try {
        assert.deepEqual(state,[expected,expected,!!expected,[]]);
        assert.equal(h.window.appReady.user?.id ?? null, expected);
        assert.equal(h.stored?.user.id ?? null, expected);
        assert.equal(h.window.__claimedCommunityId ?? null, null);
        if (expected) assert.ok(h.events.some(([type,id]) => type === 'profile-loaded' && id === expected));
      } catch (error) { console.error(error.message); failed++; console.log('FAIL',phase,next,JSON.stringify(state)); }
    }
  }
  const h = harness();
  await flush();
  await h.send('alice');
  const calls = [];
  h.window.bootGate.on('AUTH_READY', ({user}) => calls.push(user?.id));
  const pending = h.window.bootGate.whenAuthenticated(user => calls.push(user.id));
  await h.send('logout');
  await pending;
  await h.tick(0);
  assert.deepEqual(calls, [], 'no late readiness callbacks after sign-out');
  h.window.dispatchEvent({type:'authenticated-user',detail:{user:{id:'alice'}}});
  assert.equal(h.window.appReady.user, null, 'replayed event cannot reopen boot gate');
  const delayedLogout = harness();
  await flush();
  await delayedLogout.send('profile');
  await delayedLogout.tick(100);
  const auth = delayedLogout.window.supabase.auth;
  const signOut = auth.signOut;
  let finish;
  auth.signOut = async () => {
    await new Promise(resolve => { finish = resolve; });
    return signOut();
  };
  const logout = delayedLogout.window.handleLogout();
  await delayedLogout.release();
  await delayedLogout.tick(10);
  assert.equal(delayedLogout.visible(), false, 'hide while sign-out is pending');
  assert.equal(delayedLogout.window.currentUserProfile, null);
  assert.ok(!delayedLogout.events.some(([type]) => type === 'profile-loaded'));
  finish();
  await logout;

  const refresh = harness();
  await flush();
  await refresh.send('alice');
  for (const ms of [50,100,10]) await refresh.tick(ms);
  await refresh.send('alice');
  assert.equal(refresh.visible(), true);
  assert.equal(refresh.window.currentUserProfile.user_id, 'alice');
  assert.equal(refresh.events.filter(([type]) => type === 'authenticated-user').length, 1);
  console.log('36 cases plus delayed boot gate checks, failures:',failed);
  process.exitCode = failed ? 1 : 0;
})().catch(e => { console.error(e); process.exitCode = 1; });
