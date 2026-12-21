// Synthetic only. Two isolated PostgreSQL instances and mocked Auth transports.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { verifier } from '../../supabase/functions/clubhouse-proof/verifier.mjs';

const ie = new PGlite();
const near = new PGlite();
const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const ieRoot = 'supabase/sql/';
const nearRoot = '../nearify-ios/supabase/';
const run = (db, path) => db.exec(readFileSync(path, 'utf8'));
for (const db of [ie, near]) {
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth;
    create table auth.users(id uuid primary key, deleted_at timestamptz, banned_until timestamptz, is_anonymous boolean default false);
    create table auth.sessions(id uuid primary key,user_id uuid,not_after timestamptz);
    create function auth.uid() returns uuid language sql as $$select current_setting('test.actor')::uuid$$;
    create function auth.jwt() returns jsonb language sql as $$select jsonb_build_object('session_id',current_setting('test.sid'))$$;
  `);
  for (const n of [1,2]) {
    const u = n + (db===ie ? 0 : 10);
    await db.exec(`insert into auth.users(id) values('${id(u)}');
      insert into auth.sessions values('${id(u+20)}','${id(u)}',null)`);
  }
}
await near.exec(`create table public.profiles(id uuid primary key,user_id uuid);
create table public.connections(requester_profile_id uuid,addressee_profile_id uuid,status text);
insert into connections values('${id(41)}','${id(42)}','accepted')`);
await ie.exec(`create table community(id uuid primary key,user_id uuid,is_hidden boolean default false,is_disabled boolean default false);
create table nearify_identity_map(id uuid default gen_random_uuid(),community_id uuid,nearify_user_id text);
create table community_experience_authorizations(id uuid default gen_random_uuid(),community_id uuid,experience text,status text,revoked_at timestamptz,share_relationship_context boolean,discoverable boolean);
create table connections(from_user_id uuid,to_user_id uuid,status text);
create table interaction_edges(like connections);
insert into connections values('${id(51)}','${id(52)}','accepted')`);
for (const n of [1,2]) {
  await near.exec(`insert into profiles values('${id(40+n)}','${id(10+n)}')`);
  await ie.exec(`insert into community(id,user_id) values('${id(50+n)}','${id(n)}');
    insert into nearify_identity_map(community_id,nearify_user_id) values('${id(50+n)}','${id(40+n)}');
    insert into community_experience_authorizations(community_id,experience,status,share_relationship_context,discoverable)
    values('${id(50+n)}','nearify','authorized',true,true)`);
}
await run(near,nearRoot+'migrations/20261218000000_clubhouse_session_proof.sql');
await run(ie,ieRoot+'migrations/20261218_clubhouse_dual_proof.sql');
const origin='https://mqbsjlgnsirqsmfnreqd.supabase.co';
const source='https://unndeygygkgodmmdnlup.supabase.co';
let sidOffset=0;
const token = n => 'fake.'+Buffer.from(JSON.stringify({
  sub:id(n),session_id:id(n+20+sidOffset),iss:(n>10?source:origin)+'/auth/v1',
  exp:2000000000,role:'authenticated',aud:'authenticated'
})).toString('base64url')+'.synthetic';
let failure, afterProof;
const snapshots=[];
const authURL = (url,n) => url === (n>10?source:origin)+'/auth/v1/user';
assert.equal(authURL(origin+'.invalid/auth/v1/user',1),false);
assert.equal(authURL(source+'.invalid/auth/v1/user',11),false);
const handler=verifier({ie:origin,anon:'anon',nearPublic:'public',service:'service'},async (url,options)=>{
  try {
    assert.equal(options.redirect,'error');
    assert.ok([origin+'/auth/v1/user',source+'/auth/v1/user',source+'/rest/v1/rpc/clubhouse_session_proof',
      origin+'/rest/v1/rpc/clubhouse_dual_step'].includes(url));
    assert.ok(!options.body?.includes('fake.'));
    assert.equal(options.headers.apikey, new URL(url).origin===source?'public':
      url===origin+'/auth/v1/user'?'anon':'service');
    assert.deepEqual(Object.keys(options.headers).sort(),['Authorization','Content-Type','apikey']);
  } catch(e) { failure=e; throw e; }
  const n=[1,2,11,12].find(v=>options.headers.Authorization==='Bearer '+token(v));
  if(url.endsWith('/auth/v1/user')) return n && authURL(url,n)
    ? Response.json({id:id(n),is_anonymous:false}) : new Response(null,{status:401});
  try {
    if(url===source+'/rest/v1/rpc/clubhouse_session_proof'){
      await near.exec(`set test.actor='${id(n)}';set test.sid='${id(n+20+sidOffset)}'; set role authenticated`);
      assert.ok(n===11 || n===12);
      const proof=(await near.query('select clubhouse_session_proof() as x')).rows[0].x;
      await near.exec('reset role');
      snapshots.push(proof);
      if(afterProof){const change=afterProof;afterProof=null;await change();}
      return Response.json(proof);
    }
    assert.equal(options.headers.Authorization,'Bearer service');
    const b=JSON.parse(options.body);
    await ie.exec('set role service_role');
    return Response.json((await ie.query('select clubhouse_dual_step($1,$2,$3,$4,$5,$6,$7,$8) as x',
      [b.actor_id,b.ie_sid,b.near_sid,b.profile_id,b.version_id,JSON.stringify(b.peer_versions),b.intent,b.ticket])).rows[0].x);
  } catch(e){failure=e;throw e;}
  finally {await near.exec('reset role'); await ie.exec('reset role');}
});
async function step(intent,ticket,n=1,other=token(n+10),extra={}){
  const r=await handler(new Request('https://fixture.invalid',{method:'POST',
    headers:{authorization:'Bearer '+token(n),'x-nearify-authorization':'Bearer '+other},
    body:JSON.stringify({intent,ticket,...extra})}));
  if(failure) throw failure;
  assert.equal(r.headers.get('cache-control'),'no-store');
  const result=await r.text();
  assert.ok(!result.includes('fake.'));
  return JSON.parse(result);
}
async function action(intent,n=1){
  const q=await step(intent,undefined,n);
  return q ? step(intent,q.ticket,n) : null;
}
assert.equal(await action('confirm'),null);
await near.exec('alter table profiles add is_hidden boolean default false, add is_disabled boolean default false');
assert.equal(await action('read'),null);
assert.equal(await step('confirm',undefined,1,token(12)),null);
assert.equal(await step('confirm',undefined,1,token(11)+'x'),null);
assert.equal(await step('confirm',undefined,1,token(11),{profile_id:id(42)}),null);
await ie.exec(`insert into auth.sessions values('${id(121)}','${id(1)}',null)`);
await near.exec(`insert into auth.sessions values('${id(131)}','${id(11)}',null)`);
const {ticket}=await step('confirm');
assert.equal(await step('confirm',ticket,2),null);
sidOffset=100;
assert.equal(await step('confirm',ticket),null);
sidOffset=0;
assert.equal(await step('enable_view',ticket),null);
assert.equal(await step('confirm',ticket),true);
assert.equal(await step('confirm',ticket),null);
assert.equal(await action('confirm',2),true);
assert.equal(await action('read'),null);
assert.equal(await action('enable_view'),true);
assert.deepEqual(await action('read'),[]);
assert.equal(await action('enable_appearance',2),true);
const yes=async()=>assert.deepEqual(await action('read'),[id(52)]);
await yes();
console.log('PASS ownership, unknown visibility, legacy links, forged token/ID, switch, purpose, replay, opt-ins, minimal output');
for(const [db,table] of [[near,'connections'],[ie,'interaction_edges']]){
  for(const [a,b] of [[1,2],[2,1]]){
    const base=db===near?40:50;
    await db.exec(`insert into ${table} values('${id(base+a)}','${id(base+b)}','blocked')`);
    assert.deepEqual(await action('read'),[]);
    await db.exec(`delete from ${table} where status='blocked'`);
  }
}
for(const [db,table,key] of [[near,'profiles',42],[ie,'community',52]]){
  for(const col of ['is_hidden','is_disabled']){
    await db.exec(`update ${table} set ${col}=true where id='${id(key)}'`);
    assert.deepEqual(await action('read'),[]);
    await db.exec(`update ${table} set ${col}=false`);
  }
}
await yes();
const [first,last]=snapshots.slice(-2);
assert.equal(first.peers.length,1);
assert.notEqual(first.peers[0],last.peers[0]);
assert.notEqual(first.salt,last.salt);
const blocked=await step('read');
afterProof=()=>near.exec("update connections set status='blocked'");
assert.deepEqual(await step('read',blocked.ticket),[]);
await near.exec("update connections set status='accepted'");
const withdrawn=await step('read');
afterProof=()=>ie.exec(`set test.actor='${id(2)}';set role authenticated;select withdraw_clubhouse_nearify();reset role`);
assert.deepEqual(await step('read',withdrawn.ticket),[]);
assert.equal(await action('confirm',2),true);
assert.equal(await action('enable_appearance',2),true);
await yes();
const revoked=await step('read');
afterProof=()=>near.exec(`delete from auth.sessions where id='${id(31)}'`);
assert.equal(await step('read',revoked.ticket),null);
await near.exec(`insert into auth.sessions values('${id(31)}','${id(11)}',null)`);
console.log('PASS exact destinations, fresh peer digests, mid-read block, withdrawal and session deletion');
const expired=await step('read');
await ie.exec("update clubhouse_dual.binding set expires=now()-interval '1 minute'");
assert.equal(await step('read',expired.ticket),null);
await ie.exec(`set test.actor='${id(2)}';set role authenticated;select withdraw_clubhouse_nearify();reset role`);
assert.deepEqual(await action('read'),[]);
assert.equal(await action('confirm',2),true);
assert.equal(await action('enable_appearance',2),true);
await yes();
await near.exec(`update profiles set user_id=user_id where id='${id(42)}'`);
assert.deepEqual(await action('read'),[]);
await near.exec(`delete from auth.sessions where id='${id(31)}'`);
assert.equal(await step('read'),null);
await near.exec(`insert into auth.sessions values('${id(31)}','${id(11)}',null)`);
await ie.exec(`update nearify_identity_map set nearify_user_id='${id(49)}' where community_id='${id(51)}'`);
assert.equal(await action('confirm'),null);
await ie.exec(`update nearify_identity_map set nearify_user_id='${id(41)}' where community_id='${id(51)}'`);
assert.equal(await action('read'),null);
assert.equal(await action('confirm'),true);
assert.equal(await action('enable_view'),true);
const pending=await step('read');
await ie.exec("update community_experience_authorizations set status='revoked'");
assert.equal(await step('read',pending.ticket),null);
await ie.exec("update community_experience_authorizations set status='authorized'");
assert.equal(await action('read'),null);
await ie.exec('set role authenticated');
await assert.rejects(ie.query('select clubhouse_dual_step(null,null,null,null,null,null,null,null)'),/permission denied/);
await ie.exec('reset role');
console.log('PASS bilateral blocks in both projects, visibility, expiry, withdrawal, ownership rotation, revocation, direct RPC denial');
await run(ie,ieRoot+'rollback/20261218_clubhouse_dual_proof_rollback.sql');
await run(near,nearRoot+'rollback/20261218000000_clubhouse_session_proof_rollback.sql');
await ie.close(); await near.close();
console.log('PASS both rollbacks');
