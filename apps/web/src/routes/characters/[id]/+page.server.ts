// SPDX-License-Identifier: GPL-3.0-or-later
import { error, fail, redirect } from '@sveltejs/kit';
import { campaignOf } from '#lib/server/campaign-access.ts';
import { turnOrder } from '#lib/server/campaign-turns.ts';
import { refused, text } from '#lib/server/campaign-form.ts';
import { characterTime, settleDues, updateTraining } from '#lib/server/campaign-time.ts';
import {
	deleteCharacter,
	duplicateCharacter,
	getCharacter,
	getCharacterImport,
	ownerName,
	ownsCharacter,
	setTags
} from '#lib/server/characters.ts';
import { db } from '#lib/server/db/index.ts';
import { requireUser } from '#lib/server/guards.ts';
import { characterNotes } from '#lib/server/notes.ts';
import { overwatchFor } from '#lib/server/overwatch.ts';
import {
	addPortrait,
	listPortraits,
	PortraitError,
	removePortrait,
	setMainPortrait
} from '#lib/server/portraits.ts';
import { QuotaError } from '#lib/server/quota.ts';
import { packStorage } from '#lib/server/rules/index.ts';
import { getRuleset } from '#lib/server/rules/rulesets.ts';
import {
	createShare,
	listShares,
	revokeShare,
	saveDamage,
	sheetWithInfo
} from '#lib/server/sheets.ts';
import { storageQuota } from '#lib/server/storage-quota.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
	const me = requireUser(locals.user);
	const row = await getCharacter(db, me, params.id);
	if (!row) error(404, 'Character not found');
	const [
		{ sheet, info, descriptions, unmatched },
		imp,
		shares,
		portraits,
		ruleset,
		campaign,
		player,
		time,
		notes,
		overwatch
	] = await Promise.all([
		sheetWithInfo(db, packStorage, row),
		getCharacterImport(db, me, row.id),
		listShares(db, me, row.id),
		listPortraits(db, me, row.id),
		row.rulesetId ? getRuleset(db, row.rulesetId) : undefined,
		campaignOf(db, row.id),
		row.ownerId === me.id ? null : ownerName(db, row),
		characterTime(db, packStorage, me, row),
		characterNotes(db, me, row),
		overwatchFor(db, me, row)
	]);
	const fighting = campaign && !campaign.npc;
	return {
		/** The fight in its campaign, as players see it. */
		turns: fighting ? ((await turnOrder(db, packStorage, me, campaign.id)) ?? null) : null,
		character: {
			id: row.id,
			version: row.version,
			name: row.name,
			metatype: row.metatype,
			buildMethod: row.buildMethod,
			career: row.career,
			/** Whether the viewer may delete, copy, export, tag and share it. A GM may only edit it. */
			owns: ownsCharacter(me, row),
			/** Who plays it, when that is someone else. */
			player,
			campaign: campaign ? { id: campaign.id, name: campaign.name, npc: campaign.npc } : null,
			/** For an NPC: 'quick' when it has only numbers the GM typed, 'some' when it has some. */
			typedNumbers: row.npcStats ? (row.npcStats.quick ? 'quick' : 'some') : null,
			tags: row.tags,
			/** Null when the ruleset was deleted. */
			ruleset: ruleset?.name ?? null
		},
		/** In a campaign: its date, what waits to be confirmed and what is in training. */
		time,
		/** The notes in its folder, for its player alone. */
		notes: notes ?? null,
		/** The Overwatch Score, or null when the viewer should not know it. */
		overwatch,
		sheet,
		info,
		descriptions,
		imported: imp
			? {
					fileName: imp.fileName,
					unmatched: ruleset ? unmatched : imp.report.unmatched.length
				}
			: null,
		shares: shares.map((s) => ({ id: s.id, token: s.token, createdAt: s.createdAt })),
		portraits: portraits.map((p) => ({ id: p.id, main: p.main }))
	};
};

export const actions: Actions = {
	damage: async ({ locals, params, request }) => {
		const me = requireUser(locals.user);
		const saved = await saveDamage(
			db,
			packStorage,
			me,
			params.id,
			await request.formData(),
			storageQuota()
		);
		if (saved === undefined) error(404, 'Character not found');
		if (!saved) return fail(400, { message: 'Unknown monitor.' });
		return { ok: true };
	},
	settle: async ({ locals, params, request }) => {
		const me = requireUser(locals.user);
		const form = await request.formData();
		try {
			await settleDues(db, packStorage, me, params.id, {
				stamp: text(form, 'stamp'),
				take: form.getAll('take').map(String),
				quota: storageQuota()
			});
		} catch (e) {
			return refused(e);
		}
		return { ok: true };
	},
	training: async ({ locals, params, request }) => {
		const me = requireUser(locals.user);
		const form = await request.formData();
		try {
			await updateTraining(db, packStorage, me, params.id, {
				id: text(form, 'trainingId'),
				op: text(form, 'op'),
				days: text(form, 'days'),
				result: text(form, 'result')
			});
		} catch (e) {
			return refused(e);
		}
		return { ok: true };
	},
	share: async ({ locals, params }) => {
		const me = requireUser(locals.user);
		if (!(await createShare(db, me, params.id))) error(404, 'Character not found');
		return { shared: true };
	},
	unshare: async ({ locals, params, request }) => {
		const me = requireUser(locals.user);
		const form = await request.formData();
		await revokeShare(db, me, params.id, (form.get('share') as string | null) ?? '');
		return { unshared: true };
	},
	portrait: async ({ locals, params, request }) => {
		const me = requireUser(locals.user);
		const file = (await request.formData()).get('portrait');
		if (!(file instanceof File) || file.size === 0)
			return fail(400, { portraitError: 'Pick an image.' });
		try {
			await addPortrait(
				db,
				me,
				params.id,
				new Uint8Array(await file.arrayBuffer()),
				storageQuota()
			);
		} catch (e) {
			if (e instanceof PortraitError || e instanceof QuotaError)
				return fail(400, { portraitError: e.message });
			throw e;
		}
		return { portraitAdded: true };
	},
	mainPortrait: async ({ locals, params, request }) => {
		const me = requireUser(locals.user);
		const id = (await request.formData()).get('portraitId');
		await setMainPortrait(db, me, params.id, typeof id === 'string' ? id : '');
		return { ok: true };
	},
	removePortrait: async ({ locals, params, request }) => {
		const me = requireUser(locals.user);
		const id = (await request.formData()).get('portraitId');
		await removePortrait(db, me, params.id, typeof id === 'string' ? id : '');
		return { ok: true };
	},
	tags: async ({ locals, params, request }) => {
		const me = requireUser(locals.user);
		const raw = (await request.formData()).get('tags');
		const tags = typeof raw === 'string' ? raw.split(',') : [];
		if (!(await setTags(db, me, params.id, tags))) error(404, 'Character not found');
		return { tagsSaved: true };
	},
	duplicate: async ({ locals, params }) => {
		const me = requireUser(locals.user);
		let id: string | undefined;
		try {
			id = await duplicateCharacter(db, me, params.id, storageQuota());
		} catch (e) {
			if (e instanceof QuotaError) return fail(400, { duplicateError: e.message });
			throw e;
		}
		if (!id) error(404, 'Character not found');
		redirect(303, `/characters/${id}`);
	},
	delete: async ({ locals, params }) => {
		const me = requireUser(locals.user);
		if (!(await deleteCharacter(db, me, params.id))) error(404, 'Character not found');
		redirect(303, '/characters');
	}
};
