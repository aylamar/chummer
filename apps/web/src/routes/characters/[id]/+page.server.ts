// SPDX-License-Identifier: GPL-3.0-or-later
import { error, fail, redirect } from '@sveltejs/kit';
import { deleteCharacter, getCharacter, getCharacterImport } from '#lib/server/characters.ts';
import { db } from '#lib/server/db/index.ts';
import { requireUser } from '#lib/server/guards.ts';
import { packStorage } from '#lib/server/rules/index.ts';
import {
	createShare,
	listShares,
	revokeShare,
	setDamage,
	sheetFor,
	type DamageTrack
} from '#lib/server/sheets.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
	const me = requireUser(locals.user);
	const row = await getCharacter(db, me, params.id);
	if (!row) error(404, 'Character not found');
	const [sheet, imp, shares] = await Promise.all([
		sheetFor(db, packStorage, row),
		getCharacterImport(db, me, row.id),
		listShares(db, me, row.id)
	]);
	return {
		character: {
			id: row.id,
			name: row.name,
			metatype: row.metatype,
			buildMethod: row.buildMethod,
			career: row.career,
			mine: row.ownerId === me.id
		},
		sheet,
		imported: imp ? { fileName: imp.fileName, unmatched: imp.report.unmatched.length } : null,
		shares: shares.map((s) => ({ id: s.id, token: s.token, createdAt: s.createdAt }))
	};
};

export const actions: Actions = {
	damage: async ({ locals, params, request }) => {
		const me = requireUser(locals.user);
		const form = await request.formData();
		const track = form.get('track');
		if (track !== 'physical' && track !== 'stun' && track !== 'edge')
			return fail(400, { message: 'Unknown monitor.' });
		const row = await getCharacter(db, me, params.id);
		if (!row) error(404, 'Character not found');
		const sheet = await sheetFor(db, packStorage, row);
		const max =
			track === 'physical'
				? sheet.derived.physicalCM + sheet.derived.cmOverflow
				: track === 'stun'
					? sheet.derived.stunCM
					: (sheet.attributes.find((a) => a.abbrev === 'EDG')?.totalValue ?? 0);
		const value = Number(form.get('value'));
		await setDamage(db, me, row.id, track satisfies DamageTrack, value, max);
		return { ok: true };
	},
	share: async ({ locals, params }) => {
		const me = requireUser(locals.user);
		if (!(await createShare(db, me, params.id))) error(404, 'Character not found');
		return { shared: true };
	},
	unshare: async ({ locals, params, request }) => {
		const me = requireUser(locals.user);
		const form = await request.formData();
		await revokeShare(db, me, params.id, (form.get('share') as string | null) ?? '');
		return { unshared: true };
	},
	delete: async ({ locals, params }) => {
		const me = requireUser(locals.user);
		if (!(await deleteCharacter(db, me, params.id))) error(404, 'Character not found');
		redirect(303, '/characters');
	}
};
