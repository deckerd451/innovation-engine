// Admin: CharlestonHacks projects (plan "CharlestonHacks projects in Discover",
// PR 2). For each project: create, copy and revoke its claim link, see who
// claimed it and their choices, unpublish it, and remove a wrong claim.
//
// Everything goes through the admin functions of 20261208_hackathon_projects,
// which check private.is_admin() on the server. A claim code is shown once,
// when it is made: only its hash is stored. Admins can unpublish but never
// publish; only a team member can. Member names are set as text, never HTML.

const node = (tag, text, className) => {
  const element = document.createElement(tag);
  if (text !== undefined && text !== null) element.textContent = text;
  if (className) element.className = className;
  return element;
};
const button = (label, className = '') => {
  const b = node('button', label, className);
  b.type = 'button';
  return b;
};
const STATUS = { unknown: 'Status not given', active: 'Still going', open_to_help: 'Open to help', done: 'Done' };
const day = value => {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime())
    ? date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
    : '';
};

// The link a team opens. The code travels in the fragment, which browsers
// never send to the site's server or logs.
export function claimLink(code, base = location.href) {
  const url = new URL(base);
  url.search = '';
  url.hash = `claim=${encodeURIComponent(code)}`;
  return url.href;
}

// A destructive action asks once more, in place: the first press turns the
// button into "Confirm: …" with a Cancel beside it.
function confirming(host, label, confirmLabel, run) {
  const start = button(label, 'admin-hp-danger');
  start.onclick = () => {
    const yes = button(confirmLabel, 'admin-hp-danger admin-hp-confirm');
    const no = button('Cancel');
    const pair = node('span', undefined, 'admin-hp-confirm-pair');
    pair.append(yes, no);
    start.replaceWith(pair);
    yes.focus();
    no.onclick = () => { pair.replaceWith(start); start.focus(); };
    yes.onclick = async () => { yes.disabled = no.disabled = true; await run(); };
  };
  host.append(start);
  return start;
}

async function copy(text, target) {
  try {
    await navigator.clipboard.writeText(text);
    target.textContent = 'Copied';
  } catch (_) {
    target.textContent = 'Copy failed: select the link and copy it';
  }
}

