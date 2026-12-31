// SPDX-License-Identifier: GPL-3.0-or-later
// Import a .chum5 or .chum5lz file: decompress, parse, upgrade, map, link and report.
import { toNodeJson, type RulesBundle, type XmlNodeJson } from '@chummer/data';
import {
	diffImprovements,
	parseCharacter,
	type Character,
	type Improvement
} from '@chummer/engine';
import { parseXml, rootOf } from '@chummer/xml';
import { engineImprovements, itemBonuses, savedImprovements } from './improvements.ts';
import { RulesIndex, linkCharacter, missingBooks, type UnmatchedItem } from './link.ts';
import { decodeLzma } from './lzma.ts';
import { mapCharacter } from './map.ts';
import { checkTotals, type TotalsCheck } from './totals-check.ts';
import { resolveSettings, savedSettings, settingsCustomData } from './settings-match.ts';
import {
	parseVersion,
	upgradeDocument,
	upgradeXmlText,
	type UpgradeNotes,
	type Version
} from './upgrade.ts';
import { list, text, type Node } from './xml.ts';

export class ImportError extends Error {}

export interface ImportReport {
	name: string;
	appVersion: string;
	createdVersion: string;
	/** Items with no record in the ruleset, kept with their saved XML. */
	unmatched: UnmatchedItem[];
	matchedById: number;
	matchedByName: number;
	/** Books the character uses that the ruleset does not have, or has turned off. */
	missingBooks: string[];
	/** Custom data folders the character was made with, and those its setting loads the data with. */
	customData: string[];
	upgrades: UpgradeNotes;
	/** How many of each collection were read, to check that nothing was dropped. */
	counts: Record<string, number>;
	/** The engine's improvements against the saved ones, for items with bonuses. */
	improvements: {
		saved: number;
		matched: number;
		missing: Improvement[];
		extra: Improvement[];
	};
	warnings: string[];
	/** The engine's totals against the ones Chummer saved (needs a ruleset). */
	totals?: TotalsCheck;
}

export interface ImportResult {
	character: Character;
	/** The improvements Chummer saved, the record of truth until the engine covers every bonus. */
	savedImprovements: Improvement[];
	report: ImportReport;
	/** The decompressed XML text. */
	xml: string;
	/**
	 * Portraits (mugshots) as base64 images, and the main one's index or -1. Kept out of the
	 * character document: the app stores images on their own.
	 */
	mugshots: { images: string[]; main: number };
}

export interface ImportOptions {
	/** The ruleset to link items to. Without one, nothing is linked. */
	rules?: RulesBundle | RulesIndex;
	/** Ids for items saved without a GUID. Defaults to crypto.randomUUID. */
	newId?: () => string;
	/** File name, only used in messages. */
	fileName?: string;
}

const utf8 = new TextDecoder('utf-8');

/** The XML text of a .chum5 (plain XML) or .chum5lz (LZMA) file. */
export function chum5Text(input: Uint8Array | string): string {
	if (typeof input === 'string') return input.replace(/^\uFEFF/, '');
	let bytes = input;
	// Plain XML starts with "<" or a UTF-8 byte order mark; anything else is taken as LZMA.
	const start = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;
	if (bytes[start] !== 0x3c) {
		try {
			bytes = decodeLzma(bytes);
		} catch (e) {
			throw new ImportError('This is not a Chummer character file (.chum5 or .chum5lz)', {
				cause: e
			});
		}
	}
	return utf8.decode(bytes).replace(/^\uFEFF/, '');
}

/**
 * Most tags in a file; the largest sample character has 22,000. Reading one takes time that grows
 * with them. Portraits, which make most large files large, have none.
 */
export const MAX_TAGS = 150_000;

function tagCount(xml: string): number {
	let n = 0;
	for (let i = xml.indexOf('<'); i >= 0 && n <= MAX_TAGS; i = xml.indexOf('<', i + 1)) n++;
	return n;
}

/** Item counts per collection in the saved XML, nested items included. */
function savedCounts(ch: Node): Record<string, number> {
	// An item is an element of that name with child elements; fields such as a weapon's
	// <cyberware>True</cyberware> or an armor's <armor>9</armor> are not.
	const isItem = (c: Node, item: string) => c.n === item && !!c.c?.length;
	const count = (n: Node | undefined, item: string): number =>
		(n?.c ?? []).reduce((s, c) => s + (isItem(c, item) ? 1 : 0) + count(c, item), 0);
	const top = (section: string, item: string) =>
		count(
			ch.c?.find((c) => c.n === section),
			item
		);
	return {
		qualities: top('qualities', 'quality'),
		spells: top('spells', 'spell'),
		powers: top('powers', 'power'),
		complexForms: top('complexforms', 'complexform'),
		critterPowers: top('critterpowers', 'critterpower'),
		martialArts: top('martialarts', 'martialart'),
		metamagics: top('metamagics', 'metamagic'),
		contacts: top('contacts', 'contact'),
		spirits: top('spirits', 'spirit'),
		armor: top('armors', 'armor'),
		weapons: count(ch, 'weapon'),
		cyberware: count(ch, 'cyberware'),
		gear: count(ch, 'gear') - top('stackedfoci', 'gear'),
		vehicles: top('vehicles', 'vehicle'),
		lifestyles: top('lifestyles', 'lifestyle'),
		expenses: top('expenses', 'expense')
	};
}

