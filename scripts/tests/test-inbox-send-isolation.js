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
  const button = { disabled: false };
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
      query.then = (resolve, reject) => reads.push(() => then(resolve, reject));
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
    querySelector: selector => selector.endsWith('.message-input') ? composer : selector.endsWith('.send-button') ? button : null,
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
  return { module, db, pending, events, toasts, choose, type, button, input: () => composer,
    hold: table => { heldTable = table; },
    releaseReads() { heldTable = null; reads.splice(0).forEach(fn => fn()); },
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
  assert.equal(failures.length, 0, failures.join('; '));
}
run().catch(err => { console.error(err); process.exitCode = 1; });
