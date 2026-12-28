// SPDX-License-Identifier: GPL-3.0-or-later
// Reading the campaign form and turning refusals into form failures, for the campaign routes.
import { error, fail, type RequestEvent } from '@sveltejs/kit';
import { CampaignError, type CampaignInput } from './campaigns.ts';
import type { Viewer } from './characters.ts';
import { EditError } from './edit.ts';
import { requireUser } from './guards.ts';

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

/**
 * A form action of a campaign page: runs one change for the logged-in user and turns refusals into
 * form failures. A text it returns is shown as what was done; anything else is the answer itself.
 */
export function campaignAction<T extends object | string | void>(
	run: (me: Viewer, campaignId: string, form: FormData) => Promise<T>
) {
	return async ({ locals, params, request }: RequestEvent<{ id: string }>) => {
		const me = requireUser(locals.user);
		const form = await request.formData();
		try {
			const result = await run(me, params.id, form);
			if (result && typeof result === 'string') return { done: result };
			return (result || { ok: true }) as Exclude<T, string | void> | { ok: true };
		} catch (e) {
			return refused(e);
		}
	};
}
