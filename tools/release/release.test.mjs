// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	bumpFor,
	imageTags,
	latestVersion,
	nextDraft,
	nextVersion,
	parseCommit,
	publishedNotes,
	releaseNotes,
	writeDraft
} from './release.mjs';

const commits = (...messages) => messages.map(parseCommit);

test('reads the type, summary and breaking mark of a commit', () => {
	assert.deepEqual(parseCommit('feat(web): add two-factor login (#37)\n\nMore.'), {
		type: 'feat',
		summary: 'add two-factor login (#37)',
		breaking: false
	});
	assert.equal(parseCommit('fix(web)!: drop old share links').breaking, true);
	assert.equal(parseCommit('fix: x\n\nBREAKING CHANGE: set ORIGIN').breaking, true);
	assert.equal(parseCommit('fix: x\n\nNot a BREAKING CHANGE: no').breaking, false);
	assert.equal(parseCommit('Keep saved prices (#4)').type, '');
});

test('the biggest change decides the version', () => {
	assert.equal(bumpFor(commits('fix: a', 'feat!: b', 'feat: c')), 'major');
	assert.equal(bumpFor(commits('fix: a', 'feat(web): b', 'docs: c')), 'minor');
	assert.equal(bumpFor(commits('ci: a', 'fix: b')), 'patch');
	assert.equal(bumpFor(commits('Keep saved prices')), 'patch');
	assert.equal(bumpFor(commits('ci: a', 'docs: b', 'test: c', 'chore: d')), null);
	assert.equal(bumpFor([]), null);
});

test('raises one part of the version and resets the smaller ones', () => {
	assert.equal(nextVersion('1.4.2', 'major'), '2.0.0');
	assert.equal(nextVersion('1.4.2', 'minor'), '1.5.0');
	assert.equal(nextVersion('1.4.9', 'patch'), '1.4.10');
	assert.equal(nextVersion('0.4.2', 'major'), '0.5.0');
});

test('finds the highest version tag', () => {
	assert.equal(latestVersion(['v1.9.0', 'v1.10.0', 'v1.2.11', 'v2.0.0-rc.1', 'nightly']), '1.10.0');
	assert.equal(latestVersion(['']), null);
});

test('groups the notes and leaves out what does not concern users', () => {
	assert.equal(
		releaseNotes(
			commits(
				'feat: add a (#1)',
				'ci: b (#2)',
				'fix: mend c (#3)',
				'perf!: move d (#4)',
				'perf: speed up e (#5)'
			)
		),
		"## What's Changed\n\n### 🚨 Breaking changes\n\n- Move d (#4)\n\n### 🚀 Features\n\n- Add a (#1)\n\n### 🌟 Improvements\n\n- Speed up e (#5)\n\n### 🐛 Bug fixes\n\n- Mend c (#3)"
	);
});

