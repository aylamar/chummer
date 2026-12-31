// SPDX-License-Identifier: GPL-3.0-or-later
// Attacks with a weapon, from a sheet or from what a GM typed for an NPC: the dice, what is added or
// taken off for the situation, and the damage. Chummer has no attack rolls, so the numbers are from
// the core rulebook (SR5 p. 173 to 178, 187 and 195).
import type { PoolPart, SheetWeapon } from '@chummer/engine';
import type { NamedLimit, RollRequest } from '#lib/components/sheet/dice-context.ts';
import { weaponLine, type NpcWeapon } from './npc-stats.ts';

export interface Attack {
	name: string;
	/** Not known for a typed-in weapon without dice. Wounds and sustaining are taken off. */
	dice: number | null;
	/** What adds up to the dice. */
	parts: PoolPart[];
	accuracy: string;
	damage: string;
	ap: string;
	/** Not known for a typed-in weapon. */
	type?: SheetWeapon['type'];
	/** Recoil compensation, such as "5" or "5 (6)". */
	rc?: string;
	/** Firing modes, such as SA and BF. */
	modes?: string[];
	/** Everything about it on one line, without the name. */
	line: string;
}

/** What the attack is made with. The range, wind and a weapon's tricks do not matter to a spell. */
export type AttackType = SheetWeapon['type'] | 'Spell';

/** The dice lost to wounds and to sustaining, both 0 or less. */
export interface Penalties {
	wounds: number;
	sustaining: number;
}

const penaltyParts = (p: Penalties): PoolPart[] =>
	[
		{ label: 'Wounds', value: p.wounds },
		{ label: 'Sustaining', value: p.sustaining }
	].filter((x) => x.value);

export function sheetAttack(w: SheetWeapon, p: Penalties): Attack {
	// The first part is the skill's pool, which has the penalties in it unless it is used up.
	const [skill, ...rest] = w.breakdown;
	const parts =
		skill && skill.value > 0
			? [{ ...skill, value: skill.value - p.wounds - p.sustaining }, ...penaltyParts(p), ...rest]
			: w.breakdown;
	const { name, pool: dice, accuracy, damage, ap, type } = w;
	const notes = type === 'Ranged' ? w.mode : w.reach ? `reach ${w.reach}` : '';
	return {
		...{ name, dice, parts, accuracy, damage, ap, type },
		...(type === 'Ranged' && w.rc ? { rc: w.rc } : {}),
		...(type === 'Ranged' && fireModes(w.modes).length ? { modes: w.modes } : {}),
		line: weaponLine({ name, dice, accuracy, damage, ap, notes }, 0)
	};
}

export function typedAttack(w: NpcWeapon, p: Penalties): Attack {
	const { name, accuracy, damage, ap } = w;
	const hurt = p.wounds + p.sustaining;
	return {
		...{ name, accuracy, damage, ap },
		dice: w.dice === null ? null : Math.max(0, w.dice + hurt),
		parts: w.dice === null ? [] : [{ label: 'Typed-in dice', value: w.dice }, ...penaltyParts(p)],
		line: weaponLine(w, hurt)
	};
}

/** What opens the dice roller for an attack. Its limit is the Accuracy, where that is a number. */
export function attackRequest(a: Attack, fire?: (rounds: number) => void): RollRequest {
	const accuracy = Number.parseInt(a.accuracy, 10);
	return {
		dice: a.dice ?? 0,
		label: a.name,
		parts: a.parts,
		attack: {
			...{ damage: a.damage, ap: a.ap, type: a.type, rc: a.rc },
			...(a.modes ? { modes: a.modes } : {}),
			...(a.modes && fire ? { fire } : {}),
			...(explodes(a.damage) ? { blast: 'weapon' as const } : {})
		},
		...(accuracy > 0 ? { limit: { name: 'Accuracy', value: accuracy } } : {})
	};
}

/** Damage that spreads, such as "16P (-2/m)", or that of the grenade or missile in a launcher. */
const LOADED = /^(Grenade|Missile|Torpedo)$/;
const explodes = (damage: string) => /\/m\)|Radius\)/.test(damage) || LOADED.test(damage.trim());

// ---------------------------------------------------------------- bonuses and deductions

export interface Modifier {
	/** Tells apart those with the same name. */
	id: number;
	name: string;
	/** Added to the pool, the damage and the AP. An emptied field is null. */
	dice: number | null;
	damage: number | null;
	ap: number | null;
	/** Added to the limit. */
	raisesLimit?: number;
}

export interface Preset {
	name: string;
	dice: number;
	damage?: number;
	/** Added to the limit. */
	raisesLimit?: number;
	/** Only for these weapons. */
	type?: SheetWeapon['type'];
	/** Each tap adds the dice once more, instead of taking the modifier off again. */
	adds?: boolean;
	/** Only one of a group counts. */
	group?: string;
	/** What else it takes, such as "5 initiative". */
	cost?: string;
	/** The limit the test has with it. */
	limit?: NamedLimit;
}

