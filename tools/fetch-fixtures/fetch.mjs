#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-or-later
//
// Downloads Chummer5a's rules data, custom data packs and test characters from a pinned commit
// into .fixtures/ (git-ignored). Tests read real data from there; the repo never bundles it.
//
//   node tools/fetch-fixtures/fetch.mjs          fetch if missing or stale
//   node tools/fetch-fixtures/fetch.mjs --force  fetch again
//
// Layout after a fetch:
//   .fixtures/COMMIT              the pinned commit
//   .fixtures/data/               Chummer/data (45 XML files + XSDs)
//   .fixtures/customdata/         Chummer/customdata (sample custom data packs)
//   .fixtures/characters/         Chummer.Tests/TestFiles (*.chum5)
//   .fixtures/source/             the C# sources we port from (Chummer/Backend)

import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Bump on purpose, then run the whole fixture suite (see CLAUDE.md). */
export const CHUMMER_COMMIT = '36f630f4282456c06822dce8d07862b00cf7c5fd';
const REPO = 'https://github.com/chummer5a/chummer5a.git';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const out = resolve(process.env.CHUMMER_FIXTURES ?? join(root, '.fixtures'));
const force = process.argv.includes('--force');

const parts = [
	['Chummer/data', 'data'],
	['Chummer/customdata', 'customdata'],
	['Chummer.Tests/TestFiles', 'characters'],
	['Chummer/Backend', 'source/Backend']
];

const stamp = join(out, 'COMMIT');
if (!force && existsSync(stamp) && readFileSync(stamp, 'utf8').trim() === CHUMMER_COMMIT) {
	console.log(`Fixtures already at ${CHUMMER_COMMIT} in ${out}`);
	process.exit(0);
}

const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: ['ignore', 'inherit', 'inherit'] });

const work = join(out, '.checkout');
rmSync(work, { recursive: true, force: true });
mkdirSync(work, { recursive: true });

console.log(`Fetching chummer5a@${CHUMMER_COMMIT.slice(0, 10)} into ${out}`);
git(work, 'init', '-q');
git(work, 'remote', 'add', 'origin', REPO);
git(work, 'sparse-checkout', 'set', '--no-cone', ...parts.map(([src]) => `/${src}/`));
git(work, 'fetch', '-q', '--depth', '1', '--filter=blob:none', 'origin', CHUMMER_COMMIT);
git(work, 'checkout', '-q', 'FETCH_HEAD');

for (const [src, dest] of parts) {
	const target = join(out, dest);
	rmSync(target, { recursive: true, force: true });
	mkdirSync(dirname(target), { recursive: true });
	cpSync(join(work, src), target, { recursive: true });
}
rmSync(work, { recursive: true, force: true });
writeFileSync(stamp, CHUMMER_COMMIT + '\n');
console.log('Done');
