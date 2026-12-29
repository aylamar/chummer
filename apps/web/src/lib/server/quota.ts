// SPDX-License-Identifier: GPL-3.0-or-later
// How much database space one user's characters may take, so an account cannot fill the disk.
import { eq, sql, type SQL } from 'drizzle-orm';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';
import * as schema from './db/schema.ts';
import type { AppDb } from './users.ts';

export class QuotaError extends Error {
	constructor() {
		super(
			'Your storage is full. Delete some characters, portraits or notes, or ask an admin for more.'
		);
	}
}

/** A column with its table's name: Drizzle leaves it out in a select from one table. */
const full = (table: PgTable, column: PgColumn) => sql`${table}.${sql.identifier(column.name)}`;

async function bytesOf(db: AppDb, where: SQL): Promise<number> {
	const { characters: c, characterImports: i, characterPortraits: p } = schema;
	const size = (table: PgTable, column: PgColumn) => sql`pg_column_size(${full(table, column)})`;
	const [row] = await db
		.select({
			bytes: sql<number>`coalesce(sum(
				${size(c, c.doc)}
				+ coalesce((
					select sum(${size(i, i.file)} + ${size(i, i.report)} + ${size(i, i.savedImprovements)})
					from ${i} where ${full(i, i.characterId)} = ${full(c, c.id)}), 0)
				+ coalesce((
					select sum(${size(p, p.data)})
					from ${p} where ${full(p, p.characterId)} = ${full(c, c.id)}), 0)
			), 0)`.mapWith(Number)
		})
		.from(c)
		.where(where);
	return row.bytes;
}

/** Bytes a user's notes take, with their history and those in the trash. */
async function notesUsed(db: AppDb, ownerId: string): Promise<number> {
	const { notes: n, noteVersions: v } = schema;
	const [row] = await db
		.select({
			bytes: sql<number>`coalesce(sum(
				pg_column_size(${full(n, n.body)})
				+ coalesce(pg_column_size(${full(n, n.state)}), 0)
				+ coalesce((
					select sum(pg_column_size(${full(v, v.body)}))
					from ${v} where ${full(v, v.noteId)} = ${full(n, n.id)}), 0)
			), 0)`.mapWith(Number)
		})
		.from(n)
		.where(eq(n.ownerId, ownerId));
	return row.bytes;
}

/**
 * Bytes a user's characters and notes take: documents, imported files and portraits, without the
 * characters' history.
 */
export const storageUsed = async (db: AppDb, ownerId: string) =>
	(await bytesOf(db, eq(schema.characters.ownerId, ownerId))) + (await notesUsed(db, ownerId));

/** Bytes one character takes. */
export const characterSize = (db: AppDb, id: string) => bytesOf(db, eq(schema.characters.id, id));

/** Bytes the history of a user's characters takes. */
async function historyUsed(db: AppDb, ownerId: string): Promise<number> {
	const { characters: c, characterVersions: v } = schema;
	const [row] = await db
		.select({ bytes: sql<number>`coalesce(sum(pg_column_size(${v.docGz})), 0)`.mapWith(Number) })
		.from(v)
		.innerJoin(c, eq(c.id, v.characterId))
		.where(eq(c.ownerId, ownerId));
	return row.bytes;
}

/** Each character keeps its latest versions whatever the quota: undo needs two. */
const ALWAYS_KEPT = 2;

/** Drop a user's oldest history, over all their characters, until `bytes` are free. */
async function dropHistory(db: AppDb, ownerId: string, bytes: number): Promise<void> {
	const { characters: c, characterVersions: v } = schema;
	const ranked = db
		.select({
			id: v.id,
			savedAt: v.savedAt,
			size: sql<number>`pg_column_size(${v.docGz})`.as('size'),
			rank: sql<number>`row_number() over (partition by ${v.characterId} order by ${v.version} desc)`.as(
				'rank'
			)
		})
		.from(v)
		.innerJoin(c, eq(c.id, v.characterId))
		.where(eq(c.ownerId, ownerId))
		.as('ranked');
	const freed = db
		.select({
			id: ranked.id,
			// What dropping everything older frees; this one goes too while that is not enough.
			older:
				sql<number>`sum(${ranked.size}) over (order by ${ranked.savedAt}, ${ranked.id}) - ${ranked.size}`.as(
					'older'
				)
		})
		.from(ranked)
		.where(sql`${ranked.rank} > ${ALWAYS_KEPT}`)
		.as('freed');
	await db.delete(v).where(
		sql`${v.id} in ${db
			.select({ id: freed.id })
			.from(freed)
			.where(sql`${freed.older} < ${Math.ceil(bytes)}`)}`
	);
}

/** Drop old history when it, and `adding` more bytes, take a user past `quota` (0: no limit). */
export async function trimHistory(
	db: AppDb,
	ownerId: string,
	quota: number | undefined,
	adding = 0
): Promise<void> {
	if (!quota) return;
	const used = (await storageUsed(db, ownerId)) + (await historyUsed(db, ownerId));
	if (used + adding > quota) await dropHistory(db, ownerId, used + adding - quota);
}

/**
 * Throw QuotaError when `adding` more bytes would pass `quota` (0 or undefined: no limit). History
 * makes way for them, so it never keeps anyone from saving.
 */
export async function requireRoom(
	db: AppDb,
	ownerId: string,
	adding: number,
	quota: number | undefined
): Promise<void> {
	if (!quota) return;
	if ((await storageUsed(db, ownerId)) + adding > quota) throw new QuotaError();
	await trimHistory(db, ownerId, quota, adding);
}
