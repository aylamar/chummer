// SPDX-License-Identifier: GPL-3.0-or-later
// Characters: import, list and read. Every query is scoped to the owner unless the caller is an
// admin.
import { randomUUID } from 'node:crypto';
import { and, count, desc, eq, ilike, or, sql, type SQL } from 'drizzle-orm';
import { importChum5, ImportError, RulesIndex, type ImportReport } from '@chummer/chum5';
import type { Character } from '@chummer/engine';
import * as schema from './db/schema.ts';
import { storePortraits } from './portraits.ts';
import { compileRulesetById, getRuleset, loadBundle } from './rules/rulesets.ts';
import type { PackStorage } from './rules/storage.ts';
import type { AppDb } from './users.ts';

export type CharacterRow = typeof schema.characters.$inferSelect;

/** Who is asking: characters are private to their owner, admins see all. */
export interface Viewer {
	id: string;
	role?: string | null;
}

const isAdmin = (v: Viewer) => v.role === 'admin';

/** Largest file accepted; the biggest sample character is about 3 MB. */
export const MAX_IMPORT_BYTES = 20 * 1024 * 1024;

export interface ImportFile {
	name: string;
	bytes: Uint8Array;
}

export type ImportOutcome =
	| { ok: true; fileName: string; id: string; name: string; report: ImportReport }
	| { ok: false; fileName: string; error: string };

const displayName = (c: Character, fallback: string) =>
	c.identity.alias.trim() || c.identity.name.trim() || fallback.replace(/\.chum5(lz)?$/i, '');

/**
 * Import one or more .chum5 / .chum5lz files for a user, linking them to a ruleset. Each file is
 * imported on its own: one bad file does not stop the rest.
 */
export async function importCharacters(
	db: AppDb,
	storage: PackStorage,
	opts: { owner: Viewer; rulesetId: string; files: ImportFile[] }
): Promise<ImportOutcome[]> {
	const ruleset = await getRuleset(db, opts.rulesetId);
	if (!ruleset) throw new Error('Pick a ruleset.');
	const compiled = await compileRulesetById(db, storage, ruleset.id);
	const bundle = await loadBundle(db, compiled.hash);
	if (!bundle) throw new Error('The ruleset could not be loaded.');
	const rules = new RulesIndex(bundle);

	const out: ImportOutcome[] = [];
	for (const file of opts.files) {
		if (file.bytes.byteLength > MAX_IMPORT_BYTES) {
			out.push({ ok: false, fileName: file.name, error: 'The file is too large.' });
			continue;
		}
		let result;
		try {
			result = importChum5(file.bytes, { rules, fileName: file.name });
		} catch (e) {
			const error =
				e instanceof ImportError ? e.message : 'The file could not be read as a character.';
			out.push({ ok: false, fileName: file.name, error });
			continue;
		}
		const c = result.character;
		const id = randomUUID();
		const name = displayName(c, file.name);
		await db.transaction(async (tx) => {
			await tx.insert(schema.characters).values({
				id,
				ownerId: opts.owner.id,
				rulesetId: ruleset.id,
				name,
				metatype: c.metatype.metavariant?.name ?? c.metatype.name,
				buildMethod: c.buildMethod,
				career: c.created,
				doc: c,
				schemaVersion: c.schemaVersion
			});
			await tx.insert(schema.characterImports).values({
				id: randomUUID(),
				characterId: id,
				fileName: file.name,
				file: Buffer.from(file.bytes),
				appVersion: result.report.appVersion || null,
				// The item ids at import tell later edits which items are new (see improvementsFor).
				report: { ...result.report, itemIds: [...itemIds(c)] },
				savedImprovements: result.savedImprovements
			});
			await tx.insert(schema.auditLog).values({
				actorId: opts.owner.id,
				action: 'character.import',
				targetType: 'character',
				targetId: id,
				details: { fileName: file.name, unmatched: result.report.unmatched.length }
			});
		});
		const { images, main } = result.mugshots;
		if (images.length)
			await storePortraits(
				db,
				id,
				images.map((m) => new Uint8Array(Buffer.from(m, 'base64'))),
				main
			);
		out.push({ ok: true, fileName: file.name, id, name, report: result.report });
	}
	return out;
}

