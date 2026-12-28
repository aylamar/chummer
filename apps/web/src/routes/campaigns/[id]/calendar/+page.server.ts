// SPDX-License-Identifier: GPL-3.0-or-later
import { error, redirect } from '@sveltejs/kit';
import { campaignCalendar, deleteNote, saveNote } from '#lib/server/campaign-calendar.ts';
import { refused, text } from '#lib/server/campaign-form.ts';
import { advance, setToday } from '#lib/server/campaign-time.ts';
import type { Viewer } from '#lib/server/characters.ts';
import { db } from '#lib/server/db/index.ts';
import { requireUser } from '#lib/server/guards.ts';
import { packStorage } from '#lib/server/rules/index.ts';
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

/** Move the date, or show the GM what that costs first. */
const move =
	(run: (me: Viewer, campaignId: string, form: FormData) => Promise<string | undefined>) =>
	async (event: RequestEvent) => {
		let to: string | undefined;
		const result = await act(async (...args) => {
			to = await run(...args);
		})(event);
		if (to) redirect(303, `/campaigns/${event.params.id}/time?to=${to}`);
		return result;
	};

export const actions: Actions = {
	today: move((me, id, form) => setToday(db, packStorage, me, id, text(form, 'date'))),
	advance: move((me, id, form) => advance(db, packStorage, me, id, text(form, 'unit'))),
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
