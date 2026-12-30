// SPDX-License-Identifier: GPL-3.0-or-later
// Creating characters and saving edits. The client sends edit commands with the version it last
// saw; the server applies them to the stored document, re-derives everything, refuses documents
// that break hard rules, and saves only if nobody saved in between (optimistic locking).
import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { numberOf, type RulesIndex } from '@chummer/data';
import {
	applyAnyCommand,
	balances,
	startCareer,
	startingNuyenOptions,
	spiritOptions,
	skillGroupList,
	upgradeCosts,
	wareGrades,
	drugOptions,
	gameplayOptions,
	priorityOptions,
	type PriorityOptions,
	type DrugOptions,
	type BuildSettings,
	buildSettings,
	type AnyCommand,
	type UpgradeCosts,
	BUILD_METHODS,
	buildSheet,
	checkBuild,
	CommandError,
	hardProblems,
	newCharacter,
	parseCharacter,
	planWishes,
	purchase,
	purchaseChoices,
	type BuildCheck,
	type Character,
	type Improvement,
	type WishPlan,
	type Sheet,
	withWish
} from '@chummer/engine';
import { penaltiesFor } from './addiction-penalties.ts';
import { countDoses } from './campaign-addictions.ts';
import { bookAgain } from './campaign-catchup.ts';
import { campaignOf, heldContacts, karmaForTraining, rulesetLock } from './campaign-access.ts';
import {
	getCharacter,
	getOwnCharacter,
	listCharacters,
	ownsCharacter,
	MAX_CHARACTER_BYTES,
	TOO_LARGE,
	type CharacterRow,
	type Viewer
} from './characters.ts';
import { followCampaign } from '#lib/rules/campaign-contacts.ts';
import { describeChange } from '#lib/rules/describe-change.ts';
import * as schema from './db/schema.ts';
import { getRuleset, rulesetSettings } from './rules/rulesets.ts';
import type { PackStorage } from './rules/storage.ts';
import { addCharacterNotes, renameCharacterFolder } from './notes.ts';
import { recordVersion, versionToRestore, versionToUndo, type VersionKind } from './history.ts';
import { QuotaError, requireRoom, trimHistory } from './quota.ts';
import { improvementsFor, improvementsReader, rulesFor } from './sheets.ts';
import type { AppDb } from './users.ts';

export class EditError extends Error {
	constructor(
		message: string,
		readonly status: 400 | 404 | 409 | 422,
		readonly problems: string[] = []
	) {
		super(message);
	}
}

export interface CareerState {
	balances: ReturnType<typeof balances>;
	costs: UpgradeCosts;
}

export interface EditResult {
	id: string;
	version: number;
	doc: Character;
	sheet: Sheet;
	build: BuildCheck | null;
	/** Karma and nuyen left and upgrade costs, once the character is in career mode. */
	career: CareerState | null;
	/** Lifestyles the starting nuyen roll can use, while the character is in creation. */
	startingNuyen: ReturnType<typeof startingNuyenOptions> | null;
	/** Spirit or sprite types the character can bind or register. */
	spiritOptions: ReturnType<typeof spiritOptions> | null;
	/** Grades the character may pick for new cyberware and bioware. */
	wareGrades: WareGrades;
	/** Every skill group in the rules, with its member skills. */
	skillGroupOptions: { name: string; skills: string[] }[];
	/** Grades and components for the custom drug builder. */
	drugOptions: DrugOptions;
	/** The gameplay settings in force, house rules included. */
	settings: BuildSettings;
	/** Gameplay options the character could be built with. */
	gameplayOptions: ReturnType<typeof gameplayOptions>;
	/** What each priority letter gives, while building with priorities. */
	priorityOptions: PriorityOptions | null;
	/**
	 * The owner's other characters, which contacts and spirits can link to. Null for a GM, who does
	 * not find out what else the player has.
	 */
	linkableCharacters: { id: string; name: string }[] | null;
	/** The campaign it is played in, whose contacts it can have. */
	campaign: { id: string; name: string } | null;
}

/** Refuse a ruleset other than the one the character's campaign is locked to. */
export async function requireAllowedRuleset(db: AppDb, characterId: string, rulesetId: string) {
	const lock = await rulesetLock(db, characterId);
	if (lock && lock.rulesetId !== rulesetId)
		throw new EditError(`${lock.campaign} only allows the ruleset ${lock.ruleset}.`, 400);
}

