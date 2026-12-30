// SPDX-License-Identifier: GPL-3.0-or-later
import { error } from '@sveltejs/kit';
import {
	campaignContacts,
	deleteContact,
	giveContact,
	saveContact
} from '#lib/server/campaign-contacts.ts';
import { campaignAction, text } from '#lib/server/campaign-form.ts';
import { db } from '#lib/server/db/index.ts';
import { requireUser } from '#lib/server/guards.ts';
import { packStorage } from '#lib/server/rules/index.ts';
import { storageQuota } from '#lib/server/storage-quota.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params, url }) => {
	const me = requireUser(locals.user);
	const campaign = await campaignContacts(db, me, params.id);
	if (!campaign) error(404, 'Campaign not found');
	const from = campaign.characters.find((c) => c.id === url.searchParams.get('character'));
	return {
		campaign,
		/** The character whose editor led here. */
		from: from ?? null
	};
};

export const actions: Actions = {
	save: campaignAction((me, id, form) =>
		saveContact(
			db,
			packStorage,
			me,
			id,
			{
				id: text(form, 'id'),
				name: text(form, 'name'),
				role: text(form, 'role'),
				location: text(form, 'location'),
				connection: text(form, 'connection'),
				group: form.has('group'),
				about: text(form, 'about'),
				gmNotes: text(form, 'gmNotes'),
				shown: form.has('shown')
			},
			storageQuota()
		)
	),
	delete: campaignAction((me, id, form) => deleteContact(db, me, id, text(form, 'id'))),
	give: campaignAction((me, id, form) =>
		giveContact(
			db,
			packStorage,
			me,
			id,
			{
				id: text(form, 'id'),
				characterId: text(form, 'characterId'),
				loyalty: text(form, 'loyalty')
			},
			storageQuota()
		)
	)
};
