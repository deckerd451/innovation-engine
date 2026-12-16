#!/usr/bin/env node
// Lantern Hour multiplayer (DRAFT 20261217): MEASURED operating costs on a THROWAWAY LOCAL
// SUPABASE STACK (CI only), through the real Data API, doing what the browser would:
//   * players: clubhouse_coop_sync every 3 s while in a round (cursor + roster version), and one
//     action every ~ACT_EVERY_MS (default 6 s, a lively round), then an immediate sync;
//   * bystanders (visible, not playing): the ordinary 10 s sync, through clubhouse_coop_sync
//     instead of clubhouse_social_sync, to measure the at-rest overhead;
//   * every round: invite, accept, start, play, leave.
// Scenarios: ROUNDS (default 1,3,6) rounds of 4, plus BYSTANDERS (default 8). Also the worst case
// for joining (a log at the action cap) and table sizes. Every player replays the log through the
// Clubhouse's rules (SITE_DIR/clubhouse/lantern.js) and all must agree. Writes REPORT.
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { writeFileSync, readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const API = process.env.API_URL.replace(/\/$/, '');
const ANON = process.env.ANON_KEY; const SERVICE = process.env.SERVICE_ROLE_KEY; const DB = process.env.DB_URL;
for (const u of [API, DB]) {
  const host = new URL(u.replace(/^postgres(ql)?:/, 'http:')).hostname;
  if (!['127.0.0.1', 'localhost', '::1', '[::1]'].includes(host)) throw new Error(`refusing non-local address ${host}`);
}
const ROUNDS = (process.env.ROUNDS || '1,3,6').split(',').map(Number);
const BYSTANDERS = Number(process.env.BYSTANDERS || 8);
const PLAY_S = Number(process.env.PLAY_SECONDS || 120);
const ACT_EVERY = Number(process.env.ACT_EVERY_MS || 6000);
const ROOMS = ['porch', 'lobby', 'lounge', 'workshop', 'sandbox', 'roof', 'cellar'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const psql = (sql) => execFileSync('psql', [DB, '-X', '-At', '-q', '-v', 'ON_ERROR_STOP=1', '-c', sql], { encoding: 'utf8' }).trim();
const SITE_VER = (readFileSync(path.join(process.env.SITE_DIR, 'clubhouse/index.html'), 'utf8').match(/app\.js\?v=([0-9a-z]+)/) || [])[1];
const L = await import(pathToFileURL(path.join(process.env.SITE_DIR, 'clubhouse/lantern.js')).href + (SITE_VER ? `?v=${SITE_VER}` : ''));

async function http(fn, token, body) {
  const t0 = performance.now();
  const res = await fetch(`${API}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: ANON, authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const text = await res.text();
  let headerBytes = `HTTP/1.1 ${res.status} ${res.statusText}\r\n`.length + 2;
  res.headers.forEach((v, k) => { headerBytes += k.length + v.length + 4; });
  let json = null; try { json = JSON.parse(text); } catch { /* */ }
  return { status: res.status, json, ms: performance.now() - t0, body: Buffer.byteLength(text), gz: text ? gzipSync(text).length : 0, headers: headerBytes };
}
async function member(i) {
  const email = `coopload-${i}-${randomUUID().slice(0, 8)}@example.test`; const password = randomUUID();
  const u = await fetch(`${API}/auth/v1/admin/users`, { method: 'POST', headers: { apikey: SERVICE, authorization: `Bearer ${SERVICE}`, 'content-type': 'application/json' }, body: JSON.stringify({ email, password, email_confirm: true }) }).then((r) => r.json());
  psql(`INSERT INTO public.community (user_id, name, onboarding_completed, profile_completed) VALUES ('${u.id}', 'Load Member ${String(i).padStart(2, '0')}', true, true)`);
  const t = await fetch(`${API}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: ANON, 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) }).then((r) => r.json());
  return { i, token: t.access_token };
}
const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? Math.round(s[Math.min(s.length - 1, Math.floor(p * s.length))]) : 0; };
const THINGS = ['piano', 'disco', 'projector', 'percolator', 'fridge', 'recipes', 'radio', 'iron', 'lights', 'telescope', 'skylight', 'fog', 'beanbags', 'knife', 'keys'];
const POWER = ['disco', 'projector', 'percolator', 'fridge', 'radio', 'iron', 'lights', 'fog'];
const SIGNALS = ['ooh', 'try it', 'wait', 'not sure', 'your call', 'ha'];
const pick = (a) => a[Math.floor(Math.random() * a.length)];
function randomAction(seat) {
  const r = Math.random();
  if (r < 0.3) return ['signal', { what: pick(SIGNALS) }];
  if (r < 0.5) return ['show', { what: pick(THINGS) }];
  if (r < 0.65) return ['power', { what: pick(POWER) }];
  if (r < 0.75) return ['unplug', { what: pick(POWER) }];
  if (r < 0.85) return ['use', { what: pick(THINGS) }];
  if (r < 0.9) return ['move', { corner: pick(['stage', 'kitchen', 'bench', 'window']) }];
  if (r < 0.95) return ['take', { what: pick(['knife', 'keys']) }];
  return ['give', { what: pick(['knife', 'keys']), to: `s${(seat + 1) % 4}` }];
}

