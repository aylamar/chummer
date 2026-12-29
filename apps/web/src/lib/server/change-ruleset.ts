// SPDX-License-Identifier: GPL-3.0-or-later
// Changing the ruleset of a character: what would change, and the change itself. The document
// keeps every choice and edit; relinkCharacter ties it to the new rules.
import { and, asc, eq } from 'drizzle-orm';
import {
	itemsFromOffBooks,
	relinkCharacter,
	unmatchedItems,
	type UnmatchedItem
} from '@chummer/chum5';
import { RulesIndex } from '@chummer/data';
import {
	buildSettings,
	buildSheet,
	checkBuild,
	hardProblems,
	parseCharacter,
	type BuildCheck,
	type Character,
	type Sheet
} from '@chummer/engine';
import {
	getCharacter,
	MAX_CHARACTER_BYTES,
	TOO_LARGE,
	type CharacterRow,
	type Viewer
} from './characters.ts';
import * as schema from './db/schema.ts';
import { EditError, requireAllowedRuleset } from './edit.ts';
import { recordVersion } from './history.ts';
import { QuotaError, requireRoom, trimHistory } from './quota.ts';
import { compileRulesetById, deleteRuleset, getRuleset, loadBundle } from './rules/rulesets.ts';
import type { PackStorage } from './rules/storage.ts';
import { improvementsFor, rulesFor } from './sheets.ts';
import type { AppDb } from './users.ts';

export interface NumberChange {
	label: string;
	from: number;
	to: number;
}

export interface RulesetPreview {
	ruleset: { id: string; name: string };
	/** The gameplay settings in force, when they change. */
	settings: { from: string; to: string } | null;
	/** Items the new ruleset has no record of; they keep a copy of their old one. */
	unmatched: UnmatchedItem[];
	/** Items the old ruleset had no record of and the new one does. */
	found: UnmatchedItem[];
	/** Items from books the new ruleset has turned off. */
	offBooks: { book: string; items: string[] }[];
	/** Totals that change. Empty when the old ruleset was deleted: there is nothing to compare. */
	totals: NumberChange[];
	/** Dice pools of skills that change. */
	pools: NumberChange[];
	/** Rules an unfinished build breaks only in the new ruleset. */
	problems: string[];
	/** Problems that would keep edits from being saved until they are fixed. */
	blocking: string[];
}

const DERIVED = {
	limitPhysical: 'Physical limit',
	limitMental: 'Mental limit',
	limitSocial: 'Social limit',
	physicalCM: 'Physical damage boxes',
	stunCM: 'Stun damage boxes',
	initiativeValue: 'Initiative',
	initiativeDice: 'Initiative dice',
	armor: 'Armor'
} as const satisfies Partial<Record<keyof Sheet['derived'], string>>;

function totalsOf(sheet: Sheet, build: BuildCheck | null): Map<string, number> {
	const left = (p: { available: number; used: number }) =>
		Math.round((p.available - p.used) * 100) / 100;
	return new Map([
		...[...sheet.attributes, ...sheet.specialAttributes].map(
			(a) => [a.abbrev, a.totalValue] as const
		),
		['Essence', Math.round(sheet.essence * 100) / 100],
		...Object.entries(DERIVED).map(
			([k, label]) => [label, sheet.derived[k as keyof typeof DERIVED]] as const
		),
		...(build
			? ([
					['Karma left', left(build.pools.karma)],
					['Nuyen left', left(build.pools.nuyen)]
				] as const)
			: [])
	]);
}

function changes(from: Map<string, number>, to: Map<string, number>): NumberChange[] {
	return [...to].flatMap(([label, n]) => {
		const was = from.get(label);
		return was === undefined || was === n ? [] : [{ label, from: was, to: n }];
	});
}