/** What the target loses to a burst, and the rounds it takes (SR5 p. 178 to 180). */
export interface FireMode {
	name: string;
	rounds: number;
	/** Dice the target's defense loses. */
	defense: number;
	/** Shots that never add up recoil: single-shot weapons and suppressive fire. */
	steady?: boolean;
	suppressive?: boolean;
}

/** Port of the career screen's Fire button: what the weapon's modes allow. */
export function fireModes(modes: readonly string[]): FireMode[] {
	const has = (...any: string[]) => any.some((m) => modes.includes(m));
	return [
		...(has('SS', 'SA')
			? [{ name: 'Single', rounds: 1, defense: 0, ...(has('SA') ? {} : { steady: true }) }]
			: []),
		...(has('SA', 'BF') ? [{ name: 'Burst', rounds: 3, defense: -2 }] : []),
		...(has('BF', 'FA') ? [{ name: 'Long burst', rounds: 6, defense: -5 }] : []),
		...(has('FA')
			? [
					{ name: 'Full auto', rounds: 10, defense: -9 },
					{ name: 'Suppressive', rounds: 20, defense: 0, steady: true, suppressive: true }
				]
			: [])
	];
}

/**
 * The dice lost to recoil: a die for each round, these and those fired before without a break, above
 * the compensation (SR5 p. 175). `rc` is such as "2 (4)", where the last number is all of it.
 */
export function recoilDice(rc: string | undefined, before: number, mode?: FireMode): number {
	if (!mode || mode.steady) return 0;
	const total = Number(/(\d+)\D*$/.exec(rc ?? '')?.[1] ?? 0);
	return Math.min(0, total - before - mode.rounds) || 0;
}

export const PRESETS: Preset[] = [
	{ name: 'Called shot', dice: -4, group: 'called' },
	{ name: 'Called shot, vitals', dice: -4, damage: 2, group: 'called' },
	{ name: 'Take Aim', dice: 1, type: 'Ranged', adds: true },
	{ name: 'Recoil', dice: -1, type: 'Ranged', adds: true },
	{ name: 'Running', dice: -2, type: 'Ranged' },
	{ name: 'In melee', dice: -3, type: 'Ranged' },
	{ name: 'Moving vehicle', dice: -2, type: 'Ranged' },
	{ name: 'Blind fire', dice: -6, type: 'Ranged' },
	{ name: 'Charging', dice: 2, type: 'Melee' },
	{ name: 'Superior position', dice: 2, type: 'Melee' },
	{ name: 'Target is prone', dice: 1, type: 'Melee' },
	{ name: 'Attacker is prone', dice: -1, type: 'Melee' },
	{ name: 'Touch only', dice: 2, type: 'Melee' },
	{ name: 'Friends in the melee', dice: 1, type: 'Melee' },
	{ name: 'From cover, by camera', dice: -3, type: 'Ranged' },
	{ name: 'Off-hand weapon', dice: -2 }
];

/** Those that fit the weapon, or all of them if its type is not known. */
export const presetsFor = (type?: AttackType, modes?: readonly string[]) =>
	(type === 'Spell' ? [] : PRESETS).filter(
		// The firing mode works out the recoil by itself.
		(p) => (!p.type || !type || p.type === type) && !(modes && p.name === 'Recoil')
	);

export const newModifier = (list: Modifier[], m: Partial<Modifier> = {}): Modifier => ({
	...{ name: '', dice: null, damage: null, ap: null, ...m },
	id: Math.max(0, ...list.map((x) => x.id)) + 1
});

/** What a tap on a preset does to the list. */
export function tapPreset(
	list: Modifier[],
	p: Preset,
	presets: readonly Preset[] = PRESETS
): Modifier[] {
	const on = list.find((m) => m.name === p.name);
	if (on && !p.adds) return list.filter((m) => m !== on);
	if (on)
		return list.map((m) =>
			m === on
				? {
						...m,
						dice: (m.dice ?? 0) + p.dice,
						...(p.raisesLimit ? { raisesLimit: (m.raisesLimit ?? 0) + p.raisesLimit } : {})
					}
				: m
		);
	const rivals = presets.filter((x) => p.group && x.group === p.group).map((x) => x.name);
	return [
		...list.filter((m) => !rivals.includes(m.name)),
		newModifier(list, {
			...{ name: p.name, dice: p.dice, damage: p.damage ?? null },
			...(p.raisesLimit ? { raisesLimit: p.raisesLimit } : {})
		})
	];
}

/** The environmental modifiers, from no effect to the worst. Wind and range spare melee attacks. */
export const CONDITIONS = [
	{ key: 'range', label: 'Range', type: 'Ranged', levels: ['Short', 'Medium', 'Long', 'Extreme'] },
	{ key: 'light', label: 'Light', levels: ['Good', 'Partial', 'Dim', 'Dark'] },
	{
		key: 'visibility',
		label: 'Rain, fog or smoke',
		levels: ['None', 'Light', 'Moderate', 'Heavy']
	},
	{ key: 'wind', label: 'Wind', type: 'Ranged', levels: ['None', 'Light', 'Moderate', 'Strong'] }
] as const;
export type Conditions = Record<(typeof CONDITIONS)[number]['key'], number>;
export const CLEAR: Conditions = { range: 0, light: 0, visibility: 0, wind: 0 };

