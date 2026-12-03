#!/usr/bin/env node
'use strict';

// Daily Brief x project tasks (completed_work):
//  1. only tasks assigned to the member and marked done count; a completed
//     task is "completed" evidence, never a verified contribution
//  2. tasks are grouped per project, newest first; no description or
//     completion note reaches the brief
//  3. an open Capability Memory attempt whose tasks are all done becomes a
//     prompt to record its outcome; partly done, finished or other members'
//     attempts do not
//  4. the source is project_tasks only, never activity_log

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const root = path.resolve(__dirname, '../..');
global.window = {};
const ME = 'me';

(async () => {
  const adapter = await import(pathToFileURL(path.join(root, 'assets/js/intelligence/evidence-adapter.js')).href);
  const engine = await import(pathToFileURL(path.join(root, 'assets/js/intelligence/daily-brief-engine.js')).href);
  const build = engine.__testBuildCompletedWork;

  // --- Adapter -------------------------------------------------------------
  const task = (id, extra = {}) => ({ id, project_id: 'p1', title: `Task ${id}`, owner_id: ME, completed_at: '2026-11-20T10:00:00Z', ...extra });
  const ev = adapter.completedTaskEvidence(task('t1'), { viewerId: ME });
  assert.equal(ev.level, 'completed', 'a completed task is completed, not verified');
  assert.equal(ev.permissionBasis, 'project_team_member');
  assert.equal(ev.visibility, 'project_team');
  assert.match(ev.provenance.markedDoneBy, /not recorded/);
  assert.equal(adapter.completedTaskEvidence(task('t2', { owner_id: 'ann' }), { viewerId: ME }), null, "someone else's task is not the member's evidence");
  assert.equal(adapter.completedTaskEvidence(task('t3', { owner_id: null }), { viewerId: ME }), null, 'an unassigned task is nobody\'s evidence');
  assert.equal(adapter.completedTaskEvidence(task('t4', { completed_at: null }), { viewerId: ME }), null);

  // --- Builder -------------------------------------------------------------
  const SECRET = 'PRIVATE-COMPLETION-NOTE';
  const items = build({
    userProfile: { id: ME },
    myCompletedTasks: [
      task('a', { completed_at: '2026-11-21T10:00:00Z', completion_note: SECRET, description: SECRET }),
      task('b', { completed_at: '2026-11-25T10:00:00Z' }),
      task('c', { project_id: 'p2', completed_at: '2026-11-26T10:00:00Z' }),
      task('x', { owner_id: 'ann' }),
    ],
    attemptTasks: [{ id: 'k1', completed_at: '2026-11-20T00:00:00Z' }, { id: 'k2', completed_at: '2026-11-21T00:00:00Z' }, { id: 'k3', completed_at: null }],
    capabilityAttempts: [
      { id: 'ready', capability_id: 'pkg', member_id: ME, project_id: 'p1', task_ids: ['k1', 'k2'], outcome_status: 'in_progress', verification_status: 'self_reported' },
      { id: 'partial', capability_id: 'pkg2', member_id: ME, task_ids: ['k1', 'k3'], outcome_status: 'in_progress', verification_status: 'self_reported' },
      { id: 'finished', capability_id: 'pkg3', member_id: ME, task_ids: ['k1'], outcome_status: 'succeeded', verification_status: 'self_reported' },
      { id: 'others', capability_id: 'pkg', member_id: 'ann', task_ids: ['k1'], outcome_status: 'in_progress', verification_status: 'self_reported' },
      { id: 'notasks', capability_id: 'pkg4', member_id: ME, task_ids: [], outcome_status: 'in_progress', verification_status: 'self_reported' },
    ],
    capabilityPackages: ['pkg', 'pkg2', 'pkg3', 'pkg4'].map(id => ({ id, title: `Playbook ${id}`, creator_id: 'ann', permission_mode: 'community', evidence_status: 'untested' })),
    projects: [{ id: 'p1', title: 'Food bank app' }, { id: 'p2', title: 'Garden' }],
    maxItems: 5,
  });

  assert.equal(items[0].category, 'capability_attempt_ready', 'a ready attempt comes first');
  assert.equal(items[0].evidence.sourceId, 'ready');
  assert.match(items[0].headline, /Every task from "Playbook pkg" is done\. Record how it went\./);
  assert.match(items[0].subhead, /self-reported until the playbook's author verifies it/);
  assert.equal(items.filter(item => item.category === 'capability_attempt_ready').length, 1, 'partial, finished, task-less and other members\' attempts are not prompts');

  const work = items.filter(item => item.category === 'completed_work');
  assert.deepEqual(work.map(item => item.primary_refs[0].nodeId), ['p1', 'p2'], 'grouped by project, most work first');
  assert.match(work[0].headline, /^You finished 2 tasks on "Food bank app" in the last 30 days\.$/);
  assert.match(work[0].subhead, /^Latest: "Task b"/);
  assert.equal(work[0].evidence.level, 'completed');
  assert.equal(work[0].supporting_evidence.length, 1);
  assert.ok(work.every(item => item.evidence.sourceTable === 'project_tasks'));
  assert.doesNotMatch(JSON.stringify(items), new RegExp(SECRET), 'no description or completion note reaches the brief');
  const why = engine.getWhy(work[0].why_key);
  assert.ok(why.factors.some(f => /not independent verification/.test(f)));

  assert.deepEqual(build({ userProfile: null }), []);
  assert.deepEqual(build({ userProfile: { id: ME }, myCompletedTasks: [], attemptTasks: [], capabilityAttempts: [], capabilityPackages: [], projects: [], maxItems: 5 }), []);

  // --- Source contract -----------------------------------------------------
  const source = fs.readFileSync(path.join(root, 'assets/js/intelligence/daily-brief-engine.js'), 'utf8');
  const builderSource = source.slice(source.indexOf('function _buildCompletedWork'), source.indexOf('4c) community'));
  assert.doesNotMatch(builderSource, /activity|activityLog|activityHitMap/, 'completed work never reads activity_log');
  const taskSelect = source.match(/_safe\('project_tasks_completed'[\s\S]*?\.select\('([^']+)'\)/);
  assert.ok(taskSelect);
  for (const column of ['description', 'completion_note', 'related_url']) assert.ok(!taskSelect[1].includes(column), `${column} is not read`);
  assert.match(source, /_safe\('project_tasks_completed'[\s\S]*?\.eq\('owner_id', communityId\)/, 'only tasks assigned to the member');
  assert.match(source, /completed_work:\s+_buildCompletedWork\(sectionCtx\)/);
  assert.match(fs.readFileSync(path.join(root, 'assets/js/start-daily-digest.js'), 'utf8'), /key: 'completed_work'/);

  console.log('daily brief completed work: ok');
})().catch((error) => { console.error(error); process.exit(1); });
