// SPDX-License-Identifier: GPL-3.0-or-later
// What is done to notes from their list, the trash and a character's sheet. Text is saved through
// /api/notes instead.
import { error, fail, type RequestEvent } from '@sveltejs/kit';
import { text } from '#lib/server/campaign-form.ts';
import type { Viewer } from '#lib/server/characters.ts';
import { db } from '#lib/server/db/index.ts';
import { requireUser } from '#lib/server/guards.ts';
import {
	createFolder,
	createNote,
	deleteFolder,
	emptyTrash,
	moveFolder,
	moveNote,
	NoteError,
	renameFolder,
	restoreNote,
	trashNote
} from '#lib/server/notes.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	requireUser(locals.user);
};

const action =
	(run: (me: Viewer, form: FormData) => Promise<object | void>) =>
	async ({ locals, request }: RequestEvent) => {
		if (!locals.user) error(401, 'Sign in first');
		const form = await request.formData();
		try {
			return { ok: true, ...(await run(locals.user, form)) };
		} catch (e) {
			if (e instanceof NoteError) return fail(e.status, { message: e.message });
			throw e;
		}
	};
const orNull = (form: FormData, name: string) => text(form, name) || null;

export const actions: Actions = {
	create: action(async (me, form) => ({
		created: await createNote(db, me, {
			title: text(form, 'title'),
			folderId: text(form, 'folderId'),
			characterId: text(form, 'characterId')
		})
	})),
	move: action((me, form) =>
		moveNote(db, me, text(form, 'id'), {
			folderId: orNull(form, 'folderId'),
			before: orNull(form, 'before')
		})
	),
	trash: action((me, form) => trashNote(db, me, text(form, 'id'))),
	restore: action((me, form) => restoreNote(db, me, text(form, 'id'))),
	purge: action((me, form) => emptyTrash(db, me, text(form, 'id'))),
	emptyTrash: action((me) => emptyTrash(db, me)),
	createFolder: action(async (me, form) => {
		await createFolder(db, me, text(form, 'name'));
	}),
	renameFolder: action((me, form) => renameFolder(db, me, text(form, 'id'), text(form, 'name'))),
	moveFolder: action((me, form) => moveFolder(db, me, text(form, 'id'), orNull(form, 'before'))),
	deleteFolder: action((me, form) => deleteFolder(db, me, text(form, 'id')))
};