/** The character as it would be with another ruleset, not saved. */
async function moveTo(
	db: AppDb,
	storage: PackStorage,
	viewer: Viewer,
	id: string,
	rulesetId: string,
	byAdmin = false
) {
	// Deleting a ruleset also moves the NPCs that are kept from the admin.
	const row = byAdmin
		? (await db.select().from(schema.characters).where(eq(schema.characters.id, id))).at(0)
		: await getCharacter(db, viewer, id);
	if (!row) throw new EditError('Character not found.', 404);
	const ruleset = await getRuleset(db, rulesetId);
	if (!ruleset) throw new EditError('Pick a ruleset.', 400);
	if (row.rulesetId === ruleset.id)
		throw new EditError(`The character already uses ${ruleset.name}.`, 400);
	if (!byAdmin) await requireAllowedRuleset(db, id, ruleset.id);
	// rulesFor falls back to empty rules, which must not replace a character's own.
	const bundle = await compileRulesetById(db, storage, ruleset.id)
		.then((c) => loadBundle(db, c.hash))
		.catch(() => undefined);
	if (!bundle) throw new EditError(`${ruleset.name} could not be loaded. Ask an admin.`, 400);
	const from = await rulesFor(db, storage, row);
	const to = new RulesIndex(bundle);
	const doc = parseCharacter(row.doc);
	return { row, ruleset, from, to, doc, ...relinkCharacter(doc, from, to) };
}

async function numbers(db: AppDb, row: CharacterRow, doc: Character, rules: RulesIndex) {
	const improvements = await improvementsFor(db, row.id, doc, rules);
	const sheet = buildSheet(doc, { rules, improvements });
	const build = doc.created ? null : checkBuild(doc, { rules, improvements, sheet });
	return {
		totals: totalsOf(sheet, build),
		pools: new Map(sheet.skills.map((s) => [s.name, s.pool])),
		problems: build?.problems ?? [],
		blocking: hardProblems(doc, { rules, improvements, sheet })
	};
}

/** What changing the ruleset would do, without doing it. */
export async function previewRuleset(
	db: AppDb,
	storage: PackStorage,
	viewer: Viewer,
	id: string,
	rulesetId: string
): Promise<RulesetPreview> {
	const { row, ruleset, from, to, doc, character, unmatched } = await moveTo(
		db,
		storage,
		viewer,
		id,
		rulesetId
	);
	const old = row.rulesetId ? await numbers(db, row, doc, from) : undefined;
	const next = await numbers(db, row, character, to);
	const settings = {
		from: buildSettings(doc, from).name,
		to: buildSettings(character, to).name
	};
	const missing = new Set(unmatched.map((u) => `${u.kind}|${u.id ?? u.name}`));
	return {
		ruleset: { id: ruleset.id, name: ruleset.name },
		settings: old && settings.from !== settings.to ? settings : null,
		unmatched,
		found: old
			? unmatchedItems(doc, from).filter((u) => !missing.has(`${u.kind}|${u.id ?? u.name}`))
			: [],
		offBooks: Object.entries(itemsFromOffBooks(character, to)).map(([code, items]) => ({
			book: to.bundle.books.find((b) => b.code === code)?.name ?? code,
			items
		})),
		totals: old ? changes(old.totals, next.totals) : [],
		pools: old ? changes(old.pools, next.pools) : [],
		problems: next.problems.filter((p) => !old?.problems.includes(p)),
		blocking: next.blocking.filter((p) => !old?.blocking.includes(p))
	};
}

/**
 * Move a character to another ruleset, if nobody saved it since `version`. With `byAdmin`, neither
 * its campaign's ruleset nor a full account stops the move.
 */
