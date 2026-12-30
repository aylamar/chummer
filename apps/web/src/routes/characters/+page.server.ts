// SPDX-License-Identifier: GPL-3.0-or-later
import { fail } from '@sveltejs/kit';
import { wantsSpoilers } from '#lib/server/spoilers.ts';
import { npcCampaigns } from '#lib/server/campaign-npcs.ts';
import {
	importCharacters,
	ImportRefused,
	listCharacters,
	listTags,
	type ImportOutcome
} from '#lib/server/characters.ts';
import { db } from '#lib/server/db/index.ts';
import { requireUser } from '#lib/server/guards.ts';
import { packStorage } from '#lib/server/rules/index.ts';
import { listRulesets } from '#lib/server/rules/rulesets.ts';
import { storageQuota } from '#lib/server/storage-quota.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const me = requireUser(locals.user);
	const search = url.searchParams.get('q') ?? '';
	const tag = url.searchParams.get('tag') ?? '';
	const allUsers = me.role === 'admin' && url.searchParams.get('all') === '1';
	const rulesets = await listRulesets(db);
	return {
		search,
		allUsers,
		isAdmin: me.role === 'admin',
		/** Whether everyone's list leaves out hidden NPCs. */
		spoilerFree: allUsers && !(await wantsSpoilers(db, me)),
		tag,
		tags: await listTags(db, me),
		/** Their NPCs, which the list leaves out. */
		npcCampaigns: await npcCampaigns(db, me),
		characters: await listCharacters(db, me, { search, allUsers, tag }),
		rulesets: rulesets.map((r) => ({ id: r.id, name: r.name, isDefault: r.isDefault }))
	};
};

/** What the page shows after an import: one line per file. */
const summary = (o: ImportOutcome) =>
	o.ok
		? {
				ok: true as const,
				fileName: o.fileName,
				id: o.id,
				name: o.name,
				unmatched: o.report.unmatched.length,
				missingBooks: o.report.missingBooks
			}
		: { ok: false as const, fileName: o.fileName, error: o.error };

export const actions: Actions = {
	import: async ({ request, locals }) => {
		const me = requireUser(locals.user);
		const form = await request.formData();
		const rulesetId = form.get('rulesetId');
		const files = form.getAll('files').filter((f): f is File => f instanceof File && f.size > 0);
		if (!files.length) return fail(400, { message: 'Choose one or more .chum5 files.' });
		if (typeof rulesetId !== 'string' || !rulesetId)
			return fail(400, { message: 'Pick a ruleset.' });
		try {
			const results = await importCharacters(db, packStorage, {
				owner: me,
				quota: storageQuota(),
				rulesetId,
				files: await Promise.all(
					files.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }))
				)
			});
			return { results: results.map(summary) };
		} catch (e) {
			if (e instanceof ImportRefused) return fail(400, { message: e.message });
			throw e;
		}
	}
};
