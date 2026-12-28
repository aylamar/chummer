// SPDX-License-Identifier: GPL-3.0-or-later
import { asc } from 'drizzle-orm';
import { characterStats, listCharacters } from '#lib/server/characters.ts';
import { db } from '#lib/server/db/index.ts';
import * as schema from '#lib/server/db/schema.ts';
import { wantsSpoilers } from '#lib/server/spoilers.ts';
import { requireAdmin } from '#lib/server/guards.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const me = requireAdmin(locals.user);
	const search = url.searchParams.get('q') ?? '';
	const ownerId = url.searchParams.get('owner') ?? '';
	const [stats, characters, owners] = await Promise.all([
		characterStats(db, me),
		listCharacters(db, me, { search, allUsers: true, ownerId: ownerId || undefined }),
		db
			.select({ id: schema.user.id, username: schema.user.username })
			.from(schema.user)
			.orderBy(asc(schema.user.username))
	]);
	return {
		stats,
		characters,
		owners,
		search,
		ownerId,
		/** Whether hidden NPCs are left out. */
		spoilerFree: !(await wantsSpoilers(db, me))
	};
};
