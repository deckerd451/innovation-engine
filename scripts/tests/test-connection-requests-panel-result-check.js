#!/usr/bin/env node

// Regression: connections.js's acceptConnectionRequest/declineConnectionRequest/
// cancelConnectionRequest/removeConnection all resolve to a { success, error }
// result on a handled failure (RLS denial, stale/already-actioned row, missing
// profile, etc.) rather than rejecting -- a bare try/catch around the call
// never sees those, so the Connections panel (assets/js/connectionRequests.js)
// used to show a false "Connection accepted!"/"Request declined."/"Request
// cancelled."/"Connection removed." success notification even when the action
// had actually failed. node-panel.js and unified-notification-system.js
// already read `result.success` correctly for the same functions; this
// verifies connectionRequests.js's four handlers now do too, and that the
// helper it uses to extract an error message handles every shape
// connections.js actually returns (a plain string, an { message } object, or
// nothing at all).

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '../..');
const src = fs.readFileSync(path.join(root, 'assets/js/connectionRequests.js'), 'utf8');

const handlers = [
  { action: 'accept', call: 'acceptConnectionRequest' },
  { action: 'decline', call: 'declineConnectionRequest' },
  { action: 'cancel', call: 'cancelConnectionRequest' },
  { action: 'remove', call: 'removeConnection' },
];

for (const { action, call } of handlers) {
  const callSite = new RegExp(`const result = await ${call}\\(btn\\.dataset\\.id\\);\\s*\\n\\s*if \\(!result\\?\\.success\\) throw new Error\\(`);
  assert.match(src, callSite,
    `the ${action} handler must capture ${call}()'s result and throw when result.success is falsy, instead of assuming the call always succeeded`);
}

// The old bug: showing a success/info notification unconditionally right
// after the call, with no result captured and no success check in between.
for (const { action, call } of handlers) {
  const blindSuccess = new RegExp(`await ${call}\\(btn\\.dataset\\.id\\);\\s*\\n\\s*(?:showPanelNotification|notify)\\([^)]*'(?:success|info)'\\)`);
  assert.doesNotMatch(src, blindSuccess,
    `the ${action} handler must not show a success notification without first checking ${call}()'s result`);
}

