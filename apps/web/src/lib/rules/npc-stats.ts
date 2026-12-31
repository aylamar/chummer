// SPDX-License-Identifier: GPL-3.0-or-later
// Numbers the GM types for an NPC. A quick NPC has nothing else: only what a fight needs, typed or
// worked out from a few attributes. On an NPC with a full sheet they replace what the sheet says.
import {
	closeParts,
	divAwayFromZero,
	type Formula,
	type Formulas,
	type Sheet
} from '@chummer/engine';

export const NPC_ATTRIBUTES = ['BOD', 'AGI', 'REA', 'STR', 'WIL', 'LOG', 'INT', 'CHA'] as const;
export type NpcAttribute = (typeof NPC_ATTRIBUTES)[number];

/** Every number, with the lowest and highest that can be typed. */
export const NPC_NUMBERS = {
	initiative: { label: 'Initiative', min: 0, max: 200 },
	dice: { label: 'Initiative dice', min: 1, max: 5 },
	astral: { label: 'Astral initiative', min: 0, max: 200 },
	matrix: { label: 'Matrix initiative', min: 0, max: 200 },
	physical: { label: 'Physical boxes', min: 1, max: 100 },
	stun: { label: 'Stun boxes', min: 0, max: 100 },
	edge: { label: 'Edge', min: 0, max: 100 },
	armor: { label: 'Armor', min: 0, max: 200 },
	dodge: { label: 'Dodge', min: 0, max: 200 },
	damageResistance: { label: 'Damage resistance', min: 0, max: 200 },
	perception: { label: 'Perception', min: 0, max: 200 },
	composure: { label: 'Composure', min: 0, max: 200 },
	judgeIntentions: { label: 'Judge intentions', min: 0, max: 200 },
	memory: { label: 'Memory', min: 0, max: 200 }
} as const;
export type NpcNumber = keyof typeof NPC_NUMBERS;
export const NPC_NUMBER_KEYS = Object.keys(NPC_NUMBERS) as NpcNumber[];

export const MAX_WEAPONS = 6;

/** What is typed about a weapon besides its name and dice. */
export const WEAPON_FIELDS = [
	{ key: 'accuracy', label: 'Accuracy', max: 20, example: '5' },
	{ key: 'damage', label: 'Damage', max: 20, example: '8P' },
	{ key: 'ap', label: 'AP', max: 20, example: '-1' },
	{ key: 'notes', label: 'Mode, ammo, other', max: 100, example: 'SA, 15 (c)' }
] as const;

export interface NpcWeapon {
	name: string;
	/** The dice to attack with, without what wounds take off. */
	dice: number | null;
	accuracy: string;
	damage: string;
	ap: string;
	notes: string;
}

export interface NpcStats {
	/** Whether there is no sheet behind them, so that what is left out is not known. */
	quick: boolean;
	/** Only on a quick NPC; others have them on the sheet. */
	attributes: Partial<Record<NpcAttribute, number>>;
	/** Without what wounds take off. */
	numbers: Partial<Record<NpcNumber, number>>;
	weapons: NpcWeapon[];
}

/** The numbers typed, and those that follow from the attributes typed. */
export function npcNumbers(s: Pick<NpcStats, 'attributes' | 'numbers'>): NpcStats['numbers'] {
	const { BOD, REA, WIL, LOG, INT, CHA } = s.attributes;
	const sum = (a?: number, b?: number) => (a === undefined || b === undefined ? undefined : a + b);
	const boxes = (a?: number) => (a === undefined ? undefined : 8 + divAwayFromZero(a, 2));
	const worked: NpcStats['numbers'] = {
		initiative: sum(REA, INT),
		physical: boxes(BOD),
		stun: boxes(WIL),
		dodge: sum(REA, INT),
		damageResistance: sum(BOD, s.numbers.armor ?? 0),
		composure: sum(CHA, WIL),
		judgeIntentions: sum(CHA, INT),
		memory: sum(LOG, WIL)
	};
	return { ...worked, ...s.numbers };
}

/**
 * Read the fields `number:<key>`, `attribute:<name>` and `weapon:<n>:<key>`, or say what is wrong.
 */
