// SPDX-License-Identifier: GPL-3.0-or-later
// The main portrait of a character in a campaign, for the GM and the other players.
import { error } from '@sveltejs/kit';
import { campaignPortrait } from '#lib/server/campaigns.ts';
import { db } from '#lib/server/db/index.ts';
import { requireUser } from '#lib/server/guards.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals, params }) => {
	const me = requireUser(locals.user);
	const image = await campaignPortrait(db, me, params.id, params.character);
	if (!image) error(404, 'Portrait not found');
	return new Response(new Uint8Array(image.data), {
		headers: {
			'content-type': image.mime,
			'cache-control': 'private, max-age=60',
			'x-content-type-options': 'nosniff'
		}
	});
};
