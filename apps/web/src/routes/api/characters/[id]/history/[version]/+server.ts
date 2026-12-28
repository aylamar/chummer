// SPDX-License-Identifier: GPL-3.0-or-later
// One version of a character. GET says what it changed and what restoring it would change;
// POST { version }, with the version the character has now, restores it.
import { error, json } from '@sveltejs/kit';
import { STORAGE_QUOTA_MB } from '$app/env/private';
import { db } from '#lib/server/db/index.ts';
import { editCharacter, EditError } from '#lib/server/edit.ts';
import { historyDetail } from '#lib/server/history.ts';
import { packStorage } from '#lib/server/rules/index.ts';
import type { RequestHandler } from './$types';

/** The version in the address; NaN, which no version has, when it is not a number. */
const versionOf = (s: string) => (/^\d{1,9}$/.test(s) ? Number(s) : NaN);

export const GET: RequestHandler = async ({ params, locals }) => {
	if (!locals.user) error(401, 'Sign in first');
	const detail = await historyDetail(db, locals.user, params.id, versionOf(params.version));
	if (!detail) error(404, 'Version not found');
	return json(detail);
};

export const POST: RequestHandler = async ({ params, locals, request }) => {
	if (!locals.user) error(401, 'Sign in first');
	let body: { version?: unknown } | null;
	try {
		body = (await request.json()) as typeof body;
	} catch {
		return json({ message: 'Send JSON.' }, { status: 400 });
	}
	try {
		const { version } = await editCharacter(db, packStorage, locals.user, params.id, {
			version: Number(body?.version),
			commands: [],
			restore: versionOf(params.version),
			quota: STORAGE_QUOTA_MB * 1024 * 1024
		});
		return json({ version });
	} catch (e) {
		if (e instanceof EditError) return json({ message: e.message }, { status: e.status });
		throw e;
	}
};