/** Every instance id in a character document, lower case. */
export function itemIds(doc: unknown): Set<string> {
	const ids = new Set<string>();
	const walk = (v: unknown) => {
		if (Array.isArray(v)) for (const x of v) walk(x);
		else if (v && typeof v === 'object') {
			const id = (v as { id?: unknown }).id;
			if (typeof id === 'string') ids.add(id.toLowerCase());
			for (const x of Object.values(v)) walk(x);
		}
	};
	walk(doc);
	return ids;
}

export interface CharacterListItem {
	id: string;
	name: string;
	metatype: string;
	buildMethod: string;
	career: boolean;
	updatedAt: Date;
	ownerId: string;
	ownerName: string | null;
	rulesetName: string | null;
}

/** Characters the viewer may open, newest first, optionally filtered by name or metatype. */
export async function listCharacters(
	db: AppDb,
	viewer: Viewer,
	opts: { search?: string; allUsers?: boolean; ownerId?: string } = {}
): Promise<CharacterListItem[]> {
	const where: SQL[] = [];
	if (!(isAdmin(viewer) && opts.allUsers)) where.push(eq(schema.characters.ownerId, viewer.id));
	else if (opts.ownerId) where.push(eq(schema.characters.ownerId, opts.ownerId));
	const q = opts.search?.trim();
	if (q) {
		const like = `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
		where.push(or(ilike(schema.characters.name, like), ilike(schema.characters.metatype, like))!);
	}
	return db
		.select({
			id: schema.characters.id,
			name: schema.characters.name,
			metatype: schema.characters.metatype,
			buildMethod: schema.characters.buildMethod,
			career: schema.characters.career,
			updatedAt: schema.characters.updatedAt,
			ownerId: schema.characters.ownerId,
			ownerName: schema.user.username,
			rulesetName: schema.rulesets.name
		})
		.from(schema.characters)
		.leftJoin(schema.user, eq(schema.user.id, schema.characters.ownerId))
		.leftJoin(schema.rulesets, eq(schema.rulesets.id, schema.characters.rulesetId))
		.where(where.length ? and(...where) : undefined)
		.orderBy(desc(schema.characters.updatedAt));
}

/** Counts for the admin overview. Admins only. */
export async function characterStats(db: AppDb, viewer: Viewer) {
	if (!isAdmin(viewer)) throw new Error('Admins only');
	const [row] = await db
		.select({
			characters: count(),
			career: sql<number>`count(*) filter (where ${schema.characters.career})`.mapWith(Number),
			owners: sql<number>`count(distinct ${schema.characters.ownerId})`.mapWith(Number)
		})
		.from(schema.characters);
	const [users] = await db.select({ n: count() }).from(schema.user);
	return { ...row, users: users.n };
}

/** One character, if the viewer owns it or is an admin. */
export async function getCharacter(
	db: AppDb,
	viewer: Viewer,
	id: string
): Promise<CharacterRow | undefined> {
	const scope = isAdmin(viewer)
		? eq(schema.characters.id, id)
		: and(eq(schema.characters.id, id), eq(schema.characters.ownerId, viewer.id));
	const [row] = await db.select().from(schema.characters).where(scope);
	return row;
}

/** The latest import of a character the viewer may open: file name, version and report. */
export async function getCharacterImport(db: AppDb, viewer: Viewer, characterId: string) {
	if (!(await getCharacter(db, viewer, characterId))) return undefined;
	const [row] = await db
		.select({
			fileName: schema.characterImports.fileName,
			appVersion: schema.characterImports.appVersion,
			report: schema.characterImports.report,
			importedAt: schema.characterImports.importedAt
		})
		.from(schema.characterImports)
		.where(eq(schema.characterImports.characterId, characterId))
		.orderBy(desc(schema.characterImports.importedAt))
		.limit(1);
	return row ? { ...row, report: row.report as ImportReport } : undefined;
}

/** Delete a character the viewer owns (or any, for an admin). Returns whether one was deleted. */
export async function deleteCharacter(db: AppDb, viewer: Viewer, id: string): Promise<boolean> {
	const row = await getCharacter(db, viewer, id);
	if (!row) return false;
	await db.delete(schema.characters).where(eq(schema.characters.id, id));
	await db.insert(schema.auditLog).values({
		actorId: viewer.id,
		action: 'character.delete',
		targetType: 'character',
		targetId: id,
		details: { name: row.name }
	});
	return true;
}
