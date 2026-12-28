// SPDX-License-Identifier: GPL-3.0-or-later
// Reading the campaign form and turning refusals into form failures, for the campaign routes.
import { error, fail } from '@sveltejs/kit';
import { CampaignError, type CampaignInput } from './campaigns.ts';
import { EditError } from './edit.ts';

export const text = (form: FormData, name: string) => {
	const v = form.get(name);
	return typeof v === 'string' ? v : '';
};

export const campaignInput = (form: FormData): CampaignInput => ({
	name: text(form, 'name'),
	description: text(form, 'description'),
	visibility: text(form, 'visibility'),
	rulesetId: text(form, 'rulesetId'),
	startDate: text(form, 'startDate'),
	training: text(form, 'training')
});

/** The refusal as a form failure; a 404 becomes the error page. Anything else is thrown on. */
export function refused(e: unknown) {
	if (!(e instanceof CampaignError || e instanceof EditError)) throw e;
	if (e.status === 404) error(404, e.message);
	return fail(e.status, { message: e.message });
}
