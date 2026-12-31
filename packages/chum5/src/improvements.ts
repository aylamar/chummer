// SPDX-License-Identifier: GPL-3.0-or-later
// The improvements a saved character carries, and the engine's own from the bonus copies each item
// keeps, for the import report.
import {
	createImprovements,
	itemStates,
	improvement,
	isSustained,
	ownerOf,
	type Improvement,
	type ImprovementSource,
	type ImprovementType
} from '@chummer/engine';
import type { XmlNodeJson } from '@chummer/data';
import { bool, child, flag, num, text, type Node } from './xml.ts';

/** The improvements Chummer saved. Port of Chummer/Backend/Improvements/Improvement.cs: Load. */
export function savedImprovements(ch: Node): Improvement[] {
	return (child(ch, 'improvements')?.c ?? [])
		.filter((n) => n.n === 'improvement')
		.map((n) => {
			const i = improvement({
				type: (text(n, 'improvementttype') ?? '') as ImprovementType,
				source: (text(n, 'improvementsource') ?? '') as ImprovementSource,
				sourceName: text(n, 'sourcename') ?? '',
				improvedName: text(n, 'improvedname') ?? '',
				value: num(n, 'val'),
				min: num(n, 'min'),
				max: num(n, 'max'),
				augmented: num(n, 'aug'),
				augmentedMax: num(n, 'augmax'),
				rating: num(n, 'rating', 1),
				condition: text(n, 'condition') ?? '',
				target: text(n, 'target') ?? '',
				exclude: text(n, 'exclude') ?? '',
				addToRating: flag(n, 'addtorating'),
				custom: bool(n, 'custom'),
				enabled: flag(n, 'enabled', true)
			});
			const unique = text(n, 'unique');
			if (unique) i.uniqueName = unique;
			return i;
		});
}

/** Improvement source for each saved element that carries a bonus. */
const SOURCES: Record<string, ImprovementSource> = {
	quality: 'Quality',
	power: 'Power',
	gear: 'Gear',
	armor: 'Armor',
	armormod: 'ArmorMod',
	critterpower: 'CritterPower',
	technique: 'MartialArtTechnique',
	martialarttechnique: 'MartialArtTechnique',
	martialart: 'MartialArt',
	mentorspirit: 'MentorSpirit',
	spell: 'Spell',
	art: 'Art',
	enhancement: 'Enhancement',
	accessory: 'WeaponAccessory',
	weapon: 'Weapon',
	complexform: 'ComplexForm',
	aiprogram: 'AIProgram'
};

export interface ItemBonus {
	element: string;
	name: string;
	source: ImprovementSource;
	sourceName: string;
	rating: number;
	extra: string;
	bonus: XmlNodeJson;
}

/**
 * Every bonus block of every active item, with what Chummer passes to CreateImprovements.
 * Uses the saved copy of each bonus, which is what Chummer applied when the file was saved.
 */
export function itemBonuses(ch: Node, saved: readonly Improvement[]): ItemBonus[] {
	const freeLevels = (power: string, extra: string) =>
		saved
			.filter(
				(i) =>
					i.type === 'AdeptPowerFreeLevels' &&
					i.improvedName === power &&
					(i.uniqueName ?? '') === extra
			)
			.reduce((n, i) => n + i.rating, 0);
	const out: ItemBonus[] = [];
	const walk = (n: Node) => {
		for (const c of n.c ?? []) {
			if (c.n === 'improvements') continue;
			const guid = text(c, 'guid');
			const source =
				c.n === 'cyberware' || c.n === 'metamagic'
					? (text(c, 'improvementsource') as ImprovementSource)
					: SOURCES[c.n];
			if (guid && source && !/^0{8}-/.test(guid)) {
				const equipped = text(c, 'equipped');
				const active = equipped === undefined || equipped.toLowerCase() === 'true';
				let rating = num(c, 'rating', 1) || 1;
				if (c.n === 'power') {
					rating = num(c, 'rating', 0) + freeLevels(text(c, 'name') ?? '', text(c, 'extra') ?? '');
					if (rating === 0) {
						walk(c);
						continue;
					}
				}
				const base = {
					element: c.n,
					name: text(c, 'name') ?? '',
					source,
					sourceName: guid,
					rating,
					extra: text(c, 'extra') ?? ''
				};
				const blocks = ['bonus'];
				if (bool(c, 'wirelesson')) blocks.push('wirelessbonus');
				if (c.n === 'mentorspirit') blocks.push('choice1', 'choice2');
				if (active)
					for (const b of blocks) {
						const bonus = child(c, b);
						if (!bonus?.c?.length) continue;
						const sourceName = b === 'wirelessbonus' ? `${guid}Wireless` : guid;
						// Port of MentorSpirit.cs: each choice keeps what was picked for it.
						const extra = text(c, b.replace('choice', 'extrachoice')) || base.extra;
						out.push({
							...base,
							extra: b.startsWith('choice') ? extra : base.extra,
							sourceName,
							bonus
						});
					}
			}
			walk(c);
		}
	};
	walk(ch);
	return out;
}

