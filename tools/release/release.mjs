// SPDX-License-Identifier: GPL-3.0-or-later
// Works out the next release from the commits on master since the last version tag. The publish job
// in .github/workflows/ci.yml runs it; see "Releases" in CLAUDE.md for the rules.
// Try it with: node tools/release/release.mjs [commit]
import { execFileSync } from 'node:child_process';
import { appendFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const FIRST_VERSION = '1.0.0';
/** Commit types that change nothing for someone who runs the app. */
const NO_RELEASE = new Set(['ci', 'docs', 'test', 'style', 'chore']);

/** Splits a "type(scope)!: summary" commit. Without a known shape the type is empty. */
export function parseCommit(message) {
	const [subject, ...body] = message.trim().split('\n');
	const match = /^([a-z]+)(?:\([^)]*\))?(!)?: (.+)$/i.exec(subject);
	return {
		type: match?.[1].toLowerCase() ?? '',
		summary: match?.[3] ?? subject,
		breaking: !!match?.[2] || body.some((line) => /^BREAKING[ -]CHANGE: /.test(line))
	};
}

/** The part of the version that these commits raise, or null when there is nothing to release. */
export function bumpFor(commits) {
	if (commits.some((c) => c.breaking)) return 'major';
	if (commits.some((c) => c.type === 'feat')) return 'minor';
	// A title without a type still changes the app, as far as anyone can tell.
	if (commits.some((c) => !NO_RELEASE.has(c.type))) return 'patch';
	return null;
}

export function nextVersion(previous, bump) {
	const [major, minor, patch] = previous.split('.').map(Number);
	if (bump === 'major') return `${major + 1}.0.0`;
	if (bump === 'minor') return `${major}.${minor + 1}.0`;
	return `${major}.${minor}.${patch + 1}`;
}

/** The highest vX.Y.Z tag without its v, or null. Other tags are ignored. */
export function latestVersion(tags) {
	const versions = tags.filter((t) => /^v\d+\.\d+\.\d+$/.test(t)).map((t) => t.slice(1));
	return versions.sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).at(-1) ?? null;
}

/** Release notes in Markdown. GitHub turns "(#12)" into a link to the pull request. */
export function releaseNotes(commits) {
	const listed = commits.filter((c) => c.breaking || !NO_RELEASE.has(c.type));
	const section = (title, items) =>
		items.length
			? [
					`## ${title}\n\n${items.map((c) => `- ${c.summary[0].toUpperCase()}${c.summary.slice(1)}`).join('\n')}`
				]
			: [];
	return [
		...section(
			'Read before you upgrade',
			listed.filter((c) => c.breaking)
		),
		...section(
			'New',
			listed.filter((c) => !c.breaking && c.type === 'feat')
		),
		...section(
			'Fixes and improvements',
			listed.filter((c) => !c.breaking && c.type !== 'feat')
		)
	].join('\n\n');
}

function plan(commit) {
	const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
	const previous = latestVersion(git('tag', '--list', 'v*').split('\n'));
	if (!previous) return { version: FIRST_VERSION, notes: 'The first numbered release.' };
	// Empty for a commit that is already in the last release, as when runs finish out of order.
	const commits = git('log', '--no-merges', '--format=%B%x00', `v${previous}..${commit}`)
		.split('\0')
		.filter((message) => message.trim())
		.map(parseCommit);
	const bump = bumpFor(commits);
	return bump && { version: nextVersion(previous, bump), notes: releaseNotes(commits) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const release = plan(process.argv[2] ?? 'HEAD');
	console.log(release ? `v${release.version}\n\n${release.notes}` : 'Nothing to release.');
	if (release && process.env.GITHUB_OUTPUT) {
		const [major, minor] = release.version.split('.');
		appendFileSync(
			process.env.GITHUB_OUTPUT,
			`version=${release.version}\nmajor=${major}\nminor=${major}.${minor}\n`
		);
		writeFileSync(`${process.env.RUNNER_TEMP}/release-notes.md`, release.notes);
	}
}
