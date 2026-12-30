// SPDX-License-Identifier: GPL-3.0-or-later
// Characters: import, list and read. Every query is scoped to the owner unless the caller is an
// admin, or the GM of the campaign the character is in.
import { randomUUID } from 'node:crypto';
import { and, count, desc, eq, ilike, inArray, not, or, sql, type SQL } from 'drizzle-orm';
import { importChum5, ImportError, itemIds, RulesIndex, type ImportReport } from '@chummer/chum5';
import type { Character } from '@chummer/engine';
import { characterStamp, timeStamp } from '#lib/campaign-dates.ts';
import { isNpc, runBy } from './campaign-access.ts';
import { notHiddenFrom, wantsSpoilers } from './spoilers.ts';
import * as schema from './db/schema.ts';
import { recordVersion } from './history.ts';
import { addCharacterNotes, copyCharacterNotes, withoutNotes } from './notes.ts';
import { storePortraits } from './portraits.ts';
import { characterSize, QuotaError, requireRoom } from './quota.ts';
import { compileRulesetById, getRuleset, loadBundle } from './rules/rulesets.ts';
import type { PackStorage } from './rules/storage.ts';
import type { AppDb } from './users.ts';

export type CharacterRow = typeof schema.characters.$inferSelect;

/** Who is asking: characters are private to their owner and their campaign's GM; admins see all. */
export interface Viewer {
	id: string;
	role?: string | null;
}

const isAdmin = (v: Viewer) => v.role === 'admin';

/** For pages that show several characters: one that cannot be worked out must not break them. */
export const logBroken = (id: string, e: unknown) =>
	console.error(`Character ${id} could not be worked out`, e);

/**
 * Largest character document, as JSON. The largest sample character takes 90 KB. Working one out
 * blocks the process for everyone, for longer the larger it is.
 */
export const MAX_CHARACTER_BYTES = 1024 * 1024;
export const TOO_LARGE = 'The character is too large: there is more on it than the app can handle.';

/** Largest file accepted; the biggest sample character is about 3 MB. */
export const MAX_IMPORT_BYTES = 20 * 1024 * 1024;
/** Most files in one import. */
export const MAX_IMPORT_FILES = 30;

