// SPDX-License-Identifier: GPL-3.0-or-later
import { error, redirect } from '@sveltejs/kit';
import { campaignCalendar, deleteNote, saveNote } from '#lib/server/campaign-calendar.ts';
import { campaignAction, text } from '#lib/server/campaign-form.ts';
import { advance, setToday } from '#lib/server/campaign-time.ts';
import type { Viewer } from '#lib/server/characters.ts';
import { db } from '#lib/server/db/index.ts';
import { requireUser } from '#lib/server/guards.ts';
import { packStorage } from '#lib/server/rules/index.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params, url }) => {
	const me = requireUser(locals.user);
	const calendar = await campaignCalendar(db, me, params.id, url.searchParams.get('month'));
	if (!calendar) error(404, 'Campaign not found');
	return { calendar };
};

/** Move the date, or show the GM what that costs first. */
const move = (
	run: (me: Viewer, campaignId: string, form: FormData) => Promise<string | undefined>
) =>
	campaignAction(async (me, id, form) => {
		const to = await run(me, id, form);
		if (to) redirect(303, `/campaigns/${id}/time?to=${to}`);
	});

export const actions: Actions = {
	today: move((me, id, form) => setToday(db, packStorage, me, id, text(form, 'date'))),
	advance: move((me, id, form) => advance(db, packStorage, me, id, text(form, 'unit'))),
	note: campaignAction((me, id, form) =>
		saveNote(db, me, id, {
			id: text(form, 'noteId'),
			date: text(form, 'date'),
			title: text(form, 'title'),
			body: text(form, 'body'),
			shared: form.has('shared')
		})
	),
	deleteNote: campaignAction((me, id, form) => deleteNote(db, me, id, text(form, 'noteId')))
};
