// Both user JWTs stay server-side after ingress. No cookies, redirects or logs.
const near = 'https://unndeygygkgodmmdnlup.supabase.co';
const uuid = (value) => typeof value === 'string' &&
  /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
function requireTrue(value) {
  if (!value) throw new Error('denied');
}
function response(data, status) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
}

export function verifier({ ie, anon, service, nearPublic }, send = fetch) {
  async function call(url, key, token, payload) {
    requireTrue(key && token);
    const res = await send(url, {
      redirect: 'error', method: payload ? 'POST' : 'GET',
      headers: { apikey: key, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload), signal: AbortSignal.timeout(5000),
    });
    requireTrue(res.ok);
    return res.json();
  }

  async function session(origin, key, token) {
    requireTrue(typeof token === 'string' && /^[\w-]+\.[\w-]+\.[\w-]+$/.test(token));
    // Auth verifies the exact token before its session claim is used.
    const user = await call(origin + '/auth/v1/user', key, token);
    const part = token.split('.')[1].replaceAll('-', '+').replaceAll('_', '/');
    const claims = JSON.parse(atob(part.padEnd(Math.ceil(part.length / 4) * 4, '=')));
    requireTrue(uuid(user.id) && user.is_anonymous === false && claims.sub === user.id &&
      claims.iss === origin + '/auth/v1' && claims.role === 'authenticated' &&
      claims.aud === 'authenticated' && uuid(claims.session_id) &&
      Number.isInteger(claims.exp) && claims.exp > Date.now() / 1000);
    return claims;
  }

  return async (req) => {
    try {
      requireTrue(req.method === 'POST' && ie === 'https://mqbsjlgnsirqsmfnreqd.supabase.co');
      const body = await req.json();
      requireTrue(Object.keys(body).every(k => ['intent', 'ticket'].includes(k)) &&
        (!('ticket' in body) || uuid(body.ticket)) &&
        ['confirm', 'enable_view', 'enable_appearance', 'read'].includes(body.intent));
      const ieToken = req.headers.get('authorization')?.match(/^Bearer (\S+)$/)?.[1];
      const nearToken = req.headers.get('x-nearify-authorization')?.match(/^Bearer (\S+)$/)?.[1];
      const [a, b] = await Promise.all([session(ie, anon, ieToken), session(near, nearPublic, nearToken)]);
      async function snapshot() {
        const data = await call(near + '/rest/v1/rpc/clubhouse_session_proof', nearPublic, nearToken, {});
        requireTrue(uuid(data.profile) && uuid(data.stamp) && uuid(data.salt) &&
          Array.isArray(data.peers) && data.peers.every(x => typeof x === 'string' && /^[a-f0-9]{64}$/.test(x)));
        return data;
      }
      const proof = await snapshot();
      const versions = [];
      if (body.intent === 'read' && body.ticket) {
        const fresh = await snapshot();
        requireTrue(fresh.profile === proof.profile && fresh.stamp === proof.stamp && fresh.salt !== proof.salt);
        for (const { salt, peers } of [proof, fresh]) versions.push({ salt, peers });
      }
      requireTrue(Math.min(a.exp, b.exp) > Date.now() / 1000);
      const result = await call(ie + '/rest/v1/rpc/clubhouse_dual_step', service, service, {
        actor_id: a.sub, ie_sid: a.session_id, near_sid: b.session_id,
        profile_id: proof.profile, version_id: proof.stamp,
        peer_versions: versions,
        intent: body.intent, ticket: body.ticket ?? null,
      });
      if (!body.ticket) {
        requireTrue(uuid(result.ticket));
        return response({ ticket: result.ticket }, 200);
      }
      requireTrue(body.intent === 'read' ? Array.isArray(result) && result.every(uuid) : result === true);
      return response(result, 200);
    } catch {
      return response(null, 403);
    }
  };
}
