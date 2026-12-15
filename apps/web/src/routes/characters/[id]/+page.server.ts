// SPDX-License-Identifier: GPL-3.0-or-later
import { error, redirect } from '@sveltejs/kit';
import { deleteCharacter, getCharacter, getCharacterImport } from '#lib/server/characters.ts';
import { db } from '#lib/server/db/index.ts';
import { requireUser } from '#lib/server/guards.ts';
import type { Character } from '@chummer/engine';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
	const me = requireUser(locals.user);
	const row = await getCharacter(db, me, params.id);
	if (!row) error(404, 'Character not found');
	const imp = await getCharacterImport(db, me, row.id);
	const doc = row.doc as Character;
	return {
		character: {
			id: row.id,
			name: row.name,
			metatype: row.metatype,
			buildMethod: row.buildMethod,
			career: row.career,
			mine: row.ownerId === me.id,
			concept: doc.identity.concept,
			playerName: doc.identity.playerName
		},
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
						}
					}
				}
			: null
	};
};

export const actions: Actions = {
	delete: async ({ locals, params }) => {
		const me = requireUser(locals.user);
		if (!(await deleteCharacter(db, me, params.id))) error(404, 'Character not found');
		redirect(303, '/characters');
	}
};
