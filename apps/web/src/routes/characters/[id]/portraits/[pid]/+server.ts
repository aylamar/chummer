// SPDX-License-Identifier: GPL-3.0-or-later
// One portrait of a character; `main` serves the main one.
import { error } from '@sveltejs/kit';
import { db } from '#lib/server/db/index.ts';
import { requireUser } from '#lib/server/guards.ts';
import { getPortrait } from '#lib/server/portraits.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals, params }) => {
	const me = requireUser(locals.user);
	const img = await getPortrait(db, me, params.id, params.pid === 'main' ? undefined : params.pid);
	if (!img) error(404, 'Portrait not found');
	return new Response(new Uint8Array(img.data), {
		headers: {
			'content-type': img.mime,
			'cache-control': 'private, max-age=60',
			'x-content-type-options': 'nosniff'
		}
	});
};
