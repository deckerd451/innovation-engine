#!/usr/bin/env node
// Clubhouse presence + social: EGRESS AND DELIVERY MEASUREMENTS on a THROWAWAY
// LOCAL SUPABASE STACK (CI only). Simulates N visible members doing exactly
// what the browser does:
//   * clubhouse_social_sync every 10 s, or every 3 s while a conversation is
//     going on in their room (a message in the last 60 s and others present),
//     with p_known (unchanged answers stay small) and p_after (cursor);
//   * after sending, an immediate sync.
// Scenarios per N in LOAD_SIZES (default 10,25,50):
//   quiet:         members spread over the 7 rooms, nobody talking;
//   conversation:  members spread over the 7 rooms and, in every room with
//                  two or more people, one random member says something every
//                  ROOM_MESSAGE_EVERY_MS (default 4 s) — sustained, busy talk.
// Measures response bytes (body + headers, and body gzipped), request counts,
// latency, refusals, and delivery (every message reached everyone in its room,
// and how fast). Writes REPORT (JSON) and prints a table.
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const API = process.env.API_URL.replace(/\/$/, '');
const ANON = process.env.ANON_KEY; const SERVICE = process.env.SERVICE_ROLE_KEY; const DB = process.env.DB_URL;
for (const u of [API, DB]) {
  const host = new URL(u.replace(/^postgres(ql)?:/, 'http:')).hostname;
  if (!['127.0.0.1', 'localhost', '::1', '[::1]'].includes(host)) throw new Error(`refusing non-local address ${host}`);
}
const SIZES = (process.env.LOAD_SIZES || '10,25,50').split(',').map(Number);
const QUIET_S = Number(process.env.QUIET_SECONDS || 90);
const TALK_S = Number(process.env.TALK_SECONDS || 120);
const EVERY = Number(process.env.ROOM_MESSAGE_EVERY_MS || 4000);
const ROOMS = ['porch', 'lobby', 'lounge', 'workshop', 'sandbox', 'roof', 'cellar'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const psql = (sql) => execFileSync('psql', [DB, '-X', '-At', '-q', '-v', 'ON_ERROR_STOP=1', '-c', sql], { encoding: 'utf8' }).trim();

async function http(path, token, body) {
  const t0 = performance.now();
  const res = await fetch(`${API}${path}`, { method: 'POST', headers: { apikey: ANON, authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const text = await res.text();
  let headerBytes = `HTTP/1.1 ${res.status} ${res.statusText}\r\n`.length + 2;
  res.headers.forEach((v, k) => { headerBytes += k.length + v.length + 4; });
  let json = null; try { json = JSON.parse(text); } catch { /* */ }
  return { status: res.status, json, text, ms: performance.now() - t0, body: Buffer.byteLength(text), gz: text ? gzipSync(text).length : 0, headers: headerBytes, sent: Buffer.byteLength(JSON.stringify(body)) };
}
async function member(i) {
  const email = `load-${i}-${randomUUID().slice(0, 8)}@example.test`; const password = randomUUID();
  const u = await fetch(`${API}/auth/v1/admin/users`, { method: 'POST', headers: { apikey: SERVICE, authorization: `Bearer ${SERVICE}`, 'content-type': 'application/json' }, body: JSON.stringify({ email, password, email_confirm: true }) }).then((r) => r.json());
  psql(`INSERT INTO public.community (user_id, name, onboarding_completed, profile_completed) VALUES ('${u.id}', 'Load Member ${String(i).padStart(2, '0')} ${'x'.repeat(i % 12)}', true, true)`);
  const t = await fetch(`${API}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: ANON, 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) }).then((r) => r.json());
  return { i, token: t.access_token };
}

async function scenario(members, seconds, talking) {
  psql('DELETE FROM private.clubhouse_presence; DELETE FROM private.clubhouse_social_messages');
  const n = members.length;
  const stats = { syncs: 0, sends: 0, body: 0, gz: 0, headers: 0, upload: 0, ms: [], refusals: {}, errors: 0, delivered: 0, expected: 0, lat: [] };
  const sentAt = new Map(); // message id -> { t, room, expected:Set }
  const clients = members.map((m, k) => ({ ...m, room: ROOMS[k % ROOMS.length], session: randomUUID(), tag: null, cursor: null, lastMsg: -Infinity, others: 0, entered: 0 }));
  const tally = (r) => { stats.body += r.body; stats.gz += r.gz; stats.headers += r.headers; stats.upload += r.sent; stats.ms.push(r.ms); if (r.status >= 300) stats.errors += 1; };
  const inRoom = (room) => clients.filter((c) => c.room === room && c.entered);
  let stop = false;
  async function sync(c) {
    const r = await http('/rest/v1/rpc/clubhouse_social_sync', c.token, { p_session: c.session, p_room: c.room, p_known: c.tag, p_after: c.cursor });
    stats.syncs += 1; tally(r);
    if (!r.json || r.json.ok !== true) { const why = r.json?.reason || `http${r.status}`; stats.refusals[why] = (stats.refusals[why] || 0) + 1; return; }
    if (!c.entered) c.entered = Date.now();
    c.tag = r.json.tag;
    if (!r.json.unchanged) c.others = (r.json.people || []).length - 1;
    const s = r.json.social || {};
    if (Number.isSafeInteger(s.cursor)) c.cursor = s.cursor;
    for (const m of s.messages || []) {
      if (!m.you) c.lastMsg = Date.now();
      const rec = sentAt.get(m.id);
      if (rec && !m.you && rec.expected.has(c.i) && !rec.got.has(c.i)) { rec.got.add(c.i); stats.delivered += 1; stats.lat.push(Date.now() - rec.t); }
    }
    if (s.active) c.lastMsg = Math.max(c.lastMsg, Date.now() - 1);
  }
  async function loop(c) {
    await sleep(Math.random() * 10000); // tabs don't all start on the same tick
    while (!stop) {
      const t0 = Date.now();
      await sync(c);
      const talkingNow = Date.now() - c.lastMsg < 60000 && c.others > 0;
      await sleep(Math.max(0, (talkingNow ? 3000 : 10000) - (Date.now() - t0)));
    }
  }
  async function talk(room) {
    await sleep(12000 + Math.random() * EVERY); // everyone has synced at least once
    let seq = 0;
    while (!stop) {
      const here = inRoom(room);
      if (here.length >= 2) {
        const c = here[Math.floor(Math.random() * here.length)];
        const text = `room ${room} message ${seq += 1} from ${c.i}: ${'lorem ipsum '.repeat(1 + (seq % 6))}`.trim();
        const r = await http('/rest/v1/rpc/clubhouse_social_send', c.token, { p_session: c.session, p_kind: 'say', p_text: text, p_target: null });
        stats.sends += 1; tally(r);
        if (r.json?.ok) {
          const expected = new Set(here.filter((x) => x !== c && x.entered && x.entered <= Date.now()).map((x) => x.i));
          sentAt.set(r.json.id, { t: Date.now(), room, expected, got: new Set() });
          stats.expected += expected.size;
          c.lastMsg = Date.now();
          sync(c); // the browser syncs at once after sending
        } else { const why = r.json?.reason || `http${r.status}`; stats.refusals[`send:${why}`] = (stats.refusals[`send:${why}`] || 0) + 1; }
      }
      await sleep(EVERY * (0.5 + Math.random()));
    }
  }
  const t0 = Date.now();
  const loops = clients.map(loop);
  const talkers = talking ? ROOMS.map(talk) : [];
  await sleep(seconds * 1000);
  stop = true;
  await Promise.allSettled([...loops, ...talkers]);
  // Messages sent in the last few seconds can't have been fetched yet by 10 s pollers: count delivery over messages older than 12 s.
  const cutoff = Date.now() - 12000;
  let expOld = 0; let gotOld = 0;
  for (const rec of sentAt.values()) if (rec.t < cutoff) { expOld += rec.expected.size; gotOld += rec.got.size; }
  const elapsed = (Date.now() - t0) / 1000;
  const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? Math.round(s[Math.min(s.length - 1, Math.floor(p * s.length))]) : 0; };
  const egress = stats.body + stats.headers;
  return {
    visitors: n, scenario: talking ? 'conversation' : 'quiet', seconds: Math.round(elapsed),
    requests: stats.syncs + stats.sends, syncs: stats.syncs, sends: stats.sends,
    requests_per_visitor_minute: +((stats.syncs + stats.sends) / n / (elapsed / 60)).toFixed(2),
    egress_bytes: egress, egress_gzip_bytes: stats.gz + stats.headers,
    egress_per_visitor_hour_kb: Math.round(egress / n / (elapsed / 3600) / 1024),
    egress_gzip_per_visitor_hour_kb: Math.round((stats.gz + stats.headers) / n / (elapsed / 3600) / 1024),
    avg_response_body: Math.round(stats.body / Math.max(1, stats.syncs + stats.sends)), avg_headers: Math.round(stats.headers / Math.max(1, stats.syncs + stats.sends)),
    latency_ms_p50: pct(stats.ms, 0.5), latency_ms_p95: pct(stats.ms, 0.95),
    delivered_pct: expOld ? +(100 * gotOld / expOld).toFixed(2) : null,
    delivery_ms_p50: pct(stats.lat, 0.5), delivery_ms_p95: pct(stats.lat, 0.95),
    errors: stats.errors, refusals: stats.refusals,
  };
}

async function main() {
  psql('UPDATE private.clubhouse_social_switch SET enabled = true; UPDATE private.clubhouse_presence_switch SET enabled = true');
  const max = Math.max(...SIZES);
  const members = []; for (let i = 0; i < max; i++) members.push(await member(i));
  const results = [];
  for (const n of SIZES) {
    for (const talking of [false, true]) {
      const r = await scenario(members.slice(0, n), talking ? TALK_S : QUIET_S, talking);
      results.push(r);
      console.log(JSON.stringify(r));
    }
  }
  psql('UPDATE private.clubhouse_social_switch SET enabled = false; DELETE FROM private.clubhouse_presence; DELETE FROM private.clubhouse_social_messages');
  console.log('\n| visitors | scenario | req/visitor/min | egress KB per visitor-hour (raw / gzip) | p95 latency | delivered | delivery p50 / p95 | refusals |');
  console.log('|---|---|---|---|---|---|---|---|');
  for (const r of results) {
    console.log(`| ${r.visitors} | ${r.scenario} | ${r.requests_per_visitor_minute} | ${r.egress_per_visitor_hour_kb} / ${r.egress_gzip_per_visitor_hour_kb} | ${r.latency_ms_p95} ms | ${r.delivered_pct ?? '-'}% | ${r.delivery_ms_p50} / ${r.delivery_ms_p95} ms | ${JSON.stringify(r.refusals)} |`);
  }
  writeFileSync(process.env.REPORT || 'clubhouse-social-load.json', JSON.stringify({ started: new Date().toISOString(), room_message_every_ms: EVERY, results }, null, 2));
  // Rate-limit refusals ('slow_down') are the approved limits working: the simulation picks speakers at
  // random, so a member occasionally sends 5 lines in 15 s. They are reported, not failures. Anything else is.
  const limited = (r) => Object.entries(r.refusals).filter(([k]) => k === 'send:slow_down').reduce((n, [, v]) => n + v, 0);
  const unexpected = (r) => Object.keys(r.refusals).filter((k) => k !== 'send:slow_down');
  for (const r of results) if (limited(r)) console.log(`NOTE ${r.visitors} ${r.scenario}: ${limited(r)} send(s) hit the approved per-member rate limit (expected under random bursts)`);
  const bad = results.filter((r) => r.errors || unexpected(r).length || (r.delivered_pct !== null && r.delivered_pct < 99));
  if (bad.length) {
    for (const r of bad) console.log(`FAIL ${r.visitors} ${r.scenario}: errors=${r.errors} unexpected=${JSON.stringify(unexpected(r))} delivered=${r.delivered_pct}`);
    process.exit(1);
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
