import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { appHarness } from './helpers/app-harness.mjs';

const app = await appHarness();
const run = app.evaluate;
// This suite tests collaboration, not the calendar. Published pathways expire
// seven days after their last official-source review (renewal is a human
// step, checked daily by the HPE opportunity freshness workflow), so the
// browser sees the published file as if each pathway was reviewed a day ago.
// The published content itself is unchanged.
await app.send('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
  // Retired by default; this suite checks the pathways when switched back on.
  window.HPEExternalPathways = true;
  const realFetch = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const response = await realFetch(input, init);
    if (!String(input && input.url || input).includes('data/hpe-published-opportunities.json')) return response;
    const rows = await response.clone().json();
    const day = 864e5, now = Date.now();
    const fresh = (Array.isArray(rows) ? rows : rows.opportunities || []).map(row => ({ ...row, reviewedAt: new Date(now - day).toISOString(), deadline: new Date(now + 6 * day).toISOString() }));
    const body = Array.isArray(rows) ? fresh : { ...rows, opportunities: fresh };
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  };
})();` });
const require = createRequire(import.meta.url);
// node run-hpoe-collaboration.mjs [outDir]: keep a picture of the page.
const shot = async name => {
  fs.mkdirSync(process.argv[2], { recursive: true });
  const { data } = await app.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(process.argv[2], `${name}.png`), Buffer.from(data, 'base64'));
};
// Two places: one collaboration on its own page, and Settings for joining,
// leaving and everything that isn't a collaboration.
const panel = 'document.querySelector(".collab-page")';
const settings = 'document.querySelector(".home-collaboration")';
const clickIn = (where, text) => run(`Array.from(${where}.querySelectorAll('button')).find(b=>b.textContent===${JSON.stringify(text)}).click();true`);
const click = text => clickIn(panel, text);
const clickIdea = text => run(`Array.from(document.querySelectorAll('.home-possibility button')).find(b=>b.textContent===${JSON.stringify(text)}).click();true`);
const waitText = text => app.wait(`${panel}?.textContent.includes(${JSON.stringify(text)})`, text);
const waitSettings = text => app.wait(`${settings}.textContent.includes(${JSON.stringify(text)})`, text);
const closeCase = () => run(`document.querySelector('.collab-page[open] .collab-close')?.click();true`);
// You lists collaborations one line each; the line opens its page.
async function showYou() {
  await closeCase();
  await run("window.SettingsModal.close();window.AppNav.go('home');window.AppNav.go('you');true");
  await app.wait("document.querySelector('#profile-modal .home-work')", 'You holds the list');
}
async function open(id = 'test-invite') {
  await showYou();
  const line = `document.querySelector('#profile-modal .collab-list [data-open-collaboration="${id}"]')`;
  await app.wait(`${line}?.getClientRects().length`, 'the collaboration is listed in You');
  await run(`${line}.click();true`);
  await app.wait(`${panel}?.open && ${panel}.querySelector('h2').dataset.hpoeCollaboration===${JSON.stringify(id)} && !${panel}.textContent.includes('Opening')`, 'the collaboration page');
}
// Joining and leaving: the real Settings dialog.
async function openSettings() {
  await closeCase();
  await run("window.SettingsModal.close();window.SettingsModal.open();true");
  await app.wait(`${settings}?.closest('#settings-modal') && ${settings}.getClientRects().length`, 'collaboration is in Settings');
  await run(`${settings}.open=false;true`);
  await app.sleep(50);
  await run(`${settings}.querySelector('summary').click();true`);
}
const closeSettings = () => run("window.SettingsModal.close();true");
try {
  for (const width of [390, 1280]) {
    await app.load(width, 844);
    await app.send('Emulation.setFocusEmulationEnabled', { enabled: true });
    await run(fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8') + ';true');
    assert.equal(await run('window.HPOECollaborationPilot === true && window.HPOECompositionalPilot !== true && window.HPEResearchPilot !== true'), true);
    await app.wait(`${settings}?.hidden`, 'collaboration hidden without audience authorization');
    await run(`(async () => {
      const client = window.supabase;
      const from = client.from.bind(client);
      const rpc = client.rpc.bind(client);
      const profiles = {
        a: {...window.currentUserProfile, user_id:'a', skills:['Project management']},
        b: {...window.currentUserProfile, user_id:'b', skills:['Gardening']},
        c: {...window.currentUserProfile, user_id:'c', skills:['Gardening']}
      };
      const opted = new Set(['b']);
      let invite, outcome;
      window.__test = { actor:'a', messages:[], projects:0 };
      client.__db.community.push({id:'garden-person',user_id:'auth-garden',name:'Synthetic Gardener',skills:['Horticulture'],interests:[]});
      client.__db.organizations = [{id:'garden-org',name:'Community Garden Network',description:'Local garden growing space'}];
      client.__db.opportunities = [{id:'garden-opp',title:'Garden volunteer shift',description:'Help with gardening',status:'open',is_public:true}];
      window.__test.switch = actor => {
        window.__test.actor = actor;
        window.currentUserProfile = profiles[actor];
        window.HomeView.show();
      };
      client.auth.getUser = async () => ({data:{user:{id:window.__test.actor}}});
      client.from = table => table === 'hpoe_opt_in' ? {
        select: () => ({eq: (_, id) => ({maybeSingle: async () => ({data:opted.has(id) ? {user_id:id} : null})})}),
        insert: async row => { opted.add(row.user_id); return {}; },
        delete: () => ({ eq: async (_, id) => { opted.delete(id); invite = undefined; return {}; } })
      } : from(table);
      client.rpc = async (name, args) => {
        if (!name.startsWith('hpoe_')) return rpc(name, args);
        if (name === 'hpoe_my_outcome_transfers' && window.__test.pendingTarget !== undefined) return {data:[{
          transfer_id:'transfer-pending', direction:'outgoing', target_recipe:'workshop',
          expires_at:new Date(Date.now()+60000).toISOString(), target_accepted:!window.__test.pendingTarget
        }]};
        if (name === 'hpoe_my_outcome_transfers') return {data:window.__test.transfer ? [{
          transfer_id:'transfer-1', direction:'incoming', outcome_kind:'asset', target_scope:'test-invite', source_confirmed:true,
          description:'<b>Fictional prior checklist</b>', expires_at:new Date(Date.now()+60000).toISOString(),
          own_reuse:window.__test.transferUsed
        }, ...(window.__test.converged ? [{
          transfer_id:'transfer-2', direction:'incoming', outcome_kind:'capability',
          target_scope:'test-invite', source_confirmed:true,
          description:'Fictional facilitation', expires_at:new Date(Date.now()+60000).toISOString(),
          own_reuse:window.__test.secondTransferUsed
        }] : [])] : []};
        if (name === 'hpoe_get_discovery_input') {
          window.__test.discoveryReads = (window.__test.discoveryReads || 0) + 1;
          const plan = window.__test.sharedPlan;
          return {data: plan ? [{...plan, own_input: window.__test.actor === 'a'}] : []};
        }
        if (name === 'hpoe_change_discovery_input') {
          if (args.p_action === 'publish') window.__test.sharedPlan = {
            scope_id: args.p_collaboration, revision: 'synthetic-revision', input: args.p_input, expires_at: args.p_expires,
            participant_capabilities: [{own:true, skills:['Project management']}, {own:false, skills:['Gardening']}],
            scoped_outcomes: [{ kind:'worksheet', transferId:'grant', outcomeKind:'asset', expiresAt:args.p_expires }]
          };
          if (args.p_action === 'approve') window.__test.sharedPlan.approved_at = new Date(Date.now() - 1).toISOString();
          if (args.p_action === 'withdraw') window.__test.sharedPlan = undefined;
          return {data:'synthetic-revision'};
        }
        if (name === 'hpoe_invite_follow_on') {
          window.__test.followOn = args;
          return {data:'synthetic-target'};
        }
        if (name === 'hpoe_outcome_transfer_targets') return { data: [] };
        if (name === 'hpoe_change_outcome_transfer') {
          if(!['transfer-1','transfer-2'].includes(args.p_transfer) || args.p_action!=='report_reuse') return {error:Error('Unexpected transfer action')};
          if (args.p_transfer === 'transfer-1') window.__test.transferUsed = true;
          else window.__test.secondTransferUsed = true;
          return {};
        }
        if (name === 'hpoe_my_reusable_outcomes') return {data:outcome && args.p_collaborations.includes(invite.id) ?
          [{...outcome, own_proposal:outcome.proposer === window.__test.actor,
            own_reuse:outcome.reusers.has(window.__test.actor), joint_reuse:outcome.reusers.size===2}] : []};
        if (name === 'hpoe_change_reusable_outcome') {
          if (args.p_action === 'propose') outcome = {proposal_id:'outcome-1',collaboration_id:invite.id,
            proposer:window.__test.actor,kind:args.p_kind,description:args.p_description,confirmed:false,reusers:new Set()};
          if (args.p_action === 'confirm') outcome.confirmed = true;
          if (args.p_action === 'report_reuse') outcome.reusers.add(window.__test.actor);
          if (args.p_action === 'withdraw') outcome = undefined;
          return {};
        }
        if (args.p_actor !== window.__test.actor) return {error:Error('Wrong account')};
        // "Did meeting at <event> lead to this?": asked only for a jointly
        // confirmed collaboration whose pair met at an event (server rule).
        if (name === 'hpoe_meeting_origin') {
          window.__test.originAnswers = window.__test.originAnswers || {};
          return {data: window.__test.metAt && invite?.confirmed.size === 2 ? [{
            collaboration_id: invite.id, event_name: 'Show & Tell',
            own_answer: window.__test.originAnswers[args.p_actor] ?? null }] : []};
        }
        if (name === 'hpoe_answer_meeting_origin') {
          if (Object.keys(args).sort().join() !== 'p_actor,p_id,p_led_to' || args.p_id !== invite?.id || typeof args.p_led_to !== 'boolean') return {error:Error('Unexpected answer payload')};
          window.__test.originAnswers[args.p_actor] = args.p_led_to;
          return {data: true};
        }
        if (name === 'hpoe_status') return {data:[{
          eligible:args.p_actor!=='c',enrolled:opted.has(args.p_actor),
          pending:args.p_actor==='b' && invite?.phase==='invited'
        }]};
        if (name === 'hpoe_candidates') {
          window.__test.lookups = (window.__test.lookups || 0)+1;
          if (window.__test.planningFollowOn) return {data:[{profile_id:'peer',name:'Original collaborator',skills:['Teaching']},
            {profile_id:'new-peer',name:'Synthetic new collaborator',skills:['Teaching']}]};
          return {data:window.__test.noMatch ? [] : [{profile_id:'peer-b',name:'Synthetic B',skills:['Gardening']}]};
        }
        if (name === 'hpoe_invite') {
          if (Object.keys(args).sort().join() !== 'p_actor,p_profile_id,p_recipe' || args.p_recipe !== 'garden') {
            return {error:Error('Unexpected invitation payload')};
          }
          invite = {id:'test-invite',recipe:'garden',phase:'invited',confirmed:new Set()};
          return {};
        }
        if (name === 'hpoe_my_collaborations') {
          const rows = window.__test.history ? Array.from({length:21}, (_, i) => ({
            id:'history-'+i, recipe:'workshop', phase:'declined'
          })) : [];
          if (window.__test.extraSharedCase) rows.push({
            id:'secondary-case',recipe:'workshop',phase:'accepted',peer_profile_id:'another-peer'
          });
          if (invite) rows.push({
            id:invite.id, recipe:invite.recipe, phase:invite.phase,
            incoming:args.p_actor==='b', own_confirmed:invite.confirmed.has(args.p_actor),
            jointly_confirmed:invite.confirmed.size===2,
            peer_profile_id:invite.phase==='invited' ? null : 'peer'
          });
          return {data:rows.slice(args.p_offset, args.p_offset+21)};
        }
        if (name === 'hpoe_advance') {
          switch (args.p_action) {
            case 'accept': invite.phase='accepted'; break;
            case 'start': invite.phase='started'; break;
            case 'confirm': invite.confirmed.add(args.p_actor); break;
          }
          return {};
        }
        throw Error('Unknown collaboration API');
      };
      window.openMessageForUser = async id => { window.__test.messages.push(id); };
      const {showEnhancedProjectCreation} = await import('/assets/js/enhanced-project-creation.js?v=email-lock-20261029-hpoe');
      window.showEnhancedProjectCreation = async draft => {
        window.__test.projects++;
        window.__test.draft = draft;
        return showEnhancedProjectCreation(draft);
      };
      window.__test.switch('c');
      return true;
    })()`);
    assert.equal(await run(`${settings}.hidden`), true, 'account outside audience cannot see invitation controls');
    await run("const input=document.querySelector('#home-idea-input');input.value='community garden';input.form.requestSubmit();true");
    await app.wait("document.querySelector('.home-possibility')?.textContent.includes('Starter plan')", 'starter plan outside the pilot audience');
    assert.equal(await run("document.querySelector('.home-possibility').textContent.includes('Open editable project draft')"), true);
    assert.equal(await run("document.querySelector('.home-possibility').textContent.includes('Open collaboration settings')"), false);
    await run("window.__test.switch('a');true");
    await openSettings();
    await waitSettings('Opt in to collaboration');
    assert.equal(await run(`${settings}.querySelector('a').href`), 'https://www.tuw.org/211');
    assert.equal(await run(`${settings}.textContent.includes('Generate a fictional development chain')`), false,
      'eligible accounts must opt in before seeing fictional generation');
    await clickIn(settings, 'Opt in to collaboration');
    await waitSettings('Type an idea on Home');
    await waitSettings('Generate a fictional development chain');
    await run(`window.HPOESyntheticPilot=true;Object.defineProperty(window.supabase,'functions',{configurable:true,value:{
      invoke: async (name, options) => {
        if(name!=='hpoe-synthesize'||JSON.stringify(options.body)!=='{"operation":"synthetic"}') throw Error('Unexpected synthetic input');
        if(window.__test.providerDown) return {error:Error('provider unavailable')};
        return {data:{synthetic:true,verified:false,proposal:{
          title:'Fictional pantry workshop',firstAction:'Make one chart',capability:'Charting',
          outputAsset:'Invented guide',nextOpportunity:'Teach charting',nextInputAsset:'Invented guide',
          nextUsesCapability:'Charting',constraints:'Fictional data only'
        }}};
      }
    }});true`);
    await openSettings();
    await waitSettings('Generate a fictional development chain');
    await clickIn(settings, 'Generate a fictional development chain');
    await waitSettings('Reusable output: Invented guide');
    await run('window.__test.providerDown=true;true');
    await clickIn(settings, 'Generate a fictional development chain');
    await waitSettings('AI generation is unavailable');
    assert.equal(await run(`Array.from(${settings}.querySelectorAll('button')).some(b=>b.textContent==='We’ve started')`), false, 'Settings holds no collaboration');
    await closeSettings();
    await app.wait(`${settings}.closest('.home-entry-settings')`, 'Settings gives its rows back');
    assert.equal(await run("document.querySelectorAll('.home-idea input:not([type=checkbox])').length"), 1);
    // Home has no example links: the member types into the one question.
    await run("window.__test.noMatch=true;document.querySelector('#home-idea-input').value='Explore a community garden';document.querySelector('#home-idea-input').focus();true");
    assert.equal(await run("document.activeElement.id"), 'home-idea-input');
    await app.send('Input.dispatchKeyEvent', {
      type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r', unmodifiedText: '\r'
    });
    await app.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await app.wait("document.querySelector('.home-possibility')?.textContent.includes('Starter plan')", 'starter plan without a match');
    assert.equal(await run("document.querySelector('.home-possibility').textContent.includes('Spend 10 minutes')"), true);
    assert.equal(await run("Array.from(document.querySelectorAll('.home-possibility button')).some(b=>b.textContent==='Find people with gardening skills')"), true);
    await clickIdea('Find people with gardening skills');
    await app.wait("['Matches for','No matches for','couldn’t be done'].some(text=>document.querySelector('.home-idea-results')?.textContent.includes(text))", 'targeted people search result');
    const gardenerFound = await run("Boolean(document.querySelector('.home-idea-results [data-idea-person=\"garden-person\"]'))");
    if (!gardenerFound) console.error('Targeted gardener discovery diagnostics:', await run(`JSON.stringify({results:document.querySelector('.home-idea-results')?.textContent,profile:{id:window.currentUserProfile?.id,user_id:window.currentUserProfile?.user_id},fixture:window.supabase.__db.community.filter(row=>row.id==='garden-person'),errors:window.__hpoeErrors})`), app.errors);
    assert.equal(gardenerFound, true, 'targeted gardener discovery returns the seeded profile');
    assert.equal(await run("document.querySelector('.home-idea-results [data-idea-person=\"garden-person\"]').dataset.name"),
      'Synthetic G.', 'targeted discovery retains the existing nonconnection name privacy rule');
    assert.equal(await run("document.querySelector('.home-idea-results').textContent.includes('Organizations')"), false,
      'people discovery filters out organizations and opportunities');
    await run("document.querySelector('#home-idea-input').value='Explore a community garden';document.querySelector('.home-idea-form').requestSubmit();true");
    await app.wait("document.querySelector('.home-possibility')?.textContent.includes('Starter plan')", 'garden starter plan restored');
    assert.equal(await run("document.querySelector('.home-possibility').textContent.includes('Gather & Garden')"), true,
      'recently reviewed, topic-matched external provider is discoverable');
    await run("document.querySelector('.home-possibility .home-action').click();true");
    await app.wait("document.querySelector('#enhanced-project-description')?.value.includes('Roles to confirm')", 'editable fallback draft');
    assert.deepEqual(await run(`axe.run(document.querySelector('#enhanced-project-modal'), {runOnly:['wcag2a','wcag2aa','wcag21aa','wcag22aa']}).then(r=>r.violations.map(v=>v.id))`), [],
      'prefilled project dialog meets the automated accessibility checks');
    assert.equal(await run("!document.querySelector('#enhanced-project-modal .template-grid') && !document.querySelector('#enhanced-project-modal button[onclick=\\\"goBackToTemplates()\\\"]')"), true,
      'a direct draft does not expose unrelated templates or a route back to them');
    assert.equal(await run("getComputedStyle(document.querySelector('#project-details-step')).display !== 'none'"), true,
      'direct project details are visible after templates are removed');
    await app.wait("document.activeElement.id==='enhanced-project-name'", 'project name receives focus');
    assert.equal(await run("Array.from(document.querySelectorAll('#selected-skills .skill-tag')).map(el=>el.dataset.skill).join(',')"),
      'Gardening,Project coordination', 'only capabilities relevant to this idea are prefilled');
    await run(`window.__test.testSkill='<img src=x onerror=window.__test.xss=1>';document.querySelector('#skill-input').value=window.__test.testSkill;window.addCustomSkill();true`);
    assert.equal(await run("document.querySelectorAll('#selected-skills img').length===0 && document.querySelector('#selected-skills').textContent.includes(window.__test.testSkill) && !window.__test.xss"), true,
      'member-entered capability text is rendered as text, not markup');
    await run('window.removeSkillFromProject(window.__test.testSkill);true');
    await run("window.closeEnhancedProjectModal();document.querySelector('.home-possibility details').open=true;true");
    assert.equal(await run("document.querySelector('.home-possibility details').textContent.includes('Gardening: still needed')"), true);
    await run("Array.from(document.querySelectorAll('.home-possibility button')).find(el=>el.textContent==='Save idea for later').click();true");
    await showYou();
    await app.wait("document.querySelector('#profile-modal .collab-saved')?.textContent.includes('Saved idea: Explore a small community garden')", 'saved idea is in You');
    await clickIn("document.querySelector('.collab-saved')", 'Revisit');
    await app.wait("document.body.dataset.destination==='home'", 'revisiting goes to Home');
    await app.wait("document.querySelector('.home-possibility')?.textContent.includes('Starter plan')", 'saved idea reruns planning');
    await run("document.querySelector('.home-possibility details').open=true;true");
    await clickIdea('Find relevant organizations and opportunities');
    await app.wait("document.querySelector('.home-idea-results')?.textContent.includes('Community Garden Network')", 'targeted organization discovery');
    assert.equal(await run("document.querySelector('.home-idea-results').textContent.includes('Synthetic Gardener')"), false,
      'organization and opportunity discovery filters out people');
    assert.equal(await run("document.querySelector('.home-idea-results').textContent.includes('Garden volunteer shift')"), true,
      'organization/resource search includes matched public opportunities');
    await run("document.querySelector('#home-idea-input').value='Explore a community garden';document.querySelector('.home-idea-form').requestSubmit();true");
    await app.wait("document.querySelector('.home-possibility')?.textContent.includes('Starter plan')", 'saved starter plan restored after organization search');
    await run("window.__test.noMatch=false;window.__test.lookupsBeforeExplicit=window.__test.lookups;document.querySelector('#home-idea-input').value='Find a community garden';document.querySelector('.home-idea-form').requestSubmit();true");
    await app.wait("document.querySelector('.home-idea-results')?.textContent.includes('Matches for') || document.querySelector('.home-idea-results')?.textContent.includes('No matches for')", 'explicit search results');
    assert.equal(await run('window.__test.lookups'), await run('window.__test.lookupsBeforeExplicit'), 'explicit search bypasses collaboration lookup');
    await run(`document.querySelector('#home-idea-input').value='Explore a community garden. Private fixture draft.';document.querySelector('.home-idea-form').requestSubmit();true`);
    await app.wait("document.querySelector('.home-possibility h3')?.textContent==='Explore a small community garden'", 'routed collaboration proposal');
    assert.deepEqual(await run(`axe.run(document.querySelector('.home-possibility'), {runOnly:['wcag2a','wcag2aa','wcag21aa','wcag22aa']}).then(r=>r.violations.map(v=>v.id))`), []);
    await run("document.querySelector('.home-possibility .home-action').click();true");
    await app.wait("document.querySelector('.home-possibility')?.textContent.includes('Invitation sent')", 'invitation sent confirmation');

    await run("window.__test.switch('b');true");
    await open();
    await waitText('Accept invitation');
    assert.equal(await run("Boolean(document.querySelector('.collab-saved'))"), false, 'saved idea stays with its account');
    assert.match(await run("document.querySelector('#profile-modal .collab-list').textContent"), /Explore a small community gardenInvitation to answer/, 'the list says an invitation waits, without naming anyone');
    assert.equal(await run(`${panel}.querySelector('.collab-peer').textContent`), '', 'the inviter is not named before it is accepted');
    assert.equal(await run(`/fictional|211|delete my records/.test(${panel}.textContent)`), false, 'the page holds only this collaboration');
    assert.equal(await run(`${panel}.textContent.includes('Private fixture draft')`), false);
    assert.equal(await run(`${panel}.textContent.includes('Open your conversation')`), false);
    await click('Accept invitation');
    await waitText('We’ve started');
    if (process.argv[2]) await shot(`accepted-${width}`);
    await click('Open your conversation');
    await app.wait('window.__test.messages.length===1', 'the conversation opens');
    assert.equal(await run(`${panel}.open`), false, 'the page makes way for the conversation');
    await open();
    await click('We’ve started');
    await waitText('We did the first step');
    await waitText('Started. ');
    assert.equal(await run(`${panel}.open && !Array.from(${panel}.querySelectorAll('button')).some(b=>b.textContent==='We’ve started')`), true, 'one press starts it, on the same page');
    await run(`${panel}.querySelector('.collab-more').open=true;true`);
    await click('Turn this into a project');
    await app.wait('window.__test.projects===2', 'project creation opens');
    assert.equal(await run('window.__test.projects'), 2);
    await app.wait("document.querySelector('#enhanced-project-description')?.value.includes('one-bed trial')", 'editable project draft');
    assert.match(await run('window.__test.draft.description'), /one-bed trial/);
    assert.ok(!(await run('JSON.stringify(window.__test.draft)')).includes('Private fixture draft'));
    await run('window.closeEnhancedProjectModal();true');
    await open();
    await click('We did the first step');
    await waitText('You confirmed the first step');
    assert.equal(await run(`${panel}.textContent.includes('Draft the next step')`), false);

    await run("window.__test.switch('a');true");
    await open();
    await waitText('We did the first step');
    await click('We did the first step');
    await waitText('You both confirmed the first step');
    await waitText('If you have a sketch');
    // Not met at an event: no question.
    assert.equal(await run(`${panel}.textContent.includes('Did meeting there lead to this collaboration?')`), false);
    // Met at Show & Tell before this began: each member is asked, privately.
    await run(`window.__test.metAt=true;true`);
    await app.sleep(100);
    await open();
    await waitText('You two met at Show & Tell. Did meeting there lead to this collaboration? Only you see your answer.');
    await click('Yes, it did');
    await waitText('You said meeting at Show & Tell led to this.');
    assert.equal(await run("window.__test.originAnswers.a"), true);
    assert.equal(await run(`${panel}.textContent.includes('Did meeting there lead to this collaboration?')`), false, 'asked once');
    await run(`window.__test.switch('b');true`);
    await open();
    await waitText('You two met at Show & Tell. Did meeting there lead to this collaboration?');
    await click('No');
    await waitText('You said meeting at Show & Tell didn’t lead to this.');
    assert.equal(await run("window.__test.originAnswers.b"), false);
    await run(`window.__test.metAt=false;window.__test.switch('a');true`);
    await open();
    await waitText('If you have a sketch');
    await click('Draft the next step');
    await app.wait("document.querySelector('#enhanced-project-description')?.value.includes('ask the site contact')", 'editable follow-up draft');
    await app.wait("document.querySelector('#enhanced-project-name')?.value==='Explore a small community garden'", 'project draft from completed community action');
    await run(`window.dispatchEvent(new CustomEvent('profile-loaded',{detail:{profile:window.currentUserProfile}}));document.querySelector('#enhanced-project-form').requestSubmit();true`);
    await app.wait("document.querySelector('.home-mine-list')?.textContent.includes('Explore a small community garden')", 'created project returns to Home continuity');
    assert.equal(await run("window.supabase.__db.projects.some(p=>p.title==='Explore a small community garden' && p.required_skills.includes('Gardening'))"), true,
      'project and its capability requirements persist in the test database');
    // More than one page of collaborations: the list loads the rest on
    // request, and a page opens wherever its collaboration is.
    await run('window.__test.history=true;true');
    await showYou();
    const listed = id => `Boolean(document.querySelector('#profile-modal .collab-list [data-open-collaboration="${id}"]'))`;
    await app.wait(listed('history-19'), 'the first page is listed');
    assert.equal(await run(listed('test-invite')), false);
    await clickIn("document.querySelector('.collab-list')", 'More collaborations');
    await app.wait(listed('test-invite'), 'the rest is listed');
    assert.equal(await run("Array.from(document.querySelectorAll('.collab-list button')).some(b=>b.textContent==='More collaborations')"), false);
    await run("window.HPOECollaboration.openCollaboration('test-invite');true");
    await waitText('You both confirmed the first step');
    await run(`window.HPOEReusableOutcomes=true;window.__test.history=false;true`);
    await app.sleep(100);
    await open();
    await waitText('What came out of this collaboration?');
    await run(`const outcome=${panel}.querySelector('details:not(.collab-more)');outcome.open=true;outcome.querySelector('input').value='Fictional checklist';true`);
    await click('Propose for shared reuse');
    await waitText('One member reported this');
    assert.equal(await run(`${panel}.textContent.includes('Confirm outcome and agree to reuse together')`), false);
    await run("window.__test.history=false;window.__test.switch('b');true");
    await open();
    await waitText('Confirm outcome and agree to reuse together');
    await run(`${panel}.querySelector('details:not(.collab-more)').open=true;true`);
    await click('Confirm outcome and agree to reuse together');
    await waitText('Both members confirmed this');
    await waitText('try the confirmed asset on one new task');
    await run(`${panel}.querySelector('details:not(.collab-more)').open=true;true`);

    const violations = await run(`axe.run(${panel}, {runOnly:['wcag2a','wcag2aa','wcag21aa','wcag22aa']}).then(r=>r.violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>n.target)})))`);
    assert.deepEqual(violations, []);
    assert.ok(await run('document.documentElement.scrollWidth <= innerWidth'));
    await click('Report that we reused this outcome');
    await waitText('You reported using this outcome');
    await run("window.__test.switch('a');true");
    await open();
    await waitText('Report that we reused this outcome');
    await run(`${panel}.querySelector('details:not(.collab-more)').open=true;true`);
    await click('Report that we reused this outcome');
    await waitText('Both members reported using this outcome');
    await waitText('write down what made the asset useful');
    assert.equal(await run(`${settings}.textContent.includes('Plan a new idea')`), false);
    await run(`window.HPOEStructuredDiscovery=true;true`);
    await app.sleep(100);
    await openSettings();
    await waitSettings('Plan a new idea');
    await run(`const planner=Array.from(${settings}.querySelectorAll('details')).find(node=>node.firstChild.textContent==='Plan a new idea');
      planner.open=true;
      const [goal, skills, resources]=planner.querySelectorAll('input');
      goal.value='Plan a neighborhood oral history walk';
      skills.value='Project management, Gardening, Editing';
      resources.value='Route permissions';
      true`);
    await clickIn(settings, 'Find a first step');
    await waitSettings('Capabilities to find: editing');
    await waitSettings('Resources to verify: route permissions');
    await waitSettings('Synthetic B lists gardening');
    const discoveryViolations = await run(`axe.run(${settings}, {
      runOnly:['wcag2a','wcag2aa','wcag21aa','wcag22aa']
    }).then(r=>r.violations.map(v=>v.id))`);
    assert.deepEqual(discoveryViolations, []);

    await closeSettings();
    await open();
    assert.equal(await run(`${panel}.textContent.includes('Shared development plan')`), false);
    await run(`window.HPOESharedDiscovery=true;true`);
    await app.sleep(100);
    await open();
    await waitText('Shared development plan');
    const openShared = () => run(`Array.from(${panel}.querySelectorAll('details')).find(d=>d.firstChild.textContent==='Shared development plan').open=true;${panel}.querySelector('.collab-more').open=true;true`);
    await openShared();
    await waitText('Write a shared plan');
    await click('Write a shared plan');
    await run(`const controls=Array.from(${panel}.querySelectorAll('label'));
      for (const [label,value] of [['Shared idea','Fictional planning'],
        ['Outputs to try, separated by commas','trial'],['Action','Try checklist'],
        ['Proposed output','trial'],['Resources needed','worksheet'],
        ['Capabilities needed','Project management, Gardening']]) {
        controls.find(node=>node.textContent.trim()===label).querySelector('input').value=value;
      } true`);
    await click('Publish for review');
    await waitText('Waiting for the other member to approve this exact plan');
    assert.equal(await run(`${panel}.textContent.includes('Approve this plan revision')`), false);
    await run("window.__test.switch('b');true");
    await open();
    await openShared();
    await waitText('Approve this plan revision');
    await click('Approve this plan revision');
    await waitText('Proposed sequence: Try checklist');
    const sharedViolations = await run(`axe.run(${panel}, {
      runOnly:['wcag2a','wcag2aa','wcag21aa','wcag22aa']
    }).then(r=>r.violations.map(v=>v.id))`);
    assert.deepEqual(sharedViolations, []);

    await app.sleep(1100);
    await run("window.__test.sharedPlan.scoped_outcomes=[];window.dispatchEvent(new Event('focus'));true");
    await waitText('Still unresolved: trial');
    assert.equal(await run(`${panel}.textContent.includes('Proposed sequence: Try checklist')`), false);
    await click('Withdraw the shared plan');
    await waitText('Write a shared plan');
    // Another collaboration opens alone: one page, one shared plan.
    await run('window.__test.extraSharedCase=true;true');
    await open('secondary-case');
    const sharedPanels = `Array.from(${panel}.querySelectorAll('details')).filter(d=>d.firstChild.textContent==='Shared development plan')`;
    assert.equal(await run(`${sharedPanels}.length`), 1);
    assert.equal(await run(`${panel}.querySelector('h2').textContent`), 'Explore a beginner coding session');
    await run("window.__test.extraSharedCase=false;true");
    await run("window.HPOESharedDiscovery=false;window.__test.switch('a');true");
    await open();

    assert.equal(await run(`${panel}.textContent.includes('Reuse across collaborations')`), false);
    await run(`window.HPOEOutcomeTransfer=true;true`);
    await app.sleep(100);
    await open();
    await waitText('Reuse across collaborations');
    const openTransfer = () => run(`Array.from(${panel}.querySelectorAll('details')).find(d=>d.firstChild.textContent==='Reuse across collaborations').open=true;${panel}.querySelector('.collab-more').open=true;true`);
    await openTransfer();
    await waitText('No authorized reuse is available');
    await run(`window.__test.transfer=true;true`);
    await app.sleep(100);
    await open();
    await openTransfer();
    await waitText('<b>Fictional prior checklist</b>');
    assert.equal(await run(`${panel}.querySelector('b') !== null`), false, 'transfer description is plain text');
    await click('Report reuse in this collaboration');
    await app.wait(`!${panel}.textContent.includes('Report reuse in this collaboration')`, 'transfer report refresh');
    await openTransfer();
    await waitText('You reported using this outcome here.');
    await run(`window.__test.converged=true;true`);
    await app.sleep(100);
    await open();
    await openTransfer();
    await waitText('Authorized capability: Fictional facilitation');
    const incomingSections = `Array.from(${panel}.querySelectorAll('section')).filter(node=>node.getAttribute('aria-label')?.startsWith('Authorized'))`;
    assert.equal(await run(`${incomingSections}.length`), 2);
    assert.equal(await run(`${incomingSections}[0].textContent.includes('You reported using')`), true);
    assert.equal(await run(`${incomingSections}[1].textContent.includes('You reported using')`), false);
    const convergedViolations = await run(`axe.run(${panel}, {
      runOnly:['wcag2a','wcag2aa','wcag21aa','wcag22aa']
    }).then(r=>r.violations.map(v=>v.id))`);
    assert.deepEqual(convergedViolations, []);
    await run(`Array.from(${incomingSections}[1].querySelectorAll('button')).find(b=>b.textContent==='Report reuse in this collaboration').click();true`);
    await app.wait('window.__test.secondTransferUsed === true', 'the second grant receives its own reuse report');

    await run(`window.__test.pendingTarget=true;true`);
    await app.sleep(100);
    await open();
    await openTransfer();
    await waitText('Waiting for the follow-on invitation to be accepted.');
    assert.equal(await run(`${panel}.textContent.includes('Authorize reuse in this collaboration')`), false);
    await run(`window.__test.pendingTarget=false;true`);
    await app.sleep(100);
    await open();
    await openTransfer();
    await waitText('Authorize reuse in this collaboration');

    await run("window.__test.planningFollowOn=true;window.currentUserProfile.skills=['JavaScript'];true");
    await click('Plan a distinct follow-on collaboration');
    await waitText('Synthetic new collaborator lists');
    assert.equal(await run(`${panel}.textContent.includes('Original collaborator lists')`), false);
    await click('Send this follow-on invitation');
    await app.wait("window.__test.followOn?.p_profile_id==='new-peer'", 'only selected new participant invited');
    assert.deepEqual(await run('Object.keys(window.__test.followOn).sort()'),
      ['p_profile_id', 'p_proposal', 'p_recipe', 'p_source']);


    await run(`${panel}.querySelector('details:not(.collab-more)').open=true;true`);
    await click('Withdraw this outcome');
    await waitText('Propose for shared reuse');
    // Leaving asks again, and cancelling keeps everything.
    await openSettings();
    await waitSettings('Leave collaborations and delete my records');
    await clickIn(settings, 'Leave collaborations and delete my records');
    await app.sleep(100);
    assert.equal(await run("document.activeElement.textContent"), 'Cancel');
    await clickIn(settings, 'Cancel');
    await closeSettings();
    await open();
    await openSettings();
    await waitSettings('Leave collaborations and delete my records');
    await clickIn(settings, 'Leave collaborations and delete my records');
    await clickIn(settings, 'Yes, leave and delete');
    await waitSettings('Opt in to collaboration');
    assert.equal(await run(`${settings}.textContent.includes('Plan a new idea')`), false);
    assert.equal(await run("Boolean(document.querySelector('.collab-page[open]'))"), false);
    await closeSettings();
    assert.equal(await run("localStorage.getItem('hpoe-starter:a')"), null, 'withdrawal clears the saved topic');
    console.log(`HPOE collaboration, opt-out and accessibility passed at ${width}px`);
  }
} finally {
  await app.close();
}