async function scenario(players, bystanders, nRounds) {
  psql('DELETE FROM private.clubhouse_presence; DELETE FROM private.clubhouse_coop_rounds');
  const stats = { player: { req: 0, body: 0, gz: 0, headers: 0, ms: [] }, by: { req: 0, body: 0, gz: 0, headers: 0, ms: [] }, errors: 0, refusals: {}, delivered: 0, expected: 0, lat: [] };
  const tally = (bucket, r) => { const b = stats[bucket]; b.req += 1; b.body += r.body; b.gz += r.gz; b.headers += r.headers; b.ms.push(r.ms); if (r.status >= 300) stats.errors += 1; };
  const refuse = (why) => { stats.refusals[why] = (stats.refusals[why] || 0) + 1; };
  const rounds = Array.from({ length: nRounds }, (_, k) => ({ room: ROOMS[k], players: players.slice(k * 4, k * 4 + 4).map((m) => ({ ...m, session: randomUUID() })), appended: new Map() }));
  const by = bystanders.map((m, k) => ({ ...m, session: randomUUID(), room: ROOMS[(k + nRounds) % ROOMS.length] }));
  const sync = async (bucket, c, room, extra = {}) => { const r = await http('clubhouse_coop_sync', c.token, { p_session: c.session, p_room: room, p_known: c.tag || null, p_after: null, ...extra }); tally(bucket, r); if (r.json?.tag) c.tag = r.json.tag; return r; };
  // Everyone becomes visible; each round forms by invitation and acceptance.
  for (const R of rounds) for (const c of R.players) await sync('player', c, R.room);
  for (const c of by) await sync('by', c, c.room);
  for (const R of rounds) {
    const [host, ...rest] = R.players;
    const inv = await http('clubhouse_coop_invite', host.token, { p_session: host.session, p_room: R.room, p_rules: L.RULES_VERSION }); tally('player', inv);
    R.id = inv.json.round; host.seat = 0;
    for (const c of rest) {
      const seen = await sync('player', c, R.room);
      if (seen.json?.coop?.invite?.round !== R.id) refuse('invite_not_seen');
      const a = await http('clubhouse_coop_accept', c.token, { p_session: c.session, p_round: R.id, p_rules: L.RULES_VERSION }); tally('player', a);
      c.seat = a.json?.seat;
    }
    const st = await http('clubhouse_coop_start', host.token, { p_session: host.session, p_round: R.id }); tally('player', st);
    R.seed = Number(psql(`SELECT seed FROM private.clubhouse_coop_rounds WHERE id = '${R.id}'`));
    for (const c of R.players) { c.seq = 0; c.roster = null; c.log = []; }
  }
  let stop = false;
  const see = (R, c, round) => {
    if (!round) return;
    if (round.roster_ver !== undefined) c.roster = round.roster_ver;
    for (const a of round.actions || []) {
      if (a[0] <= c.seq) continue;
      c.log.push(a);
      const t = R.appended.get(a[0]);
      if (t && a[1] !== c.seat) { stats.delivered += 1; stats.lat.push(Date.now() - t); }
    }
    if (Number.isSafeInteger(round.seq)) c.seq = Math.max(c.seq, round.seq);
  };
  async function play(R, c) {
    await sleep(Math.random() * 3000);
    let nextAct = Date.now() + ACT_EVERY * (0.5 + Math.random());
    while (!stop) {
      const t0 = Date.now();
      const r = await sync('player', c, R.room, { p_round: R.id, p_seq: c.seq, p_roster: c.roster });
      see(R, c, r.json?.coop?.round);
      if (Date.now() >= nextAct && !stop) {
        const [verb, arg] = randomAction(c.seat);
        const a = await http('clubhouse_coop_act', c.token, { p_session: c.session, p_round: R.id, p_client: randomUUID(), p_verb: verb, p_arg: arg, p_seq: c.seq });
        tally('player', a);
        if (a.json?.ok) { R.appended.set(a.json.seq, Date.now()); stats.expected += R.players.length - 1; see(R, c, a.json.round); } else refuse(`act:${a.json?.reason || a.status}`);
        nextAct = Date.now() + ACT_EVERY * (0.5 + Math.random());
      }
      await sleep(Math.max(0, 3000 - (Date.now() - t0)));
    }
  }
  async function idle(c) { await sleep(Math.random() * 10000); while (!stop) { const t0 = Date.now(); await sync('by', c, c.room); await sleep(Math.max(0, 10000 - (Date.now() - t0))); } }
  const before = { p: { ...stats.player, n: stats.player.ms.length }, b: { ...stats.by } };
  const t0 = Date.now();
  const loops = [...rounds.flatMap((R) => R.players.map((c) => play(R, c))), ...by.map(idle)];
  await sleep(PLAY_S * 1000);
  stop = true;
  await Promise.allSettled(loops);
  const elapsed = (Date.now() - t0) / 1000;
  const playStats = { req: stats.player.req - before.p.req, body: stats.player.body - before.p.body, gz: stats.player.gz - before.p.gz, headers: stats.player.headers - before.p.headers, ms: stats.player.ms.slice(before.p.n) };
  const byPlay = { req: stats.by.req - before.b.req, body: stats.by.body - before.b.body };
  // Final catch-up, then every player's replay must agree.
  let agree = true; let actions = 0;
  for (const R of rounds) {
    for (const c of R.players) { for (;;) { const r = await sync('player', c, R.room, { p_round: R.id, p_seq: c.seq, p_roster: c.roster }); see(R, c, r.json?.coop?.round); if (!r.json?.coop?.round?.more) break; } }
    const server = JSON.parse(psql(`SELECT coalesce(json_agg(json_build_array(seq, seat, verb, arg) ORDER BY seq), '[]') FROM private.clubhouse_coop_actions WHERE round_id = '${R.id}'`));
    const replay = (log) => JSON.stringify(L.replay({ seed: R.seed, log }).state);
    const truth = replay(server);
    for (const c of R.players) {
      const same = JSON.stringify(c.log.map((a) => a[0])) === JSON.stringify(server.map((a) => a[0]));
      if (!same) { agree = false; console.log(`NOTE log mismatch round ${R.room} seat ${c.seat}: got ${c.log.length} actions, server ${server.length}; first diff at ${c.log.findIndex((a, k) => !server[k] || a[0] !== server[k][0])}`); }
      else if (replay(c.log) !== truth) { agree = false; console.log(`NOTE replay differs with an identical log: round ${R.room} seat ${c.seat}`); }
    }
    actions += R.appended.size;
    for (const c of R.players) { const r = await http('clubhouse_coop_leave', c.token, { p_session: c.session, p_round: R.id }); tally('player', r); }
  }
  const sizes = psql(`SELECT coalesce(sum(pg_total_relation_size(c.oid)), 0) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'private' AND c.relname LIKE 'clubhouse_coop_%' AND c.relkind = 'r'`);
  const np = players.length || 1;
  const P = playStats; const B = byPlay;
  return {
    rounds: nRounds, players: players.length, bystanders: by.length, seconds: Math.round(elapsed), actions,
    player_requests_per_min: +(P.req / np / (elapsed / 60)).toFixed(2),
    player_egress_kb_per_hour: Math.round((P.body + P.headers) / np / (elapsed / 3600) / 1024),
    player_egress_gzip_kb_per_hour: Math.round((P.gz + P.headers) / np / (elapsed / 3600) / 1024),
    player_body_avg: Math.round(P.body / Math.max(1, P.req)), headers_avg: Math.round(P.headers / Math.max(1, P.req)),
    bystander_body_avg: Math.round(B.body / Math.max(1, B.req)),
    latency_ms_p50: pct(P.ms, 0.5), latency_ms_p95: pct(P.ms, 0.95),
    delivered_pct: stats.expected ? +(100 * stats.delivered / stats.expected).toFixed(2) : null,
    delivery_ms_p50: pct(stats.lat, 0.5), delivery_ms_p95: pct(stats.lat, 0.95),
    replay_agrees: agree, table_bytes: Number(sizes), errors: stats.errors, refusals: stats.refusals,
  };
}

