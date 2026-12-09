// The Organizations page (organizations.html), in a real browser (headless
// Chrome, fake backend), at phone and desktop widths:
//   1. The app's look: black canvas, cream headline, a way back to the app,
//      a "Create an organization" button that is not underlined.
//   2. Search, four filters and the view buttons all fit: on a phone the
//      filters sit two to a row and each shows its whole label; every control
//      has a name; nothing overflows sideways.
//   3. Cards: an organization without a usable logo shows its initials (never
//      an outside placeholder image); names, descriptions and tags are text,
//      never markup; links stay inside the site (relative, so they work under
//      /innovation-engine/).
//   4. Grid and list views say which is on; axe finds nothing.
//   5. An organization's own page: names, tags and links are text; only
//      http(s) links and https images; initials instead of placeholders;
//      "View profile" for a team member opens them inside the app
//      (index.html#member=<id>).
//   6. That link: the id leaves the address bar at once and opens the member
//      after sign-in; a member who can't be seen (hidden, or unknown) does
//      not open, and the visitor is told so.
//   7. An opportunity page: members see it, with links that work under the
//      site's folder and no calls to functions that don't exist; a signed-out
//      visitor is asked to sign in instead of told it failed.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { appHarness } from './helpers/app-harness.mjs';

const require = createRequire(import.meta.url);
const axe = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const out = process.argv[2] || '/tmp/ie-organizations';
fs.mkdirSync(out, { recursive: true });
const app = await appHarness();
const run = app.evaluate, wait = app.wait;
let passed = 0;
const check = (ok, label, detail = '') => { assert.ok(ok, `${label} ${detail}`); console.log('PASS', label); passed++; };

// Organizations as members might create them, one with a crafted name.
const seed = `(() => {
  const rows = [
    { id: '00000000-0000-4000-8000-0000000000a1', name: 'CharlestonHacks Inc.', slug: 'charlestonhacks', description: 'Hackathons and builders in Charleston.', logo_url: null,
      industry: ['Nonprofit', 'Technology'], size: 'small', location: 'Charleston, SC', follower_count: 12, opportunity_count: 3, verified: true, status: 'active', created_at: '2026-01-01T00:00:00Z' },
    { id: '00000000-0000-4000-8000-0000000000a2', name: 'Tide <img src=x onerror="window.__pwned=1"> Labs', slug: 'tide labs', description: 'Flood <b>sensors</b>', logo_url: 'javascript:alert(1)',
      industry: ['Energy <script>window.__pwned=2</script>'], size: 'startup', location: 'Mount Pleasant', follower_count: 2, opportunity_count: 0, verified: false, status: 'active', created_at: '2026-02-01T00:00:00Z' },
    { id: '00000000-0000-4000-8000-0000000000a3', name: 'Placeholder Co', slug: 'placeholder', description: 'Uses the old fallback.', logo_url: 'https://via.placeholder.com/100',
      industry: [], size: 'medium', location: '', follower_count: 0, opportunity_count: 1, verified: false, status: 'active', created_at: '2026-03-01T00:00:00Z' },
  ];
  const install = () => { if (window.supabase?.__db) { window.supabase.__db.organizations = rows; return true; } return false; };
  if (!install()) { let c; Object.defineProperty(window, 'supabase', { configurable: true, get: () => c, set: v => { c = v; if (v?.__db) v.__db.organizations = rows; } }); }
})();`;

