// SPDX-License-Identifier: GPL-3.0-or-later
import { db } from '#lib/server/db/index.ts';
import { requireUser } from '#lib/server/guards.ts';
import { listNotes, listStamp } from '#lib/server/notes.ts';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ locals }) => {
	const notes = await listNotes(db, requireUser(locals.user));
	return { notes, stamp: listStamp(notes) };
};
