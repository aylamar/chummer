// SPDX-License-Identifier: GPL-3.0-or-later
// { stamp }: changes whenever the reader's list of notes does. The open list asks every few seconds.
import { db } from '#lib/server/db/index.ts';
import { noteAnswer } from '#lib/server/note-api.ts';
import { listNotes, listStamp } from '#lib/server/notes.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ locals }) =>
	noteAnswer(locals.user, async (me) => ({ stamp: listStamp(await listNotes(db, me)) }));
