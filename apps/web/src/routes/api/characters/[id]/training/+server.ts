// SPDX-License-Identifier: GPL-3.0-or-later
// Training for an advancement. Body: { command, start?, instructor? }. Without `start` it answers what the
// training would take (TrainingQuote); with it, the training is started and the answer is { ok }.
// Refusals are { message }.
import { error, json } from '@sveltejs/kit';
import { quoteTraining, startTraining } from '#lib/server/campaign-time.ts';
import { CampaignError } from '#lib/server/campaigns.ts';
import { db } from '#lib/server/db/index.ts';
import { packStorage } from '#lib/server/rules/index.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ params, locals, request }) => {
	if (!locals.user) error(401, 'Sign in first');
	const body = (await request.json().catch(() => null)) as {
		command?: unknown;
		start?: unknown;
		instructor?: unknown;
	} | null;
	const { id } = params;
	const instructor = body?.instructor === true;
	try {
		if (body?.start !== true)
			return json(await quoteTraining(db, packStorage, locals.user, id, body?.command, instructor));
		await startTraining(db, packStorage, locals.user, id, body.command, instructor);
		return json({ ok: true });
	} catch (e) {
		if (e instanceof CampaignError) return json({ message: e.message }, { status: e.status });
		throw e;
	}
};
