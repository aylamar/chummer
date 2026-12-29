// SPDX-License-Identifier: GPL-3.0-or-later
// Descriptions of rules records, written by people and shared by everyone on the server. Any
// signed-in user may write them; the audit log keeps the text each save replaced.
import { and, count, eq, gt, inArray } from 'drizzle-orm';
import type { DataRecord } from '@chummer/data';
import type { RecordRef } from '@chummer/engine';
import { MAX_DESCRIPTION, recordKey, type Description } from '#lib/rules/descriptions.ts';
import type { Viewer } from './characters.ts';
import * as schema from './db/schema.ts';
import { compileRulesetById, listRulesets, loadBundle } from './rules/rulesets.ts';
import type { PackStorage } from './rules/storage.ts';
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

/** Most descriptions one person can save in a day. Admins, who may bring in many, have no limit. */
export const MAX_SAVES_A_DAY = 200;

/** Refuse whoever has saved too many. Several at once wait for each other in the transaction. */
async function requireTurn(tx: AppDb, viewer: Viewer) {
	if (viewer.role === 'admin') return;
	const { user, auditLog } = schema;
	await tx.select({ id: user.id }).from(user).where(eq(user.id, viewer.id)).for('update');
	const [{ n }] = await tx
		.select({ n: count() })
		.from(auditLog)
		.where(
			and(
				gt(auditLog.at, new Date(Date.now() - 86_400_000)),
				eq(auditLog.actorId, viewer.id),
				inArray(auditLog.action, ['description.save', 'description.remove'])
			)
		);
	if (n >= MAX_SAVES_A_DAY)
		throw new DescriptionError(
			`You can save ${MAX_SAVES_A_DAY} descriptions a day. Go on tomorrow.`,
			400
		);
}

/** The record in the first ruleset that has it. */
async function findRecord(
	db: AppDb,
	storage: PackStorage,
	{ file, id }: RecordRef
): Promise<DataRecord | undefined> {
	for (const r of await listRulesets(db)) {
		// A ruleset that cannot be compiled has no records to describe.
		const bundle = await (
			r.compiledHash
				? loadBundle(db, r.compiledHash)
				: compileRulesetById(db, storage, r.id).then((c) => loadBundle(db, c.hash))
		).catch(() => undefined);
		if (!bundle || !Object.hasOwn(bundle.files, file)) continue;
		for (const records of Object.values(bundle.files[file])) {
			const found = records.find((x) => x.id?.toLowerCase() === id);
			if (found) return found;
		}
	}
	return undefined;
}

/**
 * Write a record's description, or remove it with empty text. `version` is that of the text the
 * writer started from, 0 when there was none.
 */
export async function saveDescription(
	db: AppDb,
	storage: PackStorage,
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
	const [described] = await db.select({ name: table.name }).from(table).where(here);
	const record = described ? undefined : await findRecord(db, storage, { file, id: recordId });
	if (!described && !record)
		throw new DescriptionError('No ruleset has a record like that to describe.', 400);
	// Not the name that was sent, so that nobody can make one up.
	const called = (record?.name || described?.name || name).slice(0, 200);
	const saved = await db.transaction(async (tx) => {
		const [old] = await tx.select().from(table).where(here).for('update');
		if ((old?.version ?? 0) !== version) return false;
		if (!old && !text) return true;
		await requireTurn(tx, viewer);
		if (!old) {
			const added = await tx
				.insert(table)
				.values({ file, recordId, name: called, text, updatedBy: viewer.id })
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
			details: { name: called, previous: old?.text ?? null }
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
