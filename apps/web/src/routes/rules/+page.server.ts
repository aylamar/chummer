// SPDX-License-Identifier: GPL-3.0-or-later
import { db } from '#lib/server/db/index.ts';
import { requireUser } from '#lib/server/guards.ts';
import { listRulesets } from '#lib/server/rules/rulesets.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	requireUser(locals.user);
	const rulesets = (await listRulesets(db)).map((r) => ({
		id: r.id,
		name: r.name,
		isDefault: r.isDefault,
		compiledHash: r.compiledHash
	}));
	return { rulesets };
};
