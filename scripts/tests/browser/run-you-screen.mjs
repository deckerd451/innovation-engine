#!/usr/bin/env node
// The You screen on a phone (Dec 9 review), in the real app (headless Chrome,
// fake backend), at 390 x 844 with an iPhone's safe areas (59 top, 34 bottom):
//   1. Only the status bar is reserved at the top; the page scrolls right up
//      to it and down to the tab bar, with no fixed bands of empty space.
//   2. Your Network is one row: icon, words, then the chevron at the right.
//   3. Account is a section heading, holding the participation settings,
//      Connected apps (a small label) and the account buttons, in that order.
//      Your steps, projects and activity are on Home, not here.
//   4. Your steps' choices (on Home) are outlined buttons that stay inside
//      their card.
//   5. "View all N projects" (on Home) uses the same chevron as the rows; a
//      project typed as a sentence gets the letter of its first real word.
//   6. A step saved with the old wording reads as what the member did.
//   7. The current tab's highlight sits inside the bar, clear of the edge.
//   8. Crossing to desktop width and back with You open rebuilds Home once:
//      there is still exactly one set of settings, under Account.
//   9. After the keyboard closes (typing ends), a page left scrolled by iOS
//      is put back and its height re-measured; moving between fields while
//      typing changes nothing.
import fs from 'node:fs';
import { appHarness } from './helpers/app-harness.mjs';

const SHOTS = '/tmp/ie-you-screen';
fs.mkdirSync(SHOTS, { recursive: true });
let passed = 0;
function check(ok, label, detail = '') {
  if (!ok) throw new Error(`${label}${detail ? ` ${detail}` : ''}`);
  passed += 1;
  console.log(`PASS ${label}`);
}

const seed = `(() => {
  const install = (client) => {
    const db = client.__db, me = db.community?.[0]?.id;
    const now = new Date().toISOString();
    for (const [id, title] of [['p-y1', 'I want to design a robotic electrician for the home.'], ['p-y2', 'Show and Tell'], ['p-y3', 'Quantum lattice research']])
      db.projects.push({ id, title, description: 'x', status: 'open', creator_id: me, created_at: now, updated_at: now });
    const day = 86400000;
    localStorage.setItem('discover-steps:v1:' + me, JSON.stringify([
      { id: 's1', title: 'Find a cofounder', action: 'Started a first move', at: Date.now() - day, status: 'started', kind: 'start' },
      { id: 's2', title: 'Sketch the primary mechanism and list the specific physical movements the device must perform.', action: 'Started a first move', at: Date.now() - 7 * day, status: 'done', kind: 'start' },
      { id: 's3', title: 'Quantum lattice research', action: 'Opened the project form', at: Date.now() - 8 * day, status: 'done', kind: 'start' },
    ]));
  };
  if (window.supabase?.__db) install(window.supabase);
  else { let c; Object.defineProperty(window, 'supabase', { configurable: true, get: () => c, set: v => { c = v; if (v?.__db) install(v); } }); }
})();`;

