// SPDX-License-Identifier: GPL-3.0-or-later
import { error } from '@sveltejs/kit';
import { getCharacter, getCharacterImport } from '#lib/server/characters.ts';
import { db } from '#lib/server/db/index.ts';
import { requireUser } from '#lib/server/guards.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
	const me = requireUser(locals.user);
	const row = await getCharacter(db, me, params.id);
	if (!row) error(404, 'Character not found');
	const imp = await getCharacterImport(db, me, row.id);
	return {
		character: { id: row.id, name: row.name },
		importInfo: imp
			? {
					fileName: imp.fileName,
					appVersion: imp.appVersion,
					importedAt: imp.importedAt,
					report: {
						unmatched: imp.report.unmatched,
						missingBooks: imp.report.missingBooks,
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
