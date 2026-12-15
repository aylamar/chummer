// SPDX-License-Identifier: GPL-3.0-or-later
// The compiled rules bundle of a ruleset, gzipped. Clients cache it in IndexedDB by its hash.
import { error } from '@sveltejs/kit';
import { db } from '#lib/server/db/index.ts';
import { packStorage } from '#lib/server/rules/index.ts';
import { compileRulesetById, getCompiledGz, getRuleset } from '#lib/server/rules/rulesets.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, locals, request }) => {
	if (!locals.user) error(401, 'Sign in first');
	const ruleset = await getRuleset(db, params.id);
	if (!ruleset) error(404, 'Ruleset not found');
	const hash = ruleset.compiledHash ?? (await compileRulesetById(db, packStorage, ruleset.id)).hash;
	const etag = `"${hash}"`;
	const headers = {
		ETag: etag,
		'Cache-Control': 'private, no-cache',
		'X-Bundle-Hash': hash
	};
	if (request.headers.get('if-none-match') === etag)
		return new Response(null, { status: 304, headers });
	const gz = await getCompiledGz(db, hash);
	if (!gz) error(500, 'Compiled bundle is missing');
	return new Response(new Uint8Array(gz), {
		headers: {
			...headers,
			'Content-Type': 'application/json',
			'Content-Encoding': 'gzip',
			'Content-Length': String(gz.byteLength)
		}
	});
};
