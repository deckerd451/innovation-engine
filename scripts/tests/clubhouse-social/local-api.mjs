#!/usr/bin/env node
// LOCAL SMOKE ONLY: a tiny stand-in for the Data API and Auth logout, over a
// scratch Postgres with auth stand-ins (see integration.mjs, DRIVER=psql).
// Runs each RPC as role authenticated with the caller's JWT claims, like
// PostgREST. Tokens are unsigned test tokens: never expose this anywhere.
// CI uses the real local Supabase stack instead.
import http from 'node:http';
import { execFile } from 'node:child_process';

const DB = process.env.DB_URL;
const PORT = Number(process.env.PORT || 54399);
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const lit = (v) => (v === null || v === undefined ? 'NULL' : typeof v === 'boolean' || typeof v === 'number' ? String(v) : q(v));
const claims = (req) => { try { return JSON.parse(Buffer.from((req.headers.authorization || '').split(' ')[1].split('.')[1], 'base64url').toString()); } catch { return null; } };
const run = (sql) => new Promise((resolve) => execFile('psql', [DB, '-X', '-At', '-q', '-v', 'ON_ERROR_STOP=1', '-c', sql], (err, out, errOut) => resolve({ err: err ? String(errOut || err.message) : null, out: String(out).trim().split('\n').pop() })));
const send = (res, status, body, extra = {}) => { res.writeHead(status, { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'content-type': 'application/json', ...extra }); res.end(body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body)); };

http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') return send(res, 204);
  const url = new URL(req.url, 'http://x');
  let body = ''; for await (const c of req) body += c;
  const c = claims(req);
  const as = c && c.sub ? `SELECT set_config('t.uid', ${q(c.sub)}, false), set_config('t.sid', ${q(c.session_id || '')}, false); SET ROLE authenticated;` : `SELECT set_config('t.uid', '', false); SET ROLE anon;`;
  let m;
  if ((m = url.pathname.match(/^\/rest\/v1\/rpc\/([a-z_]+)$/)) && req.method === 'POST') {
    const args = body ? JSON.parse(body) : {};
    const exists = await run(`SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = ${q(m[1])}`);
    if (exists.out === '0') return send(res, 404, { code: 'PGRST202', message: 'Could not find the function' });
    const r = await run(`${as} SELECT public.${m[1]}(${Object.entries(args).map(([k, v]) => `${k} => ${lit(v)}`).join(', ')});`);
    if (r.err) {
      const code = (r.err.match(/ERROR:\s+(\w+)?/) || [])[0];
      const status = /permission denied|member profile|only/i.test(r.err) ? 403 : /Invalid/.test(r.err) ? 400 : 500;
      return send(res, status, { code: status === 403 ? '42501' : status === 400 ? '22023' : 'XX000', message: r.err.slice(0, 200), hint: code });
    }
    return r.out === '' ? send(res, 204) : send(res, 200, r.out);
  }
  if (url.pathname === '/rest/v1/community' && req.method === 'GET') {
    const uid = (url.searchParams.get('user_id') || '').replace(/^eq\./, '');
    const r = await run(`${as} SELECT coalesce((SELECT row_to_json(x) FROM (SELECT name, is_disabled FROM public.community WHERE user_id = ${q(uid)}) x)::text, '')`);
    if (r.err || !r.out) return send(res, 406, { code: 'PGRST116', message: 'no rows' });
    return send(res, 200, r.out);
  }
  if (url.pathname === '/auth/v1/logout') {
    if (c && c.session_id) await run(`UPDATE auth.sessions SET not_after = now() - interval '1 second' WHERE id = ${q(c.session_id)}`);
    return send(res, 204);
  }
  if (url.pathname === '/auth/v1/user' && c) return send(res, 200, { id: c.sub, aud: 'authenticated', role: 'authenticated' });
  return send(res, 404, { code: 'PGRST205', message: 'not here' });
}).listen(PORT, '127.0.0.1', () => console.log(`local-api on ${PORT}`));