type Doc = Character;
function docCounts(doc: Doc): Record<string, number> {
	type G = Doc['gear'][number];
	type W = Doc['weapons'][number];
	type C = Doc['cyberware'][number];
	const gearN = (g: readonly G[]): number => g.reduce((n, x) => n + 1 + gearN(x.children), 0);
	const weaponN = (w: readonly W[]): number =>
		w.reduce((n, x) => n + 1 + weaponN(x.underbarrel), 0);
	const wareN = (c: readonly C[]): number => c.reduce((n, x) => n + 1 + wareN(x.children), 0);
	const weaponGear = (w: readonly W[]): number =>
		w.reduce(
			(n, x) =>
				n + x.accessories.reduce((m, a) => m + gearN(a.gear), 0) + weaponGear(x.underbarrel),
			0
		);
	const wareGear = (c: readonly C[]): number =>
		c.reduce((n, x) => n + gearN(x.gear) + wareGear(x.children), 0);
	const vehicleWeapons = doc.vehicles.flatMap((v) => [
		...v.weapons,
		...v.mods.flatMap((m) => m.weapons),
		...v.weaponMounts.flatMap((m) => m.weapons)
	]);
	return {
		qualities: doc.qualities.length,
		spells: doc.spells.length,
		powers: doc.powers.length,
		complexForms: doc.complexForms.length,
		critterPowers: doc.critterPowers.length,
		martialArts: doc.martialArts.length,
		metamagics: doc.metamagics.length,
		contacts: doc.contacts.length,
		spirits: doc.spirits.length,
		armor: doc.armor.length,
		weapons: weaponN(doc.weapons) + weaponN(vehicleWeapons),
		cyberware:
			wareN(doc.cyberware) +
			doc.vehicles.reduce((n, v) => n + v.mods.reduce((m, x) => m + wareN(x.cyberware), 0), 0),
		gear:
			gearN(doc.gear) +
			doc.armor.reduce(
				(n, a) => n + gearN(a.gear) + a.mods.reduce((m, x) => m + gearN(x.gear), 0),
				0
			) +
			weaponGear(doc.weapons) +
			weaponGear(vehicleWeapons) +
			wareGear(doc.cyberware) +
			doc.vehicles.reduce((n, v) => n + gearN(v.gear), 0),
		vehicles: doc.vehicles.length,
		lifestyles: doc.lifestyles.length,
		expenses: doc.expenses.length
	};
}

/** Parse a character file and bring its XML up to date. Throws ImportError when it is not one. */
function readRoot(raw: string): { root: XmlNodeJson; version: Version; xml: string } {
	if (tagCount(raw) > MAX_TAGS) throw new ImportError('The file is too large for a character');
	let root: XmlNodeJson;
	try {
		root = toNodeJson(rootOf(parseXml(raw)));
	} catch (e) {
		throw new ImportError('The file is not valid XML', { cause: e });
	}
	if (root.n !== 'character') throw new ImportError('The file has no <character> element');
	const version = parseVersion(text(root, 'appversion'));
	const xml = upgradeXmlText(raw, version);
	if (xml !== raw) root = toNodeJson(rootOf(parseXml(xml)));
	return { root, version, xml };
}

/** Only the improvements Chummer saved in a character file. Throws ImportError as importChum5. */
export const savedImprovementsOf = (input: Uint8Array | string): Improvement[] =>
	savedImprovements(readRoot(chum5Text(input)).root);

/**
 * Import a saved character. Throws ImportError when the file is not a character.
 * Port of the loading steps of Chummer/Backend/Characters/Character.cs: LoadCoreAsync.
 */