export async function changeRuleset(
	db: AppDb,
	storage: PackStorage,
	viewer: Viewer,
	id: string,
	opts: { rulesetId: string; version: number; quota?: number; byAdmin?: boolean }
): Promise<{ version: number }> {
	const { row, ruleset, character } = await moveTo(
		db,
		storage,
		viewer,
		id,
		opts.rulesetId,
		opts.byAdmin
	);
	const conflict = () =>
		new EditError('Someone else changed this character. Reload to see their changes.', 409);
	if (row.version !== opts.version) throw conflict();
	// Copies of records the new ruleset lacks make the document larger.
	const size = JSON.stringify(character).length;
	const growth = size - JSON.stringify(row.doc).length;
	if (growth > 0 && !opts.byAdmin && size > MAX_CHARACTER_BYTES)
		throw new EditError(TOO_LARGE, 400);
	if (growth > 0 && !opts.byAdmin)
		await requireRoom(db, row.ownerId, growth, opts.quota).catch((e: unknown) => {
			throw e instanceof QuotaError ? new EditError(e.message, 400) : e;
		});
	const old = row.rulesetId ? await getRuleset(db, row.rulesetId) : undefined;
	const version = row.version + 1;
	await db.transaction(async (tx) => {
		const updated = await tx
			.update(schema.characters)
			.set({ rulesetId: ruleset.id, doc: character, version, updatedAt: new Date() })
			.where(and(eq(schema.characters.id, id), eq(schema.characters.version, row.version)))
			.returning({ id: schema.characters.id });
		if (!updated.length) throw conflict();
		await recordVersion(tx, {
			characterId: id,
			version,
			doc: character,
			rulesetId: ruleset.id,
			actorId: viewer.id,
			kind: 'ruleset',
			summary: old
				? `Changed the ruleset from ${old.name} to ${ruleset.name}.`
				: `Changed the ruleset to ${ruleset.name}.`,
			before: row
		});
		await tx.insert(schema.auditLog).values({
			actorId: viewer.id,
			action: 'character.ruleset',
			targetType: 'character',
			targetId: id,
			details: { name: row.name, from: old?.name ?? null, to: ruleset.name }
		});
	});
	await trimHistory(db, row.ownerId, opts.quota);
	return { version };
}

/**
 * Move everything that uses a ruleset to another one, then delete it. Characters go one at a time,
 * each with a line in its history. If one cannot be moved, the ruleset stays, and those already
 * moved stay moved, so trying again goes on from there. Returns how many characters were moved.
 */
export async function moveAndDeleteRuleset(
	db: AppDb,
	storage: PackStorage,
	admin: Viewer,
	id: string,
	opts: { moveTo: string; quota?: number }
): Promise<number> {
	const target = await getRuleset(db, opts.moveTo);
	if (!target || target.id === id) throw new EditError('Pick a ruleset to move to.', 400);
	const users = () =>
		db
			.select({
				id: schema.characters.id,
				name: schema.characters.name,
				version: schema.characters.version
			})
			.from(schema.characters)
			.where(eq(schema.characters.rulesetId, id))
			.orderBy(asc(schema.characters.name));
	const stays = async (c: { id: string; name: string }, why: string) =>
		new EditError(
			`${(await getCharacter(db, admin, c.id)) ? c.name : 'An NPC its GM keeps hidden'} could not be moved, so the ruleset was not deleted. ${why}`,
			409
		);
	let moved = 0;
	// A character can be made or saved meanwhile, so look again until none is left.
	for (let round = 0; round < 3; round++)
		for (const c of await users())
			try {
				await changeRuleset(db, storage, admin, c.id, {
					rulesetId: target.id,
					version: c.version,
					quota: opts.quota,
					byAdmin: true
				});
				moved++;
			} catch (e) {
				if (e instanceof EditError && e.status !== 400) continue;
				if (!(e instanceof EditError)) console.error(e);
				throw await stays(c, e instanceof EditError ? e.message : 'The server log says why.');
			}
	const [left] = await users();
	if (left) throw await stays(left, 'It is being edited. Try again.');
	await db.transaction(async (tx) => {
		await tx
			.update(schema.campaigns)
			.set({ rulesetId: target.id })
			.where(eq(schema.campaigns.rulesetId, id));
		await deleteRuleset(tx, id);
	});
	return moved;
}
