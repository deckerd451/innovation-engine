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
      const orig = sb.from.bind(sb); window.__heldSends = []; window.__heldHistory = [];
      sb.from = table => {
        const q = orig(table);
        if (table === 'messages') {
          const limit = q.limit.bind(q);
          q.limit = count => {
            limit(count);
            if (count === 51 && window.__failNextRefresh) {
              window.__failNextRefresh = false;
              q.then = resolve => resolve({ data: null, error: { message: 'Synthetic failed refresh' } });
            }
            return q;
          };
          const or = q.or.bind(q);
          q.or = expression => {
            or(expression);
            if (expression.startsWith('created_at.') || expression.startsWith('and(created_at.')) {
              const then = q.then.bind(q);
              q.then = (resolve, reject) => window.__heldHistory.push({
                complete: () => then(resolve, reject),
                fail: () => resolve({ data: null, error: { message: 'Synthetic failed history' } })
              });
            }
            return q;
          };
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

    // The real history button, with three pages of A and two pages of B.
    await h.evaluate(`(() => {
      const db = window.supabase.__db, me = window.AssistanceFixtures.ID.me;
      db.messages = ['audit-a', 'audit-b'].flatMap((conversation_id, c) =>
        Array.from({ length: c === 0 ? 120 : 70 }, (_, i) => ({
          id: conversation_id + '-' + String(i).padStart(3, '0'), conversation_id,
          sender_id: me, read: true, content: conversation_id + ' history ' + i,
          created_at: new Date(1700000000000 + i * 1000).toISOString()
        })));
      return true;
    })()`);
    const earlier = '#chat-panel .load-earlier-btn';
    const historyCount = () => h.evaluate('window.MessagingModule.getState().messages.length');
    const historyClick = () => h.evaluate(`document.querySelector("${earlier}").click(); true`);
    const disabled = () => h.evaluate(`document.querySelector("${earlier}")?.disabled`);
    const releaseHistory = (fail = false) => h.evaluate(`window.__heldHistory.shift().${fail ? 'fail' : 'complete'}(); true`);
    const onlyChat = id => h.evaluate(`window.MessagingModule.getState().messages.every(m => m.conversation_id === '${id}') && Array.from(document.querySelectorAll('#messages-area [data-msg-id]')).every(el => el.dataset.msgId.startsWith('${id}-'))`);
    await select('audit-a');
    assert.equal(await historyCount(), 50);
    await historyClick();
    await h.wait('window.__heldHistory.length === 1', 'A history pending');
    assert.equal(await disabled(), true);
    await historyClick();
    await h.evaluate('window.MessagingModule.loadEarlierMessages(); true');
    await h.sleep(100);
    assert.equal(await h.evaluate('window.__heldHistory.length'), 1, 'one A history request');

    // A pending page cannot unlock or render into B while B loads its history.
    await select('audit-b');
    await historyClick();
    await h.wait('window.__heldHistory.length === 2', 'B and stale A pending');
    await releaseHistory();
    await h.sleep(150);
    assert.equal(await disabled(), true, 'stale A cannot unlock B');
    assert.equal(await historyCount(), 50);
    assert.equal(await onlyChat('audit-b'), true);
    await releaseHistory(true);
    await h.wait(`document.querySelector("${earlier}")?.disabled === false`, 'B history retry enabled');
    assert.equal(await historyCount(), 50);
    await historyClick();
    await h.wait('window.__heldHistory.length === 1', 'B retry pending');
    await releaseHistory();
    await h.wait('window.MessagingModule.getState().messages.length === 70', 'complete B history');
    assert.equal(await onlyChat('audit-b'), true);
    assert.equal(await h.evaluate(`Boolean(document.querySelector("${earlier}"))`), false);

    // Successful prepend preserves the old first message's position.
    await select('audit-a');
    await h.sleep(150); // Selection's existing delayed scroll-to-bottom.
    await historyClick();
    await h.wait('window.__heldHistory.length === 1', 'A fresh history pending');
    await h.evaluate('document.getElementById("messages-area").scrollTop = 120; true');
    const before = await h.evaluate(`(() => {
      const area = document.getElementById('messages-area'), top = area.getBoundingClientRect().top;
      const el = [...area.querySelectorAll('[data-msg-id]')].find(el => el.getBoundingClientRect().bottom > top);
      return { id: el.dataset.msgId, y: el.getBoundingClientRect().top - top };
    })()`);
    const anchor = () => h.evaluate(`document.querySelector('[data-msg-id="${before.id}"]').getBoundingClientRect().top - document.getElementById('messages-area').getBoundingClientRect().top`);
    await releaseHistory();
    await h.wait('window.MessagingModule.getState().messages.length === 100', 'A second page');
    const after = await anchor();
    assert.ok(Math.abs(after - before.y) <= 2, layout + ': scroll anchor preserved (' + before.id + ', ' + before.y + ' → ' + after + ')');
    await historyClick();
    await h.wait('window.__heldHistory.length === 1', 'A last page pending');
    await releaseHistory();
    await h.wait('window.MessagingModule.getState().messages.length === 120', 'complete A history');
    assert.deepEqual(await h.evaluate('window.MessagingModule.getState().messages.map(m => m.id)'), Array.from({ length: 120 }, (_, i) => 'audit-a-' + String(i).padStart(3, '0')));
    assert.equal(await h.evaluate(`Boolean(document.querySelector("${earlier}"))`), false);
    console.log('PASS', layout, 'history repeat clicks, cross-chat isolation, stale lock, failure retry, scroll and complete pages');
    // The insert succeeds but the immediate refresh fails. Existing history
    // must remain usable without selecting the conversation again.
    await select('audit-a');
    assert.equal(await historyCount(), 50);
    await write('sent before refresh failed');
    await send();
    await h.wait('window.__heldSends.length === 1', 'insert pending before failed refresh');
    await h.evaluate('window.__failNextRefresh = true; true');
    await complete();
    assert.equal(await h.evaluate('window.__failNextRefresh'), false, 'refresh failure was injected');
    assert.deepEqual(await rows('sent before refresh failed'), ['audit-a'], 'send succeeded once');
    assert.equal(await read(), '');
    assert.equal(await historyCount(), 50);
    assert.equal(await disabled(), false, layout + ': history enabled after failed refresh');
    await historyClick();
    await h.wait('window.__heldHistory.length === 1', 'history still fetches after send refresh failure');
    await releaseHistory();
    await h.wait('window.MessagingModule.getState().messages.length === 100', 'older page after failed refresh');
    assert.equal(await onlyChat('audit-a'), true);
    await historyClick();
    await h.wait('window.__heldHistory.length === 1', 'last page after failed refresh');
    await releaseHistory();
    await h.wait('window.MessagingModule.getState().messages.length === 120', 'complete retained history after failure');
    assert.deepEqual(await h.evaluate('window.MessagingModule.getState().messages.map(m => m.id)'), Array.from({ length: 120 }, (_, i) => 'audit-a-' + String(i).padStart(3, '0')));
    console.log('PASS', layout, 'failed send refresh restores usable history without reselecting');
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