// Every catch block must also re-render its own section so a failed action
// leaves the button in its normal state instead of stuck showing a spinner
// forever (the result-check throw above routes failures through here too).
// The received list is drawn in the panel or inline in Inbox; \`notify\` is
// the panel's notification or the Inbox list's status line, and
// \`afterChange\` re-renders (and refreshes the count) either way.
assert.match(src, /const notify = inline\s*\n?\s*\? [\s\S]*?: showPanelNotification;/);
assert.match(src, /const afterChange = async \(\) => \{[\s\S]*?await loadReceivedRequests\(target\);[\s\S]*?await loadAllSections\(\);[\s\S]*?await refreshPendingCount\(\);/);
assert.match(src, /if \(!result\?\.success\) throw new Error\(connectionActionErrorMessage\(result, 'Failed to accept connection request\.'\)\);\s*\n\s*notify\('Connection accepted!', 'success'\);\s*\n\s*forgetAnswered\('received', btn\.dataset\.id\);\s*\n\s*await afterChange\(\);\s*\n\s*\} catch \(err\) \{\s*\n\s*notify\(err\.message, 'error'\);\s*\n\s*await loadReceivedRequests\(target\);/,
  'a failed accept must show an accurate error and restore the button via a re-render, not leave it stuck mid-spin');
assert.match(src, /if \(!result\?\.success\) throw new Error\(connectionActionErrorMessage\(result, 'Failed to cancel connection request\.'\)\);\s*\n\s*showPanelNotification\('Request cancelled\.', 'info'\);\s*\n\s*forgetAnswered\('sent', btn\.dataset\.id\);\s*\n\s*await loadSentRequests\(\);\s*\n\s*\} catch \(err\) \{\s*\n\s*showPanelNotification\(err\.message, 'error'\);\s*\n\s*await loadSentRequests\(\);/,
  'a failed cancel must show an accurate error and restore the button via a re-render, not leave it stuck mid-spin');

// --- connectionActionErrorMessage(): behavioral check of every result shape
// connections.js actually returns (see e.g. cancelConnectionRequest's
// `{ success: false, error: "Missing id" }` vs acceptConnectionRequest's
// `{ success: false, error: readErr }` where readErr is a Supabase error
// object carrying .message).
const fnMatch = src.match(/function connectionActionErrorMessage\([\s\S]*?\n\}/);
assert.ok(fnMatch, 'connectionActionErrorMessage() must exist so every handler extracts errors the same way');

const sandbox = {};
vm.createContext(sandbox);
vm.runInContext(`${fnMatch[0]}\nglobalThis.connectionActionErrorMessage = connectionActionErrorMessage;`, sandbox);

assert.equal(sandbox.connectionActionErrorMessage({ success: false, error: 'Missing id' }, 'fallback'), 'Missing id',
  'a plain string error (e.g. cancelConnectionRequest\'s early-exit errors) must be used as-is');
assert.equal(sandbox.connectionActionErrorMessage({ success: false, error: { message: 'RLS denied' } }, 'fallback'), 'RLS denied',
  'a Supabase-style error object must use its .message');
assert.equal(sandbox.connectionActionErrorMessage({ success: false }, 'fallback'), 'fallback',
  'a result with no error detail at all must fall back to the caller-supplied message, never crash or say "undefined"');
assert.equal(sandbox.connectionActionErrorMessage(undefined, 'fallback'), 'fallback',
  'a missing result must fall back cleanly rather than throwing on optional chaining');

// --- A failed read is not an empty list. connections.js's three request
// lists used to log the error and answer [], so the panel and Inbox showed
// "No pending requests" (or nothing at all) while someone was waiting.
(async () => {
  const connectionsSrc = fs.readFileSync(path.join(root, 'assets/js/connections.js'), 'utf8')
    .replace(/^export default \{[\s\S]*?^\};?/m, '').replace(/^export /gm, '');
  let failing = null;
  let asked = [];
  const rows = {
    connections: [{ id: 'c1', from_user_id: 'eli', to_user_id: 'me', status: 'pending' }],
    community: [{ id: 'eli', name: 'Eli' }, { id: 'me', name: 'Me' }],
  };
  const from = (table) => {
    const query = { then: (resolve) => resolve(failing === table ? { data: null, error: { message: `${table} unavailable` } } : { data: rows[table], error: null }) };
    ['select', 'eq', 'or', 'in', 'order'].forEach(name => { query[name] = (...args) => { asked.push(args.join(' ')); return query; }; });
    return query;
  };
  const window = { addEventListener() {}, supabase: { from }, currentUserProfile: { id: 'me' } };
  const context = vm.createContext({ window, console: { log() {}, warn() {}, error() {} } });
  vm.runInContext(`${connectionsSrc}\nglobalThis.lists = { getPendingRequestsReceived, getPendingRequestsSent, getAcceptedConnections };`, context);

  for (const [name, list] of Object.entries(context.lists)) {
    failing = null;
    assert.equal((await list()).length, 1, `${name}() still answers the rows`);
    for (const table of ['connections', 'community']) {
      failing = table;
      await assert.rejects(list(), new RegExp(`${table} unavailable`), `${name}() must reject when ${table} can't be read, never answer an empty list`);
    }
  }
  failing = null;
  window.currentUserProfile = { id: 'someone-else' };
  asked = [];
  await context.lists.getPendingRequestsReceived();
  assert.ok(asked.includes('to_user_id someone-else') && !asked.includes('to_user_id me'),
    "after the account changes, the lists are read for the new member, not the previous one's cached id");

  console.log('Connections panel result-check regression: all checks passed');
})().catch(error => { console.error(error); process.exit(1); });
