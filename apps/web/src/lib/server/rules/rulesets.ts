// SPDX-License-Identifier: GPL-3.0-or-later
// Rulesets: which packs, books and options characters are built with, and their compiled bundles.
import { createHash, randomUUID } from 'node:crypto';
import { gunzipSync, gzipSync } from 'node:zlib';
import { asc, eq } from 'drizzle-orm';
import { BUNDLE_FORMAT, compileRuleset, type CompileReport, type RulesBundle } from '@chummer/data';
import * as schema from '../db/schema.ts';
import type { AppDb } from '../users.ts';
import { getPack } from './packs.ts';
import type { PackStorage } from './storage.ts';

export type Ruleset = typeof schema.rulesets.$inferSelect;

export const BUILD_METHODS = ['Priority', 'SumtoTen', 'Karma', 'LifeModule'] as const;
export type BuildMethod = (typeof BUILD_METHODS)[number];

export interface RulesetInput {
	name: string;
	description?: string | null;
	basePackId: string;
	customPackIds?: string[];
	enabledBooks?: string[];
	defaultBuildMethod?: BuildMethod;
	isDefault?: boolean;
}

async function validate(db: AppDb, input: RulesetInput): Promise<void> {
	if (!input.name.trim()) throw new Error('Give the ruleset a name.');
	const base = await getPack(db, input.basePackId);
	if (!base || base.kind !== 'base') throw new Error('Pick a base data pack.');
	for (const id of input.customPackIds ?? []) {
		const p = await getPack(db, id);
		if (!p || p.kind !== 'custom') throw new Error('One of the custom packs no longer exists.');
	}
	if (input.defaultBuildMethod && !BUILD_METHODS.includes(input.defaultBuildMethod))
		throw new Error('Unknown build method.');
}

async function clearOtherDefaults(db: AppDb, keepId: string) {
	const all = await db.select().from(schema.rulesets);
	for (const r of all)
		if (r.isDefault && r.id !== keepId)
			await db
				.update(schema.rulesets)
				.set({ isDefault: false })
				.where(eq(schema.rulesets.id, r.id));
}

export async function createRuleset(db: AppDb, input: RulesetInput): Promise<Ruleset> {
	await validate(db, input);
	const existing = await db.select().from(schema.rulesets);
	const [row] = await db
		.insert(schema.rulesets)
		.values({
			id: randomUUID(),
			name: input.name.trim(),
			description: input.description ?? null,
			basePackId: input.basePackId,
			customPackIds: input.customPackIds ?? [],
			enabledBooks: input.enabledBooks ?? [],
			defaultBuildMethod: input.defaultBuildMethod ?? 'Priority',
			// The first ruleset becomes the default.
			isDefault: input.isDefault ?? existing.length === 0
		})
		.returning();
	if (row.isDefault) await clearOtherDefaults(db, row.id);
	return row;
}

export async function updateRuleset(db: AppDb, id: string, input: RulesetInput): Promise<Ruleset> {
	await validate(db, input);
	const [row] = await db
		.update(schema.rulesets)
		.set({
			name: input.name.trim(),
			description: input.description ?? null,
			basePackId: input.basePackId,
			customPackIds: input.customPackIds ?? [],
			enabledBooks: input.enabledBooks ?? [],
			defaultBuildMethod: input.defaultBuildMethod ?? 'Priority',
			...(input.isDefault !== undefined ? { isDefault: input.isDefault } : {}),
			compiledHash: null,
			updatedAt: new Date()
		})
		.where(eq(schema.rulesets.id, id))
		.returning();
	if (!row) throw new Error('Ruleset not found.');
	if (row.isDefault) await clearOtherDefaults(db, row.id);
	return row;
}

export async function deleteRuleset(db: AppDb, id: string): Promise<void> {
	await db.delete(schema.rulesets).where(eq(schema.rulesets.id, id));
}

export const listRulesets = (db: AppDb) =>
	db.select().from(schema.rulesets).orderBy(asc(schema.rulesets.name));

