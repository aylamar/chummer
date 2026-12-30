// SPDX-License-Identifier: GPL-3.0-or-later
import { BUILD_METHODS } from '@chummer/engine';
import { error, fail, redirect } from '@sveltejs/kit';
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
import { campaignAction, text } from '#lib/server/campaign-form.ts';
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
import { requireUser } from '#lib/server/guards.ts';
import { packStorage } from '#lib/server/rules/index.ts';
import { listRulesets } from '#lib/server/rules/rulesets.ts';
import { saveDamage } from '#lib/server/sheets.ts';
import { storageQuota } from '#lib/server/storage-quota.ts';
import type { Actions, PageServerLoad } from './$types';

/** The rulesets, and the likely one for an NPC. It may use any, not only the campaign's own. */
async function rulesetsFor(campaign: { rulesetId: string | null }) {
	const rulesets = await listRulesets(db);
	const usual =
		rulesets.find((r) => r.id === campaign.rulesetId) ??
		rulesets.find((r) => r.isDefault) ??
		rulesets.at(0);
	return { rulesets, usual };
}

export const load: PageServerLoad = async ({ locals, params }) => {
	const me = requireUser(locals.user);
	const screen = await gmScreen(db, packStorage, me, params.id);
	const campaign = await campaignFor(db, me, params.id);
	if (!screen || !campaign) error(404, 'Campaign not found');
	const { rulesets, usual } = await rulesetsFor(campaign);
	return {
		screen,
		/** The turn order as players see it, for an admin who has not asked for spoilers. */
		turns: screen.spoilerFree ? ((await turnOrder(db, packStorage, me, params.id)) ?? null) : null,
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

/** Who was picked: `fighter` with each character's id, and the fields of one without a character. */
const picked = (form: FormData) => {
	const ids = form.getAll('fighter').filter((id) => typeof id === 'string');
	const other = { name: text(form, 'name'), value: text(form, 'value'), dice: text(form, 'dice') };
	return [ids, other.name.trim() || other.value ? other : undefined] as const;
};
const added = (n: number) => (n === 1 ? '1 NPC' : `${n} NPCs`);

export const actions: Actions = {
	startCombat: campaignAction((me, id, form) => startCombat(db, me, id, ...picked(form))),
	addFighters: campaignAction((me, id, form) => addFighters(db, me, id, ...picked(form))),
	removeFighter: campaignAction((me, id, form) => removeFighter(db, me, id, text(form, 'id'))),
	endCombat: campaignAction((me, id) => endCombat(db, me, id)),
	next: campaignAction((me, id, form) => nextFighter(db, packStorage, me, id, text(form, 'at'))),
	undo: campaignAction((me, id, form) => undoStep(db, me, id, text(form, 'at'))),
	actNow: campaignAction((me, id, form) => actNow(db, me, id, text(form, 'id'))),
	/** Without an `id`, for everyone who has no score yet. */
	roll: campaignAction((me, id, form) => rollScores(db, packStorage, me, id, text(form, 'id'))),
	score: campaignAction((me, id, form) =>
		setScore(db, packStorage, me, id, text(form, 'id'), text(form, 'score'))
	),
	adjust: campaignAction((me, id, form) =>
		adjustScore(db, me, id, text(form, 'id'), Number(text(form, 'by')))
	),
	seize: campaignAction((me, id, form) =>
		setSeized(db, me, id, text(form, 'id'), text(form, 'seized') === 'true')
	),
	/** For those without a character. NPCs are shown with `npcShow`. */
	showFighter: campaignAction((me, id, form) =>
		showFighter(db, me, id, text(form, 'id'), text(form, 'shown') === 'yes')
	),
	mode: campaignAction(async (me, id, form) => {
		const mode = text(form, 'mode');
		const rolled = await setMode(db, packStorage, me, id, text(form, 'id'), mode);
		if (!rolled) return;
		const dice = rolled.dice === 1 ? '1 initiative die' : `${rolled.dice} initiative dice`;
		const what =
			rolled.by > 0
				? `Gained ${dice} and rolled ${rolled.by}, which is added to the score.`
				: `Lost ${dice} and rolled ${-rolled.by}, which is taken off the score.`;
		return `${what} If the player rolls instead, type the new score and choose Set.`;
	}),
	damage: async ({ locals, params, request }) => {
		const me = requireUser(locals.user);
		if ((await gmStamp(db, me, params.id)) === undefined) error(404, 'Campaign not found');
		const form = await request.formData();
		const id = text(form, 'characterId');
		// A GM can own characters outside this campaign; those are not changed from here.
		const here = (await campaignOf(db, id))?.id === params.id;
		const saved = here
			? await saveDamage(db, packStorage, me, id, form, storageQuota())
			: undefined;
		if (saved === undefined)
			return fail(404, { message: 'That character is no longer in the campaign.' });
		if (!saved) return fail(400, { message: 'Unknown monitor.' });
		return { ok: true };
	},
	/** The fields are `give` with each character's id, and `karma:<id>` and `nuyen:<id>`. */
	award: campaignAction(async (me, id, form) => {
		const awards = form
			.getAll('give')
			.filter((id) => typeof id === 'string')
			.map((id) => ({
				characterId: id,
				karma: text(form, `karma:${id}`),
				nuyen: text(form, `nuyen:${id}`)
			}));
		const n = await giveAwards(
			db,
			packStorage,
			me,
			id,
			{ reason: text(form, 'reason'), awards },
			storageQuota()
		);
		return { done: `Given to ${n === 1 ? '1 character' : `${n} characters`}.` };
	}),
	npcQuick: campaignAction(async (me, id, form) => {
		const campaign = await campaignFor(db, me, id);
		const { usual } = await rulesetsFor(campaign ?? { rulesetId: null });
		const names = await quickNpcs(db, me, id, {
			name: text(form, 'name'),
			copies: Number(text(form, 'copies') || 1),
			field: (name) => text(form, name),
			rulesetId: usual?.id ?? '',
			buildMethod: usual?.defaultBuildMethod ?? '',
			quota: storageQuota()
		});
		return `Added ${names.join(', ')}.`;
	}),
	npcNumbers: campaignAction(async (me, id, form) => {
		await setNpcNumbers(db, me, id, text(form, 'characterId'), (name) => text(form, name));
		return 'Stats saved.';
	}),
	npcNew: campaignAction(async (me, id, form) => {
		const npc = await createNpc(db, me, id, {
			name: text(form, 'name'),
			rulesetId: text(form, 'rulesetId'),
			buildMethod: text(form, 'buildMethod'),
			quota: storageQuota()
		});
		redirect(303, `/characters/${npc}/build`);
	}),
	npcImport: campaignAction(async (me, id, form) => {
		const files = form.getAll('files').filter((f): f is File => f instanceof File && f.size > 0);
		const result = await importNpcs(db, packStorage, me, id, {
			rulesetId: text(form, 'rulesetId'),
			files: await Promise.all(
				files.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }))
			),
			quota: storageQuota()
		});
		const message = result.problems.join(' ');
		if (!result.added) return fail(400, { message });
		return { done: `Imported ${added(result.added)}.`, ...(message ? { message } : {}) };
	}),
	npcCopy: campaignAction(async (me, id, form) => {
		const names = await copyNpc(db, me, id, {
			characterId: text(form, 'characterId'),
			copies: Number(text(form, 'copies') || 1),
			quota: storageQuota()
		});
		return `Added ${names.join(', ')}.`;
	}),
	npcShow: campaignAction(async (me, id, form) => {
		const shown = text(form, 'shown') === 'yes';
		await showNpc(db, me, id, text(form, 'characterId'), shown);
		return shown ? 'Players now see the name and portrait.' : 'Hidden from the players.';
	}),
	npcRemove: campaignAction(async (me, id, form) => {
		const keep = text(form, 'keep') === 'yes';
		await removeNpc(db, me, id, text(form, 'characterId'), keep);
		return keep ? 'Moved to the GM’s characters.' : 'Deleted.';
	})
};
