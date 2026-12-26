// SPDX-License-Identifier: GPL-3.0-or-later
// How much database space one user's characters may take, so an account cannot fill the disk.
import { eq, sql, type SQL } from 'drizzle-orm';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';
import * as schema from './db/schema.ts';
import type { AppDb } from './users.ts';

export class QuotaError extends Error {
	constructor() {
		super('Your storage is full. Delete some characters or portraits, or ask an admin for more.');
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

/** Bytes a user's characters take: documents, imported files and portraits. */
export const storageUsed = (db: AppDb, ownerId: string) =>
	bytesOf(db, eq(schema.characters.ownerId, ownerId));

/** Bytes one character takes. */
export const characterSize = (db: AppDb, id: string) => bytesOf(db, eq(schema.characters.id, id));

/** Throw QuotaError when `adding` more bytes would pass `quota` (0 or undefined: no limit). */
export async function requireRoom(
	db: AppDb,
	ownerId: string,
	adding: number,
	quota: number | undefined
): Promise<void> {
	if (quota && (await storageUsed(db, ownerId)) + adding > quota) throw new QuotaError();
}
