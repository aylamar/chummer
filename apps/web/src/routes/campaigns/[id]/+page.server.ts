// SPDX-License-Identifier: GPL-3.0-or-later
import { error, redirect } from '@sveltejs/kit';
import { ORIGIN, STORAGE_QUOTA_MB } from '$app/env/private';
import { campaignInput, refused, text } from '#lib/server/campaign-form.ts';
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
import type { Viewer } from '#lib/server/characters.ts';
import { db } from '#lib/server/db/index.ts';
import { requireUser } from '#lib/server/guards.ts';
import { packStorage } from '#lib/server/rules/index.ts';
import { listRulesets } from '#lib/server/rules/rulesets.ts';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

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

/** Run one change and say what was done. */
const act =
	(done: string, run: (me: Viewer, campaignId: string, form: FormData) => Promise<unknown>) =>
	async ({ locals, params, request }: RequestEvent) => {
		const me = requireUser(locals.user);
		try {
			await run(me, params.id, await request.formData());
		} catch (e) {
			return refused(e);
		}
		return { done };
	};

export const actions: Actions = {
	update: act('Settings saved.', (me, id, form) => updateCampaign(db, me, id, campaignInput(form))),
	resetLink: act('The old invite link no longer works.', (me, id) => resetInvite(db, me, id)),
	approve: act('Added to the campaign.', (me, id, form) =>
		approveRequest(
			db,
			packStorage,
			me,
			id,
			text(form, 'characterId'),
			STORAGE_QUOTA_MB * 1024 * 1024
		)
	),
	remove: async (event) => {
		const me = requireUser(event.locals.user);
		const { id } = event.params;
		const result = await act('Removed from the campaign.', (viewer, campaign, form) =>
			removeFromCampaign(db, viewer, campaign, text(form, 'characterId'))
		)(event);
		// Whoever takes their last character out of a private campaign can no longer see it.
		if ('done' in result && !(await viewCampaign(db, me, id))) redirect(303, '/campaigns');
		return result;
	},
	delete: async ({ locals, params }) => {
		const me = requireUser(locals.user);
		try {
			await deleteCampaign(db, me, params.id);
		} catch (e) {
			return refused(e);
		}
		redirect(303, '/campaigns');
	}
};
