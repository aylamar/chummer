// SPDX-License-Identifier: GPL-3.0-or-later
import { error, redirect } from '@sveltejs/kit';
import { answerAddiction } from '#lib/server/campaign-addictions.ts';
import { campaignCalendar, deleteEntry, saveEntry } from '#lib/server/campaign-calendar.ts';
import { campaignAction, text } from '#lib/server/campaign-form.ts';
import { deleteSession, saveSession } from '#lib/server/campaign-sessions.ts';
import { advance, backOneDay, goTo, setDate } from '#lib/server/campaign-time.ts';
import { answerRecovery } from '#lib/server/campaign-recovery.ts';
import { storageQuota } from '#lib/server/storage-quota.ts';
import type { Viewer } from '#lib/server/characters.ts';
import { db } from '#lib/server/db/index.ts';
import { requireUser } from '#lib/server/guards.ts';
import { packStorage } from '#lib/server/rules/index.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params, url }) => {
	const me = requireUser(locals.user);
	const calendar = await campaignCalendar(
		db,
		packStorage,
		me,
		params.id,
		url.searchParams.get('month')
	);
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

const save = (kind: 'event' | 'note') =>
	campaignAction((me, id, form) =>
		saveEntry(db, me, id, kind, {
			id: text(form, 'id'),
			title: text(form, 'title'),
			body: text(form, 'body'),
			sharing: text(form, 'sharing'),
			sharedWith: form.getAll('with').map(String),
			date: text(form, 'date'),
			endDate: text(form, 'endDate'),
			time: text(form, 'time')
		})
	);

export const actions: Actions = {
	/** Go to another day: time passes up to a later one. */
	today: move((me, id, form) => goTo(db, packStorage, me, id, text(form, 'date'))),
	/** Set the date without any time passing. */
	set: campaignAction((me, id, form) => setDate(db, packStorage, me, id, text(form, 'date'))),
	back: campaignAction((me, id) => backOneDay(db, me, id)),
	advance: move((me, id, form) => advance(db, packStorage, me, id, text(form, 'unit'))),
	event: save('event'),
	note: save('note'),
	addiction: campaignAction((me, id, form) =>
		answerAddiction(db, packStorage, me, id, {
			characterId: text(form, 'characterId'),
			kind: text(form, 'kind'),
			id: text(form, 'id'),
			op: text(form, 'op'),
			date: text(form, 'date')
		})
	),
	recovery: campaignAction((me, id, form) =>
		answerRecovery(
			db,
			packStorage,
			me,
			id,
			{
				characterId: text(form, 'characterId'),
				op: text(form, 'op'),
				stamp: text(form, 'stamp'),
				hits: text(form, 'hits'),
				glitch: text(form, 'glitch'),
				extra: text(form, 'extra'),
				date: text(form, 'date'),
				dice: text(form, 'dice'),
				reason: text(form, 'reason')
			},
			storageQuota()
		)
	),
	delete: campaignAction((me, id, form) => deleteEntry(db, me, id, text(form, 'id'))),
	session: campaignAction((me, id, form) =>
		saveSession(db, me, id, {
			id: text(form, 'id'),
			startsAt: text(form, 'startsAt'),
			details: text(form, 'details')
		})
	),
	deleteSession: campaignAction((me, id, form) => deleteSession(db, me, id, text(form, 'id')))
};
