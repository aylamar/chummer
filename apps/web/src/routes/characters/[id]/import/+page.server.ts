// SPDX-License-Identifier: GPL-3.0-or-later
import { error } from '@sveltejs/kit';
import { getCharacter, getCharacterImport } from '#lib/server/characters.ts';
import { db } from '#lib/server/db/index.ts';
import { requireUser } from '#lib/server/guards.ts';
import { packStorage } from '#lib/server/rules/index.ts';
import { rulesetGaps } from '#lib/server/sheets.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
	const me = requireUser(locals.user);
	const row = await getCharacter(db, me, params.id);
	if (!row) error(404, 'Character not found');
	const imp = await getCharacterImport(db, me, row.id);
	// The ruleset may have changed since the import, or the character may have another one now.
	const gaps = imp && (await rulesetGaps(db, packStorage, row));
	return {
		character: { id: row.id, name: row.name },
		importInfo: imp
			? {
					fileName: imp.fileName,
					appVersion: imp.appVersion,
					importedAt: imp.importedAt,
					report: {
						unmatched: gaps?.unmatched ?? imp.report.unmatched,
						missingBooks: gaps?.missingBooks ?? imp.report.missingBooks,
						customData: imp.report.customData,
						upgrades: imp.report.upgrades,
						counts: imp.report.counts,
						improvements: {
							saved: imp.report.improvements.saved,
							matched: imp.report.improvements.matched
						},
						totals: imp.report.totals ?? null
					}
				}
			: null
	};
};