export async function renderHackathonProjects(container, { navigate } = {}) {
  const root = node('section', undefined, 'admin-hub admin-hp');
  container.replaceChildren(root);
  root.innerHTML = `<header class="admin-hub-heading"><div><p class="admin-hub-eyebrow">Community</p>
      <h2>CharlestonHacks projects</h2>
      <p class="admin-hub-lede">A project appears in Discover only after a team member opens its claim link, signs in and chooses to publish it.
      Each person decides whether their name is shown and whether people can message them. You can unpublish a project or remove a wrong claim; only a team member can publish.</p></div></header>
    <p class="admin-hub-status" role="status" aria-live="polite"></p>
    <div class="admin-hp-made" aria-live="polite"></div>
    <div class="admin-hub-metrics admin-hp-summary"></div>
    <ul class="admin-hp-list" aria-label="Projects"></ul>`;
  const back = button('‹ Community', 'admin-hp-back');
  back.onclick = () => navigate?.('community');
  root.prepend(back);
  const status = root.querySelector('.admin-hub-status');
  const summary = root.querySelector('.admin-hp-summary');
  const list = root.querySelector('.admin-hp-list');
  // A new claim link is shown here, outside the list, so a failed refresh
  // can never lose it: it stays until the owner closes it.
  const made = root.querySelector('.admin-hp-made');
  const rpc = (name, args) => window.supabase.rpc(name, args);
  const say = text => { status.textContent = text; };

  async function act(promise, done) {
    const { error } = await promise;
    if (error) { say(`That did not work: ${error.message || 'try again'}.`); return false; }
    say(done);
    await load(false);
    return true;
  }

  function metric(label, value, note) {
    const card = node('article', undefined, 'admin-hub-metric');
    card.append(node('span', label), node('strong', String(value)), node('small', note));
    summary.append(card);
  }

  function project(p) {
    const item = node('li', undefined, 'admin-hp-project');
    item.dataset.projectId = p.id;
    const head = node('div', undefined, 'admin-hp-head');
    const title = node('h3', p.title);
    title.id = `admin-hp-${p.id}`;
    item.setAttribute('aria-labelledby', title.id);
    const meta = node('p', undefined, 'admin-hp-meta');
    const link = node('a', 'Devpost page');
    link.href = p.source_url; link.target = '_blank'; link.rel = 'noopener noreferrer';
    meta.append(`${p.hackathon} · `, link);
    head.append(title, meta);
    const state = node('p', undefined, 'admin-hp-state');
    state.append(node('strong', p.published ? 'Published' : 'Not published', p.published ? 'admin-hp-on' : 'admin-hp-off'),
      ` · ${STATUS[p.status] || STATUS.unknown}`);
    if (p.context_only) state.append(' · Context only: shares the platform’s name, never recommended');
    item.append(head, state);

    // Claim link.
    const linkBox = node('div', undefined, 'admin-hp-link');
    const codeLine = {
      none: 'No claim link yet.',
      active: `Claim link active until ${day(p.code_expires_at)}.`,
      expired: `Claim link expired on ${day(p.code_expires_at)}.`,
      revoked: 'Claim link revoked.',
    }[p.code_state] || 'Claim link state unknown.';
    linkBox.append(node('p', codeLine));
    const actions = node('div', undefined, 'admin-hp-actions');
    const create = async () => {
      const { data, error } = await rpc('admin_create_hackathon_claim_code', { p_project: p.id });
      const row = Array.isArray(data) ? data[0] : data;
      if (error || !row?.code) { say(`The claim link could not be made: ${error?.message || 'try again'}.`); return; }
      // Show the link first; the list refresh comes after and cannot hide it.
      const url = claimLink(row.code);
      const field = node('input');
      field.type = 'text'; field.readOnly = true; field.value = url;
      field.setAttribute('aria-label', `Claim link for ${p.title}`);
      field.className = 'admin-hp-url';
      const copyButton = button('Copy link');
      copyButton.onclick = () => copy(url, copyButton);
      const close = button('Done, I copied it');
      close.onclick = () => { made.replaceChildren(); list.querySelector('.admin-hp-project button')?.focus(); };
      const actionsRow = node('div', undefined, 'admin-hp-actions');
      actionsRow.append(copyButton, close);
      made.dataset.projectId = p.id;
      made.replaceChildren(
        node('h3', `New claim link: ${p.title}`),
        node('p', `Valid until ${day(row.expires_at)}. Copy it now: it is shown only once. Code: ${row.code}`),
        field, actionsRow);
      field.focus(); field.select();
      say(`Claim link made for ${p.title}.`);
      await load(false);
    };
    if (p.code_state === 'active') {
      confirming(actions, 'Make a new link', 'Confirm: the current link stops working', create);
      confirming(actions, 'Revoke link', 'Confirm: revoke this link', () =>
        act(rpc('admin_revoke_hackathon_claim_code', { p_project: p.id }), `Claim link for ${p.title} revoked.`));
    } else {
      const make = button(p.code_state === 'none' ? 'Make claim link' : 'Make a new link');
      make.onclick = async () => { make.disabled = true; await create(); };
      actions.append(make);
    }
    if (p.published) {
      confirming(actions, 'Unpublish', 'Confirm: hide it from Discover', () =>
        act(rpc('admin_unpublish_hackathon_project', { p_project: p.id }), `${p.title} unpublished.`));
    }
    linkBox.append(actions);
    item.append(linkBox);

    // Claimers.
    const claimers = Array.isArray(p.claimers) ? p.claimers : [];
    const team = node('div', undefined, 'admin-hp-team');
    team.append(node('h4', claimers.length ? `Claimed by ${claimers.length}` : 'Not claimed yet'));
    if (claimers.length) {
      const people = node('ul', undefined, 'admin-hp-people');
      for (const c of claimers) {
        const li = node('li');
        const who = node('p');
        who.append(node('strong', c.name || 'A member'),
          ` · claimed ${day(c.claimed_at)} · name ${c.show_name ? 'shown' : 'hidden'} · messages ${c.allow_messages ? 'on' : 'off'}`);
        li.append(who);
        confirming(li, 'Remove claim', `Confirm: remove ${c.name || 'this member'}’s claim`, () =>
          act(rpc('admin_remove_hackathon_claim', { p_project: p.id, p_member: c.member_id }),
            `${c.name || 'The member'}’s claim on ${p.title} removed.`));
        people.append(li);
      }
      team.append(people);
    }
    item.append(team);
    return item;
  }

  async function load(announce = true) {
    if (announce) say('Loading projects…');
    const { data, error } = await rpc('admin_hackathon_projects', {});
    if (!root.isConnected) return;
    if (error || !Array.isArray(data)) {
      say('Projects could not load. If this is new, the hackathon projects update may not be applied yet. Refresh to retry.');
      summary.replaceChildren(); list.replaceChildren();
      return;
    }
    summary.replaceChildren();
    metric('Projects', data.length, 'Gallery projects from CharlestonHacks events');
    metric('Published', data.filter(p => p.published).length, 'Shown in Discover, by a team member’s choice');
    metric('Claimed', data.filter(p => (p.claimers || []).length).length, 'At least one team member claimed it');
    metric('Active links', data.filter(p => p.code_state === 'active').length, 'Claim links that still work');
    list.replaceChildren(...data.map(project));
    if (announce) say(`${data.length} projects loaded.`);
  }
  await load();
}
