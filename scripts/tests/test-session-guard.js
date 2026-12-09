#!/usr/bin/env node
// A tab whose session was ended on the server (signed out everywhere, or in
// another tab) kept polling with it and got 401 every minute while looking
// signed in. session-guard.js notices and signs the tab out.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');

function fakeClient({ session = { access_token: 't' }, userError = null } = {}) {
  const calls = { getUser: 0, signOut: [] };
  return {
    calls,
    auth: {
      getSession: async () => ({ data: { session }, error: null }),
      getUser: async () => { calls.getUser++; return userError ? { data: { user: null }, error: userError } : { data: { user: { id: 'u' } }, error: null }; },
      signOut: async (options) => { calls.signOut.push(options); return { error: null }; },
    },
  };
}

(async () => {
  const { guardFetch, createSessionCheck } = await import(path.join(root, 'assets/js/session-guard.js'));
  const tick = () => new Promise(resolve => setTimeout(resolve, 0));

  // guardFetch: only a 401 from the data API asks for a check; the response is untouched.
  {
    let asked = 0;
    const responses = { rest: { status: 401 }, auth: { status: 401 }, ok: { status: 200 } };
    const wrapped = guardFetch(async (url) => responses[url.split(':')[0]], () => { asked++; });
    assert.equal(await wrapped('rest:https://x.supabase.co/rest/v1/conversations?select=*'), responses.rest);
    await wrapped('auth:https://x.supabase.co/auth/v1/token?grant_type=refresh_token');
    await wrapped('ok:https://x.supabase.co/rest/v1/community');
    await tick();
    assert.equal(asked, 1, 'only the data API 401 triggers a session check');

    const failing = guardFetch(async () => ({ status: 401 }), () => { throw new Error('boom'); });
    assert.equal((await failing('https://x.supabase.co/storage/v1/object')).status, 401, 'a failing check never breaks the request');
    await tick();
  }

  // A session the server ended: sign out locally (fires SIGNED_OUT) and say why.
  {
    let ended = 0;
    const client = fakeClient({ userError: { status: 403, code: 'session_not_found', message: 'Session not found' } });
    const check = createSessionCheck(() => client, { onEnded: () => { ended++; assert.equal(client.calls.signOut.length, 1, 'explains after signing out'); } });
    assert.equal(await check(), 'ended');
    assert.deepEqual(client.calls.signOut, [{ scope: 'local' }], 'signs out this tab only');
    assert.equal(ended, 1);
  }

  // The client already cleared the session (refresh token gone): just explain.
  {
    let ended = 0;
    const client = fakeClient({ userError: { name: 'AuthSessionMissingError', status: 400, message: 'Auth session missing!' } });
    assert.equal(await createSessionCheck(() => client, { onEnded: () => { ended++; } })(), 'ended');
    assert.deepEqual(client.calls.signOut, []);
    assert.equal(ended, 1);
  }

  // A good session, a signed-out visitor, or a network failure: leave it alone.
  for (const [label, client, expected] of [
    ['valid session', fakeClient(), 'ok'],
    ['signed-out visitor', fakeClient({ session: null }), 'signed-out'],
    ['network failure', fakeClient({ userError: { name: 'AuthRetryableFetchError', status: 0, message: 'Failed to fetch' } }), 'unknown'],
  ]) {
    assert.equal(await createSessionCheck(() => client)(), expected, label);
    assert.deepEqual(client.calls.signOut, [], `${label}: no sign-out`);
  }

  // One check at a time, and at most one every 30 seconds.
  {
    let time = 0;
    const client = fakeClient();
    const check = createSessionCheck(() => client, { now: () => time });
    const [a, b] = await Promise.all([check(), check()]);
    assert.deepEqual([a, b], ['ok', 'ok']);
    assert.equal(client.calls.getUser, 1, 'concurrent 401s share one check');
    time = 10000;
    assert.equal(await check(), 'throttled');
    time = 31000;
    assert.equal(await check(), 'ok');
    assert.equal(client.calls.getUser, 2);
  }

  // Wiring: the real client uses the guard, and the sign-in screen explains.
  const client = fs.readFileSync(path.join(root, 'assets/js/supabaseClient.js'), 'utf8');
  assert.match(client, /import \{ guardFetch, createSessionCheck \} from "\.\/session-guard\.js"/);
  assert.match(client, /fetch: guardFetch\(/);
  assert.match(client, /onEnded: \(\) => window\.dispatchEvent\(new CustomEvent\("ie-session-ended"\)\)/);
  const auth = fs.readFileSync(path.join(root, 'auth.js'), 'utf8');
  assert.match(auth, /addEventListener\("ie-session-ended", \(\) => \{\s*showAuthError\("You were signed out\. Please sign in again\."\);/);

  console.log('session guard: ok');
})().catch(error => { console.error(error); process.exit(1); });
