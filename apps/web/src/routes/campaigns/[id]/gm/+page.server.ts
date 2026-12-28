// SPDX-License-Identifier: GPL-3.0-or-later
import { BUILD_METHODS } from '@chummer/engine';
import { error, fail, redirect } from '@sveltejs/kit';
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
	showFighter,
	startCombat,
	undoStep
} from '#lib/server/campaign-combat.ts';
import { campaignFor, campaignOf } from '#lib/server/campaign-access.ts';
import { refused, text } from '#lib/server/campaign-form.ts';
import {
	copyNpc,
	createNpc,
	importNpcs,
	npcSources,
	quickNpcs,
	removeNpc,
	setNpcNumbers,
	showNpc
} from '#lib/server/campaign-npcs.ts';
import { turnOrder } from '#lib/server/campaign-turns.ts';
import { db } from '#lib/server/db/index.ts';
import { gmScreen, gmStamp } from '#lib/server/gm-screen.ts';
import type { Viewer } from '#lib/server/characters.ts';
import { requireUser } from '#lib/server/guards.ts';
import { packStorage } from '#lib/server/rules/index.ts';
import { listRulesets } from '#lib/server/rules/rulesets.ts';
import { saveDamage } from '#lib/server/sheets.ts';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

/** The rulesets, and the likely one for an NPC. It may use any, not only the campaign's own. */
async function rulesetsFor(campaign: { rulesetId: string | null }) {
	const rulesets = await listRulesets(db);
	const usual =
		rulesets.find((r) => r.id === campaign.rulesetId) ??
		rulesets.find((r) => r.isDefault) ??
		rulesets.at(0);
	return { rulesets, usual };
}

export const load: PageServerLoad = async ({ locals, params, url }) => {
	const me = requireUser(locals.user);
	const screen = await gmScreen(db, packStorage, me, params.id);
	const campaign = await campaignFor(db, me, params.id);
	if (!screen || !campaign) error(404, 'Campaign not found');
	const { rulesets, usual } = await rulesetsFor(campaign);
	// An admin may be a player here, so the full tracker is theirs only once they ask for it.
	const isGm = campaign.gmId === me.id;
	const full = isGm || url.searchParams.get('tracker') === 'full';
	return {
		screen: full ? screen : { ...screen, combat: null },
		isGm,
		/** The turn order as players see it, in place of the full tracker. */
		turns: full ? null : ((await turnOrder(db, packStorage, me, params.id)) ?? null),
		/** What an NPC can be made from. */
		npcOptions: {
			sources: await npcSources(db, me, params.id),
			rulesets: rulesets.map((r) => ({
				id: r.id,
				name: r.name,
				buildMethod: r.defaultBuildMethod
			})),
			rulesetId: usual?.id ?? '',
			buildMethods: [...BUILD_METHODS]
		}
	};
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
const quota = () => STORAGE_QUOTA_MB * 1024 * 1024;
const added = (n: number) => (n === 1 ? '1 NPC' : `${n} NPCs`);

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
	/** For those without a character. NPCs are shown with `npcShow`. */
	showFighter: fight((me, id, form) =>
		showFighter(db, me, id, text(form, 'id'), text(form, 'shown') === 'yes')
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
		const saved = here ? await saveDamage(db, packStorage, me, id, form, quota()) : undefined;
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
		try {
			const n = await giveAwards(
				db,
				packStorage,
				me,
				params.id,
				{ reason: text(form, 'reason'), awards },
				quota()
			);
			return { done: `Given to ${n === 1 ? '1 character' : `${n} characters`}.` };
		} catch (e) {
			return refused(e);
		}
	},
	npcQuick: async ({ locals, params, request }) => {
		const me = requireUser(locals.user);
		const form = await request.formData();
		try {
			const campaign = await campaignFor(db, me, params.id);
			const { usual } = await rulesetsFor(campaign ?? { rulesetId: null });
			const names = await quickNpcs(db, me, params.id, {
				name: text(form, 'name'),
				copies: Number(text(form, 'copies') || 1),
				field: (name) => text(form, name),
				rulesetId: usual?.id ?? '',
				buildMethod: usual?.defaultBuildMethod ?? '',
				quota: quota()
			});
			return { done: `Added ${names.join(', ')}.` };
		} catch (e) {
			return refused(e);
		}
	},
	npcNumbers: async ({ locals, params, request }) => {
		const me = requireUser(locals.user);
		const form = await request.formData();
		try {
			await setNpcNumbers(db, me, params.id, text(form, 'characterId'), (name) => text(form, name));
		} catch (e) {
			return refused(e);
		}
		return { done: 'Stats saved.' };
	},
	npcNew: async ({ locals, params, request }) => {
		const me = requireUser(locals.user);
		const form = await request.formData();
		let id: string;
		try {
			id = await createNpc(db, me, params.id, {
				name: text(form, 'name'),
				rulesetId: text(form, 'rulesetId'),
				buildMethod: text(form, 'buildMethod'),
				quota: quota()
			});
		} catch (e) {
			return refused(e);
		}
		redirect(303, `/characters/${id}/build`);
	},
	npcImport: async ({ locals, params, request }) => {
		const me = requireUser(locals.user);
		const form = await request.formData();
		const files = form.getAll('files').filter((f): f is File => f instanceof File && f.size > 0);
		try {
			const result = await importNpcs(db, packStorage, me, params.id, {
				rulesetId: text(form, 'rulesetId'),
				files: await Promise.all(
					files.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }))
				),
				quota: quota()
			});
			const message = result.problems.join(' ');
			if (!result.added) return fail(400, { message });
			return { done: `Imported ${added(result.added)}.`, ...(message ? { message } : {}) };
		} catch (e) {
			return refused(e);
		}
	},
	npcCopy: async ({ locals, params, request }) => {
		const me = requireUser(locals.user);
		const form = await request.formData();
		try {
			const names = await copyNpc(db, me, params.id, {
				characterId: text(form, 'characterId'),
				copies: Number(text(form, 'copies') || 1),
				quota: quota()
			});
			return { done: `Added ${names.join(', ')}.` };
		} catch (e) {
			return refused(e);
		}
	},
	npcShow: async ({ locals, params, request }) => {
		const me = requireUser(locals.user);
		const form = await request.formData();
		const shown = text(form, 'shown') === 'yes';
		try {
			await showNpc(db, me, params.id, text(form, 'characterId'), shown);
		} catch (e) {
			return refused(e);
		}
		return { done: shown ? 'Players now see the name and portrait.' : 'Hidden from the players.' };
	},
	npcRemove: async ({ locals, params, request }) => {
		const me = requireUser(locals.user);
		const form = await request.formData();
		const keep = text(form, 'keep') === 'yes';
		try {
			await removeNpc(db, me, params.id, text(form, 'characterId'), keep);
		} catch (e) {
			return refused(e);
		}
		return { done: keep ? 'Moved to the GM’s characters.' : 'Deleted.' };
	}
};