const app = await appHarness();
try {
  await app.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 59, bottom: 34, left: 0, right: 0 } });
  await app.load(390, 844, { init: seed });
  await app.wait(`window.AppNav && document.querySelector('#app-nav')`, 'app');
  await app.evaluate(`window.AppNav.go('you'); true`);
  await app.wait(`document.querySelector('#profile-modal .ch-profile-top > .xp-account-label') && document.querySelectorAll('#mobile-you-content .home-step').length === 3 && document.querySelector('#mobile-you-content .home-more-list')`, 'You composed, and Home has the steps and projects', 20000);
  await app.sleep(600);

  const page = await app.evaluate(`JSON.stringify((() => {
    const q = s => document.querySelector('#profile-modal ' + s);
    const r = e => { const b = e.getBoundingClientRect(); return { top: b.top, bottom: b.bottom, left: b.left, right: b.right, mid: (b.top + b.bottom) / 2 }; };
    const top = q('.ch-profile-top'), nav = document.getElementById('app-nav');
    const kids = [...top.children];
    const at = el => kids.indexOf(el);
    const settings = q('.ch-profile-top > .home-entry-settings');
    const btn = q('#btn-open-your-network');
    const font = e => parseFloat(getComputedStyle(e).fontSize);
    const active = nav.querySelector('[aria-current=page]');
    return {
      scroller: r(top), header: r(q('.ch-profile-header')), nav: r(nav),
      network: { icon: r(btn.querySelector('.ch-your-network-icon')), text: r(btn.querySelector('.ch-your-network-text')), chevron: r(btn.querySelector('.fa-chevron-right')) },
      homeParts: [...document.querySelectorAll('#profile-modal [data-home]')].map(el => el.dataset.home),
      account: { font: font(q('.xp-account-label')), apps: font(q('.ch-network-experiences-label')),
        order: [at(q('.xp-account-label')), at(settings), at(q('.ch-network-experiences-card')), at(q('.ch-profile-actions'))],
        participation: settings ? [...settings.querySelectorAll(':scope > details:not([hidden]) > summary')].map(s => s.textContent.trim()) : [] },
      steps: [...document.querySelectorAll('#mobile-you-content .home-step')].map(step => ({
        text: step.textContent,
        buttons: [...step.querySelectorAll('.home-dismiss:not([data-step-remove])')].map(b => getComputedStyle(b).borderTopWidth),
        inside: [...step.querySelectorAll('button')].every(b => { const x = b.getBoundingClientRect(), c = step.getBoundingClientRect(); return x.left >= c.left - 1 && x.right <= c.right + 1; }),
      })),
      more: !!document.querySelector('#mobile-you-content .home-more-list summary .home-more-cta svg'),
      initials: Object.fromEntries([...document.querySelectorAll('#mobile-you-content .home-mine-row')].map(row => [row.querySelector('strong')?.textContent, row.querySelector('.home-mine-icon')?.textContent])),
      tab: r(active),
    };
  })())`);
  const p = JSON.parse(page);
  const { data } = await app.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(`${SHOTS}/you-top.png`, Buffer.from(data, 'base64'));

  check(Math.abs(p.scroller.top - 59) <= 1 && p.header.top - 59 <= 24, 'top: only the status bar is reserved', JSON.stringify([p.scroller.top, p.header.top]));
  check(Math.abs(p.scroller.bottom - p.nav.top) <= 1, 'bottom: the page scrolls down to the tab bar', JSON.stringify([p.scroller.bottom, p.nav.top]));
  const n = p.network;
  check(Math.abs(n.text.mid - n.chevron.mid) <= 8 && n.chevron.left >= n.text.right - 1 && n.icon.right <= n.text.left + 1, 'Your Network: icon, words and chevron in one row', JSON.stringify(n));
  check(p.account.font >= 16 && p.account.apps < p.account.font, 'Account: a section heading; Connected apps is a small label', JSON.stringify(p.account));
  check(p.homeParts.length === 0, 'You holds none of Home\'s parts (steps, projects, activity)', JSON.stringify(p.homeParts));
  const o = p.account.order;
  check(o.every(i => i >= 0) && o.every((v, i) => i === 0 || v > o[i - 1]) && p.account.participation.includes('Participation settings'), 'Account holds the settings, then Connected apps, then the buttons', JSON.stringify(p.account));
  check(p.steps.every(s => s.buttons.every(w => parseFloat(w) >= 1) && s.inside) && p.steps[0].buttons.length === 3, 'Your steps: choices are outlined buttons inside their card', JSON.stringify(p.steps.map(s => s.buttons)));
  check(/Started a project/.test(p.steps[2].text) && !/Opened the project form/.test(p.steps.map(s => s.text).join(' ')), 'an older step reads as what the member did', JSON.stringify(p.steps[2].text));
  check(p.more, '"View all" uses the rows’ chevron');
  check(p.initials['I want to design a robotic electrician for the home.'] === 'D' && p.initials['Show and Tell'] === 'S', 'a project typed as a sentence gets its first real word’s letter', JSON.stringify(p.initials));
  check(p.tab.right <= p.nav.right - 4 && p.tab.top >= p.nav.top + 2, 'the current tab’s highlight sits inside the bar', JSON.stringify([p.tab, p.nav]));

  // Scrolled to the end: the account buttons clear the tab bar.
  await app.evaluate(`(() => { const t = document.querySelector('#profile-modal .ch-profile-top'); t.scrollTop = t.scrollHeight; return true; })()`);
  await app.sleep(300);
  const end = JSON.parse(await app.evaluate(`JSON.stringify({ actions: document.querySelector('#profile-modal .ch-profile-actions').getBoundingClientRect().bottom, nav: document.getElementById('app-nav').getBoundingClientRect().top })`));
  const shot = await app.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(`${SHOTS}/you-end.png`, Buffer.from(shot.data, 'base64'));
  check(end.actions <= end.nav - 16, 'scrolled to the end, the account buttons sit clear of the tab bar', JSON.stringify(end));

  // Across the desktop breakpoint and back: one set of settings, under Account.
  for (const width of [1440, 390]) {
    await app.send('Emulation.setDeviceMetricsOverride', { width, height: width > 1000 ? 900 : 844, deviceScaleFactor: 1, mobile: width < 1024 });
    // You stays open; Home rebuilds underneath for the new width.
    await app.sleep(2500);
    await app.wait(`document.querySelector('#profile-modal .ch-profile-top > .xp-account-label')`, `You at ${width}`, 15000);
    const s = JSON.parse(await app.evaluate(`JSON.stringify({ all: document.querySelectorAll('.home-entry-settings').length,
      account: !!document.querySelector('#profile-modal .ch-profile-top > .home-entry-settings'),
      participation: document.querySelectorAll('[data-participation-settings]:not([hidden])').length })`));
    check(s.all === 1 && s.account && s.participation === 1, `after resizing to ${width}: one set of settings, under Account`, JSON.stringify(s));
  }

  // iOS 26 leaves the page scrolled and short after the keyboard closes.
  // Headless pages have no window focus, so focus events need emulation.
  await app.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  const kb = JSON.parse(await app.evaluate(`(async () => {
    const calls = []; const realScroll = window.scrollTo;
    window.scrollTo = (...args) => calls.push(args);
    Object.defineProperty(window, 'scrollY', { configurable: true, get: () => 40 });
    const a = document.createElement('input'), b = document.createElement('input');
    document.body.append(a, b);
    a.focus(); b.focus();
    await new Promise(r => setTimeout(r, 600));
    const whileTyping = calls.length;
    document.documentElement.style.setProperty('--vh', '5px');
    b.blur();
    await new Promise(r => setTimeout(r, 600));
    const vh = document.documentElement.style.getPropertyValue('--vh');
    delete window.scrollY; window.scrollTo = realScroll; a.remove(); b.remove();
    return JSON.stringify({ whileTyping, after: calls.length, first: calls[0], vh, expected: (innerHeight * 0.01) + 'px' });
  })()`));
  check(kb.whileTyping === 0 && kb.after >= 1 && JSON.stringify(kb.first) === '[0,0]' && kb.vh === kb.expected,
    'after the keyboard closes, the page is put back and re-measured (not while moving between fields)', JSON.stringify(kb));

  // The fake backend's realtime guard rejects the notification system's
  // direct channel (unchanged here, and seen in every harness run).
  const errors = (app.errors || []).filter(e => !/Direct supabase\.channel\(\) is forbidden/.test(String(e)));
  check(!errors.length, 'no page errors', JSON.stringify(errors));
  console.log(`${passed}/${passed} You screen checks passed. Screenshots: ${SHOTS}`);
} finally {
  await app.close();
}
