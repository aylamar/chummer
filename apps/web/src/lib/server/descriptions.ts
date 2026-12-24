// SPDX-License-Identifier: GPL-3.0-or-later
// Descriptions of rules records, written by people and shared by everyone on the server. Any
// signed-in user may write them; the audit log keeps the text each save replaced.
import { and, eq, inArray } from 'drizzle-orm';
import type { RecordRef } from '@chummer/engine';
import { MAX_DESCRIPTION, recordKey, type Description } from '#lib/rules/descriptions.ts';
import type { Viewer } from './characters.ts';
import * as schema from './db/schema.ts';
import type { AppDb } from './users.ts';

const table = schema.recordDescriptions;

/** The save was refused; `current` is what is stored now when someone else saved first. */
export class DescriptionError extends Error {
	constructor(
		message: string,
		readonly status: 400 | 409,
		readonly current?: Description | null
	) {
		super(message);
	}
}

/** Descriptions of the given records that have one, by recordKey. */
export async function descriptionsOf(
	db: AppDb,
	refs: readonly RecordRef[]
): Promise<Record<string, Description>> {
	if (!refs.length) return {};
	const wanted = new Set(refs.map(recordKey));
	const rows = await db
		.select({
			file: table.file,
			id: table.recordId,
			text: table.text,
			version: table.version,
			by: schema.user.name
		})
		.from(table)
		.leftJoin(schema.user, eq(schema.user.id, table.updatedBy))
		.where(inArray(table.recordId, [...new Set(refs.map((r) => r.id.toLowerCase()))]));
	return Object.fromEntries(
		rows
			.filter((r) => wanted.has(recordKey(r)))
			.map((r) => [
				recordKey(r),
				{ text: r.text, version: r.version, ...(r.by ? { by: r.by } : {}) }
			])
	);
}

export async function getDescription(db: AppDb, ref: RecordRef): Promise<Description | null> {
	return (await descriptionsOf(db, [ref]))[recordKey(ref)] ?? null;
}

const FILE = /^[a-z0-9_-]{1,60}\.xml$/i;
const RECORD_ID = /^[0-9a-f-]{1,64}$/i;

/**
 * Write a record's description, or remove it with empty text. `version` is that of the text the
 * writer started from, 0 when there was none.
 */
export async function saveDescription(
	db: AppDb,
	viewer: Viewer,
	input: { file: unknown; id: unknown; name: unknown; text: unknown; version: unknown }
): Promise<Description | null> {
	const { file, id, name, version } = input;
	if (typeof file !== 'string' || !FILE.test(file) || typeof id !== 'string' || !RECORD_ID.test(id))
		throw new DescriptionError('That is not a record of the rules data.', 400);
	if (typeof input.text !== 'string' || typeof name !== 'string' || !name.trim())
		throw new DescriptionError('Write a description.', 400);
	if (typeof version !== 'number' || !Number.isInteger(version) || version < 0)
		throw new DescriptionError('The version is missing.', 400);
	const text = input.text.trim();
	if (text.length > MAX_DESCRIPTION)
		throw new DescriptionError(`Keep it under ${MAX_DESCRIPTION} characters.`, 400);

	const recordId = id.toLowerCase();
	const here = and(eq(table.file, file), eq(table.recordId, recordId));
	const saved = await db.transaction(async (tx) => {
		const [old] = await tx.select().from(table).where(here).for('update');
		if ((old?.version ?? 0) !== version) return false;
		if (!old && !text) return true;
		if (!old) {
			const added = await tx
				.insert(table)
				.values({ file, recordId, name: name.slice(0, 200), text, updatedBy: viewer.id })
				.onConflictDoNothing()
				.returning({ id: table.recordId });
			// Someone else described it first, at the same moment.
			if (!added.length) return false;
		} else if (!text) await tx.delete(table).where(here);
		else
			await tx
				.update(table)
				.set({ text, version: old.version + 1, updatedBy: viewer.id, updatedAt: new Date() })
				.where(here);
		await tx.insert(schema.auditLog).values({
			actorId: viewer.id,
			action: text ? 'description.save' : 'description.remove',
			targetType: 'record',
			targetId: recordKey({ file, id: recordId }),
			details: { name: name.slice(0, 200), previous: old?.text ?? null }
		});
		return true;
	});
	const current = await getDescription(db, { file, id: recordId });
	if (!saved)
		throw new DescriptionError(
			'Someone else changed this description while you were writing.',
			409,
			current
		);
	return current;
}