export const conditionsFor = (type?: AttackType) =>
	CONDITIONS.filter((c) => !('type' in c) || !type || c.type === type);

const LEVEL_DICE = [0, -1, -3, -6, -10];

/** They do not add up: only the worst counts, and one level worse if two or more are as bad. */
export function conditionDice(c: Conditions): number {
	const levels = Object.values(c);
	const worst = Math.max(...levels);
	const same = levels.filter((l) => l === worst).length;
	return worst ? LEVEL_DICE[worst + (same > 1 ? 1 : 0)] : 0;
}

/** Whole numbers only, so that a roll never fails for a half die. */
const whole = (n: number | null) => Math.trunc(Number(n) || 0);

export function modifierTotals(list: Modifier[], c: Conditions = CLEAR) {
	const sum = (key: 'dice' | 'damage' | 'ap') => list.reduce((n, m) => n + whole(m[key]), 0);
	return {
		dice: sum('dice') + conditionDice(c),
		damage: sum('damage'),
		ap: sum('ap'),
		limit: list.reduce((n, m) => n + (m.raisesLimit ?? 0), 0)
	};
}

/** Every line that adds up to the dice rolled. `dice` is the pool, which can be changed by hand. */
export function diceParts(
	request: Pick<RollRequest, 'dice' | 'parts'>,
	dice: number,
	list: Modifier[],
	c: Conditions = CLEAR,
	/** What else counts, such as recoil. */
	more: PoolPart[] = []
): PoolPart[] {
	const own = request.parts?.length ? request.parts : [{ label: 'Pool', value: request.dice }];
	const known = own.reduce((n, p) => n + p.value, 0);
	return [
		...own,
		{ label: 'Changed by hand', value: dice - known },
		{ label: 'Range and conditions', value: conditionDice(c) },
		...more,
		...list.map((m) => ({ label: m.name.trim() || 'Other', value: whole(m.dice) }))
	].filter((p, i) => i < own.length || p.value);
}

// ---------------------------------------------------------------- damage

const signed = (n: number) => (n > 0 ? `+${n}` : String(n));

/** Damage such as "8P" or "10S(e)" with some added. Text that is no number keeps it beside it. */
export function addDamage(damage: string, add: number): string {
	const text = damage.trim();
	const [, value, rest] = /^(\d+)(\s*(?:[PSM(].*)?)$/i.exec(text) ?? [];
	if (value !== undefined) return `${Math.max(0, Number(value) + add)}${rest}`;
	return text && add ? `${text} ${signed(add)}` : text;
}

/** AP such as "-1" or "-" with some added, written the way Chummer does. */
export function addAp(ap: string, add: number): string {
	const text = ap.trim().replace(/[−–]/g, '-');
	if (!text && !add) return '';
	const value = text === '' || text === '-' ? 0 : /^[+-]?\d+$/.test(text) ? Number(text) : null;
	if (value === null) return add ? `${text} ${signed(add)}` : text;
	return value + add ? signed(value + add) : '-';
}

/**
 * What the attack does. `defense` is the target's hits, or null if they are not known yet. A tie only
 * grazes the target (SR5 p. 173).
 */
export function attackResult(
	a: { damage: string; ap: string },
	hits: number,
	defense: number | null,
	mode?: Pick<FireMode, 'defense' | 'suppressive'>
): string {
	const ap = a.ap && `, AP ${a.ap}`;
	if (mode?.suppressive) {
		const shot = `Everyone in the zone has ${hits} dice less, and needs ${hits} hits on Reaction + Edge`;
		if (defense === null || defense >= hits)
			return defense === null ? `${shot} or takes ${a.damage || 'the damage'}${ap}` : 'Avoided';
		return `Hit: damage ${a.damage || 'of the weapon'}${ap}, without net hits`;
	}
	if (defense === null)
		return a.damage ? `Damage ${a.damage} plus net hits${ap}` : `Damage plus net hits${ap}`;
	const net = hits - defense;
	if (net < 0) return 'Miss';
	if (net === 0) return 'Tie: a grazing hit, which does no damage';
	const hit = net === 1 ? '1 net hit' : `${net} net hits`;
	return a.damage ? `${hit}: damage ${addDamage(a.damage, net)}${ap}` : `${hit}${ap}`;
}

/**
 * What something aimed at a spot does: 3 hits land it there. Only a spell adds the hits above that to
 * its damage (SR5 p. 181 and 283).
 */
export function blastResult(
	a: { damage: string; ap: string },
	hits: number,
	blast: 'weapon' | 'spell'
): string {
	const more = blast === 'spell' ? Math.max(0, hits - 3) : 0;
	const does =
		!a.damage || LOADED.test(a.damage.trim())
			? 'the damage of what is loaded'
			: `damage ${addDamage(a.damage, more)}${a.ap && `, AP ${a.ap}`}`;
	return hits >= 3
		? `On the spot: ${does}`
		: `Off the spot: ${does}, where it lands. Roll Scatter on the Actions tab with ${hits} ${hits === 1 ? 'hit' : 'hits'}`;
}
