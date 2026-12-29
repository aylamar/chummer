// SPDX-License-Identifier: GPL-3.0-or-later
import { error, json } from '@sveltejs/kit';
import type { Viewer } from './characters.ts';
import { NoteError } from './note-error.ts';
import { QuotaError } from './quota.ts';

/** Answer a notes request with JSON; a refusal comes as { message } with its status. */
export async function noteAnswer(user: Viewer | undefined, run: (me: Viewer) => Promise<object>) {
	if (!user) error(401, 'Sign in first');
	try {
		return json(await run(user));
	} catch (e) {
		if (e instanceof NoteError) return json({ message: e.message }, { status: e.status });
		if (e instanceof QuotaError) return json({ message: e.message }, { status: 400 });
		throw e;
	}
}
