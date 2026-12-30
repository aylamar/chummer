// SPDX-License-Identifier: GPL-3.0-or-later
// The history of a character: what each save changed, when and by whom, and the document it left
// behind, which undo and restore put back.
import { gunzipSync, gzipSync } from 'node:zlib';
import { and, desc, eq, lt, lte } from 'drizzle-orm';
import { parseCharacter, type Character } from '@chummer/engine';
import { diffCharacters, type ChangeGroup } from '#lib/rules/diff-characters.ts';
import type { HistoryDetail, HistoryPage } from '#lib/rules/history.ts';
import { getCharacter, type CharacterRow, type Viewer } from './characters.ts';
import * as schema from './db/schema.ts';
import { withoutNotes } from './notes.ts';
import type { AppDb } from './users.ts';

export type VersionKind =
	| 'create'
	| 'import'
	| 'copy'
	| 'edit'
	| 'damage'
	| 'finish'
	| 'undo'
	| 'restore'
	| 'ruleset'
	/** Pay and lifestyle costs of a campaign. */
	| 'time'
	/** Karma and nuyen given to several characters at once. */
	| 'award'
	/** The GM changed a contact of the campaign that the character has. */
	| 'contact'
	/** A save that nothing recorded, such as every one from before there was a history. */
	| 'unrecorded';

/** Most versions kept of one character; the oldest go first. */
export const MAX_VERSIONS = 1000;
/** Versions listed at a time. */
export const PAGE_SIZE = 50;
/** Damage and Edge taps this close together are one entry. */
const DAMAGE_GAP_MS = 5 * 60 * 1000;

const v = schema.characterVersions;
type VersionRow = typeof v.$inferSelect;

const pack = (doc: unknown) => gzipSync(JSON.stringify(doc));
/** Versions from before notes had a place of their own (notes.ts) still hold the owner's: left out. */
const unpack = (row: Pick<VersionRow, 'docGz'>): Character =>
	withoutNotes(parseCharacter(JSON.parse(gunzipSync(row.docGz).toString('utf8'))));

/** The latest version saved at or before number `version`. */
async function versionAt(
	db: AppDb,
	characterId: string,
	version: number
): Promise<VersionRow | undefined> {
	const [row] = await db
		.select()
		.from(v)
		.where(and(eq(v.characterId, characterId), lte(v.version, version)))
		.orderBy(desc(v.version))
		.limit(1);
	return row;
}

/** "Physical damage 0 to 3, Edge spent 1 to 2." */
function conditionSummary(from: Character['condition'], to: Character['condition']): string {
	const labels = { physical: 'Physical damage', stun: 'Stun damage', edge: 'Edge spent' } as const;
	const parts = (Object.keys(labels) as (keyof typeof labels)[])
		.filter((k) => from[k] !== to[k])
		.map((k) => `${labels[k]} ${from[k]} to ${to[k]}`);
	return parts.length ? `${parts.join(', ')}.` : 'Changed the damage and back.';
}

/**
 * Add a save to a character's history. Call it in the transaction that saved the character, after
 * the update, which locks the row.
 */
export async function recordVersion(
	tx: AppDb,
	save: {
		characterId: string;
		/** What was saved. */
		version: number;
		doc: Character;
		rulesetId: string | null;
		actorId: string;
		kind: VersionKind;
		/** Worked out from the document for damage. */
		summary?: string;
		restoredFrom?: Date;
		/** The character as it was before; leave out for a new one. */
		before?: CharacterRow;
	}
): Promise<void> {
	const { characterId, version, doc, rulesetId, actorId, kind, before } = save;
	let last = before && (await versionAt(tx, characterId, before.version));
	if (before && last?.version !== before.version) {
		// Saved without a record. Keep what it left, or this save could not be taken back.
		[last] = await tx
			.insert(v)
			.values({
				characterId,
				version: before.version,
				savedAt: before.updatedAt,
				kind: 'unrecorded',
				summary: last ? 'Changed the character.' : 'History starts here.',
				rulesetId: before.rulesetId,
				docGz: pack(before.doc)
			})
			.returning();
	}
	const entry = {
		characterId,
		version,
		actorId,
		kind,
		summary: (save.summary ?? '').slice(0, 500),
		restoredFrom: save.restoredFrom,
		rulesetId,
		docGz: pack(doc)
	};
	if (kind === 'damage' && last) {
		const now = new Date();
		const joins =
			last.kind === 'damage' &&
			last.actorId === actorId &&
			now.getTime() - last.savedAt.getTime() < DAMAGE_GAP_MS;
		const start = joins ? await versionAt(tx, characterId, last.version - 1) : last;
		if (start) entry.summary = conditionSummary(unpack(start).condition, doc.condition);
		if (joins && start) {
			await tx
				.update(v)
				.set({ ...entry, savedAt: now })
				.where(eq(v.id, last.id));
			return;
		}
	}
	await tx.insert(v).values(entry);
	const [oldest] = await tx
		.select({ version: v.version })
		.from(v)
		.where(eq(v.characterId, characterId))
		.orderBy(desc(v.version))
		.offset(MAX_VERSIONS)
		.limit(1);
	if (oldest)
		await tx.delete(v).where(and(eq(v.characterId, characterId), lte(v.version, oldest.version)));
}