// The bystander's at-rest cost: the same visible member, social_sync vs coop_sync, nothing happening.
async function atRest(m) {
  psql('DELETE FROM private.clubhouse_presence; DELETE FROM private.clubhouse_coop_rounds');
  const s = randomUUID(); let tag = null; const out = {};
  for (const fn of ['clubhouse_social_sync', 'clubhouse_coop_sync']) {
    let body = 0; let headers = 0; const ms = [];
    for (let k = 0; k < 20; k++) { const r = await http(fn, m.token, { p_session: s, p_room: 'lounge', p_known: tag, p_after: null }); tag = r.json?.tag || tag; body += r.body; headers += r.headers; ms.push(r.ms); }
    out[fn] = { body_avg: Math.round(body / 20), headers_avg: Math.round(headers / 20), ms_p50: pct(ms, 0.5) };
  }
  return out;
}

// Worst case for (re)joining: a round at the action cap (about 400 actions), fetched from the start.
async function worstJoin(a, b) {
  psql('DELETE FROM private.clubhouse_presence; DELETE FROM private.clubhouse_coop_rounds');
  const sa = randomUUID(); const sb = randomUUID();
  await http('clubhouse_coop_sync', a.token, { p_session: sa, p_room: 'sandbox' }); await http('clubhouse_coop_sync', b.token, { p_session: sb, p_room: 'sandbox' });
  const id = (await http('clubhouse_coop_invite', a.token, { p_session: sa, p_room: 'sandbox', p_rules: L.RULES_VERSION })).json.round;
  await http('clubhouse_coop_accept', b.token, { p_session: sb, p_round: id, p_rules: L.RULES_VERSION });
  await http('clubhouse_coop_start', a.token, { p_session: sa, p_round: id });
  // Fill the log to just under the action cap (399 + the server's "conclude"), after the server's own joins.
  psql(`INSERT INTO private.clubhouse_coop_actions (round_id, seq, seat, verb, arg) SELECT '${id}', g, g % 2, 'signal', '{"what":"your call"}'::jsonb FROM generate_series((SELECT next_seq + 1 FROM private.clubhouse_coop_rounds WHERE id = '${id}'), 398) g; UPDATE private.clubhouse_coop_rounds SET next_seq = 398 WHERE id = '${id}'`);
  let seq = 0; let bytes = 0; let gz = 0; let req = 0; let roster = null;
  for (;;) { const r = await http('clubhouse_coop_sync', b.token, { p_session: sb, p_room: 'sandbox', p_round: id, p_seq: seq, p_roster: roster }); req += 1; bytes += r.body + r.headers; gz += r.gz + r.headers; const v = r.json.coop.round; roster = v.roster_ver; seq = v.seq; if (!v.more) break; }
  return { actions: seq, requests: req, bytes, gzip_bytes: gz };
}

