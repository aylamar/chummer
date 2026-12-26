// SPDX-License-Identifier: GPL-3.0-or-later
// Save edit commands. Body: { version, commands, finish?, undo? }, where finish is
// { roll, lifestyleId?, ignoreProblems? } and undo takes back the latest edit. Answers with the new version, the
// sheet and the build check, or { message, problems } with 400, 404, 409 or 422.
import { error, json } from '@sveltejs/kit';
import { STORAGE_QUOTA_MB } from '$app/env/private';
import { db } from '#lib/server/db/index.ts';
import { editCharacter, EditError, type FinishOptions } from '#lib/server/edit.ts';
import { packStorage } from '#lib/server/rules/index.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ params, locals, request }) => {
	if (!locals.user) error(401, 'Sign in first');
	let body: { version?: unknown; commands?: unknown; finish?: unknown; undo?: unknown };
	try {
		body = (await request.json()) as typeof body;
	} catch {
		return json({ message: 'Send JSON.' }, { status: 400 });
	}
	try {
		const r = await editCharacter(db, packStorage, locals.user, params.id, {
			version: Number(body.version),
			quota: STORAGE_QUOTA_MB * 1024 * 1024,
			commands: (body.commands ?? []) as never,
			finish: finishOptions(body.finish),
			undo: body.undo === true
		});
		return json({
			version: r.version,
			doc: r.doc,
			sheet: r.sheet,
			build: r.build,
			career: r.career,
			startingNuyen: r.startingNuyen,
			spiritOptions: r.spiritOptions,
			wareGrades: r.wareGrades,
			priorityOptions: r.priorityOptions
		});
	} catch (e) {
		if (e instanceof EditError)
			return json({ message: e.message, problems: e.problems }, { status: e.status });
		throw e;
	}
};

function finishOptions(v: unknown): FinishOptions | undefined {
	if (v === true) return { roll: NaN };
	if (!v || typeof v !== 'object') return undefined;
	const o = v as { roll?: unknown; lifestyleId?: unknown; ignoreProblems?: unknown };
	return {
		roll: Number(o.roll),
		ignoreProblems: o.ignoreProblems === true,
		lifestyleId: typeof o.lifestyleId === 'string' && o.lifestyleId ? o.lifestyleId : undefined
	};
}