/** What undo puts back: the version before `version`, when that was an ordinary edit. */
export async function versionToUndo(db: AppDb, characterId: string, version: number) {
	const last = await versionAt(db, characterId, version);
	if (last?.version !== version || last.kind !== 'edit') return undefined;
	const earlier = await versionAt(db, characterId, version - 1);
	return earlier && { doc: unpack(earlier), rulesetId: earlier.rulesetId, undone: last.summary };
}

/** What restore puts back: exactly the version asked for. */
export async function versionToRestore(db: AppDb, characterId: string, version: number) {
	const row = Number.isSafeInteger(version) ? await versionAt(db, characterId, version) : undefined;
	if (row?.version !== version) return undefined;
	return { doc: unpack(row), rulesetId: row.rulesetId, savedAt: row.savedAt };
}

/** A page of a character's history, newest first, for its owner or an admin. */
export async function listHistory(
	db: AppDb,
	viewer: Viewer,
	characterId: string,
	before?: number
): Promise<HistoryPage | undefined> {
	const character = await getCharacter(db, viewer, characterId);
	if (!character) return undefined;
	const rows = await db
		.select({
			version: v.version,
			savedAt: v.savedAt,
			kind: v.kind,
			summary: v.summary,
			restoredFrom: v.restoredFrom,
			actorId: v.actorId,
			actorName: schema.user.username
		})
		.from(v)
		.leftJoin(schema.user, eq(schema.user.id, v.actorId))
		.where(
			and(eq(v.characterId, characterId), before !== undefined ? lt(v.version, before) : undefined)
		)
		.orderBy(desc(v.version))
		.limit(PAGE_SIZE + 1);
	return {
		current: character.version,
		more: rows.length > PAGE_SIZE,
		entries: rows.slice(0, PAGE_SIZE).map((r) => ({
			version: r.version,
			savedAt: r.savedAt.toISOString(),
			summary: r.summary,
			restoredFrom: r.restoredFrom?.toISOString() ?? null,
			by: r.actorId === viewer.id ? null : r.actorName
		}))
	};
}

/** What one save changed, and what restoring it would change now. */
export async function historyDetail(
	db: AppDb,
	viewer: Viewer,
	characterId: string,
	version: number
): Promise<HistoryDetail | undefined> {
	const character = await getCharacter(db, viewer, characterId);
	if (!character || !Number.isSafeInteger(version)) return undefined;
	const row = await versionAt(db, characterId, version);
	if (row?.version !== version) return undefined;
	const earlier = await versionAt(db, characterId, version - 1);
	const [names, doc] = [await rulesetNames(db), unpack(row)];
	const ruleset = (from: string | null, to: string | null): ChangeGroup[] =>
		to && from !== to
			? [
					{
						title: 'Ruleset',
						changes: [`${names.get(from ?? '') ?? 'None'} → ${names.get(to) ?? 'None'}`]
					}
				]
			: [];
	return {
		changes: earlier
			? [...ruleset(earlier.rulesetId, row.rulesetId), ...diffCharacters(unpack(earlier), doc)]
			: null,
		restore: [
			...ruleset(character.rulesetId, row.rulesetId),
			...diffCharacters(parseCharacter(character.doc), doc)
		]
	};
}

const rulesetNames = async (db: AppDb) =>
	new Map(
		(
			await db.select({ id: schema.rulesets.id, name: schema.rulesets.name }).from(schema.rulesets)
		).map((r) => [r.id, r.name])
	);
