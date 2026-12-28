// SPDX-License-Identifier: GPL-3.0-or-later
// Link imported items to the ruleset: by sourceid, then by name. Items with no record are kept
// with a snapshot of their saved XML and listed in the import report; nothing is dropped.
import {
	RulesIndex,
	textOf,
	type DataRecord,
	type ItemKind,
	type XmlNodeJson
} from '@chummer/data';
export { ITEM_SOURCES, RulesIndex, type ItemKind } from '@chummer/data';
import {
	SAVED_WEAPON_FIELDS,
	type Character,
	type CharacterInput,
	type Cyberware,
	type Gear,
	type SavedWeaponField,
	type Weapon
} from '@chummer/engine';

export interface UnmatchedItem {
	kind: ItemKind;
	name: string;
	id?: string;
	sourceId: string;
	/** The book the item came from, when the ruleset does not have it enabled or at all. */
	source?: string;
}

export interface LinkResult {
	matchedById: number;
	matchedByName: number;
	unmatched: UnmatchedItem[];
}

export interface Linkable {
	id?: string;
	sourceId?: string;
	name: string;
	source?: string;
	snapshot?: unknown;
	cost?: string;
	/** Lifestyles: the record, when the lifestyle has a name of its own. */
	baseLifestyle?: string;
}

/** Equipment whose Load reads the saved <cost> over the record's. */
const SAVED_COST_KINDS = new Set<ItemKind>([
	'armor',
	'armorMod',
	'cyberware',
	'bioware',
	'gear',
	'vehicle',
	'vehicleMod',
	'weapon',
	'accessory',
	'weaponMount'
]);

/**
 * Keep the price Chummer saved. Port of the Load methods of Armor, ArmorMod, Cyberware, Gear,
 * Vehicle, VehicleMod, Weapon, WeaponAccessory and WeaponMount, which read <cost> from the save
 * and never from the record again, so an item keeps its price when the data changes it later;
 * and of Gear.cs: Create, which writes the price picked for a Variable(min-max) cost over the
 * record's.
 */