/** The owner's characters other than this one, NPCs aside, for linking contacts and spirits. */
async function linkableCharacters(db: AppDb, viewer: Viewer, row: CharacterRow) {
	if (!ownsCharacter(viewer, row)) return null;
	return (await listCharacters(db, { id: row.ownerId }))
		.filter((c) => c.id !== row.id)
		.map((c) => ({ id: c.id, name: c.name }));
}

/** Refuse links to the character itself or to characters its owner does not have. */
async function checkLinks(db: AppDb, row: CharacterRow, commands: unknown[]) {
	for (const cmd of commands) {
		const link = (cmd as { linkedCharacter?: unknown } | null)?.linkedCharacter;
		if (typeof link !== 'string' || link === '') continue;
		if (link === row.id || !(await getOwnCharacter(db, { id: row.ownerId }, link)))
			throw new EditError('Link to another character of the same player.', 400);
	}
}

/** What buying an item comes to, and what there is to choose about it. */
export interface PurchaseQuote {
	cost: number;
	/** The price without a markup, also for something free. */
	list: number;
	/** Essence the ware takes, at its grade. */
	essence?: number;
	/** The ratings it comes in, when there is a choice. */
	rating?: { min: number; max: number };
	/** Gear: how many come in a box. */
	box?: number;
}

/** Price an item for a character before it is bought, with the same rules that charge for it. */
export async function quotePurchase(
	db: AppDb,
	storage: PackStorage,
	viewer: Viewer,
	id: string,
	buy: Parameters<typeof purchase>[1]
): Promise<PurchaseQuote> {
	const row = await getCharacter(db, viewer, id);
	if (!row) throw new EditError('Character not found.', 404);
	const rules = await rulesFor(db, storage, row);
	const ctx = { rules, newId: randomUUID };
	try {
		// What it is fitted to may only be on the wishlist so far.
		const doc = withWish(parseCharacter(row.doc), buy.item.parentId, ctx);
		const { next, cost, list, id: itemId } = purchase(doc, buy, ctx);
		const quote: PurchaseQuote = { cost, list, ...purchaseChoices(doc, buy.item, ctx) };
		if (buy.item.kind === 'cyberware' || buy.item.kind === 'bioware') {
			const improvements = await improvementsFor(db, row.id, next, rules);
			const find = (list: Sheet['cyberware']): Sheet['cyberware'][number] | undefined => {
				for (const w of list) {
					const hit = w.id === itemId ? w : find(w.children);
					if (hit) return hit;
				}
			};
			quote.essence = find(buildSheet(next, { rules, improvements }).cyberware)?.essence;
		}
		return quote;
	} catch (e) {
		if (e instanceof CommandError) throw new EditError(e.message, 400);
		throw e;
	}
}

/** Price the character's wishlist and try out what is ticked on it. Nothing is saved. */
export async function planPurchases(
	db: AppDb,
	storage: PackStorage,
	viewer: Viewer,
	id: string
): Promise<WishPlan & { version: number }> {
	const row = await getCharacter(db, viewer, id);
	if (!row) throw new EditError('Character not found.', 404);
	const rules = await rulesFor(db, storage, row);
	const plan = planWishes(
		parseCharacter(row.doc),
		{ rules, newId: randomUUID },
		await improvementsReader(db, row.id, rules)
	);
	return { ...plan, version: row.version };
}

export interface WareGrades {
	cyberware: string[];
	bioware: string[];
}

function wareGradeOptions(
	doc: Character,
	rules: RulesIndex,
	improvements: Parameters<typeof wareGrades>[3]
): WareGrades {
	const banned = buildSettings(doc, rules).bannedGrades;
	return {
		cyberware: wareGrades(doc, 'cyberware', rules, improvements, { banned }),
		bioware: wareGrades(doc, 'bioware', rules, improvements, { banned })
	};
}

/** What finishing creation needs: the starting nuyen dice result and the lifestyle rolled for. */
export interface FinishOptions {
	lifestyleId?: string;
	roll: number;
	/** The player chose to leave creation although the build check found problems. */
	ignoreProblems?: boolean;
}

const careerState = (doc: Character, sheet: Sheet, rules: RulesIndex): CareerState | null =>
	doc.created ? { balances: balances(doc), costs: upgradeCosts(doc, sheet, rules) } : null;

const nuyenState = (doc: Character, rules: RulesIndex) =>
	doc.created ? null : startingNuyenOptions(doc, rules);

