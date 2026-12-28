// SPDX-License-Identifier: GPL-3.0-or-later
import { fail } from '@sveltejs/kit';
import { moveAndDeleteRuleset } from '#lib/server/change-ruleset.ts';
import { db } from '#lib/server/db/index.ts';
import { EditError } from '#lib/server/edit.ts';
import { requireAdmin } from '#lib/server/guards.ts';
import { packStorage } from '#lib/server/rules/index.ts';
import { deletePack, importPackUpload, listPacks } from '#lib/server/rules/packs.ts';
import {
	BUILD_METHODS,
	compileRulesetById,
	createRuleset,
	deleteRuleset,
	getCompileReport,
	getRuleset,
	listRulesets,
	rulesetUsers,
	settingsFileOf,
	updateRuleset,
	type BuildMethod
} from '#lib/server/rules/rulesets.ts';
import { booksIn, draftFromSettings } from '#lib/server/rules/settings-import.ts';
import { storageQuota } from '#lib/server/storage-quota.ts';
import { logAudit } from '#lib/server/users.ts';
import type { Actions, PageServerLoad } from './$types';

const field = (v: FormDataEntryValue | null) => (typeof v === 'string' ? v : '');

/** Book list of a base pack, read from its books.xml. */
async function booksOf(packId: string) {
	try {
		return booksIn((await packStorage.read(packId))['books.xml'] ?? '');
	} catch {
		return [];
	}
}

export const load: PageServerLoad = async ({ locals }) => {
	requireAdmin(locals.user);
	const packs = await listPacks(db);
	const rulesets = await listRulesets(db);
	const users = await rulesetUsers(db);
	const reports = await Promise.all(
		rulesets.map(async (r) => {
			if (!r.compiledHash) return null;
			const rep = await getCompileReport(db, r.compiledHash);
			if (!rep) return null;
			return {
				records: rep.files.reduce((n, f) => n + f.records, 0),
				parseErrors: rep.files.filter((f) => f.parseError).map((f) => `${f.file}: ${f.parseError}`),
				unmatched: rep.files.flatMap((f) =>
					f.mergeIssues.map((i) => `${i.file}: ${i.kind} ${i.target}`)
				),
				orphans: rep.orphanCustomFiles,
				customParseErrors: rep.customParseErrors.map((e) => `${e.file}: ${e.message}`),
				ignoredSettings: (rep.ignoredSettings ?? []).map(
					(s) => `${s.option}: ${s.value} (Standard: ${s.standard})`
				)
			};
		})
	);
	const base = packs.find((p) => p.kind === 'base');
	return {
		packs: packs.map((p) => ({
			id: p.id,
			kind: p.kind,
			name: p.name,
			version: p.version,
			description: p.description,
			fileCount: p.fileCount,
			uploadedAt: p.uploadedAt
		})),
		rulesets: rulesets.map(({ options, ...r }, i) => ({
			...r,
			settingsFileName: settingsFileOf({ options })?.fileName ?? null,
			users: users(r.id),
			report: reports[i]
		})),
		books: base ? await booksOf(base.id) : [],
		buildMethods: BUILD_METHODS
	};
};

/** The settings file fields: a new file, "remove", or nothing to keep what the ruleset has. */
function settingsInput(form: FormData) {
	const xml = field(form.get('settingsXml'));
	if (xml) return { fileName: field(form.get('settingsFileName')), xml };
	return form.get('removeSettings') === 'on' ? null : undefined;
}

function rulesetInput(form: FormData) {
	return {
		settingsFile: settingsInput(form),
		name: field(form.get('name')),
		description: field(form.get('description')) || null,
		basePackId: field(form.get('basePackId')),
		customPackIds: form.getAll('customPackIds').map(field).filter(Boolean),
		enabledBooks: form.getAll('books').map(field).filter(Boolean),
		defaultBuildMethod: (field(form.get('defaultBuildMethod')) || 'Priority') as BuildMethod,
		// Unticked leaves the flag alone, so the first ruleset still becomes the default.
		isDefault: form.get('isDefault') === 'on' ? true : undefined
	};
}

