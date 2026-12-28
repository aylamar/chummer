// SPDX-License-Identifier: GPL-3.0-or-later
import { error, fail } from '@sveltejs/kit';
import { STORAGE_QUOTA_MB } from '$app/env/private';
import { giveAwards } from '#lib/server/campaign-awards.ts';
import { campaignOf } from '#lib/server/campaign-access.ts';
import { refused, text } from '#lib/server/campaign-form.ts';
import { db } from '#lib/server/db/index.ts';
import { gmScreen, gmStamp } from '#lib/server/gm-screen.ts';
import { requireUser } from '#lib/server/guards.ts';
import { packStorage } from '#lib/server/rules/index.ts';
import { saveDamage } from '#lib/server/sheets.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
	const screen = await gmScreen(db, packStorage, requireUser(locals.user), params.id);
	if (!screen) error(404, 'Campaign not found');
	return { screen };
};

export const actions: Actions = {
	damage: async ({ locals, params, request }) => {
		const me = requireUser(locals.user);
		if ((await gmStamp(db, me, params.id)) === undefined) error(404, 'Campaign not found');
		const form = await request.formData();
		const id = text(form, 'characterId');
		// A GM can own characters outside this campaign; those are not changed from here.
		const here = (await campaignOf(db, id))?.id === params.id;
		const quota = STORAGE_QUOTA_MB * 1024 * 1024;
		const saved = here ? await saveDamage(db, packStorage, me, id, form, quota) : undefined;
		if (saved === undefined)
			return fail(404, { message: 'That character is no longer in the campaign.' });
		if (!saved) return fail(400, { message: 'Unknown monitor.' });
		return { ok: true };
	},
	/** The fields are `give` with each character's id, and `karma:<id>` and `nuyen:<id>`. */
	award: async ({ locals, params, request }) => {
		const me = requireUser(locals.user);
		const form = await request.formData();
		const awards = form
			.getAll('give')
			.filter((id) => typeof id === 'string')
			.map((id) => ({
				characterId: id,
				karma: text(form, `karma:${id}`),
				nuyen: text(form, `nuyen:${id}`)
			}));
		const quota = STORAGE_QUOTA_MB * 1024 * 1024;
		try {
			const n = await giveAwards(
				db,
				packStorage,
				me,
				params.id,
				{ reason: text(form, 'reason'), awards },
				quota
			);
			return { done: `Given to ${n === 1 ? '1 character' : `${n} characters`}.` };
		} catch (e) {
			return refused(e);
		}
	}
};
