// SPDX-License-Identifier: GPL-3.0-or-later
// What a tradition's spirits and a stream's sprites are and can do: which spirit covers which spell
// category, and the attributes, skills and powers of a spirit at a Force.
// Stats are a port of Chummer/Backend/Characters/Spirit.cs: Print. The categories are a port of
// Chummer/Backend/Uniques/Tradition.cs: RebuildSpiritList.
import {
	childNode,
	childNodes,
	nodeText,
	textOf,
	type RulesIndex,
	type XmlNodeJson
} from '@chummer/data';
import { standardRound, tryEvaluate } from '@chummer/expr';
import type { Character } from './character.ts';
import type { Improvement } from './improvement.ts';
import { skillLimit, type LimitName } from './roll-limits.ts';
import type { PoolPart } from './formulas.ts';

export const SPIRIT_CATEGORIES = [
	'combat',
	'detection',
	'health',
	'illusion',
	'manipulation'
] as const;
export type SpiritCategory = (typeof SPIRIT_CATEGORIES)[number];

/** Tradition.CustomMagicalTraditionGuid: the tradition whose spirits the player picks. */
const CUSTOM_TRADITION = '616ba093-306c-45fc-8f41-0b98c8cccb46';

export interface TraditionSpirit {
	name: string;
	/** The spell categories it covers. Empty for sprites, and for spirits from other sources. */
	categories: SpiritCategory[];
}

/** A type of spirit or sprite as the rules define it, with formulas in F (Force or Level). */
export interface SpiritType {
	name: string;
	kind: 'Spirit' | 'Sprite';
	source?: string;
	page?: string;
	/** Attribute formulas, in order. A sprite's are its Matrix attributes and Resonance. */
	attributes: { name: string; formula: string }[];
	initiative: string;
	initiativeDice: number;
	/** `attribute` is empty when the skill is rolled with Force or Level. */
	skills: { name: string; attribute: string; rating: string; category: string }[];
	powers: string[];
	optionalPowers: string[];
	/** Formulas for how many optional powers it gets; they add up. */
	optionalCounts: string[];
	weaknesses: string[];
}

export interface SpiritSkill {
	name: string;
	attribute: string;
	pool: number;
	parts: PoolPart[];
	/** The limit the test most likely has. */
	limit?: { name: string; value: number };
}

export interface SpiritStats {
	attributes: { name: string; value: number }[];
	/** Left out for a spirit without a body, such as a watcher. */
	initiative?: { value: number; dice: number };
	/** For spirits with an astral form. */
	astralInitiative?: { value: number; dice: number };
	skills: SpiritSkill[];
	/** A sprite has none. */
	limits: { name: LimitName; value: number }[];
	/** Boxes on each condition monitor. */
	monitors: { name: string; boxes: number }[];
	/** Dice to avoid an attack, and to resist its damage without armor. */
	defense?: number;
	resist?: number;
	/** Immunity to Normal Weapons while materialized: hardened armor against nonmagical weapons. */
	hardenedArmor?: number;
	/** How many optional powers it gets at this Force. */
	optionalCount: number;
}

function traditionRecord(doc: Character, rules: RulesIndex, sprite: boolean) {
	const records = rules.bundle.files[sprite ? 'streams.xml' : 'traditions.xml']?.traditions ?? [];
	const t = doc.tradition;
	return (
		(t && records.find((r) => r.id.toLowerCase() === t.sourceId || r.name === t.name)) ??
		(sprite ? (records.find((r) => r.name === 'Default') ?? records[0]) : undefined)
	);
}

const usesSprites = (doc: Character) => doc.resEnabled && !doc.magEnabled;

/** Every spirit in traditions.xml, for the player of a custom tradition to pick from. */
const everySpirit = (rules: RulesIndex): string[] =>
	(rules.bundle.files['traditions.xml']?.spirits ?? [])
		.map((r) => r.name)
		.sort((a, b) => a.localeCompare(b));

