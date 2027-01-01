#!/usr/bin/env node
// Deterministic send races, using the shipped module and existing fake Supabase.
// Only fixture state access is injected in the VM; send code is unchanged.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createFakeSupabase } = require('./fixtures/fake-supabase.js');
const source = fs.readFileSync(process.env.INBOX_TEST_SOURCE || path.join(__dirname, '../../assets/js/messaging.js'), 'utf8');
const flush = () => new Promise(resolve => setImmediate(resolve));

function fixture() {
  let composer = { value: '', dataset: { conversationId: 'A' } };
  const button = { disabled: false }, historyButton = { disabled: false };
  const db = createFakeSupabase({
    __me: 'me', community: [{ id: 'me' }, { id: 'a' }, { id: 'b' }], messages: [],
    conversations: [{ id: 'A', last_message_preview: 'prior A' }, { id: 'B', last_message_preview: 'prior B' }]
  });
  const pending = [], events = [], toasts = [], reads = [];
  let heldTable = null, realtimeCallback;
  const from = db.from.bind(db);
  db.from = table => {
    const query = from(table);
    if (heldTable === table) {
      const then = query.then.bind(query);
      query.then = (resolve, reject) => reads.push(fail => fail === 'throw' ? reject(new Error('Synthetic network failure')) : fail ? resolve({ data: null, error: { message: 'Synthetic failed read' } }) : then(resolve, reject));
    }
    if (table === 'messages') {
      const insert = query.insert.bind(query);
      query.insert = row => new Promise((resolve, reject) => pending.push({
        row, complete: () => Promise.resolve(insert(row)).then(resolve, reject),
        fail: () => resolve({ error: { message: 'Synthetic rejection' } })
      }));
    }
    return query;
  };
  const document = {
    querySelector: selector => selector.endsWith('.message-input') ? composer : selector.endsWith('.send-button') ? button : selector.endsWith('.load-earlier-btn') ? historyButton : null,
    getElementById: () => null, addEventListener() {},
    createElement: () => ({ style: {}, remove() {} }),
    body: { appendChild: node => toasts.push(node.textContent) }
  };
  const window = { supabase: db, addEventListener() {}, dispatchEvent() {},
    realtimeManager: { subscribeOnce: (_key, create) => create({
      channel: () => ({ on(_event, _filter, callback) { realtimeCallback = callback; return this; }, subscribe() { return this; } })
    }) },
    Telemetry: { logEvent: (_, data) => events.push(data.entityId) } };
  const entry = 'getState: () => ({ ...state })';
  assert.ok(source.includes(entry));
  vm.runInNewContext(source.replace(entry, '__fixture: patch => Object.assign(state, patch), __loadMessages: loadMessages, __subscribe: setupRealtimeSubscriptions, ' + entry), {
    window, document, console: { log() {}, warn() {}, error() {} }, setTimeout() {}, CustomEvent: class {}
  });
  const module = window.MessagingModule;
  module.__fixture({ currentUser: { communityId: 'me' }, activeConversation: { id: 'A' }, drafts: {} });
  const choose = id => { module.__fixture({ activeConversation: { id } }); composer = { value: module.getState().drafts[id] || '', dataset: { conversationId: id } }; };
  const type = text => { composer.value = text; module.getState().drafts[composer.dataset.conversationId] = text; };
  return { module, db, pending, events, toasts, choose, type, button, historyButton, input: () => composer,
    hold: table => { heldTable = table; },
    heldCount: () => reads.length,
    releaseReads(fail = false) { heldTable = null; reads.splice(0).forEach(fn => fn(fail)); },
    releaseOne(fail = false) { reads.shift()(fail); },
    releaseOneAt(index, fail = false) { reads.splice(index, 1)[0](fail); },
    receive: message => realtimeCallback({ new: message }),
    async settle(fail = false) { pending.splice(0).forEach(p => fail ? p.fail() : p.complete()); for (let i = 0; i < 8; i++) await flush(); } };
}