async function main() {
  psql('UPDATE private.clubhouse_coop_switch SET enabled = true, pilot_only = false; UPDATE private.clubhouse_presence_switch SET enabled = true; UPDATE private.clubhouse_social_switch SET enabled = false');
  const need = Math.max(...ROUNDS) * 4 + BYSTANDERS;
  const members = []; for (let i = 0; i < need; i++) members.push(await member(i));
  const results = [];
  for (const n of ROUNDS) {
    const r = await scenario(members.slice(0, n * 4), members.slice(n * 4, n * 4 + BYSTANDERS), n);
    results.push(r); console.log(JSON.stringify(r));
  }
  const rest = await atRest(members[0]);
  const join = await worstJoin(members[0], members[1]);
  psql('UPDATE private.clubhouse_coop_switch SET enabled = false; DELETE FROM private.clubhouse_presence; DELETE FROM private.clubhouse_coop_rounds');
  console.log('\n| rounds of 4 | bystanders | player req/min | player egress KB/hour (raw / gzip) | p50 / p95 latency | actions | delivered | delivery p50 / p95 | replay agrees | table bytes |');
  console.log('|---|---|---|---|---|---|---|---|---|---|');
  for (const r of results) console.log(`| ${r.rounds} | ${r.bystanders} | ${r.player_requests_per_min} | ${r.player_egress_kb_per_hour} / ${r.player_egress_gzip_kb_per_hour} | ${r.latency_ms_p50} / ${r.latency_ms_p95} ms | ${r.actions} | ${r.delivered_pct}% | ${r.delivery_ms_p50} / ${r.delivery_ms_p95} ms | ${r.replay_agrees} | ${r.table_bytes} |`);
  console.log(`| at rest (no round) | social_sync ${rest.clubhouse_social_sync.body_avg} B + ${rest.clubhouse_social_sync.headers_avg} B headers | coop_sync ${rest.clubhouse_coop_sync.body_avg} B + ${rest.clubhouse_coop_sync.headers_avg} B headers | | | | | | | |`);
  console.log(`| worst-case join (${join.actions} actions) | ${join.requests} requests | ${Math.round(join.bytes / 1024)} KB raw / ${Math.round(join.gzip_bytes / 1024)} KB gzip | | | | | | | |`);
  // Projection from the measured per-player figure (raw, i.e. without compression: the upper bound).
  const perHour = results.reduce((a, r) => a + r.player_egress_kb_per_hour, 0) / results.length; // KB per player-hour
  const proj = (rounds, players, minutes) => +((rounds * players * (minutes / 60) * perHour) / 1024).toFixed(1);
  const projection = { kb_per_player_hour: Math.round(perHour), realistic_mb_per_month: proj(35, 3, 30), busy_mb_per_month: proj(130, 4, 45) };
  console.log(`PROJECTION ${JSON.stringify(projection)} (realistic: ~8 rounds/week, 3 players, 30 min; busy: ~30 rounds/week, 4 players, 45 min)`);
  writeFileSync(process.env.REPORT || 'clubhouse-coop-load.json', JSON.stringify({ started: new Date().toISOString(), act_every_ms: ACT_EVERY, results, at_rest: rest, worst_join: join, projection }, null, 2));
  const unexpected = (r) => Object.keys(r.refusals).filter((k) => !/^act:(slow_down)$/.test(k));
  const bad = results.filter((r) => r.errors || unexpected(r).length || !r.replay_agrees || (r.delivered_pct !== null && r.delivered_pct < 99));
  if (bad.length) { for (const r of bad) console.log(`FAIL ${r.rounds} rounds: errors=${r.errors} unexpected=${JSON.stringify(unexpected(r))} delivered=${r.delivered_pct} agree=${r.replay_agrees}`); process.exit(1); }
}
main().catch((e) => { console.error(e); process.exit(1); });
