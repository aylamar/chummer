// SPDX-License-Identifier: GPL-3.0-or-later
// { title, body }: a note as one entry of its history left it.
import { db } from '#lib/server/db/index.ts';
import { noteAnswer } from '#lib/server/note-api.ts';
import { noteVersion } from '#lib/server/notes.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ params, locals }) =>
	noteAnswer(locals.user, (me) => noteVersion(db, me, params.id, Number(params.version)));
