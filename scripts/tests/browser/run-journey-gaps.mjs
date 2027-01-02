// Gaps found walking the member journey end to end (synthetic community only):
//
//   - Explore → Projects lists the community's active projects, the member's
//     own first and marked "Yours", not only the member's own.
//   - Inbox lists connection requests under Waiting on you, answered in
//     place (See who goes there, no pop-up). A failed read never looks like
//     an empty list: requests already loaded stay, and Try again is offered.
//   - Explore on phones shows Suggested for you and New in the community
//     above the tabs (desktop keeps its rail); the search says "Search the
//     community".
//   - The lightning-bolt actions buttons are hidden: Inbox's "Waiting on you"
//     answers the same requests.
//   - Discover says Saved steps are on Home, where they are.
//   - A conversation with no messages yet is never listed in the other
//     person's Inbox; the member who opened it still sees it.
//   - Explore → People lists members who have signed in (and so can answer)
//     before profiles that were imported and never claimed.
//
//   node scripts/tests/browser/run-journey-gaps.mjs
import { appHarness } from './helpers/app-harness.mjs';

const h = await appHarness();
const failures = [];
const check = (ok, label, detail = '') => {
  console.log(`${ok ? '  ok  ' : '  FAIL'} ${label}${!ok && detail ? ` — ${detail}` : ''}`);
  if (!ok) failures.push(label);
};

