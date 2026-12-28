// SPDX-License-Identifier: GPL-3.0-or-later
import { redirect } from '@sveltejs/kit';
import { campaignInput, refused } from '#lib/server/campaign-form.ts';
import { createCampaign } from '#lib/server/campaigns.ts';
import { db } from '#lib/server/db/index.ts';
import { requireUser } from '#lib/server/guards.ts';
import { listRulesets } from '#lib/server/rules/rulesets.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	requireUser(locals.user);
	return { rulesets: (await listRulesets(db)).map((r) => ({ id: r.id, name: r.name })) };
};

export const actions: Actions = {
	default: async ({ locals, request }) => {
		const me = requireUser(locals.user);
		let id: string;
		try {
			id = await createCampaign(db, me, campaignInput(await request.formData()));
		} catch (e) {
			return refused(e);
		}
		redirect(303, `/campaigns/${id}`);
	}
};
