// SPDX-License-Identifier: GPL-3.0-or-later
// Weapon statistics with accessories, wireless bonuses and loaded ammunition.
import { evaluate, needsEvaluation, standardRound } from '@chummer/expr';
import { childNode, textOf, type XmlNodeJson } from '@chummer/data';
import {
	closeParts,
	improvementParts,
	type Formula,
	type Namer,
	type PoolPart
} from './formulas.ts';
import { valueOf, type Improvement } from './improvement.ts';
import type { ImprovementType } from './improvement-types.ts';

/** An equipped-or-not accessory with its rules record. */
export interface AccessoryInput {
	name: string;
	rating: number;
	equipped: boolean;
	wirelessOn: boolean;
	node?: XmlNodeJson;
}

/** Loaded ammunition: the gear's record, its rating, and the records of its equipped children. */
export interface AmmoInput {
	node?: XmlNodeJson;
	rating: number;
	children: { node?: XmlNodeJson; rating: number }[];
}

export interface WeaponStatsInput {
	name: string;
	category: string;
	/** The weapon's dice pool skill (Chummer's Skill.DictionaryKey). */
	skill: string;
	rating: number;
	wirelessOn: boolean;
	node?: XmlNodeJson;
	accessories: AccessoryInput[];
	ammo?: AmmoInput;
	/** An attribute's total value (STR for melee and thrown weapons, and so on). */
	attr: (abbrev: string) => number;
	/** The physical limit, for weapons whose accuracy is "Physical". */
	physicalLimit: number;
	improvements: readonly Improvement[];
	created: boolean;
	settings: {
		moreLethalGameplay: boolean;
		unarmedImprovementsApplyToWeapons: boolean;
		restrictRecoil: boolean;
	};
	/** ranges.xml range records, by name. */
	ranges: { name: string; node: XmlNodeJson }[];
	/** Cyberware and vehicle weapons use their own strength; others the character's. */
	strength?: number;
	/**
	 * An underbarrel weapon that came with its parent and has the same range type inherits the
	 * parent's built-in, equipped smartgun accessories (Weapon.cs: GetTotalAccuracy).
	 */
	parentSmartguns?: AccessoryInput[];
	/** Names an improvement in the formulas. */
	nameOf?: Namer;
}

/** Range band upper limits in metres; `min` is the closest the weapon can fire. */
export interface WeaponRanges {
	category: string;
	min: number;
	short: number;
	medium: number;
	long: number;
	extreme: number;
}

export interface WeaponStats {
	damage: string;
	ap: string;
	rc: string;
	accuracy: string;
	mode: string;
	/** Firing modes the weapon allows, in Chummer's order (SS, SA, BF, FA, Special). */
	modes: string[];
	ammo: string;
	/** Rounds per clip: the first number in the ammo string, or 0. */
	capacity: number;
	requireAmmo: boolean;
	ranges?: WeaponRanges;
	alternateRanges?: WeaponRanges;
	/** How the numbers above add up. Left out for text that is no number, such as "Grenade". */
	formulas: { damage?: Formula; ap?: Formula; accuracy?: Formula; rc?: Formula };
}

const blank = (s: string | undefined): s is undefined =>
	!s || s === '0' || s === '+0' || s === '-0';
const withRating = (s: string, rating: number) =>
	s.replace(/\{Rating\}/g, String(rating)).replace(/\bRating\b/g, String(rating));
const trimPlus = (s: string) => s.replace(/^\+/, '');

const thrown = (input: WeaponStatsInput) =>
	input.category === 'Throwing Weapons' || input.skill === 'Throwing Weapons';

/**
 * Port of Weapon.cs: ProcessAttributesInXPath. A weapon's STR is its own strength (cyberware and
 * vehicle weapons) or the character's, plus ThrowSTR for thrown weapons, and ThrowRangeSTR too
 * when working out range.
 */
function attrOf(input: WeaponStatsInput, abbrev: string, forRange = false): number {
	if (abbrev !== 'STR') return input.attr(abbrev);
	let str = input.strength ?? input.attr('STR');
	if (thrown(input)) {
		const o = { created: input.created };
		let bonus = valueOf(input.improvements, 'ThrowSTR', o).value;
		if (forRange) bonus += valueOf(input.improvements, 'ThrowRangeSTR', o).value;
		str += standardRound(bonus);
	}
	return str;
}