/**
 * The spirits a magician can summon or the sprites a technomancer can compile, with the spell
 * categories their tradition gives them.
 */
export function traditionSpirits(
	doc: Character,
	rules: RulesIndex,
	improvements: readonly Improvement[] = []
): TraditionSpirit[] {
	const sprite = usesSprites(doc);
	const found = new Map<string, SpiritCategory[]>();
	const add = (name: string, category?: SpiritCategory) => {
		const categories = found.get(name) ?? [];
		if (category && !categories.includes(category)) categories.push(category);
		found.set(name, categories);
	};
	const listed = childNode(traditionRecord(doc, rules, sprite)?.node, 'spirits');
	for (const category of SPIRIT_CATEGORIES) {
		// A saved character names the spirits itself (Tradition.Load), as a custom tradition must.
		const name = doc.tradition?.spirits[category] || textOf(listed, `spirit${category}`);
		if (name) add(name.trim(), category);
	}
	for (const c of childNodes(listed, 'spirit')) if (c.t) add(c.t.trim());
	// CHUMMER: like AddSpirit below, for the sprite picked with Sprite Affinity.
	if (sprite)
		for (const i of improvements)
			if (i.type === 'AddSprite' && i.enabled !== false && i.improvedName) add(i.improvedName);
	if (!sprite) {
		// CHUMMER: Chummer's spirit list control is not in the ported source. Following the
		// improvement names, AddSpirit adds a spirit type and LimitSpiritCategory keeps only the
		// limited types. A tradition that names no spirits (Toxic) offers those it limits to.
		const names = (type: string) =>
			improvements.flatMap((i) =>
				i.type === type && i.enabled !== false && i.improvedName ? [i.improvedName] : []
			);
		const limits = names('LimitSpiritCategory');
		if (!found.size && doc.tradition && !isCustomTradition(doc)) limits.forEach((n) => add(n));
		names('AddSpirit').forEach((n) => add(n));
		if (limits.length) for (const n of [...found.keys()]) if (!limits.includes(n)) found.delete(n);
	}
	return [...found].map(([name, categories]) => ({ name, categories }));
}

/** Port of Tradition.cs: IsCustomTradition. */
export const isCustomTradition = (doc: Character): boolean =>
	doc.tradition?.sourceId.toLowerCase() === CUSTOM_TRADITION;

/** What the character can bind or register, for the editor. */
export function spiritOptions(
	doc: Character,
	rules: RulesIndex,
	improvements?: readonly Improvement[]
): {
	kind: 'Spirit' | 'Sprite';
	names: string[];
	/** The spirits a custom tradition can give each category. Empty for any other tradition. */
	custom: string[];
} {
	return {
		kind: usesSprites(doc) ? 'Sprite' : 'Spirit',
		names: traditionSpirits(doc, rules, improvements).map((s) => s.name),
		custom: doc.magEnabled && isCustomTradition(doc) ? everySpirit(rules) : []
	};
}

const SPIRIT_ATTRIBUTES = ['BOD', 'AGI', 'REA', 'STR', 'CHA', 'INT', 'LOG', 'WIL'];
/**
 * CHUMMER: streams.xml keeps a sprite's Matrix attributes under the names of a character's mental
 * attributes, and Chummer prints those names. The numbers match Attack, Sleaze, Data Processing and
 * Firewall in the rulebook (SR5 258), so call them that.
 */
const SPRITE_ATTRIBUTES = {
	Attack: 'cha',
	Sleaze: 'int',
	'Data Processing': 'log',
	Firewall: 'wil'
};

const texts = (parent: XmlNodeJson | undefined, name: string): string[] =>
	childNodes(parent, name).flatMap((n) => {
		const text = nodeText(n).trim();
		if (!text) return [];
		return [n.a?.select ? `${text} (${n.a.select})` : text];
	});