export function readNpcStats(
	field: (name: string) => string,
	quick: boolean
): { stats: NpcStats } | { problem: string } {
	const stats: NpcStats = { quick, attributes: {}, numbers: {}, weapons: [] };
	const read = (name: string, label: string, min: number, max: number) => {
		const typed = field(name).trim();
		if (!typed) return undefined;
		const n = Number(typed);
		return Number.isInteger(n) && n >= min && n <= max
			? n
			: `${label} is a whole number from ${min} to ${max}.`;
	};
	for (const key of NPC_NUMBER_KEYS) {
		const { label, min, max } = NPC_NUMBERS[key];
		const n = read(`number:${key}`, label, min, max);
		if (typeof n === 'string') return { problem: n };
		if (n !== undefined) stats.numbers[key] = n;
	}
	for (let i = 0; i < MAX_WEAPONS; i++) {
		const text = (key: string, max: number) => field(`weapon:${i}:${key}`).trim().slice(0, max);
		const dice = read(`weapon:${i}:dice`, 'Dice of a weapon', 0, 200) ?? null;
		if (typeof dice === 'string') return { problem: dice };
		const said = Object.fromEntries(WEAPON_FIELDS.map((f) => [f.key, text(f.key, f.max)])) as Omit<
			NpcWeapon,
			'name' | 'dice'
		>;
		const name = text('name', 100);
		if (name) stats.weapons.push({ name, dice, ...said });
		else if (dice !== null || Object.values(said).some(Boolean))
			return { problem: 'Give each weapon a name.' };
	}
	if (!quick) return { stats };
	for (const key of NPC_ATTRIBUTES) {
		const n = read(`attribute:${key}`, key, 0, 100);
		if (typeof n === 'string') return { problem: n };
		if (n !== undefined) stats.attributes[key] = n;
	}
	const known = npcNumbers(stats);
	if (known.initiative === undefined)
		return { problem: 'Type an initiative, or Reaction and Intuition.' };
	if (known.physical === undefined) return { problem: 'Type the physical boxes, or Body.' };
	return { stats };
}

/** Whether nothing is typed, so that the sheet says it all. */
export const noStats = (s: NpcStats) =>
	!s.quick && !s.weapons.length && !Object.keys(s.numbers).length;

/** A weapon on one line, such as "10 dice, accuracy 5, 8P, AP -1, SA". `hurt` is dice lost to wounds. */
export const weaponLine = (w: NpcWeapon, hurt: number) =>
	[
		w.dice === null ? '' : `${Math.max(0, w.dice + hurt)} dice`,
		w.accuracy && `accuracy ${w.accuracy}`,
		w.damage,
		w.ap && `AP ${w.ap}`,
		w.notes
	]
		.filter(Boolean)
		.join(', ');

/**
 * What other numbers of boxes change about the dice lost to wounds: the engine counts no more boxes
 * than the sheet has.
 */
function moreWounds(sheet: Sheet, n: NpcStats['numbers']) {
	const d = sheet.derived;
	const lost = (filled: number, boxes: number, offset: number) =>
		Math.trunc(Math.min(0, offset - Math.min(filled, boxes)) / d.cmThreshold);
	const change = (filled: number, own: number, typed: number, offset: number) =>
		lost(filled, typed, offset) - lost(filled, own, offset);
	const { physical, stun } = sheet.condition;
	return (
		change(physical, d.physicalCM, n.physical ?? d.physicalCM, d.physicalCMThresholdOffset) +
		change(stun, d.stunCM, n.stun ?? d.stunCM, d.stunCMThresholdOffset)
	);
}

const TYPED = 'Typed in';

/** A typed number, and what wounds and sustaining take off it to come to `total`. */
const typedFormula = (value: number, total = value, label = TYPED): Formula => ({
	parts: closeParts([{ label, value }], total, 'Wounds and sustaining'),
	total
});

/** Whether withNpcStats replaced an attribute, so that changing the character does not change it. */
export const isTyped = (a: Sheet['attributes'][number]) =>
	!!a.formula?.parts.some((p) => p.label === TYPED);

