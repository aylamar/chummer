// SPDX-License-Identifier: GPL-3.0-or-later
// { versions }: the history of a note, newest first.
import { db } from '#lib/server/db/index.ts';
import { noteAnswer } from '#lib/server/note-api.ts';
import { noteHistory } from '#lib/server/notes.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ params, locals }) =>
	noteAnswer(locals.user, async (me) => ({ versions: await noteHistory(db, me, params.id) }));
