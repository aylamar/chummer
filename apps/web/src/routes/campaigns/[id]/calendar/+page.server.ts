// SPDX-License-Identifier: GPL-3.0-or-later
import { error } from '@sveltejs/kit';
import {
	advance,
	campaignCalendar,
	deleteNote,
	saveNote,
	setToday
} from '#lib/server/campaign-calendar.ts';
import { refused, text } from '#lib/server/campaign-form.ts';
import type { Viewer } from '#lib/server/characters.ts';
import { db } from '#lib/server/db/index.ts';
import { requireUser } from '#lib/server/guards.ts';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

export const load: PageServerLoad = async ({ locals, params, url }) => {
	const me = requireUser(locals.user);
	const calendar = await campaignCalendar(db, me, params.id, url.searchParams.get('month'));
	if (!calendar) error(404, 'Campaign not found');
	return { calendar };
};

const act =
	(run: (me: Viewer, campaignId: string, form: FormData) => Promise<void>) =>
	async ({ locals, params, request }: RequestEvent) => {
		const me = requireUser(locals.user);
		try {
			await run(me, params.id, await request.formData());
		} catch (e) {
			return refused(e);
		}
		return { ok: true };
	};

export const actions: Actions = {
	today: act((me, id, form) => setToday(db, me, id, text(form, 'date'))),
	advance: act((me, id, form) => advance(db, me, id, text(form, 'unit'))),
	note: act((me, id, form) =>
		saveNote(db, me, id, {
			id: text(form, 'noteId'),
			date: text(form, 'date'),
			title: text(form, 'title'),
			body: text(form, 'body'),
			shared: form.has('shared')
		})
	),
	deleteNote: act((me, id, form) => deleteNote(db, me, id, text(form, 'noteId')))
};
