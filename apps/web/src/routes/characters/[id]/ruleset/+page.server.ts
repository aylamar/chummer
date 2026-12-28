// SPDX-License-Identifier: GPL-3.0-or-later
import { error, fail, redirect } from '@sveltejs/kit';
import { STORAGE_QUOTA_MB } from '$app/env/private';
import { changeRuleset, previewRuleset } from '#lib/server/change-ruleset.ts';
import { rulesetLock } from '#lib/server/campaign-access.ts';
import { getCharacter } from '#lib/server/characters.ts';
import { db } from '#lib/server/db/index.ts';
import { EditError } from '#lib/server/edit.ts';
import { requireUser } from '#lib/server/guards.ts';
import { packStorage } from '#lib/server/rules/index.ts';
import { listRulesets } from '#lib/server/rules/rulesets.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params, url }) => {
	const me = requireUser(locals.user);
	const row = await getCharacter(db, me, params.id);
	if (!row) error(404, 'Character not found');
	const rulesets = await listRulesets(db);
	const lock = await rulesetLock(db, row.id);
	const picked = url.searchParams.get('to') ?? '';
	const shown = {
		character: { id: row.id, name: row.name, version: row.version, career: row.career },
		current: rulesets.find((r) => r.id === row.rulesetId)?.name ?? null,
		others: rulesets
			.filter((r) => r.id !== row.rulesetId && (!lock || lock.rulesetId === r.id))
			.map((r) => ({ id: r.id, name: r.name })),
		lock: lock ? { campaign: lock.campaign, ruleset: lock.ruleset } : null,
		picked
	};
	if (!picked || picked === row.rulesetId) return { ...shown, preview: null, problem: '' };
	try {
		const preview = await previewRuleset(db, packStorage, me, row.id, picked);
		return { ...shown, preview, problem: '' };
	} catch (e) {
		if (e instanceof EditError) return { ...shown, preview: null, problem: e.message };
		throw e;
	}
};

export const actions: Actions = {
	default: async ({ locals, params, request }) => {
		const me = requireUser(locals.user);
		const form = await request.formData();
		const rulesetId = form.get('rulesetId');
		try {
			await changeRuleset(db, packStorage, me, params.id, {
				rulesetId: typeof rulesetId === 'string' ? rulesetId : '',
				version: Number(form.get('version')),
				quota: STORAGE_QUOTA_MB * 1024 * 1024
			});
		} catch (e) {
			if (!(e instanceof EditError)) throw e;
			if (e.status === 404) error(404, 'Character not found');
			return fail(e.status, { message: e.message });
		}
		redirect(303, `/characters/${params.id}`);
	}
};
