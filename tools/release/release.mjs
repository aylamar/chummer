// SPDX-License-Identifier: GPL-3.0-or-later
// Keeps a draft release on GitHub with what was merged since the last version tag, and names the
// images of a published one. .github/workflows/ci.yml and release.yml run it; see "Releases" in
// CLAUDE.md for the rules. To see the next draft without saving it:
//   node tools/release/release.mjs draft
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const FIRST_VERSION = '0.1.0';
/** Ends the notes of the draft, to find it again and to see whether someone changed its version. */
const MARKER = /<!-- suggested version: (\S+) -->/;
/** Commit types that change nothing for someone who runs the app. */
const NO_RELEASE = new Set(['ci', 'docs', 'test', 'style', 'chore']);

/** Starts the part of the notes written here. What a person writes above it stays. */
const CHANGES = '<!-- CI rewrites everything below this line. Write your own notes above it. -->';
const HEADING = "## What's Changed";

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
	// Going to 1.0.0 is a decision for a person, so before it a breaking change raises the minor part.
	if (bump === 'major' && major > 0) return `${major + 1}.0.0`;
	if (bump !== 'patch') return `${major}.${minor + 1}.0`;
	return `${major}.${minor}.${patch + 1}`;
}

/** The highest vX.Y.Z tag without its v, or null. Other tags are ignored. */
export function latestVersion(tags) {
	const versions = tags.filter((t) => /^v\d+\.\d+\.\d+$/.test(t)).map((t) => t.slice(1));
	return versions.sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).at(-1) ?? null;
}

/** What changed, in Markdown. GitHub turns "(#12)" into a link to the pull request. */
export function releaseNotes(commits) {
	const section = (commit) => {
		if (commit.breaking) return '🚨 Breaking changes';
		if (commit.type === 'feat') return '🚀 Features';
		if (commit.type === 'fix') return '🐛 Bug fixes';
		return NO_RELEASE.has(commit.type) ? null : '🌟 Improvements';
	};
	const parts = ['🚨 Breaking changes', '🚀 Features', '🌟 Improvements', '🐛 Bug fixes'].map(
		(title) => {
			const items = commits.filter((c) => section(c) === title);
			const lines = items.map((c) => `- ${c.summary[0].toUpperCase()}${c.summary.slice(1)}`);
			return items.length ? `### ${title}\n\n${lines.join('\n')}` : '';
		}
	);
	return [HEADING, ...parts].filter(Boolean).join('\n\n');
}

/** The part of the notes that a person wrote: all of it up to the first line that comes from here. */
function ownNotes(body) {
	const ends = [CHANGES, HEADING, '<!-- suggested version:'].map((line) => body.indexOf(line));
	return body.slice(0, Math.min(...ends.filter((at) => at >= 0), body.length)).trim();
}

/**
 * The draft to save, given the current one. Someone can set another version by editing the draft's tag,
 * so a tag that is not the one suggested last time stays. So does what they wrote above the changes.
 */
export function nextDraft(previous, commits, draft, repo) {
	const bump = previous ? bumpFor(commits) : 'minor';
	if (!bump) return null;
	const suggested = previous ? nextVersion(previous, bump) : FIRST_VERSION;
	const chosen = latestVersion([draft?.tag_name ?? '']);
	const lastSuggested = MARKER.exec(draft?.body ?? '')?.[1];
	const keep =
		chosen &&
		chosen !== lastSuggested &&
		latestVersion([`v${previous}`, `v${chosen}`]) !== previous;
	const version = keep ? chosen : suggested;
	const range = previous ? `compare/v${previous}...v${version}` : `commits/v${version}`;
	return {
		tag_name: `v${version}`,
		name: `v${version}`,
		body: [
			ownNotes(draft?.body ?? ''),
			CHANGES,
			// Up to the first release, history is too long to list.
			previous && releaseNotes(commits),
			`**Full Changelog**: https://github.com/${repo}/${range}`,
			`<!-- suggested version: ${suggested} -->`
		]
			.filter(Boolean)
			.join('\n\n')
	};
}

/**
 * The notes of a published release, or null when they are right. The version may have been changed just
 * before publishing, after the changelog link was written.
 */
