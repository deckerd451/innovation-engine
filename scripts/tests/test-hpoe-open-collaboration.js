#!/usr/bin/env node
'use strict';

// Journey 4: from a Daily Brief collaboration item to the action on Home.
//  1. The brief item's button calls HPOECollaboration.openCollaboration with
//     that collaboration's id; no button without an action or without the
//     panel's API.
//  2. openCollaboration shows Home and opens the collaboration panel on that
//     collaboration (focused), also when Home mounts the panel afterwards.
//  3. The existing control then takes the action through hpoe_advance with
//     the signed-in account as actor; a failed action says so.
//  4. A collaboration no longer listed says so; members the panel is hidden
//     from, and a changed account, get nothing.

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
  get isConnected() { return true; }
  append(...nodes) { for (const node of nodes) if (node && typeof node === 'object') this.children.push(node); }
  appendChild(node) { this.append(node); return node; }
  prepend(...nodes) { this.children.unshift(...nodes.filter(node => node && typeof node === 'object')); }
  replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  focus() { doc.activeElement = this; }
  scrollIntoView() { this.scrolled = true; }
  click() { this.dispatchEvent(new Event('click')); }
  add() {}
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
const headingFor = (container, id) => panelOf(container).all().find(el => el.dataset.hpoeCollaboration === id);
const buttonsIn = (container, text) => panelOf(container).all().filter(el => el.tagName === 'BUTTON' && el.textContent === text);
const statusOf = container => panelOf(container).all().find(el => el.attributes.role === 'status');

(async () => {
  // --- 1. The brief item's button ---------------------------------------------
  const digest = fs.readFileSync(path.join(root, 'assets/js/start-daily-digest.js'), 'utf8');
  const start = digest.indexOf('function _renderBriefItem(');
  const renderSource = digest.slice(start, digest.indexOf('\n}\n', start) + 2);
  const opened = [];
  const sandbox = { document: doc, window: { HPOECollaboration: { openCollaboration: id => opened.push(id) } }, String };
  vm.runInNewContext(renderSource + '\nthis.render = _renderBriefItem;', sandbox);
  const card = sandbox.render({ headline: 'You both agreed…', subhead: 'With Ann', action: { type: 'hpoe_open', collaborationId: 'acc', label: 'Record that we started' } });
  const actionButton = card.all().find(el => el.className === 'ie-brief-action');
  assert.ok(actionButton, 'the item has an action button');
  assert.equal(actionButton.textContent, 'Record that we started');
  actionButton.click();
  assert.deepEqual(opened, ['acc'], 'it opens that collaboration');
  const noAction = sandbox.render({ headline: 'Waiting', action: null });
  assert.ok(!noAction.all().some(el => el.className === 'ie-brief-action'), 'no action, no button');
  sandbox.window.HPOECollaboration = {};
  const noApi = sandbox.render({ headline: 'x', action: { type: 'hpoe_open', collaborationId: 'acc', label: 'Go' } });
  assert.ok(!noApi.all().some(el => el.className === 'ie-brief-action'), 'no panel API, no button');
  const otherType = vm.runInNewContext('this.render', sandbox)({ headline: 'x', action: { type: 'something_else', collaborationId: 'acc' } });
  assert.ok(!otherType.all().some(el => el.className === 'ie-brief-action'), 'only hpoe_open actions render');

  // --- 2. Open on Home, focused, even when Home mounts the panel later -------
  delete global.__hpoePendingOpen;
  assert.equal(engine.openCollaboration('acc'), true);
  assert.deepEqual(navigations, ['home'], 'Home is shown');
  const container = new El('div');
  const client = fakeClient();
  engine.mount(container, client, ACCOUNT, () => ({ user_id: ACCOUNT }));
  await settle();
  assert.equal(panelOf(container).open, true, 'the panel opened');
  assert.equal(doc.activeElement, headingFor(container, 'acc'), 'that collaboration is focused');
  assert.equal(headingFor(container, 'acc').scrolled, true, 'and scrolled into view');
  assert.equal(global.__hpoePendingOpen, null, 'the request is consumed');

  // Opening again while mounted (already open).
  engine.openCollaboration('started');
  await settle();
  assert.equal(doc.activeElement, headingFor(container, 'started'));

  // --- 3. The existing control takes the action -------------------------------
  const [startButton] = buttonsIn(container, 'Record that we started');
  assert.ok(startButton, 'the accepted collaboration offers "Record that we started"');
  startButton.click();
  await settle();
  assert.deepEqual(client.calls.filter(([name]) => name === 'hpoe_advance'), [['hpoe_advance', { p_actor: ACCOUNT, p_id: 'acc', p_action: 'start' }]],
    'through hpoe_advance, as the signed-in account');

  // A collaboration no longer listed.
  engine.openCollaboration('gone');
  await settle();
  assert.equal(statusOf(container).textContent, 'That collaboration is no longer in your list.');
  assert.equal(doc.activeElement, panelOf(container).children[0], 'focus returns to the panel heading');

  const failing = new El('div');
  const failingClient = fakeClient({ advanceError: { message: 'not allowed' } });
  engine.mount(failing, failingClient, ACCOUNT, () => ({ user_id: ACCOUNT }));
  await settle();
  engine.openCollaboration('acc');
  await settle();
  buttonsIn(failing, 'Record that we started')[0].click();
  await settle();
  assert.equal(statusOf(failing).textContent, 'Could not complete that action. Please try again.', 'a failed action says so');

  // --- 4. Hidden panel, changed account --------------------------------------

  const hidden = new El('div');
  const hiddenClient = fakeClient({ state: { eligible: false, enrolled: false, pending: false } });
  engine.mount(hidden, hiddenClient, ACCOUNT, () => ({ user_id: ACCOUNT }));
  await settle();
  engine.openCollaboration('acc');
  await settle();
  assert.equal(panelOf(hidden).hidden, true);
  assert.equal(panelOf(hidden).open, false, 'a member the panel is hidden from gets nothing');
  assert.ok(!hiddenClient.calls.some(([name]) => name === 'hpoe_my_collaborations'), 'and nothing is read for them');

  let profile = { user_id: ACCOUNT };
  const switched = new El('div');
  const switchedClient = fakeClient();
  engine.mount(switched, switchedClient, ACCOUNT, () => profile);
  await settle();
  profile = { user_id: 'someone-else' };
  engine.openCollaboration('acc');
  await settle();
  assert.equal(panelOf(switched).open, false, 'after the account changes, the old panel does nothing');

  // Nothing to open.
  assert.equal(engine.openCollaboration(''), false);
  assert.equal(engine.openCollaboration(null), false);

  console.log('hpoe open collaboration (Journey 4): ok');
})().catch((error) => { console.error(error); process.exit(1); });
