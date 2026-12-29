// SPDX-License-Identifier: GPL-3.0-or-later
// The description of one rules record: GET ?file=bioware.xml&id=..., PUT to write it.
import { error, json } from '@sveltejs/kit';
import { db } from '#lib/server/db/index.ts';
import { DescriptionError, getDescription, saveDescription } from '#lib/server/descriptions.ts';
import { packStorage } from '#lib/server/rules/index.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals, url }) => {
	if (!locals.user) error(401, 'Sign in first');
	const file = url.searchParams.get('file') ?? '';
	const id = url.searchParams.get('id') ?? '';
	return json({ description: await getDescription(db, { file, id }) });
};

export const PUT: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) error(401, 'Sign in first');
	const body: unknown = await request.json().catch(() => null);
	if (!body || typeof body !== 'object') error(400, 'Send JSON');
	const { file, id, name, text, version } = body as Record<string, unknown>;
	try {
		const input = { file, id, name, text, version };
		const description = await saveDescription(db, packStorage, locals.user, input);
		return json({ description });
	} catch (e) {
		if (e instanceof DescriptionError)
			return json({ message: e.message, current: e.current }, { status: e.status });
		throw e;
	}
};
