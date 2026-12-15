// SPDX-License-Identifier: GPL-3.0-or-later
// Data pack uploads: unzip, recognise packs, store files and record them in data_packs.
import { createHash, randomUUID } from 'node:crypto';
import { unzipSync } from 'fflate';
import { desc, eq } from 'drizzle-orm';
import { detectPacks } from '@chummer/data';
import * as schema from '../db/schema.ts';
import type { AppDb } from '../users.ts';
import type { PackStorage } from './storage.ts';

export const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;
const MAX_UNZIPPED_BYTES = 300 * 1024 * 1024;

export type DataPack = typeof schema.dataPacks.$inferSelect;

const decoder = new TextDecoder('utf-8');
const decode = (bytes: Uint8Array) => decoder.decode(bytes).replace(/^\uFEFF/, '');

/** Unzip an upload, keeping only XML files. Rejects zip bombs and unsafe paths. */
export function unzipXml(zip: Uint8Array): Record<string, string> {
	let total = 0;
	const entries = unzipSync(zip, {
		filter: (f) => {
			total += f.originalSize;
			if (total > MAX_UNZIPPED_BYTES) throw new Error('The zip file is too large once unpacked.');
			return f.name.toLowerCase().endsWith('.xml');
		}
	});
	const out: Record<string, string> = {};
	for (const [name, bytes] of Object.entries(entries)) {
		const path = name.replace(/\\/g, '/');
		if (path.split('/').includes('..') || path.startsWith('/')) continue;
		out[path] = decode(bytes);
	}
	return out;
}

/** Stable hash of a pack's files, independent of upload order. */
export function hashFiles(files: Record<string, string>): string {
	const h = createHash('sha256');
	for (const path of Object.keys(files).sort()) {
		h.update(path).update('\0').update(files[path]).update('\0');
	}
	return h.digest('hex');
}

export interface UploadResult {
	added: DataPack[];
	/** Packs that were already uploaded with identical content. */
	existing: DataPack[];
}

/** Store every pack found in a zip upload. Throws an Error with a user-facing message. */
export async function importPackUpload(
	db: AppDb,
	storage: PackStorage,
	upload: { bytes: Uint8Array; fileName: string; uploadedBy: string | null }
): Promise<UploadResult> {
	if (upload.bytes.byteLength > MAX_UPLOAD_BYTES)
		throw new Error('The upload is larger than 100 MB.');
	let files: Record<string, string>;
	try {
		files = unzipXml(upload.bytes);
	} catch (e) {
		throw new Error(
			e instanceof Error && e.message.includes('too large')
				? e.message
				: 'That is not a valid zip file.',
			{ cause: e }
		);
	}
	const fallback = upload.fileName.replace(/\.zip$/i, '') || 'Upload';
	const packs = detectPacks(files, fallback);
	if (!packs.length)
		throw new Error(
			"No Chummer data found. Upload a zip of Chummer's data folder or of a custom data folder."
		);

	const result: UploadResult = { added: [], existing: [] };
	for (const pack of packs) {
		const hash = hashFiles(pack.files);
		const [dupe] = await db.select().from(schema.dataPacks).where(eq(schema.dataPacks.hash, hash));
		if (dupe) {
			result.existing.push(dupe);
			continue;
		}
		const id = randomUUID();
		const path = await storage.write(id, pack.files);
		const [row] = await db
			.insert(schema.dataPacks)
			.values({
				id,
				kind: pack.kind,
				name: pack.name,
				manifestGuid: pack.manifest?.guid ?? null,
				version: pack.manifest?.version ?? null,
				description: pack.manifest?.description ?? null,
				authors: pack.manifest?.authors ?? [],
				hash,
				fileCount: Object.keys(pack.files).length,
				path,
				uploadedBy: upload.uploadedBy
			})
			.returning();
		result.added.push(row);
	}
	return result;
}

export async function listPacks(db: AppDb): Promise<DataPack[]> {
	return db.select().from(schema.dataPacks).orderBy(desc(schema.dataPacks.uploadedAt));
}

export async function getPack(db: AppDb, id: string): Promise<DataPack | undefined> {
	const [row] = await db.select().from(schema.dataPacks).where(eq(schema.dataPacks.id, id));
	return row;
}

/** Delete a pack unless a ruleset uses it. Returns an error message, or null on success. */
export async function deletePack(
	db: AppDb,
	storage: PackStorage,
	id: string
): Promise<string | null> {
	const rulesets = await db.select().from(schema.rulesets);
	const user = rulesets.find((r) => r.basePackId === id || r.customPackIds.includes(id));
	if (user) return `The ruleset "${user.name}" uses this pack.`;
	await db.delete(schema.dataPacks).where(eq(schema.dataPacks.id, id));
	await storage.remove(id);
	return null;
}
