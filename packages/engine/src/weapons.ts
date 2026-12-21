// SPDX-License-Identifier: GPL-3.0-or-later
// Weapon statistics with accessories, wireless bonuses and loaded ammunition.
import { evaluate, needsEvaluation, standardRound } from '@chummer/expr';
import { childNode, textOf, type XmlNodeJson } from '@chummer/data';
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
	get: (key: string) => string | undefined;
	rating: number;
	/** An accessory's own fields (not a bonus node): its names differ, and Smartguns don't stack. */
	accessory?: AccessoryInput;
}

function bonusNode(node: XmlNodeJson | undefined, rating: number): BonusSource | undefined {
	if (!node) return undefined;
	return { get: (k) => textOf(node, k), rating };
}

/** The bonus sources in Chummer's order, for one stat. */
function sources(input: WeaponStatsInput, opts: { includeAmmo: boolean }): BonusSource[] {
	const out: BonusSource[] = [];
	if (input.wirelessOn) {
		const s = bonusNode(childNode(input.node, 'wirelessweaponbonus'), input.rating);
		if (s) out.push(s);
	}
	for (const a of input.accessories) {
		if (!a.equipped) continue;
		out.push({ get: (k) => textOf(a.node, k), rating: a.rating, accessory: a });
		if (input.wirelessOn && a.wirelessOn) {
			const s = bonusNode(childNode(a.node, 'wirelessweaponbonus'), a.rating);
			if (s) out.push(s);
		}
	}
	if (opts.includeAmmo && input.ammo) {
		const flechette =
			(textOf(input.node, 'damage') ?? '').includes('(f)') && ammoCategory(input) !== 'Gear';
		const pick = (node: XmlNodeJson | undefined) =>
			(flechette ? childNode(node, 'flechetteweaponbonus') : undefined) ??
			childNode(node, 'weaponbonus');
		const own = bonusNode(pick(input.ammo.node), input.ammo.rating);
		if (own) out.push(own);
		for (const c of input.ammo.children) {
			const s = bonusNode(pick(c.node), c.rating);
			if (s) out.push(s);
		}
	}
	return out;
}

function ammoCategory(input: WeaponStatsInput): string {
	return textOf(input.node, 'ammocategory') ?? input.category;
}

