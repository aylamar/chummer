// SPDX-License-Identifier: GPL-3.0-or-later
import { knownBooks } from '#lib/server/books.ts';
import { db } from '#lib/server/db/index.ts';
import { requireUser } from '#lib/server/guards.ts';
import { packStorage } from '#lib/server/rules/index.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	requireUser(locals.user);
	return { known: await knownBooks(db, packStorage) };
};
