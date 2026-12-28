// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bumpFor, latestVersion, nextVersion, parseCommit, releaseNotes } from './release.mjs';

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