/** requireRoom, as an error the editor shows. */
async function room(db: AppDb, ownerId: string, adding: number, quota: number | undefined) {
	try {
		await requireRoom(db, ownerId, adding, quota);
	} catch (e) {
		if (e instanceof QuotaError) throw new EditError(e.message, 400);
		throw e;
	}
}

/** Start a new character in creation mode. */
export async function createCharacter(
	db: AppDb,
	owner: Viewer,
	opts: { name: string; rulesetId: string; buildMethod: string; quota?: number; npc?: boolean }
): Promise<string> {
	const ruleset = await getRuleset(db, opts.rulesetId);
	if (!ruleset) throw new EditError('Pick a ruleset.', 400);
	if (!(BUILD_METHODS as readonly string[]).includes(opts.buildMethod))
		throw new EditError('Pick a build method.', 400);
	await room(db, owner.id, 0, opts.quota);
	const name = opts.name.trim().slice(0, 200) || 'New runner';
	// The ruleset's imported settings file, unless the player picks another build method.
	const file = rulesetSettings(ruleset);
	const settings = file?.buildMethod === opts.buildMethod ? file : undefined;
	const doc = newCharacter({
		buildMethod: opts.buildMethod as Character['buildMethod'],
		metatype: { name: 'Human', category: 'Metahuman' },
		identity: { name },
		buildKarma: numberOf(
			settings?.record.node,
			'buildpoints',
			opts.buildMethod === 'Karma' ? 800 : 25
		),
		...(settings ? { settings: settings.record.id } : {})
	});
	const id = randomUUID();
	await db.transaction(async (tx) => {
		await tx.insert(schema.characters).values({
			id,
			ownerId: owner.id,
			rulesetId: ruleset.id,
			name,
			metatype: 'Human',
			buildMethod: doc.buildMethod,
			career: false,
			doc,
			schemaVersion: doc.schemaVersion
		});
		await recordVersion(tx, {
			characterId: id,
			version: 1,
			doc,
			rulesetId: ruleset.id,
			actorId: owner.id,
			kind: 'create',
			summary: 'Started the character.'
		});
		await tx.insert(schema.auditLog).values({
			actorId: owner.id,
			action: 'character.create',
			targetType: 'character',
			targetId: id,
			details: { name, buildMethod: doc.buildMethod }
		});
		if (!opts.npc) await addCharacterNotes(tx, { ownerId: owner.id, characterId: id, name });
	});
	return id;
}

/**
 * Everything the editor shows of a character. A save answers with the same as opening the editor, so
 * that nothing on the page can be left over from before the change.
 */
async function editorState(
	db: AppDb,
	viewer: Viewer,
	row: CharacterRow,
	made: {
		version: number;
		doc: Character;
		rules: RulesIndex;
		improvements: Improvement[];
		sheet: Sheet;
		build: BuildCheck | null;
	}
): Promise<EditResult> {
	const { version, doc, rules, improvements, sheet, build } = made;
	const campaign = await campaignOf(db, row.id);
	return {
		id: row.id,
		version,
		doc,
		sheet,
		build,
		career: careerState(doc, sheet, rules),
		startingNuyen: nuyenState(doc, rules),
		spiritOptions: spiritOptions(doc, rules, improvements),
		wareGrades: wareGradeOptions(doc, rules, improvements),
		skillGroupOptions: skillGroupList(rules),
		drugOptions: drugOptions(rules),
		settings: buildSettings(doc, rules),
		gameplayOptions: gameplayOptions(rules),
		priorityOptions: (!doc.created && priorityOptions(doc, rules)) || null,
		linkableCharacters: await linkableCharacters(db, viewer, row),
		campaign: campaign && !campaign.npc ? { id: campaign.id, name: campaign.name } : null
	};
}

/** The character with its sheet and build check, for the editor. */
export async function loadForEdit(
	db: AppDb,
	storage: PackStorage,
	viewer: Viewer,
	id: string
): Promise<EditResult> {
	const row = await getCharacter(db, viewer, id);
	if (!row) throw new EditError('Character not found.', 404);
	const rules = await rulesFor(db, storage, row);
	const saved = parseCharacter(row.doc);
	const doc = followCampaign(saved, await heldContacts(db, row.id, saved));
	const improvements = await improvementsFor(db, row.id, doc, rules);
	const testPenalties = await penaltiesFor(db, row.id, doc, rules);
	const sheet = buildSheet(doc, { rules, improvements, testPenalties });
	const build = doc.created ? null : checkBuild(doc, { rules, improvements, sheet });
	return editorState(db, viewer, row, {
		version: row.version,
		doc,
		rules,
		improvements,
		sheet,
		build
	});
}

