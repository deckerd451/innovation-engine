// Claiming a CharlestonHacks project (plan "CharlestonHacks projects in
// Discover", PR 3).
//
// A team member opens the claim link the owner sent (…#claim=CODE). A tiny
// inline script in index.html moves the code into this tab's sessionStorage
// and removes it from the address bar before anything else runs, so it
// survives a GitHub or Google sign-in in the same tab and is never left in
// the URL or history. Once the member is signed in, the code is sent to
// claim_hackathon_project and forgotten. The member confirms the project is
// theirs and makes their choices; everything is off until they turn it on.
// "Your hackathon projects" in You (Your work) lets them change or withdraw
// at any time.
//
// Every choice is saved by the database functions of 20261208, which check
// that the caller claimed the project. Text from the database is set as
// text, never HTML.
(function (root) {
  'use strict';

  const KEY = 'hackathon-claim';
  const MAX_AGE = 24 * 3600 * 1000;
  const STATUS = [
    ['unknown', 'Status not given'],
    ['active', 'Still going'],
    ['open_to_help', 'Open to help'],
    ['done', 'Done'],
  ];

  const node = (tag, text, className) => {
    const el = document.createElement(tag);
    if (text !== undefined && text !== null) el.textContent = text;
    if (className) el.className = className;
    return el;
  };
  const button = (label, className = '') => { const b = node('button', label, className); b.type = 'button'; return b; };
  const rpc = (name, args) => root.supabase?.rpc ? root.supabase.rpc(name, args) : Promise.resolve({ error: { message: 'offline' } });
  const signedIn = () => !!root.currentUserProfile?.id;
  // Every response is checked against the account that asked for it: after a
  // sign-out or a different sign-in, a late response is dropped before any
  // member data is shown.
  let generation = 0;
  const session = () => ({ gen: generation, id: root.currentUserProfile?.id || null });
  const current = asked => !!asked.id && asked.gen === generation && root.currentUserProfile?.id === asked.id;

  function pending() {
    try {
      const raw = sessionStorage.getItem(KEY);
      if (!raw) return null;
      const value = JSON.parse(raw);
      if (!value?.code || typeof value.code !== 'string' || !(Date.now() - value.at < MAX_AGE)) { forget(); return null; }
      return value.code;
    } catch (_) { return null; }
  }
  function forget() { try { sessionStorage.removeItem(KEY); } catch (_) {} }

  // ---------------------------------------------------------------- dialog
  // One native dialog, reused: it keeps focus inside and Escape closes it.
  let dialog = null;
  function sheet(titleText) {
    if (!dialog) {
      dialog = node('dialog', undefined, 'hc-dialog');
      dialog.setAttribute('aria-labelledby', 'hc-title');
      document.body.append(dialog);
      dialog.addEventListener('cancel', () => { returnFocus(); });
    }
    const title = node('h2', titleText, 'hc-title');
    title.id = 'hc-title';
    const close = button('×', 'hc-close');
    close.setAttribute('aria-label', 'Close');
    close.onclick = () => { dialog.close(); returnFocus(); };
    const body = node('div', undefined, 'hc-body');
    dialog.replaceChildren(close, title, body);
    if (!dialog.open) {
      sheet.opener = document.activeElement;
      dialog.showModal();
    }
    title.tabIndex = -1;
    title.focus();
    return body;
  }
  function returnFocus() {
    const opener = sheet.opener;
    sheet.opener = null;
    if (opener && opener.isConnected && typeof opener.focus === 'function') opener.focus();
  }
  function closeSheet() { if (dialog?.open) dialog.close(); returnFocus(); }

  function projectSummary(p) {
    const box = node('div', undefined, 'hc-project');
    box.append(node('strong', p.title, 'hc-project-title'), node('span', p.hackathon, 'hc-project-event'));
    box.append(node('p', p.team_summary || p.summary, 'hc-project-summary'));
    const link = node('a', 'View on Devpost');
    link.href = p.source_url; link.target = '_blank'; link.rel = 'noopener noreferrer';
    box.append(link);
    return box;
  }

  // ---------------------------------------------------------------- claim
  let claiming = false;
  async function claimPending() {
    const code = pending();
    if (!code || claiming) return;
    if (!signedIn()) { showLoginNote(true); return; }
    claiming = true;
    showLoginNote(false);
    const asked = session();
    try {
      const { data, error } = await rpc('claim_hackathon_project', { p_code: code });
      if (!current(asked)) return;
      if (error) {
        // Kept for a retry: nothing was recorded.
        const body = sheet('Your project link');
        body.append(node('p', 'We couldn’t check your link just now. Check your connection and try again.'));
        const retry = button('Try again', 'hc-primary');
        retry.onclick = () => { closeSheet(); claimPending(); };
        body.append(retry);
        return;
      }
      const result = Array.isArray(data) ? data[0] : data;
      if (result?.outcome === 'not_signed_in') return;
      forget();
      if (result?.outcome === 'rate_limited') {
        const body = sheet('Too many tries');
        body.append(node('p', 'There have been too many project links tried from your account in the last hour. Open your link again in an hour.'));
        return;
      }
      if (result?.outcome !== 'claimed' || !result.project_id) {
        const body = sheet('This link doesn’t work');
        body.append(node('p', 'It may have expired or been replaced. Ask CharlestonHacks for a new link for your project.'));
        return;
      }
      await confirmProject(result.project_id, asked);
    } finally {
      claiming = false;
    }
  }

  async function mine() {
    const { data, error } = await rpc('my_hackathon_projects', {});
    if (error || !Array.isArray(data)) throw error || Error('unavailable');
    return data;
  }

  async function confirmProject(projectId, asked = session()) {
    let project;
    try { project = (await mine()).find(p => p.id === projectId); } catch (_) { project = null; }
    if (!current(asked)) return;
    if (!project) {
      const body = sheet('Your hackathon project');
      body.append(node('p', 'Your claim was recorded, but the project couldn’t be shown just now. You’ll find it in You, under Your hackathon projects.'));
      return;
    }
    const body = sheet('Is this your project?');
    body.append(projectSummary(project));
    if (project.teammates?.length) {
      body.append(node('p', `Also claimed by ${project.teammates.map(t => t.name).join(', ')}.`, 'hc-note'));
    }
    body.append(node('p', 'Nothing is shown to anyone until you choose it on the next screen.', 'hc-note'));
    const yes = button('Yes, I worked on it', 'hc-primary');
    const no = button('No, not mine');
    yes.onclick = () => choices(project, { first: true });
    no.onclick = async () => {
      no.disabled = yes.disabled = true;
      const asked = session();
      const { error } = await rpc('withdraw_hackathon_project_claim', { p_project: project.id });
      if (!current(asked)) return;
      const done = sheet(error ? 'That didn’t work' : 'Claim removed');
      done.append(node('p', error ? 'Your claim couldn’t be removed just now. You can remove it in You, under Your hackathon projects.' : 'You’re not linked to this project.'));
      refreshYou();
    };
    const row = node('div', undefined, 'hc-actions');
    row.append(yes, no);
    body.append(row);
  }

  // ---------------------------------------------------------------- choices
  function check(label, hint, checked, name) {
    const wrap = node('label', undefined, 'hc-check');
    const input = node('input');
    input.type = 'checkbox'; input.checked = !!checked; input.name = name;
    const text = node('span');
    text.append(node('strong', label), node('small', hint));
    wrap.append(input, text);
    return wrap;
  }

  function choices(project, { first = false } = {}) {
    const body = sheet(first ? 'Your choices' : project.title);
    if (!first) body.append(projectSummary(project));
    const form = node('form', undefined, 'hc-form');
    form.noValidate = true;
    form.append(
      check('Show this project in Discover', 'Members who describe a related idea see its title, summary, tech and Devpost link. Any team member who claimed it can change this.', project.published, 'publish'),
      check('Show my name on it', 'Only your name, only on this project. Your teammates choose for themselves.', project.show_name, 'show_name'),
      check('People can message me about it', 'They reach you through Inbox. Without this, no one can contact you through the project.', project.allow_messages, 'allow_messages'));
    const statusSet = node('fieldset', undefined, 'hc-status');
    statusSet.append(node('legend', 'Where it stands'));
    for (const [value, label] of STATUS) {
      const opt = node('label');
      const radio = node('input');
      radio.type = 'radio'; radio.name = 'status'; radio.value = value; radio.checked = (project.status || 'unknown') === value;
      opt.append(radio, ` ${label}`);
      statusSet.append(opt);
    }
    form.append(statusSet);
    const summaryLabel = node('label', undefined, 'hc-summary');
    summaryLabel.append(node('strong', 'Summary'), node('small', 'Starts from your Devpost text. 20 to 600 characters; leave it empty to use the Devpost text.'));
    const summary = node('textarea');
    summary.name = 'summary'; summary.rows = 5; summary.maxLength = 600;
    summary.value = project.team_summary || project.summary || '';
    summaryLabel.append(summary);
    form.append(summaryLabel);
    const error = node('p', undefined, 'hc-error');
    error.setAttribute('role', 'alert');
    const save = node('button', 'Save', 'hc-primary');
    save.type = 'submit';
    const actions = node('div', undefined, 'hc-actions');
    actions.append(save);
    if (!first) {
      const leave = button('Withdraw my claim', 'hc-danger');
      leave.onclick = () => withdraw(project);
      actions.append(leave);
    }
    form.append(error, actions);
    form.onsubmit = async event => {
      event.preventDefault();
      error.textContent = '';
      const text = summary.value.trim();
      const original = (project.summary || '').trim();
      if (text && text !== original && (text.length < 20 || text.length > 600)) {
        error.textContent = 'The summary needs 20 to 600 characters.';
        summary.focus();
        return;
      }
      save.disabled = true;
      const asked = session();
      const args = {
        p_project: project.id,
        p_publish: form.elements.publish.checked,
        p_status: form.querySelector('input[name=status]:checked')?.value || 'unknown',
        p_show_name: form.elements.show_name.checked,
        p_allow_messages: form.elements.allow_messages.checked,
      };
      if (!text || text === original) args.p_clear_summary = true; else args.p_team_summary = text;
      const { error: failed } = await rpc('set_hackathon_project_choices', args);
      if (!current(asked)) return;
      save.disabled = false;
      if (failed) { error.textContent = 'Your choices couldn’t be saved. Try again.'; return; }
      const done = sheet('Saved');
      done.append(node('p', args.p_publish
        ? `${project.title} is shown in Discover${args.p_show_name ? ', with your name' : ''}.${args.p_allow_messages ? ' People can message you about it.' : ''}`
        : `${project.title} is not shown in Discover.`));
      done.append(node('p', 'You can change this anytime in You, under Your hackathon projects.', 'hc-note'));
      const ok = button('Done', 'hc-primary');
      ok.onclick = closeSheet;
      done.append(ok);
      ok.focus();
      refreshYou();
    };
    body.append(form);
  }

  function withdraw(project) {
    const body = sheet('Withdraw your claim?');
    body.append(node('p', `You’ll no longer be linked to ${project.title}, and your name and messages are removed from it at once. If you’re the last team member who claimed it, it’s also hidden from Discover.`));
    const yes = button('Withdraw', 'hc-danger');
    const no = button('Keep my claim');
    no.onclick = () => choices(project);
    yes.onclick = async () => {
      yes.disabled = no.disabled = true;
      const asked = session();
      const { error } = await rpc('withdraw_hackathon_project_claim', { p_project: project.id });
      if (!current(asked)) return;
      const done = sheet(error ? 'That didn’t work' : 'Claim withdrawn');
      done.append(node('p', error ? 'Your claim couldn’t be withdrawn just now. Try again.' : `You’re no longer linked to ${project.title}.`));
      refreshYou();
    };
    const row = node('div', undefined, 'hc-actions');
    row.append(yes, no);
    body.append(row);
    yes.focus();
  }

  // ---------------------------------------------------------------- You
  // "Your hackathon projects", inside Your work. Shown only to members with
  // a claim.
  let section = null;
  async function paintYou() {
    if (!section?.isConnected) return;
    const asked = session();
    if (!asked.id) { section.hidden = true; section.replaceChildren(); return; }
    let projects;
    try { projects = await mine(); } catch (_) { projects = []; }
    if (!section?.isConnected || !current(asked)) return;
    section.hidden = !projects.length;
    const list = node('ul', undefined, 'hc-you-list');
    for (const p of projects) {
      const li = node('li');
      const open = button('', 'hc-you-item');
      open.append(node('strong', p.title),
        node('span', `${p.published ? 'Shown in Discover' : 'Not shown'} · ${(STATUS.find(s => s[0] === p.status) || STATUS[0])[1]}`));
      open.onclick = () => choices(p);
      li.append(open);
      list.append(li);
    }
    section.replaceChildren(node('h3', 'Your hackathon projects', 'hc-you-title'), list);
  }
  function refreshYou() { paintYou(); }
  function attach(container) {
    if (!container) return;
    section = node('section', undefined, 'home-section hc-you');
    section.hidden = true;
    section.setAttribute('aria-label', 'Your hackathon projects');
    container.append(section);
    if (signedIn()) paintYou();
  }

  // ---------------------------------------------------------------- login
  function showLoginNote(on) {
    const panel = document.querySelector('#login-section .ie-login-module');
    let note = document.getElementById('hc-login-note');
    if (!on) { note?.remove(); return; }
    // The sign-in buttons show at once for a claim (front-door.js).
    root.FrontDoor?.showSignIn?.('claim', { focus: false });
    if (!panel || note) return;
    note = node('p', 'Sign in or join with GitHub or Google to claim your CharlestonHacks project. Nothing is shown until you choose.', 'hc-login-note');
    note.id = 'hc-login-note';
    note.setAttribute('role', 'status');
    panel.prepend(note);
  }

  // The account at load counts as the current one (no bump for it).
  let lastAccount = root.currentUserProfile?.id || null;
  root.addEventListener('profile-loaded', () => {
    const id = root.currentUserProfile?.id || null;
    if (id !== lastAccount) { generation += 1; lastAccount = id; }
    claimPending(); paintYou();
  });
  root.addEventListener('user-logged-out', () => {
    generation += 1; lastAccount = null;
    claiming = false;
    closeSheet();
    if (section) { section.hidden = true; section.replaceChildren(); }
  });
  const start = () => { if (pending()) claimPending(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();

  root.HackathonClaims = { attach, claimPending, refresh: refreshYou };
})(typeof window !== 'undefined' ? window : globalThis);
