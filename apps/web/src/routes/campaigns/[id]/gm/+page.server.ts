// SPDX-License-Identifier: GPL-3.0-or-later
import { BUILD_METHODS } from '@chummer/engine';
import { error, fail, redirect } from '@sveltejs/kit';
import { STORAGE_QUOTA_MB } from '$app/env/private';
import { giveAwards } from '#lib/server/campaign-awards.ts';
import { campaignFor, campaignOf } from '#lib/server/campaign-access.ts';
import { refused, text } from '#lib/server/campaign-form.ts';
import {
	copyNpc,
	createNpc,
	importNpcs,
	npcSources,
	removeNpc,
	showNpc
} from '#lib/server/campaign-npcs.ts';
import { db } from '#lib/server/db/index.ts';
import { gmScreen, gmStamp } from '#lib/server/gm-screen.ts';
import { requireUser } from '#lib/server/guards.ts';
import { packStorage } from '#lib/server/rules/index.ts';
import { listRulesets } from '#lib/server/rules/rulesets.ts';
import { saveDamage } from '#lib/server/sheets.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
	const me = requireUser(locals.user);
	const screen = await gmScreen(db, packStorage, me, params.id);
	const campaign = await campaignFor(db, me, params.id);
	if (!screen || !campaign) error(404, 'Campaign not found');
	const rulesets = await listRulesets(db);
	// NPCs may use any ruleset, but the campaign's own is the likely one.
	const usual =
		rulesets.find((r) => r.id === campaign.rulesetId) ?? rulesets.find((r) => r.isDefault);
	return {
		screen,
		/** What an NPC can be made from. */
		npcOptions: {
			sources: await npcSources(db, me, params.id),
			rulesets: rulesets.map((r) => ({
				id: r.id,
				name: r.name,
				buildMethod: r.defaultBuildMethod
			})),
			rulesetId: (usual ?? rulesets.at(0))?.id ?? '',
			buildMethods: [...BUILD_METHODS]
		}
	};
};

const quota = () => STORAGE_QUOTA_MB * 1024 * 1024;
const added = (n: number) => (n === 1 ? '1 NPC' : `${n} NPCs`);

export const actions: Actions = {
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