function keepSavedCost(
	kind: ItemKind,
	it: Linkable & { id?: string },
	record: XmlNodeJson | undefined,
	origin: (id: string) => XmlNodeJson | undefined
) {
	if (!it.id) return;
	const cost = record?.c?.find((c) => c.n === 'cost')?.t?.trim() ?? '';
	const saved = origin(it.id)
		?.c?.find((c) => c.n === 'cost')
		?.t?.trim();
	if (cost.startsWith('Variable(')) {
		// The lowest price is what the engine uses when none was picked.
		const lowest = /^Variable\((\d+(?:\.\d+)?)-/.exec(cost)?.[1];
		if (saved && Number.isFinite(Number(saved)) && Number(saved) !== Number(lowest))
			it.cost = String(Number(saved));
		return;
	}
	// Included gear costs nothing whatever its saved price (Vehicle.Create saves 0).
	if ((it as { includedInParent?: boolean }).includedInParent && saved === '0') return;
	if (SAVED_COST_KINDS.has(kind) && saved && saved !== cost) it.cost = saved;
}

/**
 * Keep the weapon fields Chummer saved where the record's differ. Port of Weapon.cs: Load, which
 * reads <spec>, <spec2>, <accuracy> and the weapon's other stats from the save (BLUE's Streetline
 * Special has no spec, where the record now says Semi-Automatics; Gangerbean's Browning Phantom
 * accuracy 4, where it now says 3).
 */
function keepSavedFields(
	it: Linkable & { saved?: Partial<Record<SavedWeaponField, string>> },
	record: XmlNodeJson | undefined,
	origin: (id: string) => XmlNodeJson | undefined
) {
	const node = it.id ? origin(it.id) : undefined;
	if (!node) return;
	for (const key of SAVED_WEAPON_FIELDS) {
		const mine = node.c?.find((c) => c.n === key);
		if (!mine) continue;
		const value = mine.t?.trim() ?? '';
		if (value !== (record?.c?.find((c) => c.n === key)?.t?.trim() ?? ''))
			(it.saved ??= {})[key] = value;
	}
}

/**
 * Visit everything on a character that comes from a rules record, nested items included. Custom
 * drugs are built from components, so only the components are visited.
 */
export function visitItems(doc: CharacterInput, visit: (kind: ItemKind, it: Linkable) => void) {
	const each = (kind: ItemKind, items: readonly Linkable[] | undefined) => {
		for (const it of items ?? []) visit(kind, it);
	};
	visit('metatype', doc.metatype);
	each('skill', doc.skills);
	each('knowledgeSkill', doc.knowledgeSkills);
	each('quality', doc.qualities);
	each('spell', doc.spells);
	each('power', doc.powers);
	each('enhancement', doc.enhancements);
	each('complexForm', doc.complexForms);
	each('aiProgram', doc.aiPrograms);
	each('critterPower', doc.critterPowers);
	for (const m of doc.martialArts ?? []) {
		visit('martialArt', m);
		each('technique', m.techniques);
	}
	for (const m of doc.metamagics ?? []) visit(m.kind === 'Echo' ? 'echo' : 'metamagic', m);
	each('art', doc.arts);
	each('mentorSpirit', doc.mentorSpirits);
	if (doc.tradition) visit('tradition', doc.tradition);

	const gearTree = (items: readonly Gear[] | undefined) => {
		for (const g of items ?? []) {
			visit('gear', g);
			gearTree(g.children);
		}
	};
	const weaponTree = (items: readonly Weapon[] | undefined) => {
		for (const w of items ?? []) {
			visit('weapon', w);
			for (const a of w.accessories ?? []) {
				visit('accessory', a);
				gearTree(a.gear);
			}
			weaponTree(w.underbarrel);
		}
	};
	const wareTree = (items: readonly Cyberware[] | undefined) => {
		for (const c of items ?? []) {
			visit(c.kind === 'Bioware' ? 'bioware' : 'cyberware', c);
			wareTree(c.children);
			gearTree(c.gear);
		}
	};
	for (const a of doc.armor ?? []) {
		visit('armor', a);
		for (const m of a.mods ?? []) {
			visit('armorMod', m);
			gearTree(m.gear as Gear[] | undefined);
		}
		gearTree(a.gear as Gear[] | undefined);
	}
	weaponTree(doc.weapons as Weapon[] | undefined);
	wareTree(doc.cyberware as Cyberware[] | undefined);
	gearTree(doc.gear as Gear[] | undefined);
	for (const v of doc.vehicles ?? []) {
		visit('vehicle', v);
		for (const m of v.mods ?? []) {
			visit('vehicleMod', m);
			weaponTree(m.weapons as Weapon[] | undefined);
			wareTree(m.cyberware as Cyberware[] | undefined);
		}
		for (const w of v.weaponMounts ?? []) {
			visit('weaponMount', w);
			weaponTree(w.weapons as Weapon[] | undefined);
			each('vehicleMod', w.mods);
		}
		weaponTree(v.weapons as Weapon[] | undefined);
		gearTree(v.gear as Gear[] | undefined);
	}
	for (const l of doc.lifestyles ?? []) {
		visit('lifestyle', l);
		each('lifestyleQuality', l.qualities);
	}
	for (const d of doc.drugs ?? []) each('drugComponent', d.components);
}

/** The record of an item visitItems gives, by sourceid, then by name. */
export function recordFor(rules: RulesIndex, kind: ItemKind, it: Linkable): DataRecord | undefined {
	const id = it.sourceId ?? '';
	// Exotic skills are saved as "Name (Specific)"; the record is "Name".
	if (kind === 'skill') return rules.find(kind, id, it.name.replace(/ \(.*\)$/, ''));
	// Advanced lifestyles are named by the user; their base lifestyle is the record.
	if (kind === 'lifestyle')
		return rules.find(kind, id, it.baseLifestyle || it.name) ?? rules.find(kind, '', it.name);
	return rules.find(kind, id, it.name);
}

/**
 * Match every item of a mapped character to the ruleset, filling in sourceId from the record when
 * the item matched by name. `origin` gives each item's saved XML, kept as a snapshot when unmatched.
 */
export function linkCharacter(
	doc: CharacterInput,
	rules: RulesIndex,
	origin: (id: string) => XmlNodeJson | undefined
): LinkResult {
	const result: LinkResult = { matchedById: 0, matchedByName: 0, unmatched: [] };
	visitItems(doc, (kind, it) => {
		const sourceId = it.sourceId ?? '';
		// Knowledge skills are free text; only the ones with an id are checked.
		if (kind === 'knowledgeSkill' && !sourceId) return;
		const record = recordFor(rules, kind, it);
		if (!record) {
			const node = it.id ? origin(it.id) : undefined;
			if (node) it.snapshot = node;
			result.unmatched.push({ kind, name: it.name, id: it.id, sourceId, source: it.source });
			return;
		}
		// An exotic skill or named lifestyle keeps its own id: the record is only what it is based on.
		const basedOn = kind === 'skill' || kind === 'lifestyle';
		if (sourceId && (basedOn || record.id?.toLowerCase() === sourceId.toLowerCase()))
			result.matchedById++;
		else {
			result.matchedByName++;
			if (record.id) it.sourceId = record.id.toLowerCase();
		}
		keepSavedCost(kind, it, record.node, origin);
		if (kind === 'weapon') keepSavedFields(it, record.node, origin);
	});
	for (const m of doc.mentorSpirits ?? []) linkMentorChoices(m, rules, origin);
	return result;
}

/** The character's books that the ruleset does not have, or has turned off. */
export function missingBooks(doc: Pick<Character, 'sources'>, rules: RulesIndex): string[] {
	return doc.sources.filter((s) => !s.startsWith('custom:') && !bookOn(rules, s));
}

/** Whether the ruleset has a book and allows it. An empty list allows every book. */
export function bookOn({ bundle }: RulesIndex, code: string): boolean {
	return (
		bundle.books.some((b) => b.code === code) &&
		(bundle.enabledBooks.length === 0 || bundle.enabledBooks.includes(code))
	);
}

/** Leaf elements with their text, in document order: two bonuses are the same if these match. */
function signature(node: XmlNodeJson | undefined): string {
	const out: string[] = [];
	const walk = (n: XmlNodeJson) => {
		if (n.c?.length) n.c.forEach(walk);
		else out.push(`${n.n}=${(n.t ?? '').trim()}`);
	};
	node?.c?.forEach(walk);
	return out.join(';');
}

/**
 * Name the mentor spirit choices a saved character made. Chummer saves the chosen choice's bonus
 * (<choice1>, <choice2>; MentorSpirit.Save) and, in newer files, the value it selected
 * (<extrachoice1>); the choice is the one in the data whose bonus matches, or whose name is the
 * saved value.
 */
function linkMentorChoices(
	m: { id?: string; sourceId?: string; name: string; choices?: Record<string, string> },
	rules: RulesIndex,
	origin: (id: string) => XmlNodeJson | undefined
) {
	const record = rules.find('mentorSpirit', m.sourceId ?? '', m.name)?.node;
	const options =
		record?.c?.find((c) => c.n === 'choices')?.c?.filter((c) => c.n === 'choice') ?? [];
	const saved = m.id ? origin(m.id) : undefined;
	const choices = { ...m.choices };
	for (const k of ['1', '2']) {
		const bonus = saved?.c?.find((c) => c.n === `choice${k}`);
		const sig = signature(bonus);
		const extra = choices[`extra${k}`];
		const match =
			(sig && options.find((o) => signature(o.c?.find((c) => c.n === 'bonus')) === sig)) ||
			(extra && options.find((o) => textOf(o, 'name') === extra));
		const name = match ? textOf(match, 'name') : undefined;
		if (name) choices[`choice${k}`] = name;
	}
	m.choices = Object.keys(choices).length ? choices : undefined;
}
