// SPDX-License-Identifier: GPL-3.0-or-later
import { db } from '#lib/server/db/index.ts';
import { requireUser } from '#lib/server/guards.ts';
import { getNote } from '#lib/server/notes.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
	const note = await getNote(db, requireUser(locals.user), params.id);
	// Not an error page: the note may go away while it is open, and the list beside it stays useful.
	return { note: note ?? null };
};