export function publishedNotes(tag, body) {
	const link = /(\*\*Full Changelog\*\*: \S+\/(?:compare\/v[\d.]+\.\.\.|commits\/))v[\d.]+/;
	const notes = body.replace(link, `$1${tag}`);
	return notes === body ? null : notes;
}

/** The image tags of a published release. An older or a test version does not move the shared ones. */
export function imageTags(tag, prerelease, allTags) {
	const version = latestVersion([tag]);
	if (!version) throw new Error(`${tag} is not a version such as v1.4.2`);
	const [major, minor] = version.split('.');
	const highest = (prefix) =>
		latestVersion([tag, ...allTags.filter((t) => t.startsWith(prefix))]) === version;
	if (prerelease) return [version];
	return [
		version,
		...(highest(`v${major}.${minor}.`) ? [`${major}.${minor}`] : []),
		// Before 1.0.0 any version may need steps, so there is no tag 0 to follow.
		...(major !== '0' && highest(`v${major}.`) ? [major] : []),
		...(highest('v') ? ['latest'] : [])
	];
}

const run = (command, args, input) =>
	execFileSync(command, args, { encoding: 'utf8', input }).trim();
const versionTags = () => run('git', ['tag', '--list', 'v*']).split('\n');

function saveDraft(commit) {
	const previous = latestVersion(versionTags());
	const commits = previous
		? run('git', ['log', '--no-merges', '--format=%B%x00', `v${previous}..${commit}`])
				.split('\0')
				.filter((message) => message.trim())
				.map(parseCommit)
		: [];
	const repo = process.env.GITHUB_REPOSITORY;
	const releases = repo
		? JSON.parse(run('gh', ['api', `repos/${repo}/releases?per_page=100`]))
		: [];
	const drafts = releases.filter((r) => r.draft);
	// Without the comment, as when someone replaced the whole text, it is the draft with a version.
	const draft =
		drafts.find((r) => MARKER.test(r.body ?? '')) ??
		drafts.find((r) => latestVersion([r.tag_name]));
	const next = nextDraft(previous, commits, draft, repo ?? 'aylamar/chummer');
	console.log(next ? `${next.tag_name}\n\n${next.body}` : 'Nothing to release.');
	if (!next || !repo) return;
	// The tag goes on this commit, which passed every check, whatever is merged before publishing.
	const api = (method, path, body) =>
		JSON.parse(run('gh', ['api', '-X', method, path, '--input', '-'], JSON.stringify(body)));
	if (!writeDraft(api, `repos/${repo}/releases`, draft, { ...next, target_commitish: commit }))
		console.log(
			`\nNot saved: ${draft.tag_name} was just published. The next merge starts a new draft.`
		);
}

/**
 * Creates the draft or updates it. False when someone published it since it was read. Only a new one
 * says that it is a draft, because an update that says so would take back a release just published.
 */
export function writeDraft(api, path, draft, next) {
	if (!draft) {
		api('POST', path, { ...next, draft: true });
		return true;
	}
	if (api('PATCH', `${path}/${draft.id}`, next).draft) return true;
	const { tag_name, name, body } = draft;
	api('PATCH', `${path}/${draft.id}`, { tag_name, name, body });
	return false;
}

function fixPublished(tag) {
	const repo = process.env.GITHUB_REPOSITORY;
	const release = JSON.parse(run('gh', ['api', `repos/${repo}/releases/tags/${tag}`]));
	const body = publishedNotes(tag, release.body ?? '');
	if (!body) return;
	const path = `repos/${repo}/releases/${release.id}`;
	run('gh', ['api', '-X', 'PATCH', path, '--input', '-'], JSON.stringify({ body }));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const [command, arg] = process.argv.slice(2);
	if (command === 'draft') saveDraft(run('git', ['rev-parse', arg ?? 'HEAD']));
	else if (command === 'image-tags')
		console.log(imageTags(arg, process.env.PRERELEASE === 'true', versionTags()).join('\n'));
	else if (command === 'fix-published') fixPublished(arg);
	else
		throw new Error('Usage: release.mjs draft [commit] | image-tags <tag> | fix-published <tag>');
}