/** The rules for a type of spirit or sprite, or undefined when the ruleset has none by that name. */
export function spiritType(
	rules: RulesIndex,
	kind: 'Spirit' | 'Sprite',
	name: string,
	/** How the tradition's spirits take form (Tradition.SpiritForm). */
	form = 'Materialization'
): SpiritType | undefined {
	const sprite = kind === 'Sprite';
	const record = rules.bundle.files[sprite ? 'streams.xml' : 'traditions.xml']?.spirits?.find(
		(r) => r.name === name
	);
	if (!record) return undefined;
	const node = record.node;
	const critter = rules.bundle.files['critters.xml']?.metatypes?.find((r) => r.name === name)?.node;
	const bonus = childNode(critter, 'bonus');

	const attributes: SpiritType['attributes'] = [];
	// CHUMMER: Chummer prints an attribute the data gives as a plain 0 (a watcher's Body) as 1, its
	// lowest value. It means the spirit has none, so leave it out.
	const add = (label: string, formula: string | undefined) => {
		if (formula && formula !== '0') attributes.push({ name: label, formula });
	};
	if (sprite) {
		for (const [label, tag] of Object.entries(SPRITE_ATTRIBUTES)) add(label, textOf(node, tag));
		add('Resonance', 'F');
	} else {
		for (const a of SPIRIT_ATTRIBUTES) add(a, textOf(node, a.toLowerCase()));
		// Most records leave these out; the critter of the same name has them.
		add('EDG', textOf(node, 'edg') ?? textOf(critter, 'edgmin') ?? 'F/2');
		add('ESS', textOf(node, 'ess') ?? 'F');
		add('MAG', textOf(node, 'mag') ?? 'F');
	}

	// How many optional powers a type gets is only in critters.xml, and so are the ones a data pack
	// adds to sprites. Toxic spirits have no critter: one for every 3 points of Force (SR5 303).
	const granted = childNodes(bonus, 'optionalpowers');
	const own = texts(childNode(node, 'optionalpowers'), 'power');
	const optionalPowers = own.length ? own : granted.flatMap((g) => texts(g, 'optionalpower'));
	const counts = granted.flatMap((g) => (g.a?.count ? [g.a.count] : []));

	return {
		name,
		kind,
		source: textOf(node, 'source'),
		page: textOf(node, 'page'),
		attributes,
		initiative: textOf(node, 'ini') ?? 'F*2',
		// A spirit's critter record has an extra initiative pass on top of the first die. Chummer has
		// no dice for sprites: they use 4D6 (SR5 258).
		initiativeDice: sprite ? 4 : 1 + Number(textOf(bonus, 'initiativepass') ?? (critter ? 0 : 1)),
		skills: childNodes(childNode(node, 'skills'), 'skill').map((s) => ({
			name: nodeText(s).trim(),
			attribute: (s.a?.attr ?? '').toUpperCase(),
			rating: s.a?.rating || 'F',
			category: textOf(rules.find('skill', '', nodeText(s).trim())?.node, 'category') ?? ''
		})),
		// CHUMMER: Chummer keeps the tradition's spirit form but always prints Materialization. Spirits
		// of a possession tradition have Possession in its place.
		powers: texts(childNode(node, 'powers'), 'power').map((p) =>
			p === 'Materialization' ? form : p
		),
		optionalPowers,
		optionalCounts: optionalPowers.length ? (counts.length ? counts : sprite ? [] : ['F/3']) : [],
		weaknesses: texts(childNode(node, 'weaknesses'), 'weakness')
	};
}

/** The spirit form of the character's tradition: Materialization, Possession or Inhabitation. */
export const spiritForm = (doc: Character, rules: RulesIndex): string =>
	textOf(traditionRecord(doc, rules, false)?.node, 'spiritform') ?? 'Materialization';

/** How many optional powers a type gets at a Force. */
export const optionalPowerCount = (type: SpiritType, force: number): number =>
	type.optionalCounts.reduce(
		(n, c) => n + Math.floor(tryEvaluate(c, { F: force, MAG: force, RES: force }) ?? 0),
		0
	);

