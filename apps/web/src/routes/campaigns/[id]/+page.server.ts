// SPDX-License-Identifier: GPL-3.0-or-later
import { error, redirect } from '@sveltejs/kit';
import { ORIGIN } from '$app/env/private';
import { campaignAction, campaignInput, text } from '#lib/server/campaign-form.ts';
import {
	approveRequest,
	campaignStamp,
	deleteCampaign,
	removeFromCampaign,
	resetInvite,
	updateCampaign,
	viewCampaign
} from '#lib/server/campaigns.ts';
import { waitingFor } from '#lib/server/campaign-time.ts';
import { turnOrder } from '#lib/server/campaign-turns.ts';
import { db } from '#lib/server/db/index.ts';
import { requireUser } from '#lib/server/guards.ts';
import { packStorage } from '#lib/server/rules/index.ts';
import { listRulesets } from '#lib/server/rules/rulesets.ts';
import { storageQuota } from '#lib/server/storage-quota.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
	const me = requireUser(locals.user);
	// First, so that a change in between makes the page look again.
	const stamp = await campaignStamp(db, me, params.id);
	const campaign = await viewCampaign(db, me, params.id);
	if (!campaign || !stamp) error(404, 'Campaign not found');
	const { inviteToken, ...shown } = campaign;
	return {
		campaign: shown,
		stamp,
		/** For the GM and players: the fight as players see it. */
		turns: (await turnOrder(db, packStorage, me, params.id)) ?? null,
		/** The viewer's own characters with pay or lifestyle costs to confirm. */
		waiting: await waitingFor(db, packStorage, me, params.id),
		inviteUrl: inviteToken && `${ORIGIN.replace(/\/$/, '')}/campaigns/invite/${inviteToken}`,
		rulesets: campaign.manages
			? (await listRulesets(db)).map((r) => ({ id: r.id, name: r.name }))
			: []
	};
};

export const actions: Actions = {
	update: campaignAction(async (me, id, form) => {
		await updateCampaign(db, me, id, campaignInput(form));
		return 'Settings saved.';
	}),
	resetLink: campaignAction(async (me, id) => {
		await resetInvite(db, me, id);
		return 'The old invite link no longer works.';
	}),
	approve: campaignAction(async (me, id, form) => {
		await approveRequest(db, packStorage, me, id, text(form, 'characterId'), storageQuota());
		return 'Added to the campaign.';
	}),
	remove: campaignAction(async (me, id, form) => {
		await removeFromCampaign(db, me, id, text(form, 'characterId'));
		// Whoever takes their last character out of a private campaign can no longer see it.
		if (!(await viewCampaign(db, me, id))) redirect(303, '/campaigns');
		return 'Removed from the campaign.';
	}),
	delete: campaignAction(async (me, id) => {
		await deleteCampaign(db, me, id);
		redirect(303, '/campaigns');
	})
};
