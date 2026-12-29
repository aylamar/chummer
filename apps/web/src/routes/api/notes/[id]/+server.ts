// SPDX-License-Identifier: GPL-3.0-or-later
// GET a note, or POST what was typed: { client, update?, cursor?, keep?, apart? }, see NoteSave.
// `client` is the number of the writer's copy, which the others who have the note open know it by.
// Answers with the new { version, title }.
import type { NoteCursor } from '#lib/notes.ts';
import { db } from '#lib/server/db/index.ts';
import { noteAnswer } from '#lib/server/note-api.ts';
import { NoteError } from '#lib/server/note-error.ts';
import { moveCursor, tell } from '#lib/server/note-live.ts';
import { getNote, saveNote } from '#lib/server/notes.ts';
import { storageQuota } from '#lib/server/storage-quota.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ params, locals }) =>
	noteAnswer(locals.user, async (me) => {
		const note = await getNote(db, me, params.id);
		if (!note) throw new NoteError('That note is no longer there.', 404);
		return note;
	});

/** The ends of a selection, if they are of a sensible size. */
function cursorFrom(v: unknown): NoteCursor | null {
	if (!v || typeof v !== 'object' || JSON.stringify(v).length > 1000) return null;
	const { anchor, head } = v as Record<string, unknown>;
	return anchor && head ? { anchor, head } : null;
}

export const POST: RequestHandler = ({ params, locals, request }) =>
	noteAnswer(locals.user, async (me) => {
		const input = (await request.json().catch(() => null)) as Record<string, unknown> | null;
		if (!input || typeof input !== 'object') throw new NoteError('Send JSON.');
		const client = Number(input.client);
		const update = typeof input.update === 'string' && input.update ? input.update : undefined;
		let answer = {};
		if (update || input.keep === true) {
			answer = await saveNote(
				db,
				me,
				params.id,
				{ update, keep: input.keep === true, apart: input.apart === true },
				storageQuota()
			);
			if (update) tell(params.id, { type: 'update', update }, client);
		}
		// After the text, in which the others have to find the place.
		if ('cursor' in input) moveCursor(params.id, me.id, client, cursorFrom(input.cursor));
		return answer;
	});