async function run() {
  const failures = [];
  async function test(name, fn) {
    try { await fn(); console.log('PASS', name); }
    catch (err) { failures.push(name); console.error('FAIL', name, err.message); }
  }
  await test('double click and Enter share one pending send', async () => {
    const f = fixture(); f.type('hello'); f.module.handleSendClick();
    f.module.handleInputKeydown({ key: 'Enter', shiftKey: false, preventDefault() {} });
    f.module.handleSendClick();
    assert.equal(f.pending.length, 1);
    assert.equal(f.button.disabled, true);
    await f.settle();
    assert.equal(f.db.__db.messages.length, 1);
    assert.equal(f.input().value, '');
    assert.equal(f.button.disabled, false);
  });
  await test('late A success must not clear or update B', async () => {
    const f = fixture(); f.type('private A'); f.module.handleSendClick();
    f.choose('B'); f.type('unsent B'); await f.settle();
    assert.equal(f.input().value, 'unsent B');
    assert.equal(f.module.getState().drafts.B, 'unsent B');
    assert.equal(f.module.getState().drafts.A, undefined);
    assert.equal(f.db.__db.conversations.find(c => c.id === 'B').last_message_preview, 'prior B');
    assert.equal(f.db.__db.messages[0].conversation_id, 'A');
    assert.deepEqual(f.events, ['A']);
  });
  await test('a newer draft typed during send stays intact', async () => {
    const f = fixture(); f.type('first'); f.module.handleSendClick();
    f.type('next draft'); await f.settle();
    assert.equal(f.input().value, 'next draft');
    assert.equal(f.module.getState().drafts.A, 'next draft');
  });
  await test('failed insert keeps draft and releases guard for retry', async () => {
    const f = fixture(); f.type('retry me'); f.module.handleSendClick();
    await f.settle(true); assert.equal(f.input().value, 'retry me');
    assert.equal(f.button.disabled, false); assert.equal(f.db.__db.messages.length, 0);
    f.module.handleSendClick(); await f.settle();
    assert.equal(f.db.__db.messages.length, 1);
  });
  await test('old composer cannot send into a different selected conversation', async () => {
    const f = fixture(); f.type('private A');
    f.module.__fixture({ activeConversation: { id: 'B' } });
    f.module.handleSendClick(); assert.equal(f.pending.length, 0);
  });
  await test('completion after cleanup never updates new session or emits a toast', async () => {
    const f = fixture(); f.type('old member'); f.module.handleSendClick(); f.module.cleanup();
    f.module.__fixture({ currentUser: { communityId: 'new' }, activeConversation: { id: 'B' }, drafts: { B: 'new member' } });
    f.choose('B'); await f.settle();
    assert.equal(f.input().value, 'new member');
    assert.equal(f.db.__db.conversations.find(c => c.id === 'B').last_message_preview, 'prior B');
    assert.equal(f.events.length, 0); assert.equal(f.toasts.length, 0);
  });
  await test('late message load cannot replace another chat’s messages', async () => {
    const f = fixture();
    f.db.__db.messages.push({ id: 'a1', conversation_id: 'A', sender_id: 'me', content: 'A only' });
    f.hold('messages');
    const load = f.module.__loadMessages('A'); await flush();
    f.choose('B'); f.module.__fixture({ messages: [{ id: 'b1', conversation_id: 'B' }] });
    f.releaseReads(); await load;
    assert.equal(f.module.getState().messages.length, 1);
    assert.equal(f.module.getState().messages[0].conversation_id, 'B');
  });
  await test('late realtime send echo cannot render in another chat', async () => {
    const f = fixture(); f.module.__subscribe();
    f.hold('community');
    const received = f.receive({ id: 'a1', conversation_id: 'A', sender_id: 'me', content: 'A only' });
    await flush();
    f.choose('B'); f.module.__fixture({ messages: [{ id: 'b1', conversation_id: 'B' }] });
    f.releaseReads(); await received;
    assert.equal(f.module.getState().messages.length, 1);
    assert.equal(f.module.getState().messages[0].conversation_id, 'B');
  });
  // Use the actual initial loader and then suspend the next database boundary.
  const seed = async (f, n = 120) => {
    f.db.__db.messages.push(...Array.from({ length: n }, (_, i) => ({
      id: 'a-' + String(i).padStart(3, '0'), conversation_id: 'A', sender_id: 'me',
      content: 'A history ' + i, created_at: new Date(1700000000000 + i * 1000).toISOString()
    })), { id: 'b-1', conversation_id: 'B', sender_id: 'me', content: 'B only', created_at: new Date(1700001000000).toISOString() });
    await f.module.__loadMessages('A');
    assert.equal(f.module.getState().messages.length, Math.min(n, 50));
    assert.equal(f.module.getState().hasMoreMessages, n > 50);
  };
  const ids = f => Array.from(f.module.getState().messages, m => m.id);
  await test('older page completing after chat switch cannot contaminate new chat', async () => {
    const f = fixture(); await seed(f);
    f.hold('messages'); const earlier = f.module.loadEarlierMessages(); await flush();
    f.choose('B'); f.releaseReads();
    // The new chat is already loaded at the point the old response resumes.
    f.module.__fixture({ messages: [{ id: 'b-1', conversation_id: 'B' }], hasMoreMessages: false });
    await earlier;
    assert.deepEqual(ids(f), ['b-1']);
    assert.equal(f.module.getState().hasMoreMessages, false);
  });
  await test('repeat older-page clicks share one fetch and retain every page', async () => {
    const f = fixture(); await seed(f);
    f.hold('messages'); const a = f.module.loadEarlierMessages(), b = f.module.loadEarlierMessages(); await flush();
    const requests = f.heldCount(); f.releaseReads(); await Promise.all([a,b]);
    assert.equal(requests, 1);
    assert.equal(ids(f).length, 100); assert.equal(new Set(ids(f)).size, 100);
    await f.module.loadEarlierMessages();
    assert.deepEqual(ids(f), Array.from({ length: 120 }, (_, i) => 'a-' + String(i).padStart(3, '0')));
    assert.equal(f.module.getState().hasMoreMessages, false);
  });
  await test('old sender lookup cannot repopulate history after cleanup', async () => {
    const f = fixture(); await seed(f);
    f.hold('community'); const earlier = f.module.loadEarlierMessages(); await flush();
    f.module.cleanup(); f.module.__fixture({ currentUser: { communityId: 'new' }, activeConversation: { id: 'B' }, messages: [{ id: 'b-1', conversation_id: 'B' }] });
    f.choose('B'); f.releaseReads(); await earlier;
    assert.deepEqual(ids(f), ['b-1']);
  });
  await test('initial refresh invalidates older page even when conversation ID is unchanged', async () => {
    const f = fixture(); await seed(f);
    f.hold('community'); const earlier = f.module.loadEarlierMessages(); await flush();
    f.hold(null);
    await f.module.__loadMessages('A'); // Refresh finishes before the old sender lookup.
    f.releaseReads(); await earlier;
    assert.equal(ids(f).length, 50);
    await f.module.loadEarlierMessages();
    assert.equal(ids(f).length, 100); assert.equal(new Set(ids(f)).size, 100);
  });
  await test('failed same-chat refresh after successful send retains history and re-enables button', async () => {
    const f = fixture(); await seed(f);
    const before = ids(f);
    f.type('sent before refresh failure'); f.module.handleSendClick();
    f.hold('messages'); await f.settle();
    assert.equal(f.heldCount(), 1);
    assert.equal(f.historyButton.disabled, true);
    f.releaseReads(true); for (let i = 0; i < 8; i++) await flush();
    assert.deepEqual(ids(f), before);
    assert.equal(f.input().value, '');
    assert.equal(f.historyButton.disabled, false);
    await f.module.loadEarlierMessages(); await f.module.loadEarlierMessages();
    assert.deepEqual(ids(f), Array.from({ length: 120 }, (_, i) => 'a-' + String(i).padStart(3, '0')));
    assert.equal(f.module.getState().hasMoreMessages, false);
  });
  await test('rejected refresh keeps the previously committed older-page boundary', async () => {
    const f = fixture(); await seed(f); await f.module.loadEarlierMessages();
    f.hold('community'); const refresh = f.module.__loadMessages('A'); await flush();
    f.releaseReads('throw'); await assert.rejects(refresh, /Synthetic network failure/);
    assert.equal(f.historyButton.disabled, false);
    assert.equal(ids(f).length, 100);
    await f.module.loadEarlierMessages(); assert.equal(ids(f).length, 120);
  });
  await test('older failed refresh cannot unlock newer refresh; latest failure can recover', async () => {
    const f = fixture(); await seed(f);
    f.hold('messages'); const old = f.module.__loadMessages('A'), newer = f.module.__loadMessages('A'); await flush();
    assert.equal(f.heldCount(), 2);
    f.releaseOne(true); await old;
    assert.equal(f.historyButton.disabled, true);
    f.releaseReads(true); await newer;
    assert.equal(f.historyButton.disabled, false);
    await f.module.loadEarlierMessages(); assert.equal(ids(f).length, 100);
  });
  await test('failed refresh restores only the committed page, not an invalidated history request', async () => {
    const f = fixture(); await seed(f);
    f.hold('messages'); const stale = f.module.loadEarlierMessages(); await flush();
    const refresh = f.module.__loadMessages('A'); await flush();
    // Finish the refresh before the older-page request it superseded.
    f.releaseOneAt(1, true); await refresh;
    assert.equal(f.historyButton.disabled, false);
    const fresh = f.module.loadEarlierMessages(); await flush();
    f.releaseOne(); await stale;
    assert.equal(f.historyButton.disabled, true);
    assert.equal(ids(f).length, 50);
    f.releaseReads(); await fresh;
    assert.equal(ids(f).length, 100); assert.equal(new Set(ids(f)).size, 100);
  });
  await test('failed new-chat or old-account refresh cannot use an earlier conversation cursor', async () => {
    const f = fixture(); await seed(f);
    f.hold('messages'); const old = f.module.__loadMessages('A'); await flush();
    f.choose('B'); f.module.__fixture({ messages: [], hasMoreMessages: false });
    const newer = f.module.__loadMessages('B'); await flush();
    f.releaseReads(true); await Promise.all([old, newer]);
    assert.equal(f.historyButton.disabled, true);
    assert.deepEqual(ids(f), []);
    f.choose('A'); await f.module.__loadMessages('A');
    f.hold('messages'); const stale = f.module.__loadMessages('A'); await flush();
    f.module.cleanup(); f.module.__fixture({ currentUser: { communityId: 'new' }, activeConversation: { id: 'A' } }); f.choose('A');
    const fresh = f.module.__loadMessages('A'); await flush();
    f.releaseReads(true); await Promise.all([stale, fresh]);
    assert.equal(f.historyButton.disabled, true);
    assert.deepEqual(ids(f), []);
  });
  await test('history boundary is stable when newer rows arrive or are deleted', async () => {
    const f = fixture(); await seed(f);
    f.db.__db.messages = f.db.__db.messages.filter(m => m.id !== 'a-119' && m.id !== 'a-118');
    f.db.__db.messages.push({ id: 'a-new', conversation_id: 'A', sender_id: 'me', content: 'new', created_at: new Date(1700010000000).toISOString() });
    await f.module.loadEarlierMessages();
    assert.equal(ids(f).length, 100);
    assert.deepEqual(ids(f).slice(0, 50), Array.from({ length: 50 }, (_, i) => 'a-' + String(i + 20).padStart(3, '0')));
  });
  await test('same timestamps and legacy null dates page exactly once', async () => {
    const f = fixture();
    const expected = Array.from({ length: 130 }, (_, i) => 'a-' + String(i).padStart(3, '0'));
    f.db.__db.messages.push(...expected.map((id, i) => ({
      id, conversation_id: 'A', sender_id: 'me', content: id,
      created_at: i < 60 ? null : '2026-12-01T00:00:00.000Z'
    })));
    await f.module.__loadMessages('A');
    await f.module.loadEarlierMessages();
    await f.module.loadEarlierMessages();
    assert.deepEqual(ids(f), expected);
    assert.equal(f.module.getState().hasMoreMessages, false);
  });
  await test('returning to A does not revive an old visit or unlock a new history request', async () => {
    const f = fixture(); await seed(f);
    f.hold('community'); const old = f.module.loadEarlierMessages(); await flush();
    f.hold(null); f.choose('B'); await f.module.__loadMessages('B');
    f.choose('A'); await f.module.__loadMessages('A');
    f.hold('messages'); const fresh = f.module.loadEarlierMessages(); await flush();
    f.releaseReads(); await Promise.all([old,fresh]);
    assert.equal(ids(f).length, 100);
    assert.equal(new Set(ids(f)).size, 100);
    await f.module.loadEarlierMessages(); assert.equal(ids(f).length, 120);
  });
  assert.equal(failures.length, 0, failures.join('; '));
}
run().catch(err => { console.error(err); process.exitCode = 1; });
