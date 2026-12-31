// SPDX-License-Identifier: GPL-3.0-or-later
// The books of this server's rules, and the sentences that tell their PDFs apart. The PDFs themselves
// never reach the server.
import { childNode, childNodes, textOf } from '@chummer/data';
import type { KnownBook } from '#lib/books/match.ts';
import { compileRulesetById, listRulesets, loadBundle } from './rules/rulesets.ts';
import type { PackStorage } from './rules/storage.ts';
import type { AppDb } from './users.ts';

/** Every book of every ruleset, by name. Where rulesets differ, the default one counts. */
export async function knownBooks(db: AppDb, storage: PackStorage): Promise<KnownBook[]> {
	const out = new Map<string, KnownBook>();
	const rulesets = await listRulesets(db);
	rulesets.sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
	for (const r of rulesets) {
		const hash = r.compiledHash ?? (await compileRulesetById(db, storage, r.id)).hash;
		const bundle = await loadBundle(db, hash);
		for (const { node, name } of bundle?.files['books.xml']?.books ?? []) {
			const code = textOf(node, 'code');
			if (!code || out.has(code)) continue;
			out.set(code, {
				code,
				name,
				matches: childNodes(childNode(node, 'matches'), 'match').map((m) => ({
					language: textOf(m, 'language') ?? '',
					text: textOf(m, 'text') ?? '',
					page: Number(textOf(m, 'page')) || 1
				}))
			});
		}
	}
	return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
}
