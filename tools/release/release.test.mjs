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
	releaseNotes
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
			commits('feat: add a (#1)', 'ci: b (#2)', 'fix: mend c (#3)', 'perf!: move d (#4)')
		),
		'## Read before you upgrade\n\n- Move d (#4)\n\n## New\n\n- Add a (#1)\n\n## Fixes and improvements\n\n- Mend c (#3)'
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
	assert.match(second.body, /## New\n\n- B/);

	const chosen = nextDraft('0.1.0', feature, { ...first, tag_name: 'v1.0.0' });
	assert.equal(chosen.tag_name, 'v1.0.0');
	assert.equal(nextDraft('0.1.0', feature, chosen).tag_name, 'v1.0.0');
	// Not a version, or not a new one.
	assert.equal(nextDraft('0.1.0', fix, { ...first, tag_name: 'soon' }).tag_name, 'v0.1.1');
	assert.equal(nextDraft('0.1.0', fix, { ...first, tag_name: 'v0.0.9' }).tag_name, 'v0.1.1');
});

test('the draft keeps what someone wrote above the changes', () => {
	const own = 'Hello!\n\n## Install\n\nRead the guide.';
	const first = nextDraft(null, [], undefined);
	assert.match(first.body, /The first numbered release/);
	const edited = { ...first, body: `${own}\r\n\r\n${first.body}` };
	const updated = nextDraft(null, [], edited);
	assert.ok(updated.body.startsWith(`${own}\n\n<!--`));
	assert.doesNotMatch(updated.body, /The first numbered release/);
	assert.equal(nextDraft(null, [], updated).body, updated.body);

	const later = nextDraft('0.1.0', commits('fix: a'), { ...updated, tag_name: 'v0.1.1' });
	assert.ok(later.body.startsWith(own));
	assert.match(later.body, /- A\n/);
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