/** Port of Chummer's ProcessRatingStringAsDec: fill attributes and Rating, then evaluate. */
function evalNumber(
	text: string,
	input: WeaponStatsInput,
	rating: number,
	forRange = false
): number | undefined {
	const filled = withRating(text, rating).replace(/\{(\w+)\}/g, (_, a: string) =>
		String(attrOf(input, a, forRange))
	);
	try {
		return needsEvaluation(filled) ? evaluate(filled) : Number(filled);
	} catch {
		return undefined;
	}
}

/**
 * One source of weapon bonuses: the weapon's own wireless bonus, an accessory's fields and its
 * wireless bonus, or the loaded ammunition's weapon bonus.
 */
interface BonusSource {
	/** Who gives it, for the formulas. */
	name: string;
	get: (key: string) => string | undefined;
	rating: number;
	/** An accessory's own fields (not a bonus node): its names differ, and Smartguns don't stack. */
	accessory?: AccessoryInput;
}

function bonusNode(
	node: XmlNodeJson | undefined,
	rating: number,
	name: string
): BonusSource | undefined {
	if (!node) return undefined;
	return { name, get: (k) => textOf(node, k), rating };
}

const WIRELESS = 'Wireless bonus';
const ammoName = (node: XmlNodeJson | undefined) => textOf(node, 'name') ?? 'Ammunition';

const sumOf = (used: readonly Improvement[]) => used.reduce((n, i) => n + i.value, 0);
const improvementLines = (input: WeaponStatsInput, used: readonly Improvement[]) =>
	improvementParts(used, input.nameOf ?? ((i) => i.source));

const SIGNS: Record<string, string> = { '-': '−', '*': '×', '/': '÷' };

/** The weapon's own value in a formula: "Weapon", or the sum behind it, such as "STR 5 + 2". */
function ownLabel(text: string, input: WeaponStatsInput): string {
	if (!/\{\w+\}|\bPhysical\b/.test(text)) return 'Weapon';
	return withRating(text, input.rating)
		.replace(/\{(\w+)\}/g, (_, a: string) => `${a} ${attrOf(input, a)}`)
		.replace(/\bPhysical\b/g, `Physical limit ${input.physicalLimit}`)
		.replace(/\s*([-+*/])\s*/g, (_, op: string) => ` ${SIGNS[op] ?? op} `)
		.replace(/^\((.*)\)$/, '$1');
}

/** The bonus sources in Chummer's order, for one stat. */
function sources(input: WeaponStatsInput, opts: { includeAmmo: boolean }): BonusSource[] {
	const out: BonusSource[] = [];
	if (input.wirelessOn) {
		const s = bonusNode(childNode(input.node, 'wirelessweaponbonus'), input.rating, WIRELESS);
		if (s) out.push(s);
	}
	for (const a of input.accessories) {
		if (!a.equipped) continue;
		out.push({ name: a.name, get: (k) => textOf(a.node, k), rating: a.rating, accessory: a });
		if (input.wirelessOn && a.wirelessOn) {
			const s = bonusNode(
				childNode(a.node, 'wirelessweaponbonus'),
				a.rating,
				`${a.name}, wireless`
			);
			if (s) out.push(s);
		}
	}
	if (opts.includeAmmo && input.ammo) {
		const flechette =
			(textOf(input.node, 'damage') ?? '').includes('(f)') && ammoCategory(input) !== 'Gear';
		const pick = (node: XmlNodeJson | undefined) =>
			(flechette ? childNode(node, 'flechetteweaponbonus') : undefined) ??
			childNode(node, 'weaponbonus');
		const own = bonusNode(pick(input.ammo.node), input.ammo.rating, ammoName(input.ammo.node));
		if (own) out.push(own);
		for (const c of input.ammo.children) {
			const s = bonusNode(pick(c.node), c.rating, ammoName(c.node));
			if (s) out.push(s);
		}
	}
	return out;
}

function ammoCategory(input: WeaponStatsInput): string {
	return textOf(input.node, 'ammocategory') ?? input.category;
}

/** Port of Weapon.GetWeaponCategoryImprovements: the improvements it adds up. */
function categoryImprovements(input: WeaponStatsInput, type: ImprovementType): Improvement[] {
	const category = input.category === 'Unarmed' ? 'Unarmed Combat' : input.category;
	const names = [category];
	if (input.skill && category !== input.skill) names.push(input.skill);
	if (category.startsWith('Cyberware ')) names.push(category.slice('Cyberware '.length));
	return names.flatMap(
		(improvedName) =>
			valueOf(input.improvements, type, { created: input.created, improvedName }).used
	);
}