export function importChum5(input: Uint8Array | string, opts: ImportOptions = {}): ImportResult {
	const { root, version, xml } = readRoot(chum5Text(input));

	const rules =
		opts.rules instanceof RulesIndex
			? opts.rules
			: opts.rules
				? new RulesIndex(opts.rules)
				: undefined;
	const warnings: string[] = [];
	const nodes = new Map<string, Node>();
	const newId = opts.newId ?? (() => crypto.randomUUID());
	const mapped = mapCharacter(root, {
		warn: (m) => warnings.push(m),
		newId,
		nodes,
		recordName: rules ? (file, id) => rules.nameById(file, id) : undefined
	});

	// Burned Edge is the document's own, so that burning and raising Edge later count from it.
	const all = savedImprovements(root);
	const burned = all.filter((i) => i.source === 'BurnedEdge' && i.improvedName === 'EDG');
	const saved = all.filter((i) => !burned.includes(i));
	mapped.burnedEdge = Math.max(0, -burned.reduce((n, i) => n + i.min * i.rating, 0));
	const languageLimit = saved
		.filter((i) => i.type === 'NativeLanguageLimit')
		.reduce((n, i) => n + i.value, 0);
	const upgrades = upgradeDocument(mapped, version, rules, { languageLimit });
	const link = rules
		? linkCharacter(mapped, rules, (id) => nodes.get(id))
		: { matchedById: 0, matchedByName: 0, unmatched: [] };

	let character: Character;
	try {
		character = parseCharacter(mapped);
	} catch (e) {
		throw new ImportError('The character could not be read', { cause: e });
	}

	// Qualities and gear an item added: the item's SpecificQuality or Gear improvement names them
	// by id (AddImprovementCollection.AddQuality and addgear), so they go with the item.
	const grantedBy = new Map(
		saved
			.filter((i) => (i.type === 'SpecificQuality' || i.type === 'Gear') && i.improvedName)
			.filter((i) => i.sourceName)
			.map((i) => [`${i.type}|${i.improvedName.toLowerCase()}`, i.sourceName])
	);
	const owner = <T extends { id: string; addedBy?: string }>(type: string, x: T): T => {
		const by = x.addedBy ?? grantedBy.get(`${type}|${x.id.toLowerCase()}`);
		return by && by !== x.addedBy ? { ...x, addedBy: by } : x;
	};
	if (grantedBy.size)
		character = {
			...character,
			qualities: character.qualities.map((q) => owner('SpecificQuality', q)),
			gear: character.gear.map((g) => owner('Gear', g))
		};

	// Settings: Chummer swaps a setting it cannot find (such as the old "default.xml") for the
	// closest one it has.
	const settingsRecords = rules?.bundle.files['settings.xml']?.settings ?? [];
	const resolved = resolveSettings(savedSettings(root), settingsRecords);
	if (resolved?.replaced) {
		const builtIn = !/\.xml$/i.test(resolved.record.id);
		upgrades.changes.push(
			`Settings "${character.settings}" replaced with "${resolved.record.name.trim()}", the closest ${builtIn ? 'built-in setting' : 'setting in this ruleset'}`
		);
		character = { ...character, settings: resolved.record.id };
	}

	const items = new Set(itemBonuses(root, saved).map((b) => b.sourceName));
	const fromItems = saved.filter((i) => items.has(i.sourceName));
	const engine = engineImprovements(
		root,
		saved,
		rules ? (file, nameOrId) => findAny(rules, file, nameOrId)?.node : undefined
	);
	const diff = diffImprovements(fromItems, engine.improvements);
	warnings.push(...new Set(engine.warnings));

	const report: ImportReport = {
		name: character.identity.alias || character.identity.name || opts.fileName || '',
		appVersion: text(root, 'appversion') ?? '',
		createdVersion: text(root, 'createdversion') ?? '',
		unmatched: link.unmatched,
		matchedById: link.matchedById,
		matchedByName: link.matchedByName,
		missingBooks: rules ? missingBooks(character, rules) : [],
		// What the character was saved with, and what its setting loads the data with.
		customData: [
			...new Set([
				...list(root, 'customdatadirectorynames', 'directoryname')
					.map((d) => d.t ?? '')
					.filter(Boolean),
				...(resolved ? settingsCustomData(resolved.record) : [])
			])
		],
		upgrades,
		counts: docCounts(character),
		improvements: {
			saved: fromItems.length,
			matched: diff.matched,
			missing: diff.missing,
			extra: diff.extra
		},
		warnings
	};
	if (rules)
		try {
			report.totals = checkTotals(root, character, rules);
		} catch (e) {
			warnings.push(`The totals could not be checked: ${e instanceof Error ? e.message : e}`);
		}
	const expected = savedCounts(root);
	for (const [k, n] of Object.entries(expected))
		if (report.counts[k] !== n)
			warnings.push(`Read ${report.counts[k]} of ${n} ${k}; please report this file`);
	return { character, savedImprovements: saved, report, xml, mugshots: mugshotsOf(root) };
}

/** Port of Character.LoadMugshots: mugshots/mugshot and mainmugshotindex. */
function mugshotsOf(root: Node): { images: string[]; main: number } {
	const all = list(root, 'mugshots', 'mugshot').map((m) => (m.t ?? '').replace(/\s+/g, ''));
	const images = all.filter((m) => m.length > 0);
	const index = Number(text(root, 'mainmugshotindex') ?? -1);
	// Blank mugshots are dropped, so the main index moves down past them.
	const main =
		Number.isInteger(index) && index >= 0 && index < all.length && all[index]
			? all.slice(0, index).filter((m) => m.length > 0).length
			: -1;
	return { images, main };
}

function findAny(rules: RulesIndex, file: string, nameOrId: string) {
	const sections = rules.bundle.files[file];
	if (!sections) return undefined;
	for (const records of Object.values(sections)) {
		const r = records.find(
			(x) => x.name === nameOrId || (x.id && x.id.toLowerCase() === nameOrId.toLowerCase())
		);
		if (r) return r;
	}
	return undefined;
}
