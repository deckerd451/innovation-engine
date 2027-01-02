#!/usr/bin/env node
'use strict';

// Journey 4: from a Daily Brief collaboration item to the action itself.
//  1. The brief item's button calls HPOECollaboration.openCollaboration with
//     that collaboration's id; no button without an action or without the
//     panel's API.
//  2. openCollaboration opens that one collaboration on a page of its own,
//     over the current screen (no navigation), with its title focused, also
//     when Home mounts afterwards. No other collaboration is on the page.
//  3. The existing control then takes the action through hpoe_advance with
//     the signed-in account as actor; a failed action says so.
//  4. A collaboration no longer listed says so; members collaboration is hidden
//     from, and a changed account, get nothing.
//  5. Removing for both members asks again before anything is sent.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '../..');
const tick = () => new Promise(resolve => setTimeout(resolve, 5));
const settle = async () => { for (let i = 0; i < 6; i++) await tick(); };

// --- A minimal DOM ----------------------------------------------------------
const doc = { activeElement: null };
class El extends EventTarget {
  constructor(tag) {
    super();
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.dataset = {};
    this.attributes = {};
    this.style = {};
    this.hidden = false;
    this.disabled = false;
    this.textContent = '';
    this.className = '';
    this.scrolled = false;
    this._open = false;
  }
  get isConnected() { return this.connected !== false; } // set connected = false to retire a mounted panel
  append(...nodes) { for (const node of nodes) if (node && typeof node === 'object') { node.parent = this; this.children.push(node); } }
  appendChild(node) { this.append(node); return node; }
  get parentElement() { return this.parent || null; }
  getClientRects() { return []; }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter(el => el !== this); this.parent = null; }
  prepend(...nodes) { this.children.unshift(...nodes.filter(node => node && typeof node === 'object')); }
  replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  focus() { doc.activeElement = this; }
  scrollIntoView() { this.scrolled = true; }
  click() { this.dispatchEvent(new Event('click')); }
  add(option) { (this.options ||= []).push(option); if (this.value === undefined) this.value = option.value; } // a select defaults to its first option
  contains(node) { return node === this || this.all().includes(node); }
  get open() { return this._open; }
  set open(value) {
    const changed = Boolean(value) !== this._open;
    this._open = Boolean(value);
    if (changed) setTimeout(() => this.dispatchEvent(new Event('toggle')), 0); // as browsers do
  }
  all() { return this.children.flatMap(child => [child, ...child.all()]); }
}
doc.createElement = tag => new El(tag);
doc.body = new El('body');
doc.querySelectorAll = selector => (selector === '.collab-page' ? doc.body.children.filter(el => el.className === 'collab-page') : []);
global.document = doc;
global.Option = function Option(label, value) { return { label, value }; };

// globalThis is the module's root: give it events, storage and flags.
const bus = new EventTarget();
global.addEventListener = bus.addEventListener.bind(bus);
global.removeEventListener = bus.removeEventListener.bind(bus);
global.dispatchEvent = bus.dispatchEvent.bind(bus);
global.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
global.HPOECollaborationPilot = true;
global.HPOEReusableOutcomes = false;
const navigations = [];
global.AppNav = { go: destination => navigations.push(destination) };

const engine = require(path.join(root, 'assets/js/hpoe-collaboration.js'));
const ACCOUNT = 'auth-me';

function fakeClient({ state = { eligible: true, enrolled: true, pending: false }, advanceError = null, account = ACCOUNT } = {}) {
  const calls = [];
  const rows = [
    { id: 'acc', incoming: false, recipe: 'garden', phase: 'accepted', own_confirmed: false, jointly_confirmed: false, peer_profile_id: 'ann' },
    { id: 'started', incoming: true, recipe: 'workshop', phase: 'started', own_confirmed: false, jointly_confirmed: false, peer_profile_id: 'bo' },
  ];
  return {
    calls,
    auth: { getUser: async () => ({ data: { user: { id: account } }, error: null }) },
    rpc: async (name, args) => {
      calls.push([name, args]);
      if (name === 'hpoe_status') return { data: [state], error: null };
      if (name === 'hpoe_my_collaborations') return { data: rows, error: null };
      if (name === 'hpoe_advance') return advanceError ? { data: null, error: advanceError } : { data: null, error: null };
      return { data: [], error: null };
    },
    from: () => {
      const chain = { select: () => chain, eq: () => chain, maybeSingle: async () => ({ data: { user_id: ACCOUNT }, error: null }) };
      return chain;
    },
  };
}
const panelOf = container => container.children.find(child => child.tagName === 'DETAILS');
// The one collaboration page on screen (the latest mount's).
const page = () => doc.body.children.find(el => el.className === 'collab-page');
const title = () => page().all().find(el => el.tagName === 'H2');
const buttons = text => page().all().filter(el => el.tagName === 'BUTTON' && el.textContent === text);
const pageStatus = () => page().all().find(el => el.attributes.role === 'status');
const shows = id => page()?.open === true && title().dataset.hpoeCollaboration === id && doc.activeElement === title();