try {
  for (const [width, height, layout] of [[390, 844, 'phone'], [1280, 900, 'desktop']]) {
    await app.load(width, height);
    const added = await app.send('Page.addScriptToEvaluateOnNewDocument', { source: seed });
    const base = (await run('location.href')).replace(/index\.html.*$/, '');
    await app.send('Page.navigate', { url: base + 'organizations.html' });
    await wait(`document.querySelectorAll('.organization-card').length === 3`, 'organization cards', 20000);
    await app.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: added.identifier });
    await app.sleep(300);

    const look = await run(`(() => { const h = document.querySelector('.page-header h1'); const create = document.querySelector('.org-create a');
      return { bg: getComputedStyle(document.body).backgroundColor, h1: getComputedStyle(h).webkitTextFillColor || getComputedStyle(h).color, underline: getComputedStyle(create).textDecorationLine,
        back: document.querySelector('.org-back')?.getAttribute('href'), createHref: create.getAttribute('href') }; })()`);
    check(/^rgb\((0, 0, 0|8, 8, 8)\)$/.test(look.bg) && look.h1 === 'rgb(251, 246, 234)', `${layout}: the app's look (black canvas, cream headline)`, JSON.stringify(look));
    check(look.back === 'index.html' && look.createHref === 'organization-admin.html' && look.underline === 'none', `${layout}: a way back to the app; "Create an organization" not underlined, relative link`, JSON.stringify(look));

    const controls = await run(`(() => {
      const named = el => !!(el.labels?.length && el.labels[0].textContent.trim()) || !!el.getAttribute('aria-label');
      const selects = [...document.querySelectorAll('.filter-select')];
      const rows = new Set(selects.map(s => Math.round(s.getBoundingClientRect().top)));
      // Each select is wide enough for its chosen option's text.
      const c = document.createElement('canvas').getContext('2d');
      const fits = selects.map(s => { const st = getComputedStyle(s); c.font = st.fontSize + ' ' + st.fontFamily; const text = s.options[s.selectedIndex].text;
        return s.clientWidth - parseFloat(st.paddingLeft) - parseFloat(st.paddingRight) - 18 >= c.measureText(text).width; });
      const search = document.getElementById('org-search-input').getBoundingClientRect(), bar = document.querySelector('.controls-bar').getBoundingClientRect();
      return { named: [...document.querySelectorAll('.controls-bar input, .controls-bar select, .controls-bar button')].every(named), rows: rows.size, fits,
        searchInside: search.left >= bar.left && search.right <= bar.right + 0.5, searchLeftGap: Math.round(search.left - bar.left),
        overflow: document.documentElement.scrollWidth > innerWidth + 1, small: [...document.querySelectorAll('.controls-bar button, .controls-bar select, .controls-bar input')].filter(el => el.getBoundingClientRect().height < 44).map(el => el.id) };
    })()`);
    check(controls.named, `${layout}: every control has a name`);
    check(controls.fits.every(Boolean), `${layout}: each filter shows its whole label`, JSON.stringify(controls.fits));
    check(layout === 'phone' ? controls.rows === 2 : controls.rows === 1, `${layout}: filters sit ${layout === 'phone' ? 'two to a row' : 'in one row'}`, `${controls.rows} rows`);
    check(controls.searchInside && controls.searchLeftGap <= 20, `${layout}: the search box is aligned inside the bar`, JSON.stringify(controls));
    check(!controls.overflow && !controls.small.length, `${layout}: nothing overflows; controls are at least 44px`, JSON.stringify(controls.small));

    const cards = await run(`(() => [...document.querySelectorAll('.organization-card')].map(c => ({
      name: c.querySelector('.org-card-name').textContent.trim(), initials: c.querySelector('.org-logo-initials')?.textContent || null, img: c.querySelector('img')?.getAttribute('src') || null,
      markup: !!c.querySelector('.org-card-name img, .org-card-description b, .org-card-tags script'), href: c.querySelector('.org-card-footer a').getAttribute('href') })))()`);
    check(cards.every(c => !c.img || /^https:/.test(c.img)) && !cards.some(c => /placeholder/.test(c.img || '')) && cards.find(c => c.name === 'CharlestonHacks Inc.').initials === 'CI'
      && cards.find(c => c.name === 'Placeholder Co').initials === 'PC', `${layout}: no usable logo shows initials, never a placeholder image`, JSON.stringify(cards));
    check(cards.every(c => !c.markup) && cards.some(c => c.name.includes('<img src=x')) && !(await run('window.__pwned')), `${layout}: names, descriptions and tags are text, never markup`);
    check(cards.every(c => /^organization-profile\.html\?slug=/.test(c.href)) && cards.find(c => c.name.startsWith('Tide')).href === 'organization-profile.html?slug=tide%20labs',
      `${layout}: profile links are relative and encoded`, JSON.stringify(cards.map(c => c.href)));

    await run(axe + ';true');
    let violations = await run(`axe.run(document.body, {runOnly: {type: 'tag', values: ['wcag2a','wcag2aa','wcag21aa','wcag22aa']}}).then(r => r.violations.map(v => v.id + ':' + v.nodes.length))`);
    check(!violations.length, `${layout}: axe finds nothing in grid view (${violations})`);
    fs.writeFileSync(`${out}/${layout}-grid.png`, Buffer.from((await app.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));

    await run(`document.getElementById('list-view-btn').click(); true`);
    await wait(`document.querySelectorAll('.organization-list-item').length === 3`, 'list view');
    check(await run(`document.getElementById('list-view-btn').getAttribute('aria-pressed') === 'true' && document.getElementById('grid-view-btn').getAttribute('aria-pressed') === 'false'`),
      `${layout}: the view buttons say which view is on`);
    check(await run(`document.documentElement.scrollWidth <= innerWidth + 1 && !document.querySelector('.organization-list-item img[src*=placeholder]')`), `${layout}: list view fits, no placeholder images`);
    violations = await run(`axe.run(document.body, {runOnly: {type: 'tag', values: ['wcag2a','wcag2aa','wcag21aa','wcag22aa']}}).then(r => r.violations.map(v => v.id + ':' + v.nodes.length))`);
    check(!violations.length, `${layout}: axe finds nothing in list view (${violations})`);
    fs.writeFileSync(`${out}/${layout}-list.png`, Buffer.from((await app.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
  }
  // 5. An organization's own page.
  const ORG = '00000000-0000-4000-8000-0000000000b1', MEMBER = '00000000-0000-4000-8000-0000000000c1';
  const orgSeed = `(() => {
    const member = { id: 'm1', organization_id: '${ORG}', community_id: '${MEMBER}', role: 'member', status: 'active', title: 'Organizer <b>lead</b>', bio: 'Bio <img src=x onerror="window.__pwned=5">',
      community: { id: '${MEMBER}', name: 'Ana <i>Builder</i>', image_url: 'https://example.com/ana.png', photo_visible: false } };
    const shown = { id: 'm2', organization_id: '${ORG}', community_id: '00000000-0000-4000-8000-0000000000c2', role: 'member', status: 'active',
      community: { id: '00000000-0000-4000-8000-0000000000c2', name: 'Bo Shown', image_url: 'https://example.com/bo.png', photo_visible: true } };
    const org = { id: '${ORG}', name: 'Harbor <img src=x onerror="window.__pwned=3"> Works', slug: 'harbor-works', description: 'We <b>build</b> things', logo_url: 'https://via.placeholder.com/150',
      banner_url: 'javascript:alert(1)', website: 'javascript:window.__pwned=4', linkedin_url: 'https://www.linkedin.com/company/harbor', industry: ['Civic <u>tech</u>'], size: 'small', location: 'Charleston',
      verified: true, status: 'active', follower_count: 3, opportunity_count: 0, organization_members: [member, shown], organization_followers: [{ count: 3 }] };
    const install = (db) => { db.organizations = [org]; db.organization_members = [member, shown]; db.organization_followers = []; db.opportunities = []; };
    if (window.supabase?.__db) install(window.supabase.__db);
    else { let c; Object.defineProperty(window, 'supabase', { configurable: true, get: () => c, set: v => { c = v; if (v?.__db) install(v.__db); } }); }
  })();`;
  {
    await app.load(390, 844);
    const added = await app.send('Page.addScriptToEvaluateOnNewDocument', { source: orgSeed });
    const base = (await run('location.href')).replace(/index\.html.*$/, '');
    await app.send('Page.navigate', { url: base + 'organization-profile.html?slug=harbor-works' });
    await wait(`document.querySelector('.org-name')`, 'organization page', 20000);
    await app.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: added.identifier });
    const page = await run(`(() => { const c = document.getElementById('organization-profile-container');
      return { name: c.querySelector('.org-name').textContent.trim(), markup: !!c.querySelector('.org-name img, .org-description b, .industry-tag u'), logo: c.querySelector('.org-logo-large')?.textContent.trim(),
        img: [...c.querySelectorAll('img')].map(i => i.getAttribute('src')), links: [...c.querySelectorAll('a[target=_blank]')].map(a => a.getAttribute('href')),
        banner: c.querySelector('.org-header')?.getAttribute('style') || '' }; })()`);
    check(page.name.includes('<img src=x') && !page.markup && !(await run('window.__pwned')), 'organization page: names, descriptions and tags are text', JSON.stringify(page));
    check(page.logo === 'HW' && !page.img.some(src => /placeholder/.test(src || '')), 'organization page: initials instead of a placeholder logo');
    check(page.links.length >= 1 && page.links.every(h => h === 'https://www.linkedin.com/company/harbor') && !/javascript/.test(page.banner), 'organization page: only http(s) links and https images', JSON.stringify(page));
    await run(`[...document.querySelectorAll('.org-tab')].find(b => b.dataset.tab === 'team').click(); true`);
    await wait(`document.querySelector('.member-card')`, 'team');
    const team = await run(`(() => { const c = document.querySelector('.member-card');
      return { name: c.querySelector('.member-name').textContent, markup: !!c.querySelector('.member-name i, .member-title b, .member-bio img'), avatar: c.querySelector('.member-avatar')?.textContent.trim(),
        href: c.querySelector('a.btn')?.getAttribute('href'), label: c.querySelector('a.btn')?.textContent.replace(/\s+/g, ' ').trim() }; })()`);
    check(team.name === 'Ana <i>Builder</i>' && !team.markup && team.avatar === 'AI' && !(await run('window.__pwned')), 'organization page: team members are text, with initials', JSON.stringify(team));
    const photos = await run(`[...document.querySelectorAll('.member-card img')].map(i => i.getAttribute('src'))`);
    check(JSON.stringify(photos) === JSON.stringify(['https://example.com/bo.png']), 'organization page: a member\u2019s photo shows only when they allow it', JSON.stringify(photos));
    check(/image_url,\s*photo_visible/.test(fs.readFileSync(new URL('../../../assets/js/organizations/organization-manager.js', import.meta.url), 'utf8').split('export async function getOrganization(idOrSlug)')[1]?.split('\nexport ')[0] || ''), 'organization page: the organization query asks for the photo fields');
    check(team.href === `index.html#member=${MEMBER}` && /View profile of Ana/.test(team.label), '"View profile" opens the member inside the app', JSON.stringify(team));
  }

  // 6. The member link.
  {
    const other = await (async () => { await app.load(390, 844); return run(`(() => { const me = window.__fixtureProfile.id; return (window.supabase.__db.community || []).find(c => c.id !== me && !c.is_hidden && !c.is_disabled)?.id; })()`); })();
    await app.load(390, 844, { hash: `#member=${other}` });
    check((await run('location.hash')) === '', 'member link: the id leaves the address bar at once');
    await wait(`document.body.classList.contains('node-panel-open')`, 'member panel', 15000);
    check(await run(`!sessionStorage.getItem('ie-member-link')`), 'member link: the member opens inside the app, once');
    await app.load(390, 844, { hash: '#member=99999999-9999-4999-8999-999999999999' });
    await wait(`/isn’t available/.test(document.body.innerText)`, 'not available', 15000);
    check(!(await run(`document.body.classList.contains('node-panel-open')`)), 'member link: a member who can’t be seen does not open, and the visitor is told');
  }
  // 7. An opportunity page.
  const OPP = '00000000-0000-4000-8000-0000000000d1';
  const oppSeed = (signedIn) => `(() => {
    const install = (client) => {
      const db = client.__db;
      db.opportunities = ${signedIn} ? [{ id: '${OPP}', title: 'Co-Founder', description: 'Build it with us', status: 'open', is_public: true, posted_by: 'someone-else',
        organizations: { name: 'Harbor Works', slug: 'harbor-works' } }] : [];
      db.opportunity_interests = [];
      window.__rpcs = [];
      const rpc = client.rpc; client.rpc = (name, args) => { window.__rpcs.push(name); return rpc(name, args); };
      if (!${signedIn}) { client.auth.getSession = async () => ({ data: { session: null }, error: null }); client.auth.getUser = async () => ({ data: { user: null }, error: null }); }
    };
    if (window.supabase?.__db) install(window.supabase);
    else { let c; Object.defineProperty(window, 'supabase', { configurable: true, get: () => c, set: v => { c = v; if (v?.__db) install(v); } }); }
  })();`;
  for (const signedIn of [true, false]) {
    await app.load(390, 844);
    const added = await app.send('Page.addScriptToEvaluateOnNewDocument', { source: oppSeed(signedIn) });
    const base = (await run('location.href')).replace(/index\.html.*$/, '');
    await app.send('Page.navigate', { url: base + 'opportunity.html?id=' + OPP });
    await wait(`!/Loading/.test(document.getElementById('opportunity-content')?.innerText || 'Loading')`, 'opportunity', 20000);
    await app.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: added.identifier });
    const view = await run(`(() => { const c = document.getElementById('opportunity-content');
      return { text: c.innerText, links: [...c.querySelectorAll('a')].map(a => a.getAttribute('href')), rpcs: window.__rpcs }; })()`);
    if (signedIn) {
      check(/Co-Founder/.test(view.text) && view.links.includes('organization-profile.html?slug=harbor-works'), 'opportunity page: members see it, and its links stay inside the site', JSON.stringify(view));
      check(!view.rpcs.some(name => /increment_opportunity/.test(name)), 'opportunity page: no calls to counters that don\u2019t exist', JSON.stringify(view.rpcs));
    } else {
      check(/Sign in to see this opportunity/.test(view.text) && !/could not load/.test(view.text) && JSON.stringify(view.links) === JSON.stringify(['index.html']), 'opportunity page: a signed-out visitor is asked to sign in', JSON.stringify(view));
    }
    check(view.links.every(href => !href.startsWith('/')), 'opportunity page: no links from the domain root (they 404 on GitHub Pages)', JSON.stringify(view.links));
  }
  console.log(`${passed}/${passed} organizations page checks passed`);
} finally { await app.close(); }