export const actions: Actions = {
	upload: async ({ request, locals }) => {
		const me = requireAdmin(locals.user);
		const form = await request.formData();
		const file = form.get('file');
		if (!(file instanceof File) || file.size === 0)
			return fail(400, { action: 'upload', message: 'Choose a zip file to upload.' });
		try {
			const r = await importPackUpload(db, packStorage, {
				bytes: new Uint8Array(await file.arrayBuffer()),
				fileName: file.name,
				uploadedBy: me.id
			});
			for (const p of r.added)
				await logAudit(db, {
					actorId: me.id,
					action: 'admin.pack.upload',
					targetType: 'pack',
					targetId: p.id,
					details: { name: p.name, kind: p.kind }
				});
			const parts = [
				...r.added.map(
					(p) => `Added ${p.kind === 'base' ? 'base data' : 'custom pack'} "${p.name}".`
				),
				...r.existing.map((p) => `"${p.name}" was already uploaded.`)
			];
			return { action: 'upload', ok: true, message: parts.join(' ') };
		} catch (e) {
			return fail(400, { action: 'upload', message: (e as Error).message });
		}
	},
	deletePack: async ({ request, locals }) => {
		const me = requireAdmin(locals.user);
		const id = field((await request.formData()).get('id'));
		const problem = await deletePack(db, packStorage, id);
		if (problem) return fail(400, { action: 'deletePack', message: problem });
		await logAudit(db, {
			actorId: me.id,
			action: 'admin.pack.delete',
			targetType: 'pack',
			targetId: id
		});
		return { action: 'deletePack', ok: true, message: 'Pack deleted.' };
	},
	readSettings: async ({ request, locals }) => {
		requireAdmin(locals.user);
		const file = (await request.formData()).get('settings');
		if (!(file instanceof File) || file.size === 0)
			return fail(400, { action: 'readSettings', message: 'Choose a settings file.' });
		try {
			const draft = await draftFromSettings(db, packStorage, {
				fileName: file.name,
				bytes: new Uint8Array(await file.arrayBuffer())
			});
			return { action: 'readSettings', ok: true, draft };
		} catch (e) {
			return fail(400, { action: 'readSettings', message: (e as Error).message });
		}
	},
	saveRuleset: async ({ request, locals }) => {
		const me = requireAdmin(locals.user);
		const form = await request.formData();
		const id = field(form.get('id'));
		try {
			const input = rulesetInput(form);
			const r = id ? await updateRuleset(db, id, input) : await createRuleset(db, input);
			const c = await compileRulesetById(db, packStorage, r.id);
			await logAudit(db, {
				actorId: me.id,
				action: id ? 'admin.ruleset.update' : 'admin.ruleset.create',
				targetType: 'ruleset',
				targetId: r.id
			});
			const issues = c.report.files.filter((f) => f.parseError || f.mergeIssues.length).length;
			return {
				action: 'saveRuleset',
				ok: true,
				message: `Saved and compiled "${r.name}"${issues ? ` (${issues} files have notes in the report)` : ''}.`
			};
		} catch (e) {
			return fail(400, { action: 'saveRuleset', message: (e as Error).message });
		}
	},
	compile: async ({ request, locals }) => {
		requireAdmin(locals.user);
		const id = field((await request.formData()).get('id'));
		try {
			const c = await compileRulesetById(db, packStorage, id);
			return {
				action: 'compile',
				ok: true,
				message: c.cached ? 'Already up to date.' : 'Compiled.'
			};
		} catch (e) {
			return fail(400, { action: 'compile', message: (e as Error).message });
		}
	},
	deleteRuleset: async ({ request, locals }) => {
		const me = requireAdmin(locals.user);
		const form = await request.formData();
		const id = field(form.get('id'));
		const moveTo = field(form.get('moveTo'));
		const [old, target] = [await getRuleset(db, id), await getRuleset(db, moveTo)];
		let moved = 0;
		try {
			if (moveTo)
				moved = await moveAndDeleteRuleset(db, packStorage, me, id, {
					moveTo,
					quota: storageQuota()
				});
			else await deleteRuleset(db, id);
		} catch (e) {
			if (!(e instanceof EditError)) throw e;
			return fail(e.status, { action: 'deleteRuleset', message: e.message });
		}
		await logAudit(db, {
			actorId: me.id,
			action: 'admin.ruleset.delete',
			targetType: 'ruleset',
			targetId: id,
			details: { name: old?.name ?? null, ...(target ? { movedTo: target.name, moved } : {}) }
		});
		const what = moved === 1 ? '1 character' : `${moved} characters`;
		return {
			action: 'deleteRuleset',
			ok: true,
			message: target ? `Ruleset deleted. Moved ${what} to ${target.name}.` : 'Ruleset deleted.'
		};
	}
};