/** Port of Weapon.GetWeaponCategoryImprovements. */
function categoryImprovements(input: WeaponStatsInput, type: ImprovementType): number {
	const o = { created: input.created };
	const category = input.category === 'Unarmed' ? 'Unarmed Combat' : input.category;
	let n = valueOf(input.improvements, type, { ...o, improvedName: category }).value;
	if (input.skill && category !== input.skill)
		n += valueOf(input.improvements, type, { ...o, improvedName: input.skill }).value;
	if (category.startsWith('Cyberware '))
		n += valueOf(input.improvements, type, {
			...o,
			improvedName: category.slice('Cyberware '.length)
		}).value;
	return n;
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
export function weaponDamage(input: WeaponStatsInput, includeAmmo = true): string {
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
	let improve = categoryImprovements(input, 'WeaponCategoryDV');
	const o = { created: input.created };
	if (input.name === 'Unarmed Attack') {
		if (type === 'S' && valueOf(input.improvements, 'UnarmedDVPhysical', o).used.length) type = 'P';
		improve += valueOf(input.improvements, 'UnarmedDV', o).value;
	} else if (unarmedApplies(input)) improve += valueOf(input.improvements, 'UnarmedDV', o).value;
	if (input.settings.moreLethalGameplay) improve += 2;

	let replaced = false;
	let bonus = '';
	for (const s of sources(input, { includeAmmo })) {
		const dtype = s.get('damagetype');
		if (dtype) {
			type = '';
			extra = dtype;
		}
		const add = s.get('damage');
		if (!blank(add)) bonus += `+(${trimPlus(withRating(add, s.rating))})`;
		const rep = s.get('damagereplace');
		if (rep) {
			replaced = true;
			damage = rep;
		}
	}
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
	if (input.name === 'Unarmed Attack (Smashing Blow)') total *= 2;
	return `${total}${type}${extra}`;
}

/** Port of Weapon.cs: TotalAP. */
export function weaponAp(input: WeaponStatsInput, includeAmmo = true): string {
	let ap = withRating(textOf(input.node, 'ap') ?? '', input.rating);
	const flechetteWeapon = (textOf(input.node, 'damage') ?? '').includes('(f)');
	let bonus = '';
	for (const s of sources(input, { includeAmmo })) {
		// An accessory that turns flechette rounds' damage type off doesn't change their AP.
		if (s.accessory && flechetteWeapon && (s.get('damagetype') ?? '').includes('(f)')) continue;
		const rep = s.get('apreplace');
		if (rep) ap = withRating(rep, s.rating);
		const add = s.get('ap');
		if (!blank(add)) bonus += `+(${trimPlus(withRating(add, s.rating))})`;
	}
	let improve = 0;
	const o = { created: input.created };
	if (unarmedApplies(input))
		improve += standardRound(valueOf(input.improvements, 'UnarmedAP', o).value);
	improve += standardRound(categoryImprovements(input, 'WeaponCategoryAP'));
	if (ap === '-') ap = '0';
	if (bonus) ap += bonus;
	if (ap.includes('//')) return ap.replace('//', '/');
	const value = evalNumber(ap, input, input.rating);
	if (value === undefined) return ap;
	const total = standardRound(value) + improve;
	return total === 0 ? '-' : total > 0 ? `+${total}` : String(total);
}

/** Port of Weapon.cs: TotalRC. Returns "base" or "base (with deployables)". */
export function weaponRc(input: WeaponStatsInput, includeAmmo = true): string {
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
	const groups: number[] = [];
	const deployGroups: number[] = [];
	const addBonus = (s?: string) => {
		const n = s ? parseInt(s, 10) : NaN;
		if (Number.isFinite(n)) {
			rcBase += n;
			rcFull += n;
		}
	};
	if (input.wirelessOn) addBonus(textOf(childNode(input.node, 'wirelessweaponbonus'), 'rc'));
	for (const a of input.accessories) {
		if (!a.equipped) continue;
		const rc = textOf(a.node, 'rc');
		const group = Number(textOf(a.node, 'rcgroup') ?? 0) || 0;
		const deployable = textOf(a.node, 'rcdeployable') === 'True';
		if (rc && input.settings.restrictRecoil && group !== 0) {
			const v = evalNumber(rc, input, a.rating) ?? 0;
			const list = deployable ? deployGroups : groups;
			while (list.length < group) list.push(Number.NEGATIVE_INFINITY);
			if (list[group - 1]! < v) list[group - 1] = v;
		} else if (rc && Number.isFinite(parseInt(rc, 10))) {
			const n = parseInt(rc, 10);
			rcFull += n;
			if (!deployable) rcBase += n;
		}
		if (input.wirelessOn && a.wirelessOn)
			addBonus(textOf(childNode(a.node, 'wirelessweaponbonus'), 'rc'));
	}
	// Ammo RC bonuses (rare): weaponbonus/rc on the loaded rounds and their children.
	if (includeAmmo && input.ammo) {
		const ammoOnly = sources({ ...input, wirelessOn: false, accessories: [] }, { includeAmmo });
		for (const s of ammoOnly) addBonus(s.get('rc'));
	}
	for (const v of groups)
		if (Number.isFinite(v)) {
			const r = standardRound(v);
			rcBase += r;
			rcFull += r;
		}
	for (const v of deployGroups) if (Number.isFinite(v)) rcFull += standardRound(v);
	const str = attrOf(input, 'STR');
	// Port of DivAwayFromZero(3), plus the 1 everyone gets.
	const strRc = Math.sign(str) * Math.ceil(Math.abs(str) / 3);
	rcBase += strRc + 1;
	rcFull += strRc + 1;
	return rcFull > rcBase ? `${rcBase} (${rcFull})` : String(rcBase);
}

const ACCURACY_NO_STACK = (name: string) => name.startsWith('Smartgun') || name.includes('Sight');

/** Port of Weapon.cs: GetTotalAccuracy. */
export function weaponAccuracyTotal(input: WeaponStatsInput, includeAmmo = true): string {
	let accuracy = textOf(input.node, 'accuracy') ?? '';
	if (!accuracy) return '';
	let bonus = '';
	const nonStacking: string[] = [];
	if (input.wirelessOn) {
		const w = childNode(input.node, 'wirelessweaponbonus');
		const rep = textOf(w, 'accuracyreplace');
		if (rep) accuracy = rep;
		const add = textOf(w, 'accuracy');
		if (!blank(add)) bonus += `+(${trimPlus(add)})`;
	}
	for (const a of input.accessories) {
		if (!a.equipped) continue;
		const own = textOf(a.node, 'accuracy');
		if (!blank(own)) {
			const v = withRating(own, a.rating);
			if (ACCURACY_NO_STACK(a.name)) nonStacking.push(v);
			else bonus += `+(${trimPlus(v)})`;
		}
		if (input.wirelessOn && a.wirelessOn) {
			const w = childNode(a.node, 'wirelessweaponbonus');
			const rep = textOf(w, 'accuracyreplace');
			if (rep) accuracy = withRating(rep, a.rating);
			const add = textOf(w, 'accuracy');
			if (!blank(add)) {
				const v = withRating(add, a.rating);
				if (!ACCURACY_NO_STACK(a.name)) bonus += `+(${trimPlus(v)})`;
				else if (!blank(own))
					nonStacking[nonStacking.length - 1] = `(${nonStacking.at(-1)}) + (${trimPlus(v)})`;
				else nonStacking.push(v);
			}
		}
	}
	// Port of GetTotalAccuracy: underbarrel weapons inherit the parent's built-in smartgun.
	for (const a of input.parentSmartguns ?? []) {
		const own = textOf(a.node, 'accuracy');
		if (own) nonStacking.push(withRating(own, a.rating));
	}
	if (nonStacking.length) {
		let best = nonStacking[0]!;
		let bestValue = evalNumber(best, input, input.rating) ?? 0;
		for (const v of nonStacking.slice(1)) {
			const n = evalNumber(v, input, input.rating) ?? 0;
			if (n > bestValue) {
				best = v;
				bestValue = n;
			}
		}
		bonus += `+(${best})`;
	}
	if (includeAmmo && input.ammo)
		for (const s of sources({ ...input, wirelessOn: false, accessories: [] }, { includeAmmo })) {
			const rep = s.get('accuracyreplace');
			if (rep) accuracy = withRating(rep, s.rating);
			const add = s.get('accuracy');
			if (!blank(add)) bonus += `+(${trimPlus(withRating(add, s.rating))})`;
		}
	accuracy = accuracy.replace(/\bPhysical\b/g, String(input.physicalLimit));
	if (bonus) accuracy = `(${accuracy})${bonus}`;
	const value = evalNumber(accuracy, input, input.rating);
	if (value === undefined) return accuracy;
	let improve = valueOf(input.improvements, 'WeaponSkillAccuracy', {
		created: input.created,
		improvedName: input.name
	}).value;
	if (input.skill)
		improve += valueOf(input.improvements, 'WeaponSkillAccuracy', {
			created: input.created,
			improvedName: input.skill
		}).value;
	const upper = input.name.toUpperCase();
	for (const i of input.improvements) {
		if (i.enabled === false || i.type !== 'WeaponAccuracy') continue;
		if (
			i.improvedName.startsWith('[contains]') &&
			upper.includes(i.improvedName.slice('[contains]'.length).toUpperCase())
		)
			improve += i.value;
	}
	return String(standardRound(value) + standardRound(improve));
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
	return {
		damage: weaponDamage(input),
		ap: weaponAp(input),
		rc: isMelee ? '' : weaponRc(input),
		accuracy: weaponAccuracyTotal(input),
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