/** Refuse to spend karma that is set aside for training. */
async function checkSetAside(db: AppDb, id: string, before: Character, after: Character) {
	const left = balances(after).karma;
	if (left >= balances(before).karma) return;
	const aside = await karmaForTraining(db, id);
	if (left < aside)
		throw new EditError(
			`${aside} karma is set aside for training, which would leave ${left}. Cancel a training to free its karma.`,
			400
		);
}

const moment = (doc: Character) => ({ doc, balances: doc.created ? balances(doc) : undefined });

/** The document that undo or restore puts back, and how the history names that. */
async function earlierVersion(
	db: AppDb,
	row: CharacterRow,
	opts: { undo?: boolean; restore?: number }
) {
	if (opts.restore !== undefined) {
		const found =
			opts.restore === row.version ? undefined : await versionToRestore(db, row.id, opts.restore);
		if (!found) throw new EditError('That version can no longer be restored.', 400);
		const record = {
			kind: 'restore',
			summary: 'Restored an earlier version.',
			restoredFrom: found.savedAt
		} as const;
		return { ...found, record };
	}
	if (opts.undo) {
		const found = await versionToUndo(db, row.id, row.version);
		if (!found) throw new EditError('That change can no longer be undone.', 400);
		return { ...found, record: { kind: 'undo', summary: `Undid: ${found.undone}` } as const };
	}
	return undefined;
}

/** Longest that the commands of one request may keep the process busy, in milliseconds. */
export const MAX_EDIT_MS = 2000;

/** Apply commands in order. Each blocks the process, so other requests are let in between them. */
async function applyAll(
	doc: Character,
	commands: AnyCommand[],
	ctx: Parameters<typeof applyAnyCommand>[2]
): Promise<Character> {
	let busy = 0;
	for (const command of commands) {
		if (busy > MAX_EDIT_MS)
			throw new EditError('That is too much to change at once. Make fewer changes at a time.', 400);
		const start = performance.now();
		doc = applyAnyCommand(doc, command, ctx);
		busy += performance.now() - start;
		await new Promise((done) => setImmediate(done));
	}
	return doc;
}

/**
 * Apply edit commands to a character and save it. `finish` also ends creation, which needs a
 * build with no problems (or the player's word to ignore them) and the starting nuyen roll.
 * Instead of applying commands, `undo` puts back the document from before the latest edit, and
 * `restore` the one saved as that version.
 */
