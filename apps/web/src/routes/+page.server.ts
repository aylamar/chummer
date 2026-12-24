// SPDX-License-Identifier: GPL-3.0-or-later
import { listCharacters } from '#lib/server/characters.ts';
import { db } from '#lib/server/db/index.ts';
import type { PageServerLoad } from './$types';

/** How many characters the home page links to. */
const RECENT = 6;

export const load: PageServerLoad = async ({ locals }) => ({
	recent: locals.user
		? (await listCharacters(db, locals.user, { limit: RECENT })).map((c) => ({
				id: c.id,
				name: c.name,
				metatype: c.metatype,
				career: c.career,
				portraitId: c.portraitId
			}))
		: []
});
