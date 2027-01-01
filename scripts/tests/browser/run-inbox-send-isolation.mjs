// Real Inbox composer with delayed writes against the existing synthetic backend.
// appHarness blocks all non-local requests; no real messages are sent.
import assert from 'node:assert/strict';
import { appHarness } from './helpers/app-harness.mjs';

const h = await appHarness({ messagingOrigin: true });
const input = '#chat-panel .message-input';
const button = '#chat-panel .send-button';
const write = value => h.evaluate(`(() => {
  const i = document.querySelector(${JSON.stringify(input)});
  i.value = ${JSON.stringify(value)};
  i.dispatchEvent(new Event('input', { bubbles: true })); return true;
})()`);
const send = () => h.evaluate(`document.querySelector(${JSON.stringify(button)}).click(); true`);
const read = () => h.evaluate(`document.querySelector(${JSON.stringify(input)}).value`);
const select = async id => {
  // Await the actual selection, including asynchronous data loads. A rejection
  // must surface as the original error, not as a misleading composer timeout.
  await h.evaluate(`window.MessagingModule.selectConversationById(${JSON.stringify(id)}).then(() => true)`);
  assert.equal(await h.evaluate('window.MessagingModule.getState().activeConversation?.id'), id, 'selected conversation');
  await h.wait(`document.querySelector(${JSON.stringify(input)})?.dataset.conversationId === ${JSON.stringify(id)}`, 'bound composer ' + id);
};
const complete = async (fail = false) => {
  await h.evaluate(`window.__heldSends.splice(0).forEach(r => ${fail ? 'r.fail()' : 'r.complete()'}); true`);
  await h.wait(`document.querySelector(${JSON.stringify(button)})?.disabled === false`, 'send available again');
};
const rows = content => h.evaluate(`window.supabase.__db.messages.filter(r => r.content === ${JSON.stringify(content)}).map(r => r.conversation_id)`);

try {
  for (const [width, height, layout] of [[390, 844, 'phone'], [1280, 900, 'desktop']]) {
    // Install fixtures before the application's first initialization, just as
    // run-journey-gaps does. Avoid cleanup/re-init racing the navigation boot.
    await h.load(width, height, { init: `(() => {
      const sb = window.supabase, db = sb.__db, me = window.AssistanceFixtures.ID.me;
      const self = db.community.find(p => p.id === me);
      db.conversations = ['m-ana', 'm-eli'].map((id, i) => ({
        id: ['audit-a', 'audit-b'][i], participant_1_id: me, participant_2_id: id,
        participant_1: self, participant_2: db.community.find(p => p.id === id),
        last_message_preview: ['prior A', 'prior B'][i], last_message_at: new Date().toISOString()
      }));
      db.messages = [];
      const orig = sb.from.bind(sb); window.__heldSends = [];
      sb.from = table => {
        const q = orig(table);
        if (table === 'messages') {
          const insert = q.insert.bind(q);
          q.insert = row => new Promise((resolve, reject) => window.__heldSends.push({
            complete: () => Promise.resolve(insert(row)).then(resolve, reject),
            fail: () => resolve({ error: { message: 'Synthetic failed send' } })
          }));
        }
        return q;
      };
    })();` });
    // This is the same awaited entry point used by the real Inbox action.
    await h.evaluate('window.openMessagesModal().then(() => true)');
    assert.equal(await h.evaluate('window.MessagingModule.getState().initialized'), true, layout + ': messaging initialized; ' + await h.evaluate('document.getElementById("messages-container")?.innerText'));
    await h.wait('document.querySelectorAll("#conversations-list .conversation-item").length === 2', 'two rendered conversations');
    assert.deepEqual(await h.evaluate('window.MessagingModule.getState().conversations.map(c => c.id).sort()'), ['audit-a', 'audit-b']);
    await select('audit-a');

    // The button and Enter share a guard; editing meanwhile stays possible.
    await write('first send');
    await send();
    await h.wait('window.__heldSends.length === 1', 'first insert pending');
    assert.equal(await h.evaluate(`document.querySelector(${JSON.stringify(button)}).disabled`), true, layout);
    await send();
    await h.evaluate(`document.querySelector(${JSON.stringify(input)}).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); true`);
    assert.equal(await h.evaluate('window.__heldSends.length'), 1, layout + ': one insert');
    await write('new draft');
    await complete();
    assert.deepEqual(await rows('first send'), ['audit-a']);
    assert.equal(await read(), 'new draft', layout + ': later draft preserved');

    // Switch to the other conversation before the write resolves.
    await write('private A');
    await send();
    await h.wait('window.__heldSends.length === 1', 'A insert pending');
    await select('audit-b');
    await write('draft B');
    await complete();
    await h.wait(`window.supabase.__db.conversations.find(c => c.id === 'audit-a').last_message_preview === 'private A'`, 'A preview');
    assert.equal(await read(), 'draft B');
    assert.equal(await h.evaluate("window.supabase.__db.conversations.find(c => c.id === 'audit-b').last_message_preview"), 'prior B');
    assert.deepEqual(await rows('private A'), ['audit-a']);
    await select('audit-a');
    assert.equal(await read(), '', layout + ': sent A draft cleared');

    // A rejected insert must leave the exact edited B draft available to retry.
    await select('audit-b');
    assert.equal(await read(), 'draft B');
    await send();
    await h.wait('window.__heldSends.length === 1', 'B insert pending');
    await complete(true);
    assert.equal(await read(), 'draft B');
    assert.deepEqual(await rows('draft B'), []);
    await send();
    await h.wait('window.__heldSends.length === 1', 'B retry pending');
    await complete();
    assert.deepEqual(await rows('draft B'), ['audit-b']);
    assert.equal(await read(), '');
    console.log('PASS', layout, 'duplicate guard, newer draft, switching, preview isolation, retry');
  }
} catch (error) {
  // Retain the original error and any uncaught browser exceptions from the
  // synthetic page, without logging actual member content.
  console.error('Inbox browser regression failed:', error);
  console.error('Synthetic browser exceptions:', h.errors);
  throw error;
} finally {
  await h.close();
}