const unarmedApplies = (input: WeaponStatsInput) =>
	input.name === 'Unarmed Attack' ||
	(input.skill === 'Unarmed Combat' && input.settings.unarmedImprovementsApplyToWeapons);

function splitDamageType(text: string): { rest: string; type: string; extra: string } {
	let rest = text;
	let type = '';
	let extra = '';
	if (rest.includes('P or S')) {
		type = 'P or S';
		rest = rest.replace('P or S', '');
	} else if (rest.includes('P')) {
		type = 'P';
		rest = rest.replace(/P/g, '');
	} else if (rest.includes('S')) {
		type = 'S';
		rest = rest.replace(/S/g, '');
	} else if (rest.includes('(M)')) {
		type = 'M';
		rest = rest.replace('(M)', '');
	}
	for (const e of ['(e)', '(f)', '(fire)'])
		if (rest.includes(e)) {
			extra = e;
			rest = rest.replace(e, '');
			break;
		}
	return { rest, type, extra };
}

/** Port of Chummer/Backend/Equipment/Weapon.cs: CalculatedDamage. */
export function weaponDamage(
	input: WeaponStatsInput,
	includeAmmo = true,
	/** Receives the lines that add up to the number. */
	parts: PoolPart[] = []
): string {
	const raw = textOf(input.node, 'damage') ?? '';
	let damage = withRating(raw, input.rating).replace(/\{(\w+)\}/g, (_, a: string) =>
		String(attrOf(input, a))
	);
	const min = /min\(([^)]*)\)/.exec(damage);
	if (min) {
		const values = min[1]!
			.split(',')
			.map((v) => Number(v.trim()))
			.filter((v) => Number.isFinite(v));
		damage = damage.replace(min[0], String(values.length ? Math.min(...values) : 0));
	}
	const split = splitDamageType(damage);
	let { type, extra } = split;
	damage = split.rest;
	if (/\/m\)| Radius\)/.test(damage)) {
		const at = damage.indexOf('(');
		const splash = damage.slice(at, damage.indexOf(')', at) + 1);
		extra += ` ${splash}`;
		damage = damage.replace(splash, '').trim();
	}
	const improvements = categoryImprovements(input, 'WeaponCategoryDV');
	const o = { created: input.created };
	if (input.name === 'Unarmed Attack') {
		if (type === 'S' && valueOf(input.improvements, 'UnarmedDVPhysical', o).used.length) type = 'P';
		improvements.push(...valueOf(input.improvements, 'UnarmedDV', o).used);
	} else if (unarmedApplies(input))
		improvements.push(...valueOf(input.improvements, 'UnarmedDV', o).used);
	const lethal = input.settings.moreLethalGameplay ? 2 : 0;
	const improve = sumOf(improvements) + lethal;

	let replaced = false;
	let bonus = '';
	// Without the damage type; the S of STR is no Stun.
	const plain = splitDamageType(raw.replace(/\{STR\}/g, '{#}')).rest.replace(/\{#\}/g, '{STR}');
	let own = ownLabel(plain.trim(), input);
	const added: PoolPart[] = [];
	for (const s of sources(input, { includeAmmo })) {
		const dtype = s.get('damagetype');
		if (dtype) {
			type = '';
			extra = dtype;
		}
		const add = s.get('damage');
		if (!blank(add)) {
			const text = trimPlus(withRating(add, s.rating));
			bonus += `+(${text})`;
			added.push({ label: s.name, value: evalNumber(text, input, s.rating) ?? 0 });
		}
		const rep = s.get('damagereplace');
		if (rep) {
			replaced = true;
			own = s.name;
			damage = rep;
		}
	}
	const unboosted = splitDamageType(damage).rest;
	if (bonus) damage += bonus;
	if (replaced) {
		const r = splitDamageType(damage);
		damage = r.rest;
		type = r.type || type;
		extra = r.extra || extra;
	}
	if (!damage.trim()) return type + extra;
	if (damage.includes('//')) return damage.replace('//', '/') + type + extra;
	const value = evalNumber(damage, input, input.rating);
	// CHUMMER: Chummer shows NaN for damage it can't evaluate ("Grenade"); the book text is kept.
	if (value === undefined) return raw;
	// Port of CalculatedDamage: WeaponCategoryDV and the like count even when the damage is replaced.
	let total = standardRound(value + improve);
	parts.push(
		...closeParts(
			[
				{ label: own, value: evalNumber(unboosted, input, input.rating) ?? 0 },
				...added,
				...improvementLines(input, improvements),
				...(lethal ? [{ label: 'More lethal gameplay', value: lethal }] : [])
			],
			total
		)
	);
	if (input.name === 'Unarmed Attack (Smashing Blow)') {
		parts.push({ label: 'Smashing Blow doubles it', value: total });
		total *= 2;
	}
	return `${total}${type}${extra}`;
}

/** Port of Weapon.cs: TotalAP. */
export function weaponAp(
	input: WeaponStatsInput,
	includeAmmo = true,
	parts: PoolPart[] = []
): string {
	let ap = withRating(textOf(input.node, 'ap') ?? '', input.rating);
	const flechetteWeapon = (textOf(input.node, 'damage') ?? '').includes('(f)');
	let bonus = '';
	let own = ownLabel(ap, input);
	const added: PoolPart[] = [];
	for (const s of sources(input, { includeAmmo })) {
		// An accessory that turns flechette rounds' damage type off doesn't change their AP.
		if (s.accessory && flechetteWeapon && (s.get('damagetype') ?? '').includes('(f)')) continue;
		const rep = s.get('apreplace');
		if (rep) {
			ap = withRating(rep, s.rating);
			own = s.name;
		}
		const add = s.get('ap');
		if (!blank(add)) {
			const text = trimPlus(withRating(add, s.rating));
			bonus += `+(${text})`;
			added.push({ label: s.name, value: evalNumber(text, input, s.rating) ?? 0 });
		}
	}
	const o = { created: input.created };
	const unarmed = unarmedApplies(input) ? valueOf(input.improvements, 'UnarmedAP', o).used : [];
	const category = categoryImprovements(input, 'WeaponCategoryAP');
	const improve = standardRound(sumOf(unarmed)) + standardRound(sumOf(category));
	if (ap === '-') ap = '0';
	const base = ap;
	if (bonus) ap += bonus;
	if (ap.includes('//')) return ap.replace('//', '/');
	const value = evalNumber(ap, input, input.rating);
	if (value === undefined) return ap;
	const total = standardRound(value) + improve;
	parts.push(
		...closeParts(
			[
				{ label: own, value: evalNumber(base, input, input.rating) ?? 0 },
				...added,
				...improvementLines(input, [...unarmed, ...category])
			],
			total
		)
	);
	return total === 0 ? '-' : total > 0 ? `+${total}` : String(total);
}

/** Port of Weapon.cs: TotalRC. Returns "base" or "base (with deployables)". */
export function weaponRc(
	input: WeaponStatsInput,
	includeAmmo = true,
	parts: PoolPart[] = []
): string {
	const rcText = withRating(textOf(input.node, 'rc') ?? '', input.rating);
	const at = rcText.indexOf('(');
	let baseText = '0';
	let fullText: string;
	if (at !== -1) {
		if (at === 0) fullText = rcText;
		else {
			baseText = rcText.slice(0, at);
			fullText = rcText.slice(at);
		}
	} else baseText = fullText = rcText;
	let rcBase = parseInt(baseText, 10) || 0;
	let rcFull = parseInt(fullText.replace(/[()]/g, ''), 10) || 0;
	parts.push({ label: 'Weapon', value: rcFull });
	/** The best of each group, with the accessory that gives it. */
	const groups: PoolPart[] = [];
	const deployGroups: PoolPart[] = [];
	const deployed = (name: string) => `${name}, when deployed`;
	const addBonus = (s: string | undefined, label: string) => {
		const n = s ? parseInt(s, 10) : NaN;
		if (Number.isFinite(n)) {
			rcBase += n;
			rcFull += n;
			parts.push({ label, value: n });
		}
	};
	if (input.wirelessOn)
		addBonus(textOf(childNode(input.node, 'wirelessweaponbonus'), 'rc'), WIRELESS);
	for (const a of input.accessories) {
		if (!a.equipped) continue;
		const rc = textOf(a.node, 'rc');
		const group = Number(textOf(a.node, 'rcgroup') ?? 0) || 0;
		const deployable = textOf(a.node, 'rcdeployable') === 'True';
		if (rc && input.settings.restrictRecoil && group !== 0) {
			const v = evalNumber(rc, input, a.rating) ?? 0;
			const list = deployable ? deployGroups : groups;
			while (list.length < group) list.push({ label: '', value: Number.NEGATIVE_INFINITY });
			if (list[group - 1]!.value < v)
				list[group - 1] = { label: deployable ? deployed(a.name) : a.name, value: v };
		} else if (rc && Number.isFinite(parseInt(rc, 10))) {
			const n = parseInt(rc, 10);
			rcFull += n;
			if (!deployable) rcBase += n;
			parts.push({ label: deployable ? deployed(a.name) : a.name, value: n });
		}
		if (input.wirelessOn && a.wirelessOn)
			addBonus(textOf(childNode(a.node, 'wirelessweaponbonus'), 'rc'), `${a.name}, wireless`);
	}
	// Ammo RC bonuses (rare): weaponbonus/rc on the loaded rounds and their children.
	if (includeAmmo && input.ammo) {
		const ammoOnly = sources({ ...input, wirelessOn: false, accessories: [] }, { includeAmmo });
		for (const s of ammoOnly) addBonus(s.get('rc'), s.name);
	}
	for (const g of [...groups, ...deployGroups]) {
		if (!Number.isFinite(g.value)) continue;
		const value = standardRound(g.value);
		if (groups.includes(g)) rcBase += value;
		rcFull += value;
		parts.push({ label: g.label, value });
	}
	const str = attrOf(input, 'STR');
	// Port of DivAwayFromZero(3), plus the 1 everyone gets.
	const strRc = Math.sign(str) * Math.ceil(Math.abs(str) / 3);
	rcBase += strRc + 1;
	rcFull += strRc + 1;
	parts.push(
		{ label: `STR ${str} ÷ 3, rounded up`, value: strRc },
		{ label: 'Everyone', value: 1 }
	);
	return rcFull > rcBase ? `${rcBase} (${rcFull})` : String(rcBase);
}

const ACCURACY_NO_STACK = (name: string) => name.startsWith('Smartgun') || name.includes('Sight');

/** Port of Weapon.cs: GetTotalAccuracy. */
export function weaponAccuracyTotal(
	input: WeaponStatsInput,
	includeAmmo = true,
	parts: PoolPart[] = []
): string {
	let accuracy = textOf(input.node, 'accuracy') ?? '';
	if (!accuracy) return '';
	let own = ownLabel(accuracy, input);
	/** What is added, as text to evaluate. */
	const added: { label: string; text: string }[] = [];
	const nonStacking: { label: string; text: string }[] = [];
	if (input.wirelessOn) {
		const w = childNode(input.node, 'wirelessweaponbonus');
		const rep = textOf(w, 'accuracyreplace');
		if (rep) [accuracy, own] = [rep, WIRELESS];
		const add = textOf(w, 'accuracy');
		if (!blank(add)) added.push({ label: WIRELESS, text: trimPlus(add) });
	}
	for (const a of input.accessories) {
		if (!a.equipped) continue;
		const mine = textOf(a.node, 'accuracy');
		if (!blank(mine))
			(ACCURACY_NO_STACK(a.name) ? nonStacking : added).push({
				label: a.name,
				text: trimPlus(withRating(mine, a.rating))
			});
		if (input.wirelessOn && a.wirelessOn) {
			const w = childNode(a.node, 'wirelessweaponbonus');
			const rep = textOf(w, 'accuracyreplace');
			if (rep) [accuracy, own] = [withRating(rep, a.rating), a.name];
			const add = textOf(w, 'accuracy');
			if (!blank(add)) {
				const text = trimPlus(withRating(add, a.rating));
				if (!ACCURACY_NO_STACK(a.name)) added.push({ label: `${a.name}, wireless`, text });
				else if (!blank(mine)) {
					const last = nonStacking.at(-1)!;
					last.text = `(${last.text}) + (${text})`;
				} else nonStacking.push({ label: `${a.name}, wireless`, text });
			}
		}
	}
	// Port of GetTotalAccuracy: underbarrel weapons inherit the parent's built-in smartgun.
	for (const a of input.parentSmartguns ?? []) {
		const mine = textOf(a.node, 'accuracy');
		if (mine) nonStacking.push({ label: a.name, text: trimPlus(withRating(mine, a.rating)) });
	}
	const valueIn = (text: string) => evalNumber(text, input, input.rating) ?? 0;
	if (nonStacking.length)
		added.push(nonStacking.reduce((a, b) => (valueIn(b.text) > valueIn(a.text) ? b : a)));
	if (includeAmmo && input.ammo)
		for (const s of sources({ ...input, wirelessOn: false, accessories: [] }, { includeAmmo })) {
			const rep = s.get('accuracyreplace');
			if (rep) [accuracy, own] = [withRating(rep, s.rating), s.name];
			const add = s.get('accuracy');
			if (!blank(add)) added.push({ label: s.name, text: trimPlus(withRating(add, s.rating)) });
		}
	accuracy = accuracy.replace(/\bPhysical\b/g, String(input.physicalLimit));
	const base = accuracy;
	if (added.length) accuracy = `(${accuracy})${added.map((a) => `+(${a.text})`).join('')}`;
	const value = evalNumber(accuracy, input, input.rating);
	if (value === undefined) return accuracy;
	const improvements = [input.name, input.skill].filter(Boolean).flatMap(
		(improvedName) =>
			valueOf(input.improvements, 'WeaponSkillAccuracy', {
				created: input.created,
				improvedName
			}).used
	);
	const upper = input.name.toUpperCase();
	for (const i of input.improvements) {
		if (i.enabled === false || i.type !== 'WeaponAccuracy') continue;
		if (
			i.improvedName.startsWith('[contains]') &&
			upper.includes(i.improvedName.slice('[contains]'.length).toUpperCase())
		)
			improvements.push(i);
	}
	const total = standardRound(value) + standardRound(sumOf(improvements));
	parts.push(
		...closeParts(
			[
				{ label: own, value: valueIn(base) },
				...added.map((a) => ({ label: a.label, value: valueIn(a.text) })),
				...improvementLines(input, improvements)
			],
			total
		)
	);
	return String(total);
}

const MODE_ORDER = ['SS', 'SA', 'BF', 'FA', 'Special'];

/** Port of Weapon.cs: CalculatedMode. */
export function weaponModes(input: WeaponStatsInput, includeAmmo = true): string[] {
	const modes = new Set((textOf(input.node, 'mode') ?? '').split('/').filter(Boolean));
	const added = new Set<string>();
	const apply = (add?: string, replace?: string) => {
		if (add) for (const m of add.split('/').filter(Boolean)) added.add(m);
		if (replace) {
			modes.clear();
			for (const m of replace.split('/').filter(Boolean)) modes.add(m);
		}
	};
	for (const s of sources(input, { includeAmmo })) {
		if (s.accessory) apply(s.get('firemode'), s.get('firemodereplace'));
		else apply(s.get('firemode'), s.get('modereplace'));
	}
	for (const m of added) modes.add(m);
	return MODE_ORDER.filter((m) => modes.has(m));
}

/** Port of Weapon.cs: CalculatedAmmo (capacity bonuses from accessories). */
export function weaponAmmo(input: WeaponStatsInput): string {
	let ammos = (textOf(input.node, 'ammo') ?? '').split(' ').filter(Boolean);
	let bonusPercent = 0;
	for (const a of input.accessories) {
		if (!a.equipped) continue;
		const rep = textOf(a.node, 'ammoreplace');
		if (rep) ammos = rep.split(' ').filter(Boolean);
		const b = textOf(a.node, 'ammobonus');
		if (b) bonusPercent += evalNumber(b, input, a.rating) ?? 0;
	}
	const modifiers = input.accessories
		.filter((a) => a.equipped)
		.map((a) => textOf(a.node, 'modifyammocapacity'))
		.filter((m): m is string => !!m);
	return ammos
		.map((ammo) => {
			const at = ammo.indexOf('(');
			if (at === -1) return ammo;
			let count = ammo.slice(0, at);
			let prepend = '';
			const mul = count.search(/[x×*]/);
			if (mul !== -1) {
				prepend = count.slice(0, mul + 1);
				count = count.slice(mul + 1);
			}
			let expr = count;
			for (const m of modifiers) expr = `(${expr}${m})`;
			// Port of Weapon.AmmoCapacity: "Weapon" in a modifier is the clip's own size.
			expr = expr.replace(/\bWeapon\b/g, count);
			let value = evalNumber(expr, input, input.rating);
			if (value === undefined) return ammo;
			if (bonusPercent) value += (value * bonusPercent) / 100;
			return `${prepend}${standardRound(value)}${ammo.slice(at)}`;
		})
		.join(' ');
}

/** Port of Weapon.cs: GetRange and GetRangeBonus, for one range category. */
function rangesFor(input: WeaponStatsInput, alternate: boolean): WeaponRanges | undefined {
	let category = input.category;
	if (alternate) {
		category = textOf(input.node, 'alternaterange') ?? '';
		if (!category.trim()) return undefined;
	} else if (textOf(input.node, 'range')) category = textOf(input.node, 'range')!;
	if (input.wirelessOn) {
		const r = textOf(childNode(input.node, 'wirelessweaponbonus'), 'userange');
		if (r) category = r;
	}
	for (const a of input.accessories) {
		if (!a.equipped) continue;
		const r = textOf(a.node, 'replacerange');
		if (r) category = r;
	}
	if (input.ammo)
		for (const s of sources(
			{ ...input, wirelessOn: false, accessories: [] },
			{ includeAmmo: true }
		)) {
			const r = s.get('userange');
			if (r) category = r;
		}
	const rec = input.ranges.find((r) => r.name === category);
	if (!rec) return undefined;
	let bonus = '';
	if (input.wirelessOn) {
		const b = textOf(childNode(input.node, 'wirelessweaponbonus'), 'rangebonus');
		if (!blank(b)) bonus += `(${trimPlus(b)})`;
	}
	for (const a of input.accessories) {
		if (!a.equipped) continue;
		const b = textOf(a.node, 'rangebonus');
		if (!blank(b)) bonus += `${bonus ? '+' : ''}(${trimPlus(withRating(b, a.rating))})`;
		if (input.wirelessOn && a.wirelessOn) {
			const w = textOf(childNode(a.node, 'wirelessweaponbonus'), 'rangebonus');
			if (!blank(w)) bonus += `${bonus ? '+' : ''}(${trimPlus(withRating(w, a.rating))})`;
		}
	}
	if (input.ammo)
		for (const s of sources(
			{ ...input, wirelessOn: false, accessories: [] },
			{ includeAmmo: true }
		)) {
			const b = s.get('rangebonus');
			if (!blank(b)) bonus += `${bonus ? '+' : ''}(${trimPlus(b)})`;
		}
	const modifier = 1 + (bonus ? (evalNumber(bonus, input, input.rating) ?? 0) : 0) / 100;
	const multiplier = Number(textOf(input.node, 'rangemultiply') ?? 1) || 1;
	const throwRange = thrown(input)
		? valueOf(input.improvements, 'ThrowRange', { created: input.created }).value
		: 0;
	const band = (key: string) => {
		const text = textOf(rec.node, key);
		if (text === undefined) return -1;
		const v = evalNumber(text, input, input.rating, true);
		if (v === undefined) return -1;
		return Math.round((v + throwRange) * multiplier * modifier * 100) / 100;
	};
	return {
		category,
		min: band('min'),
		short: band('short'),
		medium: band('medium'),
		long: band('long'),
		extreme: band('extreme')
	};
}

/** Every computed statistic of a weapon. */
export function weaponStats(input: WeaponStatsInput): WeaponStats {
	const ammo = weaponAmmo(input);
	const modes = weaponModes(input);
	const isMelee = textOf(input.node, 'type') === 'Melee';
	const capacityMatch = /^(?:\d+[x×*])?(\d+)/.exec(ammo);
	const lines = { damage: [], ap: [], accuracy: [], rc: [] } as Record<
		keyof WeaponStats['formulas'],
		PoolPart[]
	>;
	const numbers = {
		damage: weaponDamage(input, true, lines.damage),
		ap: weaponAp(input, true, lines.ap),
		rc: isMelee ? '' : weaponRc(input, true, lines.rc),
		accuracy: weaponAccuracyTotal(input, true, lines.accuracy)
	};
	const formulas: WeaponStats['formulas'] = {};
	for (const key of ['damage', 'ap', 'accuracy', 'rc'] as const)
		if (lines[key].length)
			formulas[key] = {
				parts: lines[key].filter((p, i) => i === 0 || p.value),
				total: numbers[key]
			};
	return {
		...numbers,
		formulas,
		mode: modes.join('/'),
		modes,
		ammo,
		capacity: capacityMatch ? Number(capacityMatch[1]) : 0,
		requireAmmo: textOf(input.node, 'requireammo') !== 'False',
		...(isMelee
			? {}
			: {
					ranges: rangesFor(input, false),
					alternateRanges: rangesFor(input, true)
				})
	};
}
