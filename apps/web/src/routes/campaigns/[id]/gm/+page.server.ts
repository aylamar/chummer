// SPDX-License-Identifier: GPL-3.0-or-later
import { error, fail } from '@sveltejs/kit';
import { STORAGE_QUOTA_MB } from '$app/env/private';
import { giveAwards } from '#lib/server/campaign-awards.ts';
import {
	actNow,
	addFighters,
	adjustScore,
	endCombat,
	nextFighter,
	removeFighter,
	rollScores,
	setMode,
	setScore,
	setSeized,
	startCombat,
	undoStep
} from '#lib/server/campaign-combat.ts';
import { campaignOf } from '#lib/server/campaign-access.ts';
import { refused, text } from '#lib/server/campaign-form.ts';
import { db } from '#lib/server/db/index.ts';
import { gmScreen, gmStamp } from '#lib/server/gm-screen.ts';
import type { Viewer } from '#lib/server/characters.ts';
import { requireUser } from '#lib/server/guards.ts';
import { packStorage } from '#lib/server/rules/index.ts';
import { saveDamage } from '#lib/server/sheets.ts';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
	const screen = await gmScreen(db, packStorage, requireUser(locals.user), params.id);
	if (!screen) error(404, 'Campaign not found');
	return { screen };
};

/** One change to the fight. What it returns is shown to the GM. */
const fight =
	(run: (me: Viewer, campaignId: string, form: FormData) => Promise<string | void>) =>
	async ({ locals, params, request }: RequestEvent) => {
		const me = requireUser(locals.user);
		try {
			const done = await run(me, params.id, await request.formData());
			return done ? { done } : { ok: true };
		} catch (e) {
			return refused(e);
		}
	};

/** Who was picked: `fighter` with each character's id, and the fields of one without a character. */
const picked = (form: FormData) => {
	const ids = form.getAll('fighter').filter((id) => typeof id === 'string');
	const other = { name: text(form, 'name'), value: text(form, 'value'), dice: text(form, 'dice') };
	return [ids, other.name.trim() || other.value ? other : undefined] as const;
};

export const actions: Actions = {
	startCombat: fight((me, id, form) => startCombat(db, me, id, ...picked(form))),
	addFighters: fight((me, id, form) => addFighters(db, me, id, ...picked(form))),
	removeFighter: fight((me, id, form) => removeFighter(db, me, id, text(form, 'id'))),
	endCombat: fight((me, id) => endCombat(db, me, id)),
	next: fight((me, id, form) => nextFighter(db, packStorage, me, id, text(form, 'at'))),
	undo: fight((me, id, form) => undoStep(db, me, id, text(form, 'at'))),
	actNow: fight((me, id, form) => actNow(db, me, id, text(form, 'id'))),
	/** Without an `id`, for everyone who has no score yet. */
	roll: fight((me, id, form) => rollScores(db, packStorage, me, id, text(form, 'id'))),
	score: fight((me, id, form) =>
		setScore(db, packStorage, me, id, text(form, 'id'), text(form, 'score'))
	),
	adjust: fight((me, id, form) =>
		adjustScore(db, me, id, text(form, 'id'), Number(text(form, 'by')))
	),
	seize: fight((me, id, form) =>
		setSeized(db, me, id, text(form, 'id'), text(form, 'seized') === 'true')
	),
	mode: fight(async (me, id, form) => {
		const mode = text(form, 'mode');
		const rolled = await setMode(db, packStorage, me, id, text(form, 'id'), mode);
		if (!rolled) return;
		const dice = rolled.dice === 1 ? '1 initiative die' : `${rolled.dice} initiative dice`;
		return rolled.by > 0
			? `Gained ${dice} and rolled ${rolled.by}, which is added to the score.`
			: `Lost ${dice} and rolled ${-rolled.by}, which is taken off the score.`;
	}),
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