try {
  for (const [layout, width, height] of [['phone', 390, 844], ['desktop', 1280, 900]]) {
    // Two conversations with Ana and Eli: one has a message, one is empty
    // (someone tapped Message and sent nothing).
    await h.load(width, height, { init: `(() => {
      const db = window.supabase?.__db; const me = window.AssistanceFixtures?.ID?.me;
      if (!db || !me) return;
      db.conversations = db.conversations || [];
      db.conversations.push(
        { id: 'conv-empty', participant_1_id: me, participant_2_id: 'm-eli', last_message_at: new Date().toISOString(), last_message_preview: null },
        { id: 'conv-real', participant_1_id: me, participant_2_id: 'm-ana', last_message_at: new Date().toISOString(), last_message_preview: 'Hello there' });
      // Real connection rows have ids (the fixture's don't).
      (db.connections || []).forEach((c, i) => { if (!c.id) c.id = 'conn-' + i; });
      // Ana's profile was imported from an event and never claimed.
      const ana = db.community.find(p => p.id === 'm-ana'); if (ana) ana.user_id = null;
    })();` });

    // Explore → People: members who have signed in come before Ana, whose
    // profile was never claimed, though she shares the most; nothing says why.
    await h.evaluate(`window.AppNav.go('explore'); true`);
    await h.wait(`document.querySelector('[data-resource="people"]')`, 'people tab');
    await h.evaluate(`document.querySelector('[data-resource="people"]').click(); true`);
    await h.sleep(800);
    const order = await h.evaluate(`(() => { const t = document.getElementById('main-content').innerText; return { ana: t.indexOf('Ana ('), bo: t.indexOf('Bo ('), fay: t.indexOf('Fay ('), text: /signed in|not joined|hasn.t joined|unclaimed/i.test(t) }; })()`);
    check(order.ana > order.bo && order.ana > order.fay && order.bo >= 0 && !order.text,
      `${layout}: Explore → People lists members who have signed in first, without saying so`, JSON.stringify(order));

    // Explore → Projects
    await h.evaluate(`window.AppNav.go('explore'); true`);
    await h.wait(`document.querySelector('[data-resource="projects"]')`, 'projects tab');
    await h.evaluate(`document.querySelector('[data-resource="projects"]').click(); true`);
    await h.sleep(800);
    const projects = JSON.parse(await h.evaluate(`JSON.stringify((() => {
      const root = document.getElementById('main-content');
      // The list itself (the phone's suggestions above the tabs name projects too).
      const text = (document.getElementById('udc-resource-list')?.closest('.cd-section-body') || root).querySelector('#udc-resource-list').innerText;
      const heading = root.innerText;
      const titles = ${JSON.stringify(['HCD Event: redesigning the library card', 'Flood map for West Ashley', 'Community fridge network', 'Finished archive project'])};
      const db = window.supabase.__db;
      const me = window.currentUserProfile.id;
      const own = db.projects.filter(p => p.creator_id === me).map(p => p.title);
      const pos = t => text.indexOf(t);
      return {
        heading: /Your Projects/.test(heading), plainHeading: /(^|\\n)Projects(\\n|$)/.test(heading),
        community: titles.slice(0, 3).filter(t => pos(t) >= 0), finished: pos(titles[3]) >= 0,
        ownFirst: own.length > 0 && own.every(t => pos(t) >= 0 && titles.slice(0, 3).every(c => pos(c) < 0 || pos(t) < pos(c))),
        yours: (text.match(/Yours/g) || []).length, ownCount: own.length,
        count: Number(document.querySelector('[data-count-for="projects"]')?.textContent || 0),
      }; })())`));
    check(projects.community.length === 3 && !projects.finished,
      `${layout}: Explore → Projects lists the community's active projects (not finished ones)`, JSON.stringify(projects));
    check(projects.ownFirst && projects.yours >= projects.ownCount,
      `${layout}: the member's own projects come first, marked Yours`, JSON.stringify(projects));
    check(!projects.heading && projects.count >= projects.community.length + projects.ownCount,
      `${layout}: the list isn't titled "Your Projects" and its count covers the whole list`, JSON.stringify(projects));
    // Phones get the desktop rail's community part above the tabs: suggested
    // for you (with reasons) and new projects; desktop keeps its rail. The
    // search says what it searches.
    const suggested = JSON.parse(await h.evaluate(`JSON.stringify((() => { const s = document.getElementById('explore-suggested'); const tabs = document.getElementById('udc-resource-tabs'); const o = document.querySelector('.explore-suggested-opener');
      const row = document.querySelector('#cd-explore .cd-section-toggle-row');
      return { opener: !!o && !o.hidden && o.getClientRects().length > 0, label: o?.textContent || '', inHeading: !!o && !!row && row.contains(o), expanded: o?.getAttribute('aria-expanded'),
        listShown: !!s && !s.hidden, above: !!s && !!tabs && !!(s.compareDocumentPosition(tabs) & Node.DOCUMENT_POSITION_FOLLOWING),
        search: document.getElementById('global-search')?.placeholder, searchLabel: document.getElementById('search-button')?.getAttribute('aria-label') }; })())`));
    if (width < 1024) {
      check(suggested.opener && suggested.inHeading && /^Suggested · [1-4]$/.test(suggested.label) && suggested.expanded === 'false' && !suggested.listShown && suggested.above,
        `${layout}: "Suggested · N" sits on the Explore heading's line, closed, so the list keeps its place`, JSON.stringify(suggested));
      await h.evaluate(`document.querySelector('.explore-suggested-opener').click(); true`); await h.sleep(300);
      const opened = JSON.parse(await h.evaluate(`JSON.stringify((() => { const s = document.getElementById('explore-suggested'); return { shown: !s.hidden, rows: s.querySelectorAll('.explore-suggested-row').length, text: s.innerText, expanded: document.querySelector('.explore-suggested-opener').getAttribute('aria-expanded') }; })())`));
      check(opened.shown && opened.expanded === 'true' && opened.rows >= 1 && opened.rows <= 4 && /Suggested for you/.test(opened.text) && /New in the community/.test(opened.text),
        `${layout}: opened, it shows Suggested for you and New in the community above the tabs (at most four rows)`, JSON.stringify(opened));
      await h.evaluate(`document.querySelector('#explore-suggested .explore-suggested-row').click(); true`);
      await h.wait(`document.body.classList.contains('node-panel-open') || document.getElementById('node-side-panel')?.classList.contains('open') || !!document.querySelector('#node-side-panel:not([hidden])')?.getClientRects().length`, 'suggested row opens its panel', 6000)
        .then(() => check(true, `${layout}: a suggested row opens the project or opportunity`))
        .catch(() => check(false, `${layout}: a suggested row opens the project or opportunity`));
      await h.key('Escape'); await h.sleep(400);
      await h.evaluate(`window.closeNodePanel?.(); true`); await h.sleep(300);
      await h.evaluate(`window.AppNav.openNetwork?.(); true`); await h.sleep(800);
      check(await h.evaluate(`!document.getElementById('explore-suggested') || document.getElementById('explore-suggested').hidden`), `${layout}: the Network page doesn't show it`);
      await h.evaluate(`window.AppNav.go('explore'); true`); await h.sleep(600);
    } else {
      check(!suggested.opener && !suggested.listShown, `${layout}: desktop keeps its side rail instead`, JSON.stringify(suggested));
    }
    check(suggested.search === 'Search the community' && suggested.searchLabel === 'Search the community', `${layout}: the search says it searches the community`, JSON.stringify([suggested.search, suggested.searchLabel]));
    await h.evaluate(`document.querySelector('[data-resource="opportunities"]').click(); true`);
    await h.sleep(600);
    check(!/Your Opportunities/.test(await h.evaluate(`document.getElementById('main-content').innerText`)),
      `${layout}: Opportunities isn't titled "Your Opportunities" (it lists everyone's)`);

    // The bolt buttons stay hidden even with a request waiting.
    const bolts = await h.evaluate(`['btn-actions-mobile', 'cd-actions-btn'].map(id => { const el = document.getElementById(id); return el ? getComputedStyle(el).display : 'none'; })`);
    const waiting = await h.evaluate(`(window.__immediate?.pending_requests?.count || 0) > 0`);
    check(waiting && bolts.every(d => d === 'none'),
      `${layout}: the lightning-bolt actions buttons are hidden though a request is waiting`, JSON.stringify(bolts));
    await h.evaluate(`window.AppNav.go('inbox'); true`);
    await h.sleep(1200);
    check(/1 person wants to connect with you/.test(await h.evaluate(`document.getElementById('messages-modal').innerText`)),
      `${layout}: Inbox shows the waiting request instead`);
    // The request itself is listed in Inbox and answered in place; See who
    // goes to it (no pop-up). People you met stays hidden: nobody met.
    await h.wait(`(() => { const r = document.querySelector('#messages-modal .inbox-requests'); return r && !r.hidden && r.querySelectorAll('.crp-item').length === 1; })()`, 'requests in Inbox', 8000)
      .then(() => check(true, `${layout}: Inbox lists the connection request under Waiting on you`))
      .catch(() => check(false, `${layout}: Inbox lists the connection request under Waiting on you`));
    const req = JSON.parse(await h.evaluate(`JSON.stringify((() => { const r = document.querySelector('#messages-modal .inbox-requests'); const b = [...r.querySelectorAll('.crp-item-actions button')];
      return { name: r.querySelector('.crp-item-name')?.textContent, buttons: b.map(x => x.innerText.trim()), labels: b.map(x => x.getAttribute('aria-label')), sizes: b.map(x => Math.round(x.getBoundingClientRect().height)),
        metHidden: document.querySelector('#messages-modal .inbox-met')?.hidden !== false }; })())`));
    check(/Eli/.test(req.name) && req.buttons.join() === 'Accept,Decline' && req.labels.every(l => /Eli/.test(l)) && req.sizes.every(x => x >= 44) && req.metHidden,
      `${layout}: each request has Accept and Decline in words (44px, named for the person); People you met hidden when nobody was met`, JSON.stringify(req));
    await h.evaluate(`[...document.querySelectorAll('#messages-modal .inbox-waiting button')].find(b => /See who/.test(b.innerText))?.click(); true`);
    await h.sleep(600);
    check(await h.evaluate(`document.activeElement?.id === 'inbox-requests-title' && (document.getElementById('connection-requests-panel')?.classList.contains('hidden') ?? true)`),
      `${layout}: See who goes to the list in Inbox (no pop-up)`);
    // The fake server's start data is static: once accepted, it would report
    // no pending request, so Waiting on you must re-read it to drop the row.
    await h.evaluate(`window.__immediate = { ...(window.__immediate || {}), pending_requests: { count: 0, items: [] } }; true`);
    await h.evaluate(`document.querySelector('#messages-modal .inbox-requests .crp-accept').click(); true`);
    await h.wait(`(() => { const r = document.querySelector('#messages-modal .inbox-requests'); return /Connection accepted/.test(r.querySelector('.inbox-requests-status')?.textContent || '') && !r.querySelector('.crp-item'); })()`, 'accepted in place', 8000)
      .then(() => check(true, `${layout}: Accept answers it in place and says so`))
      .catch(async () => check(false, `${layout}: Accept answers it in place and says so`, await h.evaluate(`document.querySelector('#messages-modal .inbox-requests')?.innerText`)));
    const db = await h.evaluate(`JSON.stringify(window.supabase.__db.connections.filter(c => c.to_user_id === window.currentUserProfile.id).map(c => c.status))`);
    check(!/pending/.test(db) && /accepted/.test(db), `${layout}: the request is accepted in the data`, db);
    await h.wait(`!/wants to connect/.test(document.querySelector('#messages-modal .inbox-waiting')?.innerText || '')`, 'Waiting refreshed', 8000)
      .then(() => check(true, `${layout}: Waiting on you no longer counts the answered request`))
      .catch(async () => check(false, `${layout}: Waiting on you no longer counts the answered request`, await h.evaluate(`document.querySelector('#messages-modal .inbox-waiting')?.innerText`)));
    // Signing out while Inbox is still loading never puts the lists back.
    const leftovers = await h.evaluate(`(async () => {
      const pending = window.InboxReplies.render();
      const profile = window.currentUserProfile;
      window.currentUserProfile = null;
      window.dispatchEvent(new CustomEvent('user-logged-out'));
      await pending;
      await new Promise(r => setTimeout(r, 300));
      const n = document.querySelectorAll('#messages-modal .inbox-requests, #messages-modal .inbox-met').length;
      window.currentUserProfile = profile;
      return n;
    })()`);
    check(leftovers === 0, `${layout}: signing out during a load leaves no connection requests or People you met behind`, String(leftovers));
    // Sign back in, as the harness does, for the checks that follow.
    await h.evaluate(`window.dispatchEvent(new CustomEvent('profile-loaded', { detail: { user: { id: 'auth-me' }, profile: window.currentUserProfile } })); true`);
    await h.sleep(800);

    // A connection-request read that fails, is slow, or belongs to another
    // account. Eli's request waits again; reads can be failed or held.
    await h.evaluate(`(() => {
      const row = window.supabase.__db.connections.find(c => c.from_user_id === 'm-eli' && c.to_user_id === window.currentUserProfile.id);
      row.status = 'pending';
      const real = window.supabase.from;
      const reads = window.__reads = { fail: null, hold: false, held: [], row, restore() { window.supabase.from = real; } };
      window.supabase.from = function (table) {
        const query = real.apply(this, arguments);
        if (table !== 'connections' && table !== 'community') return query;
        const then = query.then.bind(query);
        let writes = false;
        for (const name of ['update', 'insert', 'delete']) { const original = query[name]; if (original) query[name] = (...args) => { writes = true; return original(...args); }; }
        query.then = (resolve, reject) => {
          if (writes) return then(resolve, reject);
          const fail = reads.fail === table;
          const answer = () => fail ? Promise.resolve({ data: null, error: { message: 'Failed to fetch' } }).then(resolve, reject) : then(resolve, reject);
          if (reads.hold && table === 'connections') return new Promise(done => reads.held.push(() => done(answer())));
          return answer();
        };
        return query;
      };
      return true;
    })()`);
    const requests = async () => JSON.parse(await h.evaluate(`JSON.stringify((() => {
      const s = document.querySelector('#messages-modal .inbox-requests'); const retry = s?.querySelector('.crp-retry'); const box = retry?.getBoundingClientRect();
      return { shown: !!s && !s.hidden && s.getClientRects().length > 0, names: [...(s?.querySelectorAll('.crp-item-name') || [])].map(e => e.textContent), alert: s?.querySelector('[role="alert"]')?.textContent || '',
        retry: retry ? { label: retry.getAttribute('aria-label'), width: box.width, height: box.height } : null, empty: /No pending requests/.test(s?.innerText || ''), fits: document.documentElement.scrollWidth <= innerWidth };
    })())`));
    const renderInbox = () => h.evaluate(`window.InboxReplies.render().then(() => true)`);
    const clickRetry = async () => {
      // The button that was pressed is replaced once the read has finished.
      await h.evaluate(`(() => { const b = window.__pressed = document.querySelector('#messages-modal .crp-retry'); b.focus(); b.click(); return true; })()`);
      await h.wait(`!window.__pressed.isConnected`, 'retry finished', 6000);
      await h.sleep(100);
    };

    await h.evaluate(`window.AppNav.go('inbox'); window.__reads.fail = 'connections'; true`);
    await h.sleep(800);
    let seen = await requests();
    check(seen.shown && !seen.empty && /Couldn't load your connection requests/.test(seen.alert) && seen.retry?.height >= 44 && seen.retry.width >= 44 && /connection requests/.test(seen.retry.label) && seen.fits,
      `${layout}: when the first read fails, Inbox says so and offers Try again (not "no requests")`, JSON.stringify(seen));
    await clickRetry();
    seen = await requests();
    check(seen.retry && await h.evaluate(`document.activeElement?.classList.contains('crp-retry')`), `${layout}: if Try again fails too, it is offered again and keeps keyboard focus`, JSON.stringify(seen));
    await h.evaluate(`window.__reads.fail = null; true`);
    await clickRetry();
    seen = await requests();
    check(/^Eli/.test(seen.names[0] || '') && !seen.alert, `${layout}: Try again loads the request and the message goes away`, JSON.stringify(seen));
    check(await h.evaluate(`!!document.activeElement?.closest('.inbox-requests')`), `${layout}: keyboard focus stays in the requests after Try again`);
    for (const table of ['connections', 'community']) {
      await h.evaluate(`window.__reads.fail = '${table}'; true`);
      await renderInbox();
      seen = await requests();
      check(seen.shown && seen.names.length === 1 && /^Eli/.test(seen.names[0]) && /Showing the last ones loaded/.test(seen.alert) && !!seen.retry,
        `${layout}: a failed refresh (${table}) keeps the requests already loaded, with Try again`, JSON.stringify(seen));
    }
    // The Connections panel reads the same lists.
    const panel = JSON.parse(await h.evaluate(`(async () => {
      window.__reads.fail = 'connections';
      await window.toggleConnectionsPanel();
      const text = id => document.getElementById(id).textContent;
      const out = { received: text('crp-received'), sent: text('crp-sent'), connected: text('crp-connected'), retries: document.querySelectorAll('#connection-requests-panel .crp-retry').length };
      window.closeConnectionsPanel();
      return JSON.stringify(out);
    })()`));
    check(/Eli/.test(panel.received) && /Couldn't load your sent requests/.test(panel.sent) && /Couldn't load your connections/.test(panel.connected) && panel.retries === 3 && !/No pending requests|No connections yet/.test(JSON.stringify(panel)),
      `${layout}: the Connections panel doesn't show a failed read as an empty list either`, JSON.stringify(panel));
    // An older read that fails after a newer one succeeded changes nothing.
    await h.evaluate(`(async () => {
      const r = window.__reads; r.fail = 'connections'; r.hold = true;
      const older = window.InboxReplies.render(); await new Promise(done => setTimeout(done, 50));
      const held = r.held.splice(0); r.fail = null; r.hold = false;
      await window.InboxReplies.render(); held.forEach(go => go()); await older; return true;
    })()`);
    seen = await requests();
    check(seen.shown && seen.names.length === 1 && !seen.alert, `${layout}: an older read that fails late doesn't replace a newer list`, JSON.stringify(seen));
    // A read already under way when the account changes.
    const other = JSON.parse(await h.evaluate(`(async () => {
      const r = window.__reads; const mine = window.currentUserProfile; r.hold = true;
      const list = document.querySelector('#messages-modal .inbox-requests-list');
      list.replaceChildren();
      const pending = window.ConnectionRequestsInline.render(list); await new Promise(done => setTimeout(done, 50));
      window.currentUserProfile = { ...mine, id: 'm-ana' };
      r.hold = false; r.held.splice(0).forEach(go => go());
      const result = await pending; const late = list.textContent;
      r.fail = 'connections'; await window.ConnectionRequestsInline.render(list); const failed = list.textContent;
      window.currentUserProfile = mine; r.fail = null; await window.InboxReplies.render();
      // The same with nothing being read: the new account's sign-in clears it.
      window.currentUserProfile = { ...mine, id: 'm-ana' };
      const before = list.textContent;
      window.dispatchEvent(new CustomEvent('profile-loaded', { detail: { user: { id: 'auth-ana' }, profile: window.currentUserProfile } }));
      const signedIn = list.textContent;
      window.currentUserProfile = mine;
      window.dispatchEvent(new CustomEvent('profile-loaded', { detail: { user: { id: 'auth-me' }, profile: mine } }));
      await new Promise(done => setTimeout(done, 500));
      await window.InboxReplies.render();
      return JSON.stringify({ result, late, failed, before, signedIn });
    })()`));
    check(other.result === null && !/Eli/.test(other.late) && !/Eli/.test(other.failed) && /Couldn't load/.test(other.failed) && /Eli/.test(other.before) && !/Eli/.test(other.signedIn),
      `${layout}: after the account changes, the previous member's requests never appear, even if the new read fails`, JSON.stringify(other));
    // Answered, then the re-read fails: the answered request stays gone.
    await h.evaluate(`(() => { window.__reads.hold = false; const b = document.querySelector('#messages-modal .inbox-requests .crp-decline');
      const timer = setInterval(() => { if (window.__reads.row.status !== 'pending') { window.__reads.fail = 'connections'; clearInterval(timer); } }, 0); b.click(); return true; })()`);
    await h.wait(`/Request declined/.test(document.querySelector('#messages-modal .inbox-requests-status')?.textContent || '')`, 'declined', 8000).catch(() => {});
    await h.sleep(500);
    await renderInbox();
    seen = await requests();
    check(seen.names.length === 0 && seen.shown && /Couldn't load/.test(seen.alert), `${layout}: an answered request isn't brought back by a failed re-read`, JSON.stringify(seen));
    // Nothing waiting, read successfully: hidden, as before.
    await h.evaluate(`window.__reads.fail = null; true`);
    await renderInbox();
    check(!(await requests()).shown, `${layout}: with nothing waiting, the section is hidden`);
    await h.evaluate(`window.__reads.row.status = 'accepted'; window.__reads.restore(); true`);

    // Discover: where Saved steps are.
    await h.evaluate(`window.AppNav.go('home'); true`);
    await h.sleep(600);
    await h.evaluate(`(() => { const i = [...document.querySelectorAll('#home-idea-input')].find(e => e.getBoundingClientRect().width > 0); i.value = 'I want to redesign the library card'; i.form.requestSubmit(); return true; })()`);
    await h.wait(`document.querySelector('.dsc-panel')`, 'Discover');
    await h.sleep(1200);
    const joined = await h.evaluate(`(async () => {
      const tap = re => { const b = [...document.querySelectorAll('.dsc-panel button, .dsc-panel a')].find(e => re.test(e.innerText.trim()) && e.getBoundingClientRect().width > 0); b?.click(); return !!b; };
      if (!tap(/^Join people already doing/)) return 'no join way';
      await new Promise(r => setTimeout(r, 700));
      if (!tap(/^Ask to join/)) return 'no ask to join';
      await new Promise(r => setTimeout(r, 1200));
      return document.querySelector('.dsc-panel').innerText;
    })()`);
    check(/Saved steps on Home/.test(joined) && !/Saved steps under You/.test(joined),
      `${layout}: after Ask to join, Discover says the step is on Home`, joined.slice(0, 300));
    await h.evaluate(`window.Discover.close(); true`);
    await h.sleep(400);

    // Discover, simpler: one step label in the header, the project form's
    // steps folded away, and the first move stays in Discover (no separate
    // worksheet) and names the people found.
    await h.evaluate(`window.AppNav.go('home'); true`);
    await h.sleep(500);
    await h.evaluate(`(() => { const i = [...document.querySelectorAll('#home-idea-input')].find(e => e.getBoundingClientRect().width > 0); i.value = 'I want to start a tool library for our street'; i.form.requestSubmit(); return true; })()`);
    await h.wait(`document.querySelector('.dsc-panel .dsc-hero')`, 'Discover results');
    await h.sleep(800);
    const header = JSON.parse(await h.evaluate(`JSON.stringify((() => {
      const shown = [...document.querySelectorAll('.dsc-progress li')].filter(li => li.getClientRects().length).map(li => li.textContent);
      const ol = document.querySelector('.dsc-progress');
      const steps = document.querySelector('.dsc-start-details');
      return { shown, label: ol.getAttribute('aria-label'), oneLine: ol.getBoundingClientRect().height < 30, design: /Listen|Reframe/.test(ol.textContent), folded: !!steps && !steps.open };
    })())`));
    check(header.shown.length === 1 && header.shown[0] === 'Ways in' && header.oneLine && !header.design && /Step 3 of 5/.test(header.label),
      `${layout}: Discover's header shows one plain step name on one line ("Ways in"), with the step count for screen readers`, JSON.stringify(header));
    check(header.folded, `${layout}: the project form's steps are folded under "What the project form will include"`, JSON.stringify(header));
    const move = await h.evaluate(`(async () => {
      const tap = re => { const b = [...document.querySelectorAll('.dsc-panel button')].find(e => re.test(e.innerText.trim()) && e.getClientRects().length); b?.click(); return !!b; };
      if (!tap(/^Start one small thing/)) return 'no small-thing way';
      await new Promise(r => setTimeout(r, 700));
      if (!tap(/^Start the first move/)) return 'no first-move button';
      await new Promise(r => setTimeout(r, 900));
      return JSON.stringify({ title: document.getElementById('dsc-title')?.textContent, worksheet: !!document.getElementById('mobile-task-assistance'),
        steps: [...document.querySelectorAll('.dsc-panel .dsc-start-steps li')].map(li => li.textContent) });
    })()`);
    const parsed = (() => { try { return JSON.parse(move); } catch { return { error: move }; } })();
    check(parsed.title === 'Your first move' && !parsed.worksheet && parsed.steps?.some(step => /^Ask .+ whether they’d help/.test(step)),
      `${layout}: "Start the first move" stays in Discover and names people it found`, move);
    const saved = await h.evaluate(`(async () => {
      const b = document.querySelector('[data-dsc-save-move]'); if (!b) return 'no save';
      b.click(); await new Promise(r => setTimeout(r, 500));
      const step = window.Discover.readSteps().find(s => s.action === 'Planned a first move' && /tool library/.test(s.title));
      return JSON.stringify({ title: document.getElementById('dsc-title')?.textContent, step: !!step, under: /Saved steps on Home/.test(document.querySelector('.dsc-panel').innerText) });
    })()`);
    check(/"title":"Done: you took a real step","step":true,"under":true/.test(saved),
      `${layout}: saving the first move puts it in Saved steps (on Home)`, saved);
    // The plan itself is kept, and opens again from Saved steps on Home.
    await h.evaluate(`window.Discover.close(); window.AppNav.go('home'); true`);
    await h.wait(`document.querySelector('.home-step-history')`, 'saved steps disclosure');
    await h.evaluate(`document.querySelector('.home-step-history').open=true; true`);
    await h.wait(`[...document.querySelectorAll('.home-step-plan')].some(d => d.getClientRects().length)`, 'saved plan in Saved steps');
    const reopened = await h.evaluate(`(() => { const d = [...document.querySelectorAll('.home-step-plan')].find(d => d.getClientRects().length); d.querySelector('summary').click();
      return JSON.stringify({ open: d.open, steps: [...d.querySelectorAll('li')].map(li => li.textContent), success: /You’ll know it worked when/.test(d.innerText) }); })()`);
    check(/"open":true/.test(reopened) && /Ask .+ whether they’d help/.test(reopened) && /"success":true/.test(reopened),
      `${layout}: the saved first move opens again from Saved steps, with its steps`, reopened);
    await h.evaluate(`window.AppNav.go('home'); true`);
    await h.sleep(300);
    await h.evaluate(`window.Discover.close(); true`);
    await h.sleep(400);

    // Inbox: an empty conversation is listed only for whoever has it open.
    await h.evaluate(`window.AppNav.go('inbox'); true`);
    await h.sleep(1200);
    const listed = await h.evaluate(`(window.MessagingModule.getState().conversations || []).map(c => c.id)`);
    check(!listed.includes('conv-empty') && listed.includes('conv-real'),
      `${layout}: a conversation with no messages isn't listed; one with messages is`, JSON.stringify(listed));
    // With another chat already open, tapping Message on Eli opens that same
    // empty conversation (never leaving the previous chat selected), and it
    // is listed for the member who opened it.
    await h.evaluate(`window.MessagingModule.selectConversationById('conv-real').then(() => true)`);
    await h.sleep(400);
    check(await h.evaluate(`window.MessagingModule.getState().activeConversation?.id === 'conv-real'`), `${layout}: (setup) the chat with Ana is open`);
    await h.evaluate(`window.MessagingModule.startConversation('m-eli').then(() => true)`);
    await h.sleep(600);
    const opened = await h.evaluate(`(() => { const s = window.MessagingModule.getState(); return { active: s.activeConversation?.id || null, listed: s.conversations.map(c => c.id) }; })()`);
    check(opened.active === 'conv-empty' && opened.listed.includes('conv-empty'),
      `${layout}: the member who opens an empty conversation still sees it`, JSON.stringify(opened));
  }
} catch (error) {
  failures.push(String(error?.message || error));
  console.error(error);
} finally {
  await h.close();
}

if (failures.length) {
  console.error(`\n❌ ${failures.length} journey-gap check(s) failed`);
  process.exit(1);
}
console.log('\n✅ journey-gap checks passed');
