// Notice when the server has ended this tab's session.
//
// Signing out everywhere (or in another tab) revokes the session on the
// server, but a tab that is still open keeps its copy and gets 401 from every
// request: the app looks signed in while lists come back empty. Supabase only
// notices on its next token refresh, which can be most of an hour away.
//
// guardFetch wraps the client's fetch: a 401 from the data API asks
// checkSession whether the session is still good. If the server says it isn't,
// the tab signs out locally, which fires SIGNED_OUT (auth.js shows the sign-in
// screen), and then onEnded runs so the screen can say why.

const DATA_API = /\/(rest|storage|functions)\/v1\//;

export function guardFetch(baseFetch, onUnauthorized) {
  return async (input, init) => {
    const response = await baseFetch(input, init);
    if (response.status === 401) {
      const url = typeof input === 'string' ? input : input?.url || String(input);
      if (DATA_API.test(url)) {
        // Never delay or fail the caller's request for this.
        Promise.resolve().then(onUnauthorized).catch(() => {});
      }
    }
    return response;
  };
}

// The auth server's answers that mean "this session is gone" (not a network
// problem, which is left for the client's own retries).
function sessionEnded(error) {
  if (!error) return false;
  if (error.name === 'AuthRetryableFetchError') return false;
  return error.status === 401 || error.status === 403
    || ['session_not_found', 'bad_jwt', 'refresh_token_not_found', 'user_not_found'].includes(error.code);
}

export function createSessionCheck(getClient, { minIntervalMs = 30000, now = () => Date.now(), onEnded = () => {} } = {}) {
  let lastCheck = -Infinity;
  let running = null;
  return function checkSession() {
    if (running) return running;
    if (now() - lastCheck < minIntervalMs) return Promise.resolve('throttled');
    lastCheck = now();
    running = (async () => {
      const client = getClient();
      if (!client?.auth) return 'no-client';
      const { data } = await client.auth.getSession();
      // A signed-out visitor's 401s are about what they may read, not a session.
      if (!data?.session) return 'signed-out';
      const { error } = await client.auth.getUser();
      if (!error) return 'ok';
      // The client may already have cleared the session and fired SIGNED_OUT.
      if (error.name !== 'AuthSessionMissingError') {
        if (!sessionEnded(error)) return 'unknown';
        await client.auth.signOut({ scope: 'local' });
      }
      // After SIGNED_OUT, so the explanation lands on the sign-in screen.
      onEnded();
      return 'ended';
    })().finally(() => { running = null; });
    return running;
  };
}
