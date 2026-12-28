// SPDX-License-Identifier: GPL-3.0-or-later
// Joining a campaign: pick a character, see what joining means for it, then confirm.
import { error, redirect } from '@sveltejs/kit';
import { STORAGE_QUOTA_MB } from '$app/env/private';
import { refused, text } from '#lib/server/campaign-form.ts';
import {
	campaignByToken,
	charactersToJoin,
	joinCampaign,
	viewCampaign
} from '#lib/server/campaigns.ts';
import { previewRuleset, type RulesetPreview } from '#lib/server/change-ruleset.ts';
import { db } from '#lib/server/db/index.ts';
import { EditError } from '#lib/server/edit.ts';
import { requireUser } from '#lib/server/guards.ts';
import { packStorage } from '#lib/server/rules/index.ts';
import { listRulesets } from '#lib/server/rules/rulesets.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params, url }) => {
	const me = requireUser(locals.user);
	const invite = url.searchParams.get('invite') ?? '';
	const campaign = await viewCampaign(db, me, params.id, invite || undefined);
	if (!campaign) error(404, 'Campaign not found');
	const mine = await charactersToJoin(db, me);
	const character = mine.find((c) => c.id === url.searchParams.get('character')) ?? null;
	const { ruleset } = campaign;
	let preview: RulesetPreview | null = null;
	let problem = '';
	if (character && ruleset && character.rulesetId !== ruleset.id)
		try {
			preview = await previewRuleset(db, packStorage, me, character.id, ruleset.id);
		} catch (e) {
			if (!(e instanceof EditError)) throw e;
			problem = e.message;
		}
	return {
		campaign: {
			id: campaign.id,
			name: campaign.name,
			description: campaign.description,
			gmName: campaign.gmName,
			isGm: campaign.isGm,
			ruleset
		},
		invite,
		/** Whether the character is in at once, without the GM's approval. */
		direct: campaign.manages || (await campaignByToken(db, invite)) === campaign.id,
		characters: mine.map((c) => ({ id: c.id, name: c.name, metatype: c.metatype })),
		character: character && {
			id: character.id,
			name: character.name,
			version: character.version,
			ruleset: (await listRulesets(db)).find((r) => r.id === character.rulesetId)?.name ?? null
		},
		preview,
		problem
	};
};

export const actions: Actions = {
	default: async ({ locals, params, request }) => {
		const me = requireUser(locals.user);
		const form = await request.formData();
		try {
			await joinCampaign(db, packStorage, me, params.id, {
				characterId: text(form, 'characterId'),
				token: text(form, 'invite') || undefined,
				agreedRulesetId: text(form, 'rulesetId') || undefined,
				version: Number(form.get('version')),
				quota: STORAGE_QUOTA_MB * 1024 * 1024
			});
		} catch (e) {
			return refused(e);
		}
		redirect(303, `/campaigns/${params.id}`);
	}
};
