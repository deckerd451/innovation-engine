#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');
const ui = fs.readFileSync(path.join(root, 'assets/js/community-need-publishing.js'), 'utf8');
const migration = fs.readFileSync(path.join(root, 'supabase/sql/migrations/20261201_public_community_needs.sql'), 'utf8');
const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const preview = fs.readFileSync(path.join(root, 'assets/js/login-preview.js'), 'utf8');

assert.match(index, /id="community-need-publish-open"/, 'signed-in Projects modal exposes the publishing workflow');
assert.match(index, /community-need-publishing\.js/, 'publishing module is loaded');
assert.match(ui, /Preview & publish/, 'member can explicitly publish after preview');
assert.match(ui, /window\.confirm\('Publish this listing\?/, 'publication requires explicit public-data confirmation');
assert.match(ui, /status = 'withdrawn'/, 'member can withdraw a listing');
assert.match(ui, /status = 'draft'/, 'member can save privately as a draft');
assert.match(ui, /validHttps\(data\.action_url\)/, 'public action links must use HTTPS');
assert.match(ui, /escapeHtml\(row\.need_title\)/, 'listing titles are escaped before rendering');
assert.match(ui, /community_need_publications/, 'workflow writes only to its dedicated publication table');
assert.doesNotMatch(ui, /from\(['"](?:projects|ideas|community)['"]\)/, 'workflow does not publish or read private project, idea, or profile tables');
assert.match(migration, /owner_auth_id uuid NOT NULL DEFAULT auth\.uid\(\)/, 'ownership is assigned by the database');
assert.match(migration, /WITH \(security_invoker = true\)/, 'public feed respects underlying row-level security');
assert.match(migration, /CREATE POLICY community_need_owner_update/, 'only owners may update their records');
assert.match(preview, /published_community_needs/, 'signed-out preview reads only the published feed');
assert.doesNotMatch(preview, /from\(['"](?:projects|ideas|community)['"]\)/, 'signed-out preview never reads private project, idea, or profile tables');

console.log('Community-need publishing workflow: all privacy, consent, validation, and integration assertions passed.');
