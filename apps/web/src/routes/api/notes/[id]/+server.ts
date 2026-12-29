// SPDX-License-Identifier: GPL-3.0-or-later
// GET a note, or save it. Body: { title, body, version, keep?, apart? }, see NoteSave. Answers with
// the new { version, title }, or 409 and { conflict } with the note as someone else saved it.
import { db } from '#lib/server/db/index.ts';
import { noteAnswer } from '#lib/server/note-api.ts';
import { getNote, NoteError, saveNote } from '#lib/server/notes.ts';
import { storageQuota } from '#lib/server/storage-quota.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ params, locals }) =>
	noteAnswer(locals.user, async (me) => {
		const note = await getNote(db, me, params.id);
		if (!note) throw new NoteError('That note is no longer there.', 404);
		return note;
	});

export const POST: RequestHandler = ({ params, locals, request }) =>
	noteAnswer(locals.user, async (me) => {
		const input = (await request.json().catch(() => null)) as Record<string, unknown> | null;
		if (typeof input?.title !== 'string' || typeof input.body !== 'string')
			throw new NoteError('Send a title and a body.');
		return saveNote(
			db,
			me,
			params.id,
			{
				title: input.title,
				body: input.body,
				version: Number(input.version),
				keep: input.keep === true,
				apart: input.apart === true
			},
			storageQuota()
		);
	});
