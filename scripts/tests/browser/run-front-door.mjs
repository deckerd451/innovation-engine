// The front door and Home polish (2026-12-08), in the real app (headless
// Chrome, fake backend), at phone and desktop widths:
//   1. The sign-in screen, one step at a time: one name line (Innovation
//      Engine, or Nearify for a Nearify member's device), Home's question and
//      the idea box; no supporting line, card, framed panel or footer; the
//      sign-in buttons are hidden until asked for ("Already a member?") or
//      until Discover; axe finds nothing either way.
//   2. A visitor can type their idea before signing in: an empty box asks for
//      words; an idea is kept in this tab only and the sign-in buttons appear
//      with focus. Once signed in, it opens Discover with that idea, once;
//      signing out returns the screen to its first step.
//   3. Home: the headline's letters don't touch (-0.035em), Discover's arrow
//      is a plain →, no divider under the card, and on desktop the card sits
//      in the middle of the free space.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { appHarness } from './helpers/app-harness.mjs';

const require = createRequire(import.meta.url);
const axe = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const out = process.argv[2] || '/tmp/ie-front-door';
fs.mkdirSync(out, { recursive: true });
const app = await appHarness();
const run = app.evaluate, wait = app.wait;
let passed = 0;
const check = (ok, label, detail = '') => { assert.ok(ok, `${label} ${detail}`); console.log('PASS', label); passed++; };
const escapeForEmbeddedJsString = (value) => JSON.stringify(value).replace(/[<>/\u2028\u2029]/g, (ch) => ({
  '<': '\\u003C',
  '>': '\\u003E',
  '/': '\\u002F',
  '\u2028': '\\u2028',
  '\u2029': '\\u2029'
}[ch]));
const shot = async name => fs.writeFileSync(`${out}/${name}.png`, Buffer.from((await app.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
// The harness is signed in; the sign-in screen is shown as auth.js shows it.
const showDoor = `(() => { const l = document.getElementById('login-section'); l.classList.remove('hidden'); l.style.display = 'flex'; l.scrollTop = 0; return true; })()`;
const hideDoor = `(() => { const l = document.getElementById('login-section'); l.classList.add('hidden'); l.style.display = 'none'; return true; })()`;

try {
  for (const [width, height, layout] of [[390, 844, 'phone'], [1440, 900, 'desktop']]) {
    await app.load(width, height, { init: "sessionStorage.removeItem('ie-origin-return');" });
    check(await run(`document.getElementById('ie-clubhouse-return')?.hidden === true`), `${layout}: direct Innovation Engine visits do not show a Clubhouse return link`);
    await app.load(width, height, { init: "sessionStorage.setItem('ie-origin-return', 'clubhouse');" });
    const originReturn = await run(`(() => { const a = document.getElementById('ie-clubhouse-return'); return { hidden: a?.hidden, href: a?.getAttribute('href'), visible: !!a?.getClientRects().length }; })()`);
    check(!originReturn.hidden && originReturn.visible && originReturn.href === 'https://charlestonhacks.com/clubhouse/', `${layout}: Clubhouse-origin sessions show the fixed return link, including after sign-in`);
    await app.load(width, height);

    // 3. Home polish.
    const home = await run(`(() => {
      const title = document.getElementById('home-idea-title');
      const button = document.querySelector('.home-idea-form button[type=submit]');
      const focus = document.getElementById('cd-focus');
      const area = document.querySelector('#command-dashboard .cd-scroll-area');
      const card = document.querySelector('.home-view [data-home="goal"]');
      const a = area.getBoundingClientRect(), c = card.getBoundingClientRect();
      const header = [...area.children].find(el => !el.contains(card) && el.getClientRects().length && el.getBoundingClientRect().bottom <= c.top);
      const top = c.top - (header ? header.getBoundingClientRect().bottom : a.top);
      const bottom = Math.min(a.bottom, innerHeight) - c.bottom;
      return { spacing: getComputedStyle(title).letterSpacing, size: parseFloat(getComputedStyle(title).fontSize), arrow: getComputedStyle(button, '::after').content,
        border: getComputedStyle(focus).borderBottomWidth, top: Math.round(top), bottom: Math.round(bottom), question: title.textContent.trim(),
        alone: [...document.querySelectorAll('.home-view .home-grid > [data-home]')].filter(el => !el.hidden && el.getClientRects().length).length === 1 };
    })()`);
    const em = parseFloat(home.spacing) / home.size;
    check(em > -0.04 && em < -0.03, `${layout}: Home's headline letters have room (${em.toFixed(3)}em)`);
    check(/→/.test(home.arrow) && !/↗/.test(home.arrow), `${layout}: Discover's arrow is a plain → (${home.arrow})`);
    if (layout === 'desktop') {
      check(home.border === '0px', `${layout}: no divider under Home's card`);
      // Alone, the card sits in the middle of the free space; with the
      // member's own things under it, it leads from the top.
      if (home.alone) check(Math.abs(home.top - home.bottom) <= 48, `${layout}: the card, alone, sits in the middle of the free space (above ${home.top}px, below ${home.bottom}px)`);
      else check(home.top <= 96, `${layout}: with the member's own things under it, the card leads from the top (${home.top}px below the header)`);
    }
    // Home has one level-one heading, the question, and no greeting; on
    // desktop the administrator's button is still there for an administrator.
    const head = await run(`(() => {
      const shown = el => !!el && el.getClientRects().length > 0;
      const admin = document.getElementById('cd-admin-btn'), before = admin.style.display;
      const strip = document.getElementById('cd-identity').getBoundingClientRect().height;
      admin.style.display = '';
      const r = admin.getBoundingClientRect();
      const reachable = shown(admin) && admin.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
      admin.style.display = before;
      const label = document.getElementById('mobile-you-screen').getAttribute('aria-labelledby').split(' ').filter(id => document.getElementById(id));
      return { h1: [...document.querySelectorAll('h1')].filter(shown).map(h => h.textContent.trim()), strip, reachable, label: label.length };
    })()`);
    check(head.h1.length === 1 && head.h1[0] === 'What would you like to make possible?', `${layout}: the question is Home's one main heading`, JSON.stringify(head.h1));
    if (layout === 'desktop') check(head.strip === 0 && head.reachable, `${layout}: no greeting strip; the administrator's button keeps its place`, JSON.stringify(head));
    else check(head.label > 0, `${layout}: the Home landmark has a name`);
    await shot(`${layout}-home`);

    // 1. The sign-in screen.
    await run(showDoor);
    await app.sleep(700);
    const door = await run(`(() => {
      const visible = el => !!el && !!el.getClientRects().length && getComputedStyle(el).display !== 'none';
      const title = document.querySelector('.ie-login-title');
      return { title: title.textContent.trim(), ie: visible(document.querySelector('.ie-door-brand-ie')), nearify: visible(document.querySelector('.ie-door-brand-nearify')),
        brandText: document.querySelector('.ie-door-brand-ie').textContent.trim(), bg: getComputedStyle(document.getElementById('login-section')).backgroundColor,
        upper: getComputedStyle(title).textTransform, logo: !!document.querySelector('#login-section img'),
        hint: document.getElementById('login-hint').textContent, input: visible(document.getElementById('ie-door-idea-input')), label: document.querySelector('label[for=ie-door-idea-input]')?.textContent };
    })()`);
    check(door.title === home.question, `${layout}: the sign-in screen asks Home's question`, JSON.stringify([door.title, home.question]));
    check(door.ie && !door.nearify && door.brandText === 'CharlestonHacks · Innovation Engine', `${layout}: the name is Home's eyebrow (Innovation Engine by default)`);
    check(door.bg === 'rgb(8, 8, 8)' && door.upper === 'none' && !door.logo, `${layout}: Home's look: black canvas, no all-caps, no logo image`, JSON.stringify(door));
    // auth.js sets the hint when it shows this screen; it no longer repeats the buttons.
    check(!/Continue with GitHub or Google to get started/.test(await run(`fetch('/auth.js').then(r => r.text())`)), `${layout}: no hint repeating the buttons`);
    check(door.input && door.label === 'Your idea', `${layout}: the idea box is there, labelled`);
    const first = await run(`(() => { const vis = el => !!el && !!el.getClientRects().length;
      return { signin: vis(document.getElementById('ie-door-signin')), member: vis(document.getElementById('ie-door-member')), supporting: !!document.querySelector('#login-section .ie-login-supporting'),
        footer: vis(document.querySelector('#login-section .ie-login-footer')), panelBorder: getComputedStyle(document.querySelector('.ie-login-panel')).borderTopWidth,
        fits: document.getElementById('login-section').scrollHeight <= innerHeight + 1 }; })()`);
    check(!first.signin && first.member && !first.supporting && !first.footer && first.panelBorder === '0px', `${layout}: first step: question, idea box and "Already a member?" only`, JSON.stringify(first));
    check(first.fits, `${layout}: the first step fits the screen without scrolling`);
    await run(axe + ';true');
    const violations = await run(`axe.run(document.getElementById('login-section'), {runOnly: {type: 'tag', values: ['wcag2a','wcag2aa','wcag21aa','wcag22aa']}}).then(r => r.violations.map(v => v.id + ':' + v.nodes.length))`);
    check(!violations.length, `${layout}: axe finds nothing on the sign-in screen (${violations})`);
    check(await run(`[...document.querySelectorAll('#login-section button')].filter(b => b.getClientRects().length).every(b => b.getBoundingClientRect().height >= 44)`), `${layout}: visible buttons are at least 44px tall`);
    await shot(`${layout}-sign-in-first-step`);
    // "Already a member? Sign in" shows the buttons and moves focus to them.
    await run(`document.getElementById('ie-door-member').click(); true`);
    const member = await run(`({ signin: !!document.getElementById('ie-door-signin').getClientRects().length, label: document.getElementById('ie-door-signin-label').textContent, focus: document.activeElement.id,
      expanded: document.getElementById('ie-door-member').getAttribute('aria-expanded'), memberShown: !!document.getElementById('ie-door-member').getClientRects().length })`);
    check(member.signin && member.label === 'Sign in or join.' && member.focus === 'github-login' && member.expanded === 'true' && !member.memberShown,
      `${layout}: "Already a member?" shows the sign-in buttons, focused`, JSON.stringify(member));
    check(await run(`[...document.querySelectorAll('#ie-door-signin button')].every(b => b.getBoundingClientRect().height >= 44)`), `${layout}: sign-in buttons are at least 44px tall`);
    const violations2 = await run(`axe.run(document.getElementById('login-section'), {runOnly: {type: 'tag', values: ['wcag2a','wcag2aa','wcag21aa','wcag22aa']}}).then(r => r.violations.map(v => v.id + ':' + v.nodes.length))`);
    check(!violations2.length, `${layout}: axe finds nothing with the sign-in buttons shown (${violations2})`);
    await run(`(() => { document.getElementById('ie-door-signin').hidden = true; const m = document.getElementById('ie-door-member'); m.hidden = false; m.setAttribute('aria-expanded', 'false'); return true; })()`);
    check(await run(`document.getElementById('login-section').scrollWidth <= innerWidth + 1`), `${layout}: nothing overflows sideways`);
    await shot(`${layout}-sign-in`);
    // A Nearify member's device shows Nearify.
    // (As before sign-in: no member yet, so nothing overrides the remembered name.)
    await run(`window.__member = window.currentUserProfile; window.currentUserProfile = null; document.documentElement.classList.add('ie-door-nearify'); true`);
    check(await run(`!!document.querySelector('.ie-door-brand-nearify').getClientRects().length && !document.querySelector('.ie-door-brand-ie').getClientRects().length && document.querySelector('.ie-door-brand-nearify').textContent.trim() === 'Nearify · CharlestonHacks'`),
      `${layout}: on a Nearify member's device the sign-in screen says Nearify`);
    await shot(`${layout}-sign-in-nearify`);
    const anonymousReflectionCalls = await run(`(async () => {
      const original = window.getStartSequenceData;
      let calls = 0;
      window.getStartSequenceData = async () => { calls++; throw new Error('User not authenticated'); };
      try { await window.StartDailyDigest.renderNetworkReflection(null); return calls; }
      finally { window.getStartSequenceData = original; }
    })()`);
    check(anonymousReflectionCalls === 0, `${layout}: signed-out front door skips authenticated reflection data`);
    await run(`document.documentElement.classList.remove('ie-door-nearify'); window.currentUserProfile = window.__member; true`);

    // 2. The idea before sign-in.
    await run(`(() => { sessionStorage.removeItem('ie-front-door-idea'); document.getElementById('ie-door-idea').requestSubmit(); return true; })()`);
    check(await run(`document.getElementById('ie-door-idea-note').textContent === 'Describe what you’d like to make possible.' && document.activeElement.id === 'ie-door-idea-input' && !sessionStorage.getItem('ie-front-door-idea')`),
      `${layout}: an empty idea asks for words and keeps focus`);
    // A Nearify idea continues into Discover, with an actionable next step.
    const idea = 'I want to plant shade trees along Rivers Avenue. I need a designer to help.';
    await run(`(() => { const i = document.getElementById('ie-door-idea-input'); i.value = ${escapeForEmbeddedJsString(idea)}; i.form.requestSubmit(); return true; })()`);
    const kept = await run(`({ stored: JSON.parse(sessionStorage.getItem('ie-front-door-idea') || 'null'), local: Object.keys(localStorage).filter(k => /idea/.test(k)), note: document.getElementById('ie-door-idea-note').textContent, focus: document.activeElement.id,
      signin: !!document.getElementById('ie-door-signin').getClientRects().length, label: document.getElementById('ie-door-signin-label').textContent })`);
    check(kept.stored?.text === idea && !kept.local.length && /Kept\. Sign in/.test(kept.note) && kept.focus === 'github-login'
      && kept.signin && kept.label === 'Sign in or join to see who can help with it.',
      `${layout}: the idea is kept in this tab only; the sign-in buttons appear, focused`, JSON.stringify(kept));
    await shot(`${layout}-sign-in-after-discover`);
    // Signed in (the harness's member): the idea opens Discover, once.
    await run(hideDoor);
    await run(`window.AppNav.go('you'); window.FrontDoor.open(); true`);
    await wait(`document.querySelector('.dsc-overlay')`, 'Discover opened');
    const opened = await run(`({ text: document.querySelector('.dsc-overlay')?.innerText || '', left: sessionStorage.getItem('ie-front-door-idea'), dest: document.body.dataset.destination })`);
    check(opened.text.includes(idea) && !opened.left && /Who could help/.test(opened.text) && /Ask to connect/.test(opened.text), `${layout}: signed in, the idea opens Discover with a relevant person and a clear connection action`, JSON.stringify({ left: opened.left, dest: opened.dest, preview: opened.text.slice(0, 260) }));
    const projectsBefore = await run('window.supabase.__db.projects.length');
    check(await run(`!!document.querySelector('.dsc-overlay [data-dsc-start-project]')`), `${layout}: Discover offers an explicit project path`);
    await run(`document.querySelector('.dsc-overlay [data-dsc-start-project]').click(); true`);
    await wait(`document.getElementById('project-description')?.value.startsWith(${JSON.stringify(idea)})`, 'project proposal opened with the idea');
    const proposal = await run(`({ description: document.getElementById('project-description')?.value || '', count: window.supabase.__db.projects.length })`);
    check(proposal.description.startsWith(idea) && proposal.count === projectsBefore, `${layout}: project proposal carries the idea and waits for the user's explicit Create Project action`);
    await run(`document.querySelector('#project-form button[type="submit"]')?.click(); true`);
    await wait(`window.supabase.__db.projects.some(project => project.description?.startsWith(${JSON.stringify(idea)}))`, 'the member-created project');
    const created = await run(`(() => {
      const project = window.supabase.__db.projects.find(row => row.description?.startsWith(${JSON.stringify(idea)}));
      const step = project && window.Discover.readSteps().find(row => row.entityId === project.id);
      return { title: project?.title || '', description: project?.description || '', started: step?.action === 'Started a project' };
    })()`);
    check(created.description.startsWith(idea) && !!created.title && created.started, `${layout}: submitting the project form creates the idea and records the next step`, JSON.stringify(created));
    await run(`(() => { ['project-name','project-description','project-skills'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; }); window.hideCreateProjectForm?.(); window.closeProjectsModal?.(); return true; })()`);
    await app.sleep(300);
    check(!/Matches for|Discover ways to act on/.test(await run(`document.querySelector('.home-view:not(.home-moved) [data-home=goal]')?.innerText || ''`)), `${layout}: not Home's search results`);
    check((await run(`document.querySelector('#home-idea-input')?.value`)) === idea, `${layout}: Home's box shows the idea`);
    check(await run(`document.getElementById('ie-door-idea-input').value === '' && document.getElementById('ie-door-idea-note').textContent === ''`),
      `${layout}: once used, the idea is cleared from the sign-in screen too`);
    await run(`document.querySelector('[data-dsc-close]')?.click(); true`);
    await app.sleep(300);
    await run(`window.FrontDoor.open(); true`);
    await app.sleep(500);
    check(!(await run(`!!document.querySelector('.dsc-overlay')`)), `${layout}: it opens only once`);

    // The name seen at Home is remembered for the next sign-in screen.
    await wait(`localStorage.getItem('ie-front-door-brand') === 'ie'`, 'remembered as Innovation Engine', 12000);
    check(true, `${layout}: a member without Nearify branding is remembered as Innovation Engine, after a moment signed in`);
    await run(`document.documentElement.classList.add('xp-nearify-branding'); true`);
    await app.sleep(100);
    check((await run(`localStorage.getItem('ie-front-door-brand')`)) === 'nearify' && await run(`document.documentElement.classList.contains('ie-door-nearify')`),
      `${layout}: a Nearify member is remembered as Nearify`);
    // Signing out removes the branding first; that is not forgotten as Nearify.
    await run(`(() => { window.dispatchEvent(new Event('user-logged-out')); document.documentElement.classList.remove('xp-nearify-branding'); return true; })()`);
    await app.sleep(3500);
    check((await run(`localStorage.getItem('ie-front-door-brand')`)) === 'nearify' && await run(`document.documentElement.classList.contains('ie-door-nearify')`),
      `${layout}: signing out keeps the device remembered as Nearify`);
    await run(`(() => { localStorage.removeItem('ie-front-door-brand'); document.documentElement.classList.remove('ie-door-nearify'); window.dispatchEvent(new CustomEvent('profile-loaded', { detail: { profile: window.currentUserProfile } })); return true; })()`);
    // Signing out clears an idea left on the sign-in screen.
    await run(`(() => { document.getElementById('ie-door-idea-input').value = 'A private idea'; document.getElementById('ie-door-idea-note').textContent = 'Kept.';
      sessionStorage.setItem('ie-front-door-idea', JSON.stringify({ text: 'A private idea', at: Date.now() })); window.dispatchEvent(new Event('user-logged-out')); return true; })()`);
    check(await run(`document.getElementById('ie-door-idea-input').value === '' && !document.getElementById('ie-door-idea-note').textContent && !sessionStorage.getItem('ie-front-door-idea')
      && document.getElementById('ie-door-signin').hidden && !document.getElementById('ie-door-member').hidden`),
      `${layout}: signing out clears the idea and returns the screen to its first step`);
    const ours = app.errors.filter(e => /front-door/.test(e));
    check(!ours.length, `${layout}: no page errors from the front door (${ours.join(' | ')})`);
  }
  console.log(`${passed}/${passed} front door checks passed`);
} finally { await app.close(); }
