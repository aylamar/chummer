// SPDX-License-Identifier: GPL-3.0-or-later
import { error } from '@sveltejs/kit';
import { db } from '#lib/server/db/index.ts';
import { requireUser } from '#lib/server/guards.ts';
import { getNote } from '#lib/server/notes.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
	const note = await getNote(db, requireUser(locals.user), params.id);
	if (!note) error(404, 'Note not found');
	return { note };
};
