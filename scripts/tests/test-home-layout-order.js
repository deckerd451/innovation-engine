#!/usr/bin/env node
'use strict';

// Home is about you (checked from the source so it runs in CI; the browser
// tests measure it):
//  1. Home builds the question first, then one line on what's waiting, Your
//     steps, Your projects and Your activity, in that order. No photograph,
//     example links or settings.
//  2. Waiting on you itself is built for Inbox, and counted in the Inbox badge.
//  3. Participation and collaboration settings are built for You, which
//     mounts them.
//  4. Desktop is one column.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');
const js = fs.readFileSync(path.join(root, 'assets/js/home-view.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'assets/css/home-view.css'), 'utf8');
const profile = fs.readFileSync(path.join(root, 'profile.js'), 'utf8');
const nav = fs.readFileSync(path.join(root, 'assets/js/app-nav.js'), 'utf8');
const xp = fs.readFileSync(path.join(root, 'assets/js/experience-v033.js'), 'utf8');

const build = js.slice(js.indexOf('function build('), js.indexOf('function attachWaiting('));
const home = build.slice(build.indexOf('target.innerHTML'), build.indexOf('const offstage'));
// 1
assert.deepEqual([...home.matchAll(/data-home="([a-z]+)"/g)].map(m => m[1]), ['goal', 'waitline', 'steps', 'mine', 'signals'], 'Home: the question, what is waiting, your steps, projects, activity');
assert.match(home, /data-home="waitline"[^>]*hidden/, 'each part after the question starts hidden (shown only with something in it)');
assert.doesNotMatch(js, /data-idea-example|data-idea-search/, 'no example or search links under the box');
assert.doesNotMatch(xp, /const WAYS|EditorialPhotos\.pick\('home'/, 'no photograph or ways in on Home');
// 2
assert.match(build, /waitingEl\.innerHTML = `<section class="home-section home-attention" data-home="attention"/);
assert.match(js, /Waiting on you/);
assert.match(js, /window\.AppNav\?\.setWaiting\?\.\(rows\.length\)/, 'the Inbox badge counts what is waiting');
assert.match(nav, /unreadCount \+ waitingCount/);
// 3
const work = build.slice(build.indexOf('workEl.innerHTML'), build.indexOf('offstage.append'));
assert.deepEqual([...work.matchAll(/data-home="([a-z]+)"/g)].map(m => m[1]), [], 'You holds settings only; steps, activity and projects are on Home');
assert.match(work, /data-participation-settings/);
assert.match(work, /home-entry-settings/);
assert.match(profile, /window\.HomeView\.attachWork\(work\)/, 'You mounts Your work');
// 4
const desktop = css.match(/\.home-view\[data-layout="desktop"\] \.home-grid \{([^}]*)\}/);
assert.ok(desktop, 'the desktop grid rule exists');
assert.match(desktop[1], /grid-template-columns:\s*minmax\(0,\s*1fr\);/, 'one column on desktop');

console.log('home layout order: ok');