(async () => {
  // --- 1. The brief item's button ---------------------------------------------
  const digest = fs.readFileSync(path.join(root, 'assets/js/start-daily-digest.js'), 'utf8');
  // The renderer and the label helpers it uses (from the stage labels to the end of _renderBriefItem).
  const start = digest.indexOf('// HPOE collaboration stages');
  const itemStart = digest.indexOf('function _renderBriefItem(', start);
  const renderSource = digest.slice(start, digest.indexOf('\n}\n', itemStart) + 2);
  const opened = [];
  const sandbox = { document: doc, window: { HPOECollaboration: { openCollaboration: (id, options) => opened.push(JSON.parse(JSON.stringify([id, options]))) } }, String };
  vm.runInNewContext(renderSource + '\nthis.render = _renderBriefItem;', sandbox);
  const card = sandbox.render({ headline: 'You both agreed…', subhead: 'With Ann', action: { type: 'hpoe_open', collaborationId: 'acc', label: 'Record that we started' } });
  const actionButton = card.all().find(el => el.className === 'ie-brief-action');
  assert.ok(actionButton, 'the item has an action button');
  assert.equal(actionButton.textContent, 'Record that we started');
  actionButton.click();
  assert.deepEqual(opened, [['acc', { focus: null }]], 'it opens that collaboration');
  sandbox.render({ headline: 'x', action: { type: 'hpoe_open', collaborationId: 'c9', label: 'Review the outcome', focus: 'confirm' } })
    .all().find(el => el.className === 'ie-brief-action').click();
  assert.deepEqual(opened[1], ['c9', { focus: 'confirm' }], 'and asks for the step to focus');
  const noAction = sandbox.render({ headline: 'Waiting', action: null });
  assert.ok(!noAction.all().some(el => el.className === 'ie-brief-action'), 'no action, no button');
  sandbox.window.HPOECollaboration = {};
  const noApi = sandbox.render({ headline: 'x', action: { type: 'hpoe_open', collaborationId: 'acc', label: 'Go' } });
  assert.ok(!noApi.all().some(el => el.className === 'ie-brief-action'), 'no panel API, no button');
  const otherType = vm.runInNewContext('this.render', sandbox)({ headline: 'x', action: { type: 'something_else', collaborationId: 'acc' } });
  assert.ok(!otherType.all().some(el => el.className === 'ie-brief-action'), 'only hpoe_open actions render');

  // --- 2. Open on its own page, focused, even when Home mounts later ---------
  delete global.__hpoePendingOpen;
  assert.equal(engine.openCollaboration('acc'), true);
  assert.deepEqual(navigations, [], 'the member stays on the screen they are on');
  const container = new El('div');
  const client = fakeClient();
  engine.mount(container, client, ACCOUNT, () => ({ user_id: ACCOUNT }));
  await settle();
  assert.ok(shows('acc'), 'that collaboration is open and its title focused');
  assert.equal(title().textContent, 'Explore a small community garden');
  assert.ok(!page().all().some(el => /coding session/.test(el.textContent)), 'no other collaboration is on the page');
  assert.ok(!page().all().some(el => /fictional|211|delete my records/.test(el.textContent)), 'nor anything that is not this collaboration');
  assert.equal(panelOf(container).open, false, 'joining and leaving stay closed in Settings');
  assert.equal(global.__hpoePendingOpen, null, 'the request is consumed');

  // Opening again while mounted (already open).
  engine.openCollaboration('started');
  await settle();
  assert.ok(shows('started'));
  assert.equal(buttons('We’ve started').length, 0, 'an already started collaboration does not offer starting');
  engine.openCollaboration('acc');
  await settle();

  // --- 3. The existing control takes the action -------------------------------
  const [startButton] = buttons('We’ve started');
  assert.ok(startButton, 'the accepted collaboration offers "We’ve started"');
  startButton.click();
  await settle();
  assert.deepEqual(client.calls.filter(([name]) => name === 'hpoe_advance'), [['hpoe_advance', { p_actor: ACCOUNT, p_id: 'acc', p_action: 'start' }]],
    'through hpoe_advance, as the signed-in account');
  assert.ok(shows('acc'), 'the page stays on that collaboration');
  assert.match(pageStatus().textContent, /^Started\./, 'and says it was recorded');

  // A slow sign-in check: the member presses, closes, and opens another
  // collaboration. The press still counts, for the one it was made on, and the
  // other page says nothing about it.
  let release;
  const getUser = client.auth.getUser;
  client.auth.getUser = () => new Promise(resolve => { release = () => resolve(getUser()); });
  const writes = () => client.calls.filter(([name]) => name === 'hpoe_advance').length;
  const before = writes();
  buttons('We’ve started')[0].click();
  page().all().find(el => el.className === 'collab-close').click();
  engine.openCollaboration('started');
  await settle();
  release();
  await settle();
  assert.equal(writes(), before + 1);
  assert.equal(client.calls.filter(([name]) => name === 'hpoe_advance').at(-1)[1].p_id, 'acc');
  assert.ok(shows('started'));
  assert.equal(pageStatus().textContent, '', 'the other collaboration shows no message of its own');
  // And it doesn't take the member elsewhere from a page they left.
  const conversations = [];
  global.openMessageForUser = async id => conversations.push(id);
  buttons('Open your conversation')[0].click();
  page().all().find(el => el.className === 'collab-close').click();
  engine.openCollaboration('acc');
  await settle();
  release();
  await settle();
  assert.deepEqual(conversations, []);
  assert.ok(shows('acc'));
  client.auth.getUser = getUser;
  delete global.openMessageForUser;

  // A slow read that fails after another collaboration was opened says nothing
  // there; a read that fails for the open one does.
  const rpc = client.rpc;
  let failRead;
  client.rpc = (name, args) => (name === 'hpoe_my_collaborations' && !failRead
    ? new Promise(resolve => { failRead = () => resolve({ data: null, error: { message: 'down' } }); }) : rpc(name, args));
  engine.openCollaboration('acc');
  await settle();
  page().all().find(el => el.className === 'collab-close').click();
  engine.openCollaboration('started');
  await settle();
  failRead();
  await settle();
  assert.ok(shows('started'));
  assert.equal(pageStatus().textContent, '', 'an abandoned read’s failure is not shown on another collaboration');
  client.rpc = (name, args) => (name === 'hpoe_my_collaborations' ? Promise.resolve({ data: null, error: { message: 'down' } }) : rpc(name, args));
  engine.openCollaboration('acc');
  await settle();
  assert.match(pageStatus().textContent, /unavailable/);
  client.rpc = rpc;
  engine.openCollaboration('acc');
  await settle();
  assert.ok(shows('acc'));

  // Removing for both members: asked again, cancelled, then confirmed.
  const removals = () => client.calls.filter(([name, args]) => name === 'hpoe_advance' && args.p_action === 'remove');
  const removeFor = () => buttons('Remove for both members')[0];
  removeFor().click();
  await settle();
  assert.equal(removals().length, 0, 'the first press only asks');
  assert.equal(doc.activeElement.textContent, 'Cancel', 'with the safe choice focused');
  doc.activeElement.click();
  await settle();
  assert.equal(removals().length, 0, 'cancelling sends nothing');
  assert.equal(doc.activeElement, removeFor());
  removeFor().click();
  buttons('Yes, remove it')[0].click();
  await settle();
  assert.deepEqual(removals(), [['hpoe_advance', { p_actor: ACCOUNT, p_id: 'acc', p_action: 'remove' }]]);

  // A collaboration no longer listed.
  engine.openCollaboration('gone');
  await settle();
  assert.equal(pageStatus().textContent, 'That collaboration is no longer in your list.');
  assert.equal(doc.activeElement, title(), 'focus is on the page title');

  container.connected = false; // one signed-in page at a time, as in the app
  const failing = new El('div');
  const failingClient = fakeClient({ advanceError: { message: 'not allowed' } });
  engine.mount(failing, failingClient, ACCOUNT, () => ({ user_id: ACCOUNT }));
  await settle();
  engine.openCollaboration('acc');
  await settle();
  buttons('We’ve started')[0].click();
  await settle();
  assert.equal(pageStatus().textContent, 'Could not complete that action. Please try again.', 'a failed action says so');

  // --- 4. Hidden panel, changed account --------------------------------------

  failing.connected = false;
  const hidden = new El('div');
  const hiddenClient = fakeClient({ state: { eligible: false, enrolled: false, pending: false } });
  engine.mount(hidden, hiddenClient, ACCOUNT, () => ({ user_id: ACCOUNT }));
  await settle();
  engine.openCollaboration('acc');
  await settle();
  assert.equal(panelOf(hidden).hidden, true);
  assert.ok(!page()?.open, 'a member the panel is hidden from gets nothing');
  assert.ok(!hiddenClient.calls.some(([name]) => name === 'hpoe_my_collaborations'), 'and nothing is read for them');

  assert.equal(global.__hpoePendingOpen.id, 'acc');
  hidden.connected = false;
  // A press nobody could answer doesn't open something much later.
  global.__hpoePendingOpen.at -= 60000;
  let profile = { user_id: ACCOUNT };
  const switched = new El('div');
  const switchedClient = fakeClient();
  engine.mount(switched, switchedClient, ACCOUNT, () => profile);
  await settle();
  profile = { user_id: 'someone-else' };
  engine.openCollaboration('acc');
  await settle();
  assert.ok(!page()?.open, 'after the account changes, the old page does nothing');

  // Nothing to open.
  assert.equal(engine.openCollaboration(''), false);
  assert.equal(engine.openCollaboration(null), false);
  for (const panel of [container, failing, hidden, switched]) panel.connected = false;

  // Home rebuilt while its first check is still out: the old mount's late
  // answer doesn't take a press meant for the new one.
  const slow = () => {
    const slowClient = fakeClient();
    const answer = slowClient.rpc;
    slowClient.rpc = (name, args) => (name === 'hpoe_status' && !slowClient.release
      ? new Promise(resolve => { slowClient.release = () => resolve(answer(name, args)); }) : answer(name, args));
    return slowClient;
  };
  const oldMount = new El('div'), newMount = new El('div');
  const oldClient = slow(), newClient = slow();
  engine.mount(oldMount, oldClient, ACCOUNT, () => ({ user_id: ACCOUNT }));
  oldMount.connected = false;
  engine.mount(newMount, newClient, ACCOUNT, () => ({ user_id: ACCOUNT }));
  engine.openCollaboration('acc');
  oldClient.release();
  await settle();
  newClient.release();
  await settle();
  assert.ok(shows('acc'), 'the press opens once the new mount is ready');
  newMount.connected = false;

  // --- 5. Outcome steps: record, review, reuse --------------------------------
  global.HPOEReusableOutcomes = true;
  let outcomes = {
    review: { proposal_id: 'p-review', collaboration_id: 'review', kind: 'asset', description: 'Shared checklist', own_proposal: false, confirmed: false, own_reuse: false, joint_reuse: false },
    mine: { proposal_id: 'p-mine', collaboration_id: 'mine', kind: 'capability', description: 'Facilitation', own_proposal: true, confirmed: false, own_reuse: false, joint_reuse: false },
    reuse: { proposal_id: 'p-reuse', collaboration_id: 'reuse', kind: 'asset', description: 'Guide', own_proposal: false, confirmed: true, own_reuse: false, joint_reuse: false },
  };
  let changeError = null;
  const outcomeCalls = [];
  const settled = id => ({ id, incoming: false, recipe: 'garden', phase: 'started', own_confirmed: true, jointly_confirmed: true, peer_profile_id: 'ann' });
  const outcomeClient = (state = { eligible: true, enrolled: true, pending: false }) => ({
    auth: { getUser: async () => ({ data: { user: { id: ACCOUNT } }, error: null }) },
    rpc: async (name, args) => {
      if (name === 'hpoe_status') return { data: [state], error: null };
      if (name === 'hpoe_my_collaborations') return { data: ['none', 'review', 'mine', 'reuse'].map(settled), error: null };
      if (name === 'hpoe_my_reusable_outcomes') return { data: args.p_collaborations.map(id => outcomes[id]).filter(Boolean), error: null };
      if (name === 'hpoe_change_reusable_outcome') { outcomeCalls.push(args); return changeError ? { data: null, error: changeError } : { data: null, error: null }; }
      return { data: [], error: null };
    },
    from: () => { const chain = { select: () => chain, eq: () => chain, maybeSingle: async () => ({ data: { user_id: ACCOUNT }, error: null }) }; return chain; },
  });
  const formOf = (panel, id) => {
    assert.equal(title().dataset.hpoeCollaboration, id, panel && 'the form is this collaboration’s');
    return page().all().find(el => el.tagName === 'DETAILS' && el.className !== 'collab-more');
  };
  const outcomePanel = new El('div');
  engine.mount(outcomePanel, outcomeClient(), ACCOUNT, () => ({ user_id: ACCOUNT }));
  await settle();

  // Record what came out of it: the form opens on the description.
  engine.openCollaboration('none', { focus: 'propose' });
  await settle();
  assert.equal(doc.activeElement?.tagName, 'INPUT', 'the description field is focused');
  assert.equal(formOf(outcomePanel, 'none').open, true, 'the outcome form is expanded');
  buttons('Propose for shared reuse')[0].click();
  await settle();
  assert.equal(outcomeCalls.length, 0, 'an empty description is not sent');
  engine.openCollaboration('none', { focus: 'propose' });
  await settle();
  doc.activeElement.value = '  Planting guide  ';
  buttons('Propose for shared reuse')[0].click();
  await settle();
  assert.deepEqual(outcomeCalls.at(-1), { p_collaboration: 'none', p_action: 'propose', p_kind: 'asset', p_description: 'Planting guide' }, 'proposed through hpoe_change_reusable_outcome');

  // Review the outcome: the form opens on Confirm (only the other member has it).
  engine.openCollaboration('review', { focus: 'confirm' });
  await settle();
  assert.equal(doc.activeElement?.textContent, 'Confirm outcome and agree to reuse together');
  assert.equal(formOf(outcomePanel, 'review').open, true);
  doc.activeElement.click();
  await settle();
  assert.deepEqual(outcomeCalls.at(-1), { p_collaboration: 'review', p_action: 'confirm', p_proposal: 'p-review' });

  // The proposer has no Confirm: asking for it lands on the collaboration, says so.
  engine.openCollaboration('mine', { focus: 'confirm' });
  await settle();
  assert.equal(doc.activeElement, title());
  assert.match(pageStatus().textContent, /no longer available/);
  assert.ok(!formOf(outcomePanel, 'mine').all().some(el => el.textContent === 'Confirm outcome and agree to reuse together'), 'the proposer cannot confirm their own outcome');

  // Reuse: only once confirmed.
  engine.openCollaboration('reuse', { focus: 'reuse' });
  await settle();
  assert.equal(doc.activeElement?.textContent, 'Report that we reused this outcome');
  doc.activeElement.click();
  await settle();
  assert.deepEqual(outcomeCalls.at(-1), { p_collaboration: 'reuse', p_action: 'report_reuse', p_proposal: 'p-reuse' });
  engine.openCollaboration('review', { focus: 'reuse' });
  await settle();
  assert.equal(doc.activeElement, title(), 'no reuse before confirmation');
  assert.ok(!formOf(outcomePanel, 'review').all().some(el => el.textContent === 'Report that we reused this outcome'));

  // Withdrawn by the other member before the review: the step is gone.
  delete outcomes.review;
  engine.openCollaboration('review', { focus: 'confirm' });
  await settle();
  assert.equal(doc.activeElement, title());
  assert.match(pageStatus().textContent, /no longer available/);

  // A refused change (e.g. the server's checks) says so.
  outcomes.review = { proposal_id: 'p-review', collaboration_id: 'review', kind: 'asset', description: 'Shared checklist', own_proposal: false, confirmed: false, own_reuse: false, joint_reuse: false };
  changeError = { message: 'Outcome unavailable or changed', code: '42501' };
  engine.openCollaboration('review', { focus: 'confirm' });
  await settle();
  doc.activeElement.click();
  await settle();
  assert.equal(formOf(outcomePanel, 'review').all().find(el => el.attributes.role === 'status').textContent, 'Could not complete that action. Please try again.');
  changeError = null;
  outcomePanel.connected = false;

  // Actions paused for the account: no form to record with.
  const paused = new El('div');
  const pausedCalls = outcomeCalls.length;
  engine.mount(paused, outcomeClient({ eligible: false, enrolled: true, pending: false }), ACCOUNT, () => ({ user_id: ACCOUNT }));
  await settle();
  engine.openCollaboration('none', { focus: 'propose' });
  await settle();
  assert.notEqual(doc.activeElement?.tagName, 'INPUT', 'no description field while actions are paused');
  assert.equal(outcomeCalls.length, pausedCalls, 'and nothing is sent');
  paused.connected = false;

  console.log('hpoe open collaboration (Journey 4): ok');
})().catch((error) => { console.error(error); process.exit(1); });