/** Why nothing could be imported, in words for the user. */
export class ImportRefused extends Error {}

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
	opts: {
		owner: Viewer;
		rulesetId: string;
		files: ImportFile[];
		quota?: number;
		/** They become NPCs, which get a folder of notes only when the file has some. */
		npcs?: boolean;
	}
): Promise<ImportOutcome[]> {
	if (opts.files.length > MAX_IMPORT_FILES)
		throw new ImportRefused(`Import up to ${MAX_IMPORT_FILES} files at a time.`);
	const ruleset = await getRuleset(db, opts.rulesetId);
	if (!ruleset) throw new ImportRefused('Pick a ruleset.');
	const compiled = await compileRulesetById(db, storage, ruleset.id);
	const bundle = await loadBundle(db, compiled.hash);
	if (!bundle) throw new ImportRefused('The ruleset could not be loaded.');
	const rules = new RulesIndex(bundle);

	const out: ImportOutcome[] = [];
	for (const file of opts.files) {
		// Reading a file blocks the process, so let other requests in between files.
		await new Promise((done) => setImmediate(done));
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
		if (JSON.stringify(result.character).length > MAX_CHARACTER_BYTES) {
			out.push({ ok: false, fileName: file.name, error: TOO_LARGE });
			continue;
		}
		try {
			// The document is about the size of the file's text; its portraits come on top.
			const portraits = result.mugshots.images.reduce((n, m) => n + m.length * 0.75, 0);
			await requireRoom(db, opts.owner.id, file.bytes.byteLength + portraits, opts.quota);
		} catch (e) {
			if (!(e instanceof QuotaError)) throw e;
			out.push({ ok: false, fileName: file.name, error: e.message });
			continue;
		}
		const { notes, gameNotes } = result.character.identity;
		const c = withoutNotes(result.character);
		const id = randomUUID();
		const name = displayName(c, file.name);
		try {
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
				await recordVersion(tx, {
					characterId: id,
					version: 1,
					doc: c,
					rulesetId: ruleset.id,
					actorId: opts.owner.id,
					kind: 'import',
					summary: `Imported from ${file.name}.`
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
				if (!opts.npcs || notes.trim() || gameNotes.trim())
					await addCharacterNotes(tx, {
						ownerId: opts.owner.id,
						characterId: id,
						name,
						notes,
						gameNotes
					});
				await tx.insert(schema.auditLog).values({
					actorId: opts.owner.id,
					action: 'character.import',
					targetType: 'character',
					targetId: id,
					details: { fileName: file.name, unmatched: result.report.unmatched.length }
				});
			});
		} catch (e) {
			// Such as characters that the database does not take. Its own message has the whole file in it.
			console.error('An imported character could not be saved', (e as Error).cause ?? e);
			const error = 'The character could not be saved. The file may be damaged.';
			out.push({ ok: false, fileName: file.name, error });
			continue;
		}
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
	tags: string[];
	/** The main portrait's id, for a thumbnail. */
	portraitId: string | null;
}

/**
 * Characters the viewer may open, newest first, optionally filtered by name or metatype. NPCs are
 * left out, except for an admin who lists everyone's: they are on their campaign's GM screen. That
 * admin gets the hidden ones of other GMs only after asking for spoilers (spoilers.ts). The
 * list is also what the GM of another campaign can link the owner's character to, and that GM may
 * be a player in this one.
 */
export async function listCharacters(
	db: AppDb,
	viewer: Viewer,
	opts: { search?: string; allUsers?: boolean; ownerId?: string; tag?: string; limit?: number } = {}
): Promise<CharacterListItem[]> {
	const where: SQL[] = [];
	if (!(isAdmin(viewer) && opts.allUsers))
		where.push(eq(schema.characters.ownerId, viewer.id), not(isNpc(db)));
	else {
		if (opts.ownerId) where.push(eq(schema.characters.ownerId, opts.ownerId));
		if (!(await wantsSpoilers(db, viewer))) where.push(notHiddenFrom(db, viewer));
	}
	const q = opts.search?.trim();
	if (q) {
		const like = `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
		where.push(or(ilike(schema.characters.name, like), ilike(schema.characters.metatype, like))!);
	}
	const tag = opts.tag?.trim();
	if (tag) where.push(sql`${schema.characters.tags} @> ${JSON.stringify([tag])}::jsonb`);
	const found = db
		.select({
			id: schema.characters.id,
			name: schema.characters.name,
			metatype: schema.characters.metatype,
			buildMethod: schema.characters.buildMethod,
			career: schema.characters.career,
			updatedAt: schema.characters.updatedAt,
			ownerId: schema.characters.ownerId,
			ownerName: schema.user.username,
			rulesetName: schema.rulesets.name,
			tags: schema.characters.tags
		})
		.from(schema.characters)
		.leftJoin(schema.user, eq(schema.user.id, schema.characters.ownerId))
		.leftJoin(schema.rulesets, eq(schema.rulesets.id, schema.characters.rulesetId))
		.where(where.length ? and(...where) : undefined)
		.orderBy(desc(schema.characters.updatedAt));
	const rows = await (opts.limit ? found.limit(opts.limit) : found);
	const portraits = rows.length
		? await db
				.select({
					id: schema.characterPortraits.id,
					characterId: schema.characterPortraits.characterId
				})
				.from(schema.characterPortraits)
				.where(
					and(
						eq(schema.characterPortraits.main, true),
						inArray(
							schema.characterPortraits.characterId,
							rows.map((r) => r.id)
						)
					)
				)
		: [];
	const main = new Map(portraits.map((p) => [p.characterId, p.id]));
	return rows.map((r) => ({ ...r, portraitId: main.get(r.id) ?? null }));
}

/** Most tags a character may have, and the longest tag. */
export const MAX_TAGS = 20;
export const MAX_TAG_LENGTH = 40;

/** Trimmed, de-duplicated tags, cut to the limits. */
export function cleanTags(tags: readonly string[]): string[] {
	const out: string[] = [];
	for (const raw of tags) {
		const t = raw.trim().replace(/\s+/g, ' ').slice(0, MAX_TAG_LENGTH);
		if (t && !out.some((x) => x.toLowerCase() === t.toLowerCase())) out.push(t);
	}
	return out.slice(0, MAX_TAGS);
}

/** Set a character's tags. Returns the tags kept, or undefined if the character is not found. */
export async function setTags(
	db: AppDb,
	viewer: Viewer,
	id: string,
	tags: readonly string[]
): Promise<string[] | undefined> {
	if (!(await getOwnCharacter(db, viewer, id))) return undefined;
	const clean = cleanTags(tags);
	await db.update(schema.characters).set({ tags: clean }).where(eq(schema.characters.id, id));
	return clean;
}

/** Every tag on the viewer's own characters, NPCs aside, sorted. */
export async function listTags(db: AppDb, viewer: Viewer): Promise<string[]> {
	const rows = await db
		.select({ tags: schema.characters.tags })
		.from(schema.characters)
		.where(and(eq(schema.characters.ownerId, viewer.id), not(isNpc(db))));
	return [...new Set(rows.flatMap((r) => r.tags))].sort((a, b) => a.localeCompare(b));
}

/**
 * Copy a character, with its portraits and import record (which keeps the improvements Chummer
 * saved), for the viewer. The copy's name gets " (copy)". Returns the new id.
 */
export async function duplicateCharacter(
	db: AppDb,
	viewer: Viewer,
	id: string,
	quota?: number,
	/** For an NPC: whose copy it is and what it is called. It starts unhurt, with all its Edge. */
	npc?: { ownerId: string; name: string }
): Promise<string | undefined> {
	const row = await getOwnCharacter(db, viewer, id);
	if (!row) return undefined;
	const ownerId = npc?.ownerId ?? viewer.id;
	const name = npc?.name ?? `${row.name} (copy)`;
	await requireRoom(db, ownerId, await characterSize(db, id), quota);
	const doc = structuredClone(row.doc) as Character;
	if (npc) {
		// Characters go by their alias, if they have one.
		doc.identity[doc.identity.alias.trim() ? 'alias' : 'name'] = name;
		doc.condition = { ...doc.condition, physical: 0, stun: 0, edge: 0 };
		delete doc.stayingAt;
	} else if (doc.identity?.name) doc.identity.name = `${doc.identity.name} (copy)`;
	else if (doc.identity?.alias) doc.identity.alias = `${doc.identity.alias} (copy)`;
	const newId = randomUUID();
	await db.transaction(async (tx) => {
		await tx.insert(schema.characters).values({
			id: newId,
			ownerId,
			rulesetId: row.rulesetId,
			name,
			metatype: row.metatype,
			buildMethod: row.buildMethod,
			career: row.career,
			tags: row.tags,
			doc,
			npcStats: row.npcStats,
			schemaVersion: row.schemaVersion
		});
		await recordVersion(tx, {
			characterId: newId,
			version: 1,
			doc,
			rulesetId: row.rulesetId,
			actorId: viewer.id,
			kind: 'copy',
			summary: `Copied from ${row.name}.`
		});
		const imports = await tx
			.select()
			.from(schema.characterImports)
			.where(eq(schema.characterImports.characterId, id));
		for (const imp of imports)
			await tx
				.insert(schema.characterImports)
				.values({ ...imp, id: randomUUID(), characterId: newId });
		const portraits = await tx
			.select()
			.from(schema.characterPortraits)
			.where(eq(schema.characterPortraits.characterId, id));
		for (const p of portraits)
			await tx
				.insert(schema.characterPortraits)
				.values({ ...p, id: randomUUID(), characterId: newId, createdAt: new Date() });
		// Notes are their owner's alone, so an admin's copy of someone else's character has none.
		if (row.ownerId === viewer.id && ownerId === viewer.id)
			await copyCharacterNotes(tx, { ownerId, from: id, to: newId, name });
		await tx.insert(schema.auditLog).values({
			actorId: viewer.id,
			action: 'character.duplicate',
			targetType: 'character',
			targetId: newId,
			details: { from: id, name: row.name }
		});
	});
	return newId;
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
		.from(schema.characters)
		.where((await wantsSpoilers(db, viewer)) ? undefined : notHiddenFrom(db, viewer));
	const [users] = await db.select({ n: count() }).from(schema.user);
	return { ...row, users: users.n };
}

/**
 * One character, if the viewer may read and edit it: its owner, its campaign's GM or an admin. An
 * admin gets the hidden NPCs of other GMs only after asking for spoilers (spoilers.ts).
 */
export async function getCharacter(
	db: AppDb,
	viewer: Viewer,
	id: string
): Promise<CharacterRow | undefined> {
	const [row] = await db
		.select()
		.from(schema.characters)
		.where(and(eq(schema.characters.id, id), await mayEdit(db, viewer)));
	return row;
}

/** A condition on characters: those the viewer may open and edit. */
async function mayEdit(db: AppDb, viewer: Viewer): Promise<SQL | undefined> {
	if (isAdmin(viewer))
		return (await wantsSpoilers(db, viewer)) ? undefined : notHiddenFrom(db, viewer);
	return or(eq(schema.characters.ownerId, viewer.id), runBy(db, viewer.id));
}

/** Changes with a character and its time in a campaign. Undefined for those who may not open it. */
export async function characterVersion(
	db: AppDb,
	viewer: Viewer,
	id: string,
	/** For the sheet: also changes with the Overwatch Score, if the viewer sees it. */
	score?: (row: CharacterRow) => Promise<number | null>
): Promise<string | undefined> {
	const members = schema.campaignCharacters;
	const [row] = await db
		.select({
			version: schema.characters.version,
			today: schema.campaigns.today,
			revision: members.revision
		})
		.from(schema.characters)
		.leftJoin(
			members,
			and(eq(members.characterId, schema.characters.id), eq(members.status, 'member'))
		)
		.leftJoin(schema.campaigns, eq(schema.campaigns.id, members.campaignId))
		.where(and(eq(schema.characters.id, id), await mayEdit(db, viewer)));
	if (!row) return undefined;
	const character = score && (await getCharacter(db, viewer, id));
	return characterStamp(
		row.version,
		row.today === null ? '' : timeStamp(row.today, row.revision ?? 0),
		character && (await score(character))
	);
}

/** Whether the viewer may delete, copy, export, tag or share a character. A GM may not. */
export const ownsCharacter = (viewer: Viewer, row: Pick<CharacterRow, 'ownerId'>) =>
	isAdmin(viewer) || row.ownerId === viewer.id;

/** The username of a character's owner. */
export async function ownerName(db: AppDb, row: Pick<CharacterRow, 'ownerId'>) {
	const [owner] = await db
		.select({ name: schema.user.username })
		.from(schema.user)
		.where(eq(schema.user.id, row.ownerId));
	return owner?.name ?? null;
}

/** One character, if the viewer owns it or is an admin. */
export async function getOwnCharacter(
	db: AppDb,
	viewer: Viewer,
	id: string
): Promise<CharacterRow | undefined> {
	const row = await getCharacter(db, viewer, id);
	return row && ownsCharacter(viewer, row) ? row : undefined;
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
	const row = await getOwnCharacter(db, viewer, id);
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
