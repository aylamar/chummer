// SPDX-License-Identifier: GPL-3.0-or-later
import { fail, redirect } from '@sveltejs/kit';
import { STORAGE_QUOTA_MB } from '$app/env/private';
import { BUILD_METHODS } from '@chummer/engine';
import { db } from '#lib/server/db/index.ts';
import { createCharacter, EditError } from '#lib/server/edit.ts';
import { requireUser } from '#lib/server/guards.ts';
import { listRulesets } from '#lib/server/rules/rulesets.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	requireUser(locals.user);
	const rulesets = await listRulesets(db);
	return {
		rulesets: rulesets.map((r) => ({
			id: r.id,
			name: r.name,
			isDefault: r.isDefault,
			buildMethod: r.defaultBuildMethod
		})),
		buildMethods: [...BUILD_METHODS]
	};
};

const text = (v: FormDataEntryValue | null) => (typeof v === 'string' ? v : '');

export const actions: Actions = {
	default: async ({ locals, request }) => {
		const me = requireUser(locals.user);
		const form = await request.formData();
		let id: string;
		try {
			id = await createCharacter(db, me, {
				name: text(form.get('name')),
				quota: STORAGE_QUOTA_MB * 1024 * 1024,
				rulesetId: text(form.get('rulesetId')),
				buildMethod: text(form.get('buildMethod'))
			});
		} catch (e) {
			if (e instanceof EditError) return fail(e.status, { message: e.message });
			throw e;
		}
		redirect(303, `/characters/${id}/build`);
	}
};