/** Run the engine's bonus handlers over every item of a saved character. */
export function engineImprovements(
	ch: Node,
	saved: readonly Improvement[],
	lookup?: (file: string, nameOrId: string) => XmlNodeJson | undefined
): { improvements: Improvement[]; warnings: string[] } {
	const improvements: Improvement[] = [];
	const warnings: string[] = [];
	for (const b of itemBonuses(ch, saved)) {
		const r = createImprovements(b.bonus, {
			source: b.source,
			sourceName: b.sourceName,
			rating: b.rating,
			friendlyName: b.name,
			forcedValue: b.extra,
			lookup
		});
		improvements.push(...r.improvements);
		warnings.push(...r.warnings);
	}
	return { improvements, warnings };
}

/** The lower-cased ids of every item in a character document, nested ones included. */
export function itemIds(doc: unknown): Set<string> {
	const ids = new Set<string>();
	const walk = (v: unknown) => {
		if (Array.isArray(v)) for (const x of v) walk(x);
		else if (v && typeof v === 'object') {
			const id = (v as { id?: unknown }).id;
			if (typeof id === 'string') ids.add(id.toLowerCase());
			for (const x of Object.values(v)) walk(x);
		}
	};
	walk(doc);
	return ids;
}

/**
 * What an item's bonus can add, by the type of the improvement that names it by its id. Port of
 * AddImprovementCollection.cs: AddQuality, addgear, addspell, selectspell, selectinherentaiprogram,
 * addecho, martialart and addware.
 */
export const GRANTS = [
	['SpecificQuality', 'qualities'],
	['Gear', 'gear'],
	['Spell', 'spells'],
	['AIProgram', 'aiPrograms'],
	['Echo', 'metamagics'],
	['MartialArt', 'martialArts'],
	['FreeWare', 'cyberware']
] as const;
export const isGrant = (type: string): boolean => GRANTS.some(([t]) => t === type);

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The improvements of an imported character, as Chummer has them: the saved improvements of items
 * still owned, plus the engine's improvements of items added since the import (ids not in
 * `imported`) and of the custom improvements. Without the import's ids, no item's improvements are
 * added.
 *
 * Gear, armor, weapon accessories and foci follow the document: the saved improvements of one that
 * is not equipped (or bonded) now are off, and on again once it is. A focus bonded, or wireless turned
 * on, since the import gets the engine's improvements.
 *
 * CHUMMER: Character.Load reads the saved improvements and never creates an item's improvements
 * again, so a file keeps what the Chummer that saved it created (SCSi, saved by 5.202, has no
 * Hardwire improvements for its Active Hardwires, and Chummer gives those skills no rating).
 */
export function mergeImprovements(
	saved: readonly Improvement[],
	collected: readonly Improvement[],
	doc: Parameters<typeof itemStates>[0],
	imported: ReadonlySet<string>
): Improvement[] {
	const ids = itemIds(doc);
	const owner = (i: Improvement) => ownerOf(i.sourceName).toLowerCase();
	const added = (id: string) => imported.size > 0 && ids.has(id) && !imported.has(id);
	// Custom improvements are the document's own choices, so the engine's copy always wins.
	const custom = (i: Improvement) => i.custom || i.source === 'Custom';
	const keyOf = (i: Improvement) => `${i.source}|${i.sourceName.toLowerCase()}`;
	const savedKeys = new Set(saved.map(keyOf));
	const active = new Map<string, boolean>();
	const turnedOn = new Set<string>();
	for (const f of itemStates(doc)) {
		for (const k of f.keys) active.set(k, f.active);
		if (f.kind && imported.size && f.active && !f.keys.some((k) => savedKeys.has(k)))
			for (const k of f.keys) turnedOn.add(k);
	}
	return [
		...saved
			.filter(
				(i) =>
					!custom(i) &&
					// A metatype's bonus carries the id of its record, which no item has.
					(i.source === 'Metatype' || !GUID.test(owner(i)) || ids.has(owner(i)))
			)
			.map((i) => {
				const on = active.get(keyOf(i));
				return on === undefined || on === i.enabled ? i : { ...i, enabled: on };
			}),
		// Burned Edge is the document's too. Characters imported before it was have the Edge burned until
		// then among the saved ones, and only what was burned since in the document. So is what a
		// sustained spell does.
		...collected.filter(
			(i) =>
				custom(i) ||
				i.source === 'BurnedEdge' ||
				isSustained(i) ||
				added(owner(i)) ||
				turnedOn.has(keyOf(i))
		)
	];
}
