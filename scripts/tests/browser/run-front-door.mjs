// The front door and Home polish (2026-12-08), in the real app (headless
// Chrome, fake backend), at phone and desktop widths:
//   1. The sign-in screen asks Home's question, in Home's look, under the
//      name the last member on this device saw (Innovation Engine, or Nearify
//      for a Nearify member); no redundant hint; axe finds nothing.
//   2. A visitor can type their idea before signing in: an empty box asks for
//      words; an idea is kept in this tab only and focus moves to sign-in.
//      Once signed in, it opens Discover with that idea, once.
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
const shot = async name => fs.writeFileSync(`${out}/${name}.png`, Buffer.from((await app.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
// The harness is signed in; the sign-in screen is shown as auth.js shows it.
const showDoor = `(() => { const l = document.getElementById('login-section'); l.classList.remove('hidden'); l.style.display = 'flex'; l.scrollTop = 0; return true; })()`;
const hideDoor = `(() => { const l = document.getElementById('login-section'); l.classList.add('hidden'); l.style.display = 'none'; return true; })()`;

try {
  for (const [width, height, layout] of [[390, 844, 'phone'], [1440, 900, 'desktop']]) {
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
        border: getComputedStyle(focus).borderBottomWidth, top: Math.round(top), bottom: Math.round(bottom), question: title.textContent.trim() };
    })()`);
    const em = parseFloat(home.spacing) / home.size;
    check(em > -0.04 && em < -0.03, `${layout}: Home's headline letters have room (${em.toFixed(3)}em)`);
    check(/→/.test(home.arrow) && !/↗/.test(home.arrow), `${layout}: Discover's arrow is a plain → (${home.arrow})`);
    if (layout === 'desktop') {
      check(home.border === '0px', `${layout}: no divider under Home's card`);
      check(Math.abs(home.top - home.bottom) <= 48, `${layout}: the card sits in the middle of the free space (above ${home.top}px, below ${home.bottom}px)`);
    }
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
    await run(axe + ';true');
    const violations = await run(`axe.run(document.getElementById('login-section'), {runOnly: {type: 'tag', values: ['wcag2a','wcag2aa','wcag21aa','wcag22aa']}}).then(r => r.violations.map(v => v.id + ':' + v.nodes.length))`);
    check(!violations.length, `${layout}: axe finds nothing on the sign-in screen (${violations})`);
    check(await run(`[...document.querySelectorAll('#login-section button')].every(b => b.getBoundingClientRect().height >= 44)`), `${layout}: sign-in buttons are at least 44px tall`);
    check(await run(`document.getElementById('login-section').scrollWidth <= innerWidth + 1`), `${layout}: nothing overflows sideways`);
    await shot(`${layout}-sign-in`);
    // A Nearify member's device shows Nearify.
    // (As before sign-in: no member yet, so nothing overrides the remembered name.)
    await run(`window.__member = window.currentUserProfile; window.currentUserProfile = null; document.documentElement.classList.add('ie-door-nearify'); true`);
    check(await run(`!!document.querySelector('.ie-door-brand-nearify').getClientRects().length && !document.querySelector('.ie-door-brand-ie').getClientRects().length && /Nearify/.test(document.querySelector('.ie-door-brand-nearify').textContent)`),
      `${layout}: on a Nearify member's device the sign-in screen says Nearify`);
    await shot(`${layout}-sign-in-nearify`);
    await run(`document.documentElement.classList.remove('ie-door-nearify'); window.currentUserProfile = window.__member; true`);

    // 2. The idea before sign-in.
    await run(`(() => { sessionStorage.removeItem('ie-front-door-idea'); document.getElementById('ie-door-idea').requestSubmit(); return true; })()`);
    check(await run(`/Type what/.test(document.getElementById('ie-door-idea-note').textContent) && document.activeElement.id === 'ie-door-idea-input' && !sessionStorage.getItem('ie-front-door-idea')`),
      `${layout}: an empty idea asks for words and keeps focus`);
    await run(`(() => { const i = document.getElementById('ie-door-idea-input'); i.value = '  Plant shade trees along the bus stops on Rivers Avenue  '; i.form.requestSubmit(); return true; })()`);
    const kept = await run(`({ stored: JSON.parse(sessionStorage.getItem('ie-front-door-idea') || 'null'), local: Object.keys(localStorage).filter(k => /idea/.test(k)), note: document.getElementById('ie-door-idea-note').textContent, focus: document.activeElement.id })`);
    check(kept.stored?.text === 'Plant shade trees along the bus stops on Rivers Avenue' && !kept.local.length && /Sign in or join below/.test(kept.note) && kept.focus === 'github-login',
      `${layout}: the idea is kept in this tab only and focus moves to sign-in`, JSON.stringify(kept));
    // Signed in (the harness's member): the idea opens Discover, once.
    await run(hideDoor);
    await run(`window.AppNav.go('you'); window.FrontDoor.open(); true`);
    await wait(`document.querySelector('.dsc-overlay')`, 'Discover opened');
    const opened = await run(`({ text: document.querySelector('.dsc-overlay')?.innerText || '', left: sessionStorage.getItem('ie-front-door-idea'), dest: document.body.dataset.destination })`);
    check(/Plant shade trees along the bus stops on Rivers Avenue/.test(opened.text) && !opened.left, `${layout}: signed in, the idea opens Discover and is forgotten`, JSON.stringify({ left: opened.left, dest: opened.dest }));
    check(await run(`document.getElementById('ie-door-idea-input').value === '' && document.getElementById('ie-door-idea-note').textContent === ''`),
      `${layout}: once used, the idea is cleared from the sign-in screen too`);
    await run(`document.querySelector('[data-dsc-close]')?.click(); true`);
    await app.sleep(300);
    await run(`window.FrontDoor.open(); true`);
    await app.sleep(500);
    check(!(await run(`!!document.querySelector('.dsc-overlay')`)), `${layout}: it opens only once`);

    // The name seen at Home is remembered for the next sign-in screen.
    check((await run(`localStorage.getItem('ie-front-door-brand')`)) === 'ie', `${layout}: a member without Nearify branding is remembered as Innovation Engine`);
    await run(`document.documentElement.classList.add('xp-nearify-branding'); true`);
    await app.sleep(100);
    check((await run(`localStorage.getItem('ie-front-door-brand')`)) === 'nearify' && await run(`document.documentElement.classList.contains('ie-door-nearify')`),
      `${layout}: a Nearify member is remembered as Nearify`);
    await run(`document.documentElement.classList.remove('xp-nearify-branding'); localStorage.removeItem('ie-front-door-brand'); true`);
    // Signing out clears an idea left on the sign-in screen.
    await run(`(() => { document.getElementById('ie-door-idea-input').value = 'A private idea'; document.getElementById('ie-door-idea-note').textContent = 'Kept.';
      sessionStorage.setItem('ie-front-door-idea', JSON.stringify({ text: 'A private idea', at: Date.now() })); window.dispatchEvent(new Event('user-logged-out')); return true; })()`);
    check(await run(`document.getElementById('ie-door-idea-input').value === '' && !document.getElementById('ie-door-idea-note').textContent && !sessionStorage.getItem('ie-front-door-idea')`),
      `${layout}: signing out clears the idea from the sign-in screen and this tab`);
    const ours = app.errors.filter(e => /front-door/.test(e));
    check(!ours.length, `${layout}: no page errors from the front door (${ours.join(' | ')})`);
  }
  console.log(`${passed}/${passed} front door checks passed`);
} finally { await app.close(); }