export async function getRuleset(db: AppDb, id: string): Promise<Ruleset | undefined> {
	const [row] = await db.select().from(schema.rulesets).where(eq(schema.rulesets.id, id));
	return row;
}

export async function getDefaultRuleset(db: AppDb): Promise<Ruleset | undefined> {
	const all = await listRulesets(db);
	return all.find((r) => r.isDefault) ?? all[0];
}

/** Everything that determines the compiled output. */
async function compileKey(db: AppDb, r: Ruleset): Promise<string> {
	const ids = [r.basePackId, ...r.customPackIds];
	const hashes: string[] = [];
	for (const id of ids) {
		const p = await getPack(db, id);
		if (!p) throw new Error('A data pack used by this ruleset is missing.');
		hashes.push(p.hash);
	}
	return createHash('sha256')
		.update(
			JSON.stringify({
				format: BUNDLE_FORMAT,
				engine: 1,
				packs: hashes,
				books: [...r.enabledBooks].sort()
			})
		)
		.digest('hex')
		.slice(0, 32);
}

export interface CompileResult {
	hash: string;
	report: CompileReport;
	bundleBytes: number;
	cached: boolean;
}

/** Compile a ruleset, reusing a cached bundle when nothing changed. */
export async function compileRulesetById(
	db: AppDb,
	storage: PackStorage,
	id: string
): Promise<CompileResult> {
	const r = await getRuleset(db, id);
	if (!r) throw new Error('Ruleset not found.');
	const hash = await compileKey(db, r);
	const [cached] = await db
		.select({ report: schema.compiledRulesets.report, bytes: schema.compiledRulesets.bundleBytes })
		.from(schema.compiledRulesets)
		.where(eq(schema.compiledRulesets.hash, hash));
	if (cached) {
		if (r.compiledHash !== hash)
			await db
				.update(schema.rulesets)
				.set({ compiledHash: hash })
				.where(eq(schema.rulesets.id, id));
		return {
			hash,
			report: cached.report as CompileReport,
			bundleBytes: cached.bytes,
			cached: true
		};
	}

	const base = await storage.read(r.basePackId);
	const packs = [];
	for (const packId of r.customPackIds) {
		const p = await getPack(db, packId);
		packs.push({ name: p?.name ?? packId, files: await storage.read(packId) });
	}
	const { bundle, report } = compileRuleset({ base, packs, enabledBooks: r.enabledBooks });
	const json = Buffer.from(JSON.stringify(bundle));
	const gz = gzipSync(json, { level: 9 });
	await db
		.insert(schema.compiledRulesets)
		.values({ hash, bundleGz: gz, bundleBytes: json.byteLength, report })
		.onConflictDoNothing();
	await db.update(schema.rulesets).set({ compiledHash: hash }).where(eq(schema.rulesets.id, id));
	return { hash, report, bundleBytes: json.byteLength, cached: false };
}

export async function getCompiledGz(db: AppDb, hash: string): Promise<Buffer | undefined> {
	const [row] = await db
		.select({ gz: schema.compiledRulesets.bundleGz })
		.from(schema.compiledRulesets)
		.where(eq(schema.compiledRulesets.hash, hash));
	return row?.gz;
}

export async function getCompileReport(
	db: AppDb,
	hash: string
): Promise<CompileReport | undefined> {
	const [row] = await db
		.select({ report: schema.compiledRulesets.report })
		.from(schema.compiledRulesets)
		.where(eq(schema.compiledRulesets.hash, hash));
	return row?.report as CompileReport | undefined;
}

/** Load a compiled bundle on the server (for validation and the data browser). Cached by hash. */
const bundleCache = new Map<string, RulesBundle>();
export async function loadBundle(db: AppDb, hash: string): Promise<RulesBundle | undefined> {
	const hit = bundleCache.get(hash);
	if (hit) return hit;
	const gz = await getCompiledGz(db, hash);
	if (!gz) return undefined;
	const bundle = JSON.parse(gunzipSync(gz).toString('utf8')) as RulesBundle;
	if (bundleCache.size >= 4) bundleCache.delete(bundleCache.keys().next().value!);
	bundleCache.set(hash, bundle);
	return bundle;
}
