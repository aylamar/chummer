// SPDX-License-Identifier: GPL-3.0-or-later
// Where the GM looks at pay, lifestyle costs and training before time passes, and sees what still
// waits.
import { error, redirect } from '@sveltejs/kit';
import { STORAGE_QUOTA_MB } from '$app/env/private';
import { refused, text } from '#lib/server/campaign-form.ts';
import {
	campaignTime,
	passTime,
	setBusy,
	setPaidUntil,
	setPay,
	settleDues,
	waiveDues
} from '#lib/server/campaign-time.ts';
import type { Viewer } from '#lib/server/characters.ts';
import { db } from '#lib/server/db/index.ts';
import { gmStamp } from '#lib/server/gm-screen.ts';
import { requireUser } from '#lib/server/guards.ts';
import { packStorage } from '#lib/server/rules/index.ts';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

export const load: PageServerLoad = async ({ locals, params, url }) => {
	const me = requireUser(locals.user);
	// Read first: if something changes meanwhile, the older stamp makes the page look again.
	const stamp = await gmStamp(db, me, params.id);
	if (stamp === undefined) error(404, 'Campaign not found');
	const time = await campaignTime(db, packStorage, me, params.id, url.searchParams.get('to'));
	return { time, stamp };
};

const act =
	(done: string, run: (me: Viewer, campaignId: string, form: FormData) => Promise<unknown>) =>
	async ({ locals, params, request }: RequestEvent) => {
		const me = requireUser(locals.user);
		try {
			await run(me, params.id, await request.formData());
		} catch (e) {
			return refused(e);
		}
		return { done };
	};

export const actions: Actions = {
	pass: async (event) => {
		const result = await act('', (me, id, form) => {
			const included = form.getAll('include');
			return passTime(db, packStorage, me, id, {
				from: text(form, 'from'),
				to: text(form, 'to'),
				leaveOut: form
					.getAll('shown')
					.filter((x): x is string => typeof x === 'string' && !included.includes(x))
			});
		})(event);
		// Without the day in the address, the page shows what waits now.
		if ('done' in result) redirect(303, `/campaigns/${event.params.id}/time`);
		return result;
	},
	settle: act('Booked on the character.', async (me, id, form) => {
		// Whoever plays in a campaign may book for their own character, but not from here.
		if ((await gmStamp(db, me, id)) === undefined) error(404, 'Campaign not found.');
		await settleDues(db, packStorage, me, text(form, 'characterId'), {
			stamp: text(form, 'stamp'),
			take: form.getAll('take').map(String),
			campaignId: id,
			quota: STORAGE_QUOTA_MB * 1024 * 1024
		});
	}),
	waive: act('Cleared without booking anything.', (me, id, form) =>
		waiveDues(db, packStorage, me, id, text(form, 'characterId'))
	),
	until: act('Date changed.', (me, id, form) =>
		setPaidUntil(db, packStorage, me, id, {
			characterId: text(form, 'characterId'),
			lifestyleId: text(form, 'lifestyleId'),
			date: text(form, 'date')
		})
	),
	busy: act('Days changed.', (me, id, form) =>
		setBusy(db, me, id, {
			characterId: text(form, 'characterId'),
			from: text(form, 'from'),
			to: text(form, 'to'),
			busy: text(form, 'busy') === 'yes'
		})
	),
	pay: act('Pay changed.', (me, id, form) => setPay(db, me, id, (name) => text(form, name)))
};