/** How the numbers of withNpcStats add up. `more` is what other numbers of boxes do to wounds. */
function npcFormulas(sheet: Sheet, d: Sheet['derived'], s: NpcStats, more: number): Formulas {
	const n = npcNumbers(s);
	const own = s.quick ? {} : sheet.formulas;
	const typed = (key: keyof NpcStats['numbers'], total: number): Formula[] | undefined =>
		n[key] === undefined
			? undefined
			: [typedFormula(n[key], total, s.numbers[key] === undefined ? 'From its attributes' : TYPED)];
	/** The sheet's own formula with a line changed, and the total it comes to now. */
	const fitted = (f: Formula, label: string, by: number, total: number): Formula => ({
		...f,
		parts: closeParts(
			(f.parts.some((p) => p.label === label) ? f.parts : [...f.parts, { label, value: 0 }])
				.map((p) => (p.label === label ? { label, value: p.value + by } : p))
				.filter((p) => p.value),
			total,
			'Never below 0'
		),
		total
	});
	const pool = (key: 'dodge' | 'composure' | 'judgeIntentions' | 'memory') =>
		typed(key, d[key]) ?? own[key]?.map((f) => fitted(f, 'Wounds', more, d[key]));
	/** A kind of initiative: its score, typed or the sheet's own, and its dice. */
	const initiative = (
		key: 'initiative' | 'astralInitiative' | `matrixInitiative${'' | 'Cold' | 'Hot'}`,
		number: 'initiative' | 'astral' | 'matrix'
	): Formula[] | undefined => {
		const total = d[`${key}Value`];
		const [score, dice] = sheet.formulas[key] ?? [];
		const first =
			typed(number, total)?.[0] ?? (!s.quick && score && fitted(score, 'Wounds', more, total));
		if (!first) return undefined;
		// The dice typed are those of the body, which augmented reality goes by.
		const body = number === 'initiative';
		const count = d[`${key}Dice`];
		const second =
			(body && typed('dice', count)?.[0]) ||
			(!(body && s.quick) && dice) ||
			typedFormula(count, count, 'Base');
		return [
			{ ...first, label: 'Score' },
			{ ...second, label: 'Dice' }
		];
	};
	return {
		...own,
		initiative: initiative('initiative', 'initiative'),
		astralInitiative: initiative('astralInitiative', 'astral'),
		matrixInitiative: initiative('matrixInitiative', 'initiative'),
		matrixInitiativeCold: initiative('matrixInitiativeCold', 'matrix'),
		matrixInitiativeHot: initiative('matrixInitiativeHot', 'matrix'),
		armor: typed('armor', d.armor) ?? own.armor,
		damageResistance:
			typed('damageResistance', d.damageResistance) ??
			own.damageResistance?.map((f) =>
				fitted(f, 'Armor', d.armor - sheet.derived.armor, d.damageResistance)
			),
		physicalCM: typed('physical', d.physicalCM) ?? own.physicalCM,
		stunCM: typed('stun', d.stunCM) ?? own.stunCM,
		woundModifier: more
			? [typedFormula(d.woundModifier, d.woundModifier, 'Boxes filled')]
			: sheet.formulas.woundModifier,
		dodge: pool('dodge'),
		composure: pool('composure'),
		judgeIntentions: pool('judgeIntentions'),
		memory: pool('memory')
	};
}

/**
 * The sheet with the typed numbers on it, wounds and sustaining taken off. Everything that is worked
 * out from the sheet, such as how far damage goes, then follows them.
 */
export function withNpcStats(sheet: Sheet, s: NpcStats): Sheet {
	const n = npcNumbers(s);
	const d = { ...sheet.derived };
	const more = moreWounds(sheet, n);
	d.woundModifier += more;
	for (const key of [
		'initiativeValue',
		'astralInitiativeValue',
		'matrixInitiativeValue',
		'matrixInitiativeColdValue',
		'matrixInitiativeHotValue',
		'dodge',
		'composure',
		'judgeIntentions',
		'memory'
	] as const)
		d[key] += more;
	const wounds = d.woundModifier;
	const hurt = wounds + sheet.sustainingPenalty;
	/** A number of the sheet; for a quick NPC there is none. */
	const or = (typed: number | undefined, own: number) => typed ?? (s.quick ? 0 : own);
	const pool = (typed: number | undefined, own: number) =>
		typed === undefined ? or(typed, own) : Math.max(0, typed + hurt);

	d.damageResistance = or(
		n.damageResistance,
		d.damageResistance + (n.armor === undefined ? 0 : n.armor - d.armor)
	);
	d.armor = or(n.armor, d.armor);
	d.physicalCM = or(n.physical, d.physicalCM);
	d.stunCM = or(n.stun, d.stunCM);
	// In augmented reality the Matrix goes at the speed of the body.
	if (n.initiative !== undefined)
		d.initiativeValue = d.matrixInitiativeValue = Math.max(0, n.initiative + wounds);
	if (n.dice !== undefined || s.quick) d.initiativeDice = d.matrixInitiativeDice = n.dice ?? 1;
	if (n.astral !== undefined) d.astralInitiativeValue = Math.max(0, n.astral + wounds);
	if (n.matrix !== undefined)
		d.matrixInitiativeColdValue = d.matrixInitiativeHotValue = Math.max(0, n.matrix + wounds);
	d.dodge = pool(n.dodge, d.dodge);
	d.composure = pool(n.composure, d.composure);
	d.judgeIntentions = pool(n.judgeIntentions, d.judgeIntentions);
	d.memory = pool(n.memory, d.memory);
	if (s.quick) d.cmOverflow = s.attributes.BOD ?? 0;
	const attributes: Partial<Record<string, number>> = { ...s.attributes, EDG: n.edge };
	return {
		...sheet,
		derived: d,
		formulas: npcFormulas(sheet, d, s, more),
		attributes: sheet.attributes.map((a) => {
			const totalValue = or(attributes[a.abbrev], a.totalValue);
			const typed = s.quick || attributes[a.abbrev] !== undefined;
			return typed ? { ...a, totalValue, formula: typedFormula(totalValue) } : { ...a, totalValue };
		}),
		skills:
			n.perception === undefined
				? sheet.skills
				: sheet.skills.map((k) =>
						k.name === 'Perception'
							? {
									...k,
									pool: pool(n.perception, k.pool),
									breakdown: typedFormula(n.perception!, pool(n.perception, k.pool)).parts
								}
							: k
					)
	};
}