test('the draft follows what is merged, but keeps a version someone chose', () => {
	const fix = commits('fix: a');
	const feature = commits('fix: a', 'feat: b');
	assert.equal(nextDraft(null, [], undefined).tag_name, 'v0.1.0');
	assert.equal(nextDraft('0.1.0', commits('ci: a'), undefined), null);

	const first = nextDraft('0.1.0', fix, undefined);
	assert.equal(first.tag_name, 'v0.1.1');
	const second = nextDraft('0.1.0', feature, first);
	assert.equal(second.tag_name, 'v0.2.0');
	assert.match(second.body, /### 🚀 Features\n\n- B/);

	const chosen = nextDraft('0.1.0', feature, { ...first, tag_name: 'v1.0.0' });
	assert.equal(chosen.tag_name, 'v1.0.0');
	assert.equal(nextDraft('0.1.0', feature, chosen).tag_name, 'v1.0.0');
	// Not a version, or not a new one.
	assert.equal(nextDraft('0.1.0', fix, { ...first, tag_name: 'soon' }).tag_name, 'v0.1.1');
	assert.equal(nextDraft('0.1.0', fix, { ...first, tag_name: 'v0.0.9' }).tag_name, 'v0.1.1');
});

test('the draft keeps what someone wrote above the changes', () => {
	const own = 'Hello!\n\n## Install\n\nRead the guide.';
	const first = nextDraft(null, [], undefined, 'me/app');
	assert.match(
		first.body,
		/^<!-- CI .*\n\n\*\*Full Changelog\*\*: \S+\/me\/app\/commits\/v0\.1\.0\n/
	);
	const updated = nextDraft(null, [], { ...first, body: `${own}\r\n\r\n${first.body}` }, 'me/app');
	assert.equal(updated.body, `${own}\n\n${first.body}`);
	assert.equal(nextDraft(null, [], updated, 'me/app').body, updated.body);

	const fix = commits('fix: a');
	const next = nextDraft('0.1.0', fix, { ...updated, tag_name: 'v0.1.1' }, 'me/app');
	assert.ok(next.body.startsWith(`${own}\n\n<!-- CI`));
	assert.match(next.body, /Full Changelog\*\*: \S+\/compare\/v0\.1\.0\.\.\.v0\.1\.1\n/);
	// With the comments deleted, or everything replaced.
	const bare = next.body.replace(/<!--.*?-->\s*/g, '');
	assert.equal(nextDraft('0.1.0', fix, { ...next, body: bare }, 'me/app').body, next.body);
	assert.equal(nextDraft('0.1.0', fix, { ...next, body: own }, 'me/app').body, next.body);
});

test('updating the draft does not take back a release published meanwhile', () => {
	const next = { tag_name: 'v0.7.1', name: 'v0.7.1', body: 'new', target_commitish: 'abc' };
	const old = { id: 5, tag_name: 'v0.7.0', name: 'v0.7.0', body: 'old', draft: true };
	const calls = [];
	const api = (draft) => (method, path, body) => {
		calls.push([method, path, body]);
		return { draft };
	};

	assert.equal(writeDraft(api(true), 'releases', undefined, next), true);
	assert.deepEqual(calls.splice(0), [['POST', 'releases', { ...next, draft: true }]]);

	assert.equal(writeDraft(api(true), 'releases', old, next), true);
	assert.deepEqual(calls.splice(0), [['PATCH', 'releases/5', next]]);

	assert.equal(writeDraft(api(false), 'releases', old, next), false);
	assert.deepEqual(calls, [
		['PATCH', 'releases/5', next],
		['PATCH', 'releases/5', { tag_name: 'v0.7.0', name: 'v0.7.0', body: 'old' }]
	]);
});

test('the changelog link follows a version changed just before publishing', () => {
	const { body } = nextDraft('0.1.0', commits('feat: a'), undefined, 'me/app');
	assert.equal(publishedNotes('v0.2.0', body), null);
	assert.match(publishedNotes('v1.0.0', body), /\/compare\/v0\.1\.0\.\.\.v1\.0\.0\n/);
	assert.match(
		publishedNotes('v1.0.0', nextDraft(null, [], null, 'me/app').body),
		/commits\/v1\.0\.0\n/
	);
	assert.equal(publishedNotes('v1.0.0', 'No link.'), null);
});

test('the image tags of a release never move back', () => {
	const tags = ['v0.9.0', 'v1.3.9', 'v1.4.1', 'v1.4.2', 'v2.0.0'];
	assert.deepEqual(imageTags('v2.0.0', false, tags), ['2.0.0', '2.0', '2', 'latest']);
	assert.deepEqual(imageTags('v1.4.2', false, tags), ['1.4.2', '1.4', '1']);
	assert.deepEqual(imageTags('v1.3.9', false, tags), ['1.3.9', '1.3']);
	assert.deepEqual(imageTags('v0.9.0', false, ['v0.9.0']), ['0.9.0', '0.9', 'latest']);
	assert.deepEqual(imageTags('v2.0.0', true, tags), ['2.0.0']);
	assert.throws(() => imageTags('soon', false, tags));
});