export async function editCharacter(
	db: AppDb,
	storage: PackStorage,
	viewer: Viewer,
	id: string,
	opts: {
		version: number;
		commands: AnyCommand[];
		finish?: FinishOptions;
		undo?: boolean;
		restore?: number;
		quota?: number;
		/** What ends a training: it may use the karma set aside, and put the character in debt. */
		training?: boolean;
		/** The date of new log entries, instead of the real one. */
		now?: string;
		/** How the history names the change, instead of describing the commands. */
		record?: { kind: VersionKind; summary: string };
		/** More to save along with the character. If it throws, nothing is saved. */
		also?: (tx: AppDb) => Promise<void>;
	}
): Promise<EditResult> {
	const row = await getCharacter(db, viewer, id);
	if (!row) throw new EditError('Character not found.', 404);
	if (row.version !== opts.version)
		throw new EditError('Someone else changed this character. Reload to see their changes.', 409);
	if (!Array.isArray(opts.commands) || opts.commands.length > 200)
		throw new EditError('Send up to 200 commands at a time.', 400);
	await checkLinks(db, row, opts.commands);
	const before = parseCharacter(row.doc);
	if (before.created && opts.finish) throw new EditError('The character is already finished.', 400);
	const back = await earlierVersion(db, row, opts);
	// An earlier document goes with the ruleset it was made with, unless that has been deleted.
	const rulesetId = back?.rulesetId ?? row.rulesetId;
	if (rulesetId && rulesetId !== row.rulesetId) await requireAllowedRuleset(db, id, rulesetId);
	const rules = await rulesFor(db, storage, { ...row, rulesetId });
	let doc: Character;
	try {
		const { now, training: debt } = opts;
		const ctx = { rules, newId: randomUUID, debt, ...(now ? { now: () => now } : {}) };
		doc = back ? back.doc : await applyAll(before, opts.commands, ctx);
	} catch (e) {
		if (e instanceof CommandError) throw new EditError(e.message, 400);
		throw e;
	}
	// Whatever was sent or put back, the GM's side of the campaign's contacts is as it is there.
	doc = followCampaign(doc, await heldContacts(db, id, doc));
	// Correcting the log is not spending.
	const spends = opts.commands.some((c) => c.type !== 'editExpense' && c.type !== 'undoExpense');
	if (before.created && spends && !back && !opts.training) await checkSetAside(db, id, before, doc);
	const improvements = await improvementsFor(db, row.id, doc, rules);
	const sheet = buildSheet(doc, { rules, improvements });
	// The document that undo or restore puts back was saved before, whatever the check says of it now.
	// Nor do the GM's changes to a contact, which come without commands, wait for a sheet to be in order.
	const nothingAsked = !opts.commands.length && !opts.finish;
	const hard = back || nothingAsked ? [] : hardProblems(doc, { rules, improvements, sheet });
	if (hard.length) throw new EditError('That change breaks the rules.', 422, hard);
	let build: BuildCheck | null = doc.created
		? null
		: checkBuild(doc, { rules, improvements, sheet });
	let ignored: string[] = [];
	if (opts.finish && build) {
		// CHUMMER: Chummer skips the checks for characters made with "Ignore Character Creation Rules"
		// (CharacterCreate.CheckCharacterValidity). Here the player accepts the problems when finishing.
		if (build.problems.length && !opts.finish.ignoreProblems)
			throw new EditError('The build is not finished yet.', 422, build.problems);
		try {
			doc = startCareer(doc, build, { rules, newId: randomUUID, startingNuyen: opts.finish });
		} catch (e) {
			if (e instanceof CommandError) throw new EditError(e.message, 400);
			throw e;
		}
		ignored = build.problems;
		build = null;
	}
	// Only an edit that makes the document larger needs room, so a full account can still trim.
	const size = JSON.stringify(doc).length;
	const growth = size - JSON.stringify(row.doc).length;
	// The same goes for the largest size, and what undo or restore puts back was saved before.
	if (growth > 0 && !back && size > MAX_CHARACTER_BYTES) throw new EditError(TOO_LARGE, 400);
	if (growth > 0) await room(db, row.ownerId, growth, opts.quota);
	// The same name an import gives it: Chummer lists characters by alias.
	const name = doc.identity.alias.trim() || doc.identity.name.trim() || row.name;
	const version = row.version + 1;
	await db.transaction(async (tx) => {
		const updated = await tx
			.update(schema.characters)
			.set({
				doc,
				name,
				rulesetId,
				metatype: doc.metatype.metavariant?.name ?? doc.metatype.name,
				buildMethod: doc.buildMethod,
				career: doc.created,
				version,
				updatedAt: new Date()
			})
			.where(and(eq(schema.characters.id, id), eq(schema.characters.version, row.version)))
			.returning({ version: schema.characters.version });
		if (!updated.length)
			throw new EditError('Someone else changed this character. Reload to see their changes.', 409);
		await recordVersion(tx, {
			characterId: id,
			version,
			doc,
			rulesetId,
			actorId: viewer.id,
			before: row,
			...(back?.record ??
				opts.record ??
				(opts.finish
					? { kind: 'finish', summary: 'Moved to career mode.' }
					: {
							kind: 'edit',
							summary: describeChange(opts.commands, moment(before), moment(doc))
						}))
		});
		if (name !== row.name) await renameCharacterFolder(tx, id, row.name, name);
		if (opts.restore !== undefined)
			await bookAgain(tx, id, { before: row.version, after: version, restored: opts.restore });
		if (!back) await countDoses(tx, id, before, rules, opts.commands);
		await opts.also?.(tx);
		if (opts.finish || opts.restore !== undefined)
			await tx.insert(schema.auditLog).values({
				actorId: viewer.id,
				action: opts.finish ? 'character.finish' : 'character.restore',
				targetType: 'character',
				targetId: id,
				details: {
					name,
					...(opts.finish ? {} : { version: opts.restore }),
					...(ignored.length ? { ignoredProblems: ignored } : {})
				}
			});
	});
	await trimHistory(db, row.ownerId, opts.quota);
	// Read now that it is saved: a dose may have ended withdrawal.
	const testPenalties = await penaltiesFor(db, row.id, doc, rules);
	const shown = testPenalties.length
		? buildSheet(doc, { rules, improvements, testPenalties })
		: sheet;
	return editorState(db, viewer, row, { version, doc, rules, improvements, sheet: shown, build });
}
