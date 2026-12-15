// SPDX-License-Identifier: GPL-3.0-or-later
// Test helper: reads Chummer's sample characters to check bonus handlers against the improvements
// Chummer saved. Each item in a .chum5 keeps a copy of its bonus XML, its rating and its choice.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { compileRuleset, toNodeJson, type DataRecord, type XmlNodeJson } from '@chummer/data';
import { parseXml, rootOf } from '@chummer/xml';
import { createImprovements } from '../bonus.ts';
import { improvement, type Improvement } from '../improvement.ts';
import type { ImprovementSource, ImprovementType } from '../improvement-types.ts';
import type { LimbWare } from '../limbs.ts';
import '../handlers/index.ts';

export const CHARACTERS_DIR = resolve(import.meta.dirname, '../../../../.fixtures/characters');
export const haveCharacters = existsSync(CHARACTERS_DIR);

export const DATA_DIR = resolve(import.meta.dirname, '../../../../.fixtures/data');

let index: { byId: Map<string, DataRecord>; byName: Map<string, DataRecord> } | null = null;
/** Every record of Chummer's base data, by id and by file + name. */
export function dataIndex() {
	if (index) return index;
	const base: Record<string, string> = {};
	for (const f of readdirSync(DATA_DIR))
		if (f.endsWith('.xml')) base[f] = readFileSync(join(DATA_DIR, f), 'utf8');
	const { bundle } = compileRuleset({ base });
	const byId = new Map<string, DataRecord>();
	const byName = new Map<string, DataRecord>();
	for (const [file, sections] of Object.entries(bundle.files))
		for (const records of Object.values(sections))
			for (const r of records) {
				if (r.id) byId.set(r.id.toLowerCase(), r);
				if (r.name && !byName.has(`${file}|${r.name}`)) byName.set(`${file}|${r.name}`, r);
			}
	return (index = { byId, byName });
}
export const lookup = (file: string, nameOrId: string): XmlNodeJson | undefined => {
	const ix = dataIndex();
	return (ix.byId.get(nameOrId.toLowerCase()) ?? ix.byName.get(`${file}|${nameOrId}`))?.node;
};

export function loadCharacter(file: string): XmlNodeJson {
	const xml = readFileSync(join(CHARACTERS_DIR, file), 'utf8').replace(/^\uFEFF/, '');
	return toNodeJson(rootOf(parseXml(xml)));
}
export const characterFiles = (): string[] =>
	haveCharacters
		? readdirSync(CHARACTERS_DIR)
				.filter((f) => f.endsWith('.chum5'))
				.sort()
		: [];

const text = (n: XmlNodeJson | undefined, name: string) => n?.c?.find((c) => c.n === name)?.t;
const num = (n: XmlNodeJson, name: string, d = 0) => {
	const v = Number(text(n, name));
	return Number.isFinite(v) ? v : d;
};
const isTrue = (s: string | undefined) => s?.toLowerCase() === 'true';

/** The improvements Chummer saved. Port of Improvement.Load's field list. */
export function savedImprovements(ch: XmlNodeJson): Improvement[] {
	const list = ch.c?.find((c) => c.n === 'improvements')?.c ?? [];
	return list.map((n) => {
		const unique = text(n, 'unique');
		const i = improvement({
			type: text(n, 'improvementttype') as ImprovementType,
			source: text(n, 'improvementsource') as ImprovementSource,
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
			addToRating: isTrue(text(n, 'addtorating')),
			custom: isTrue(text(n, 'custom')),
			enabled: isTrue(text(n, 'enabled') ?? 'True')
		});
		if (unique) i.uniqueName = unique;
		return i;
	});
}

const SOURCES: Record<string, ImprovementSource> = {
	quality: 'Quality',
	power: 'Power',
	gear: 'Gear',
	armor: 'Armor',
	armormod: 'ArmorMod',
	critterpower: 'CritterPower',
	technique: 'MartialArtTechnique',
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

/** Free power levels granted by other items, from the saved improvements. */
function freeLevels(ch: XmlNodeJson, power: string): number {
	return savedImprovements(ch)
		.filter((i) => i.type === 'AdeptPowerFreeLevels' && i.improvedName === power)
		.reduce((n, i) => n + i.rating, 0);
}

/** Every bonus block of every item that applies, with what Chummer passes to CreateImprovements. */
export function itemBonuses(ch: XmlNodeJson): ItemBonus[] {
	const out: ItemBonus[] = [];
	const walk = (n: XmlNodeJson) => {
		for (const c of n.c ?? []) {
			if (c.n === 'improvements') continue;
			const guid = text(c, 'guid');
			const source =
				c.n === 'cyberware' || c.n === 'metamagic'
					? (text(c, 'improvementsource') as ImprovementSource)
					: SOURCES[c.n];
			if (guid && source && !/^0{8}-/.test(guid)) {
				const equipped = text(c, 'equipped');
				const active = equipped === undefined || isTrue(equipped);
				let rating = num(c, 'rating', 1) || 1;
				if (c.n === 'power') rating = num(c, 'rating', 0) + freeLevels(ch, text(c, 'name') ?? '');
				if (c.n === 'power' && rating === 0) {
					walk(c);
					continue;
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
				if (isTrue(text(c, 'wirelesson'))) blocks.push('wirelessbonus');
				if (c.n === 'mentorspirit') blocks.push('choice1', 'choice2');
				if (active)
					for (const b of blocks) {
						// The saved copy, as Chummer saved it: newer data has changed some bonuses
						// since these characters were made, so this checks the handlers, not the data.
						const bonus = c.c?.find((x) => x.n === b);
						if (bonus?.c?.length) out.push({ ...base, bonus });
					}
			}
			walk(c);
		}
	};
	walk(ch);
	return out;
}

/** Run the engine's handlers over every item bonus of a saved character. */
export function engineImprovements(ch: XmlNodeJson): {
	improvements: Improvement[];
	warnings: string[];
} {
	const improvements: Improvement[] = [];
	const warnings: string[] = [];
	for (const b of itemBonuses(ch)) {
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

/** Saved attribute rows: choices, metatype limits and Chummer's total. */
export function savedAttributes(ch: XmlNodeJson) {
	const attrs =
		ch.c?.find((c) => c.n === 'attributes')?.c?.filter((c) => c.n === 'attribute') ?? [];
	return attrs.map((a) => ({
		abbrev: text(a, 'name') ?? '',
		category: text(a, 'metatypecategory') ?? '',
		metatypeMin: num(a, 'metatypemin'),
		metatypeMax: num(a, 'metatypemax'),
		metatypeAugMax: num(a, 'metatypeaugmax'),
		base: num(a, 'base'),
		karma: num(a, 'karma'),
		totalValue: num(a, 'totalvalue')
	}));
}

/** The character's cyberware as the limb code needs it. */
export function limbWare(ch: XmlNodeJson): LimbWare[] {
	const toWare = (n: XmlNodeJson): LimbWare => ({
		name: text(n, 'name') ?? '',
		category: text(n, 'category') ?? '',
		limbSlot: text(n, 'limbslot') ?? '',
		limbSlotCount: num(n, 'limbslotcount', 1),
		inheritAttributes: isTrue(text(n, 'inheritattributes')),
		plugsIntoModularMount: text(n, 'plugsintomodularmount') ?? '',
		rating: num(n, 'rating'),
		children: (n.c?.find((c) => c.n === 'children')?.c ?? []).map(toWare)
	});
	return (ch.c?.find((c) => c.n === 'cyberwares')?.c ?? []).map(toWare);
}

export const characterText = text;
