// SPDX-License-Identifier: GPL-3.0-or-later
// ShareOptions of ?kind=note|folder&id=: who it can be shared with, and how it is.
import { db } from '#lib/server/db/index.ts';
import { noteAnswer } from '#lib/server/note-api.ts';
import { shareOptions } from '#lib/server/note-shares.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ locals, url }) =>
	noteAnswer(locals.user, (me) =>
		shareOptions(db, me, {
			kind: url.searchParams.get('kind') === 'folder' ? 'folder' : 'note',
			id: url.searchParams.get('id') ?? ''
		})
	);
