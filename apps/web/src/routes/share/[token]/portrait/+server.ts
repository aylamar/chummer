// SPDX-License-Identifier: GPL-3.0-or-later
// The main portrait of a character shared by link.
import { error } from '@sveltejs/kit';
import { db } from '#lib/server/db/index.ts';
import { getSharedPortrait } from '#lib/server/portraits.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params }) => {
	const img = await getSharedPortrait(db, params.token);
	if (!img) error(404, 'Portrait not found');
	return new Response(new Uint8Array(img.data), {
		headers: {
			'content-type': img.mime,
			'cache-control': 'private, no-store',
			'x-content-type-options': 'nosniff',
			'x-robots-tag': 'noindex'
		}
	});
};