/** A type's numbers at a Force or Level. Port of Spirit.cs: Print. */
export function spiritStats(type: SpiritType, force: number): SpiritStats {
	// Spirit.Print: rounded away from zero, at least 1, and the Force when the formula is no good.
	const value = (formula: string) =>
		Math.max(standardRound(tryEvaluate(formula, { F: force }) ?? force), 1);
	const attributes = type.attributes.map((a) => ({ name: a.name, value: value(a.formula) }));
	const get = (name: string) => attributes.find((a) => a.name === name)?.value;
	const sum = (...names: string[]) => names.reduce((n, a) => n + (get(a) ?? 0), 0);
	const sprite = type.kind === 'Sprite';
	const boxes = (n: number) => 8 + Math.ceil(n / 2);
	const third = (n: number) => Math.ceil(n / 3);
	const has = (power: string) => type.powers.includes(power);

	const body = get('BOD') !== undefined;
	const astral = !sprite && has('Astral Form');
	// Ports of Character.LimitPhysical, LimitMental and LimitSocial.
	const mental = third(sum('LOG', 'LOG', 'INT', 'WIL'));
	const social = third(sum('CHA', 'CHA', 'WIL', 'ESS'));
	const limits: SpiritStats['limits'] = [];
	if (body && !sprite)
		limits.push({ name: 'Physical', value: third(sum('STR', 'STR', 'BOD', 'REA')) });
	if (!sprite) limits.push({ name: 'Mental', value: mental }, { name: 'Social', value: social });
	if (astral) limits.push({ name: 'Astral', value: Math.max(mental, social) });

	// The rulebook's stat blocks have this for each type (SR5 303). It is Reaction + Intuition, but
	// one less for the types with a higher Intuition (Fire and Man); the data agrees with the book.
	const initiative = { value: value(type.initiative), dice: type.initiativeDice };
	// CHUMMER: Chummer prints no astral initiative for a spirit. The stat blocks give every type
	// Force x 2 + 3D6, whatever its Intuition. Elementals, with half the Intuition, get twice that.
	const twice = type.initiative.includes('F*2') ? 2 * force : sum('INT', 'INT');

	const skills = type.skills.map((s): SpiritSkill => {
		// Spirit.Print: a skill with no attribute uses the Force.
		const attribute = get(s.attribute);
		// CHUMMER: Spirit.Print takes the Force as the rating of every skill, but the data gives
		// watchers and homunculi half of it, here and in critters.xml.
		const rating = value(s.rating);
		// What limits a sprite depends on the Matrix action, not the skill.
		const usual = sprite ? undefined : skillLimit(s).limit;
		return {
			name: s.name,
			attribute: attribute === undefined ? '' : s.attribute,
			pool: rating + (attribute ?? force),
			parts: [
				{ label: 'Rating', value: rating },
				{
					label: attribute === undefined ? (sprite ? 'Level' : 'Force') : s.attribute,
					value: attribute ?? force
				}
			],
			limit:
				s.attribute === 'MAG'
					? { name: 'Force', value: force }
					: limits.find((l) => l.name === usual)
		};
	});

	return {
		attributes,
		...(sprite || body ? { initiative } : {}),
		...(astral ? { astralInitiative: body ? { value: twice, dice: 3 } : initiative } : {}),
		skills,
		limits,
		// Ports of Character.PhysicalCM and StunCM.
		monitors: sprite
			? [{ name: 'Matrix', boxes: boxes(force) }]
			: [
					...(body ? [{ name: 'Physical', boxes: boxes(sum('BOD')) }] : []),
					{ name: 'Stun', boxes: boxes(sum('WIL')) }
				],
		...(body && !sprite ? { defense: sum('REA', 'INT'), resist: sum('BOD') } : {}),
		// Not in Chummer: a materialized spirit has Immunity to Normal Weapons, which against
		// nonmagical weapons is hardened armor
		// of twice its Essence (SR5 397 and 398).
		...(has('Materialization') ? { hardenedArmor: 2 * (get('ESS') ?? force) } : {}),
		optionalCount: optionalPowerCount(type, force)
	};
}
