// SPDX-License-Identifier: GPL-3.0-or-later
// What the dice roller offers for defending, resisting and the actions on the Actions tab. Chummer
// has none of these rolls, so the numbers are from the core rulebook (SR5 p. 140, 152, 168, 188 to 192,
// 199, 205, 266 and 418).
import {
	KG_PER_HIT,
	type Defenses,
	type DerivedValues,
	type FocusOption,
	type Interrupt,
	type PlayAction,
	type PlayRoll,
	type PoolPart,
	type ResistTest,
	type Sheet,
	type SheetVehicle
} from '@chummer/engine';
import type { NamedLimit, RollRequest } from '#lib/components/sheet/dice-context.ts';
import type { Preset } from './attack.ts';

/** What can take dice off anything the character does. */
export const TROUBLE: Preset[] = [
	{ name: 'Suppressed', dice: -1, adds: true },
	{ name: 'Shocked', dice: -1 }
];
/** Foci for some spells or spirits, one for each test. A banishing focus adds to `limit` instead. */
export const focusPresets = (
	foci: readonly FocusOption[] = [],
	limit?: { name: string; value: number }
): Preset[] =>
	foci.map((f) => ({
		name: f.name,
		dice: f.dice,
		group: 'focus',
		...(f.limit && limit
			? { limit: { name: `${limit.name} + ${f.name}`, value: limit.value + f.limit } }
			: {})
	}));
export const MAGIC: Preset[] = [{ name: 'Background count', dice: -1, adds: true }];

const interruptPreset = (i: Interrupt): Preset => ({
	name: i.name,
	dice: i.dice,
	cost: `${i.cost} initiative`,
	...(i.limit ? { limit: i.limit } : {}),
	// Full Defense goes with a parry, block or dodge; two of a kind do not.
	group: i.wholeTurn ? 'whole turn' : 'one attack'
});

const DEFENSE: (Preset & { against?: 'ranged' | 'melee' })[] = [
	{ name: 'Partial cover', dice: 2, group: 'cover', against: 'ranged' },
	// Against any attack, unlike partial cover (SR5 p. 190).
	{ name: 'Good cover', dice: 4, group: 'cover' },
	{ name: 'Burst', dice: -2, group: 'burst', against: 'ranged' },
	{ name: 'Long burst', dice: -5, group: 'burst', against: 'ranged' },
	{ name: 'Full auto', dice: -9, group: 'burst', against: 'ranged' },
	{ name: 'Shotgun, narrow spread', dice: -1, group: 'spread', against: 'ranged' },
	{ name: 'Shotgun, medium spread', dice: -3, group: 'spread', against: 'ranged' },
	{ name: 'Shotgun, wide spread', dice: -5, group: 'spread', against: 'ranged' },
	{ name: 'Blast or area spell', dice: -2, against: 'ranged' },
	{ name: 'You are in melee', dice: -3, against: 'ranged' },
	{ name: 'In a moving vehicle', dice: 3, against: 'ranged' },
	{ name: 'Your reach is longer', dice: 1, adds: true, against: 'melee' },
	{ name: 'Their reach is longer', dice: -1, adds: true, against: 'melee' },
	{ name: 'They charge', dice: 1, against: 'melee' },
	{ name: 'Running', dice: 2, group: 'pace' },
	// The book takes these 4 dice from the attacker instead (SR5 p. 163).
	{ name: 'Sprinting', dice: 4, group: 'pace' },
	{ name: 'Prone', dice: -2 },
	{ name: 'Earlier attack', dice: -1, adds: true }
];

const NO_ROLL =
	'Not possible while surprised, or against an attack you do not know of (SR5 p. 189 and 192).';

/** What opens the dice roller to avoid an attack. */
export function defenseRequest(d: Defenses, against: 'ranged' | 'melee'): RollRequest {
	const melee = against === 'melee';
	return {
		dice: d.attack.total,
		label: `Defense against a ${against} attack`,
		parts: d.attack.parts,
		note: `The attacker needs more hits than you. ${melee ? `Your reach is ${d.reach}. ` : 'Prone counts within 5 m. '}${NO_ROLL}`,
		presets: [
			...d.interrupts.filter((i) => melee || !i.meleeOnly).map(interruptPreset),
			...DEFENSE.filter((p) => !p.against || p.against === against),
			...TROUBLE
		]
	};
}

export const suppressiveRequest = (d: Defenses): RollRequest => ({
	dice: d.suppressive.total,
	label: 'Suppressive fire',
	parts: d.suppressive.parts,
	note: "The threshold is the shooter's hits. With fewer you take the weapon's damage, without net hits added. Nobody behind full cover or prone rolls. Your full Edge counts, even when some is spent (SR5 p. 179).",
	presets: [
		...d.interrupts.filter((i) => i.suppressive).map(interruptPreset),
		{ name: 'Earlier test this phase', dice: -1, adds: true }
	]
});

export const surpriseRequest = (d: Defenses): RollRequest => ({
	dice: d.surprise.total,
	label: 'Surprise',
	parts: d.surprise.parts,
	threshold: 3,
	note: 'Without 3 hits you are surprised: 10 off your Initiative Score, and no defense tests until your next Action Phase, unless you spend a point of Edge to defend (SR5 p. 192 to 194).',
	presets: [
		{ name: 'On the alert', dice: 3, group: 'ready' },
		{ name: 'Lying in ambush', dice: 6, group: 'ready' }
	]
});

/** What opens the dice roller to resist something. */
export function resistRequest(
	t: ResistTest,
	derived: Pick<DerivedValues, 'limitPhysical'>
): RollRequest {
	return {
		dice: t.pool ?? 0,
		label: t.name,
		parts: t.parts,
		note: [
			t.note,
			t.spellDefense &&
				`Spell defense: ${t.spellDefense.parts.map((p) => `${p.label} ${p.value}`).join(', ')}. You share these dice out each Combat Turn.`
		]
			.filter(Boolean)
			.join(' '),
		...(t.limit ? { limit: t.limit } : {}),
		...(t.armor === undefined
			? {}
			: {
					incoming: {
						...{ armor: t.armor, knockdown: derived.limitPhysical },
						...(t.fall ? { fall: t.fall } : {})
					}
				}),
		...(t.spellDefense ? { presets: [{ name: 'Spell defense', dice: t.spellDefense.total }] } : {})
	};
}

const attitude = { group: 'attitude' };
const result = { group: 'result' };
const SOCIAL: Preset[] = [
	{ name: 'Friendly', dice: 2, ...attitude },
	{ name: 'Suspicious', dice: -1, ...attitude },
	{ name: 'Prejudiced', dice: -2, ...attitude },
	{ name: 'Hostile', dice: -3, ...attitude },
	{ name: 'Enemy', dice: -4, ...attitude },
	{ name: 'Good for them', dice: 1, ...result },
	{ name: 'Annoying for them', dice: -1, ...result },
	{ name: 'Harmful for them', dice: -3, ...result },
	{ name: 'Disastrous for them', dice: -4, ...result },
	{ name: 'They like you a lot', dice: 2 },
	{ name: 'You are intoxicated', dice: -1 }
];
/** What only counts for one of the Social skills. */
const BY_SKILL: Record<string, Preset[]> = {
	Con: [
		{ name: 'Plausible evidence', dice: 1, adds: true },
		{ name: 'They are distracted', dice: 1 },
		{ name: 'They have time to think', dice: -1 }
	],
	Etiquette: [
		{ name: 'Wrong clothes or look', dice: -2 },
		{ name: 'You are nervous', dice: -2 }
	],
	Intimidation: [
		{ name: 'You are more imposing', dice: 1, adds: true },
		{ name: 'They are more imposing', dice: -1, adds: true },
		{ name: 'You outnumber them', dice: 2, group: 'number' },
		{ name: 'They outnumber you', dice: -2, group: 'number' },
		{ name: 'You show a weapon or magic', dice: 2 },
		{ name: 'They have a weapon or magic', dice: -2 },
		{ name: 'You cause pain', dice: 2 }
	],
	Leadership: [
		{ name: 'You rank higher', dice: 1, adds: true },
		{ name: 'They rank higher', dice: -1, adds: true },
		{ name: 'Clear authority', dice: 1 },
		{ name: 'Outside their circles', dice: -1, adds: true },
		{ name: 'They are a fan', dice: 2 }
	],
	Negotiation: [
		{ name: 'You lack background', dice: -2 },
		{ name: 'Blackmail or a big chip', dice: 2 }
	]
};
const HEALING: Preset[] = [
	{ name: 'Indoors', dice: -1, group: 'place' },
	{ name: 'On the street', dice: -2, group: 'place' },
	{ name: 'In combat or bad weather', dice: -3, group: 'place' },
	{ name: 'In a fire or storm', dice: -4, group: 'place' },
	{ name: 'No supplies', dice: -3, group: 'supplies' },
	{ name: 'Improvised supplies', dice: -1, group: 'supplies' },
	{ name: 'Medkit rating', dice: 1, adds: true },
	{ name: 'Through a medkit, remotely', dice: -2 },
	{ name: 'Patient resists', dice: -2 },
	{ name: 'Patient is Awakened or Emerged', dice: -2 },
	{ name: "Each 2 points of the patient's lost Essence", dice: -1, adds: true }
];

/** Jumped in is in VR. Its bonus in hot-sim is 1 die, not the 2 of Matrix actions (SR5 p. 266). */
export const HOT_SIM: Preset = { name: 'Jumped in with hot-sim', dice: 1 };
const PILOTING: Preset[] = [
	{ name: 'In AR', dice: 0, raisesLimit: 1, group: 'interface' },
	{ name: 'In VR or jumped in', dice: 0, raisesLimit: 2, group: 'interface' },
	{ ...HOT_SIM, raisesLimit: 2, group: 'interface' }
];
const isVehicleTest = (a: PlayAction) => /\[(Speed or )?Handling\]/.test(a.test);

/**
 * The Handling of each vehicle, and its Speed where the test can go by that. "4/3" is on and off the
 * road.
 */
function vehicleLimits(
	a: PlayAction,
	vehicles: readonly Pick<SheetVehicle, 'name' | 'handling' | 'speed' | 'drone'>[]
): NamedLimit[] {
	const found: NamedLimit[] = [];
	for (const v of [...vehicles].sort((x, y) => Number(x.drone) - Number(y.drone)))
		for (const [stat, text] of [
			['Handling', v.handling],
			...(a.test.includes('Speed') ? [['Speed', v.speed]] : [])
		]) {
			const values = text.split('/').map((x) => Number.parseInt(x, 10));
			for (const [i, value] of values.entries()) {
				if (!(value > 0) || (i && value === values[0])) continue;
				const where = new Set(values).size > 1 ? (i ? ', off-road' : ', on-road') : '';
				const name = `${stat}${where}: ${v.name}`;
				const same = found.filter((l) => l.name.replace(/ #\d+$/, '') === name).length;
				found.push({ name: same ? `${name} #${same + 1}` : name, value });
			}
		}
	return found;
}

const presetsOf = (a: PlayAction, skill: string): Preset[] => {
	if (a.name.startsWith('Buy gear'))
		return [{ name: '25% more paid', dice: 1, adds: true }, ...TROUBLE];
	if (/^Fence|^Hide Gear/.test(a.name)) return TROUBLE;
	if (a.name.startsWith('Stabilize'))
		return [{ name: 'Earlier try', dice: -2, adds: true }, ...HEALING, ...TROUBLE];
	if (isVehicleTest(a)) return [...PILOTING, ...TROUBLE];
	if (/^(Use Sensors|Fire Mounted)/.test(a.name)) return [HOT_SIM, ...TROUBLE];
	if (a.group === 'Healing') return [...HEALING, ...TROUBLE];
	if (a.limit?.name === 'Social') return [...(BY_SKILL[skill] ?? []), ...SOCIAL, ...TROUBLE];
	return [...(a.group === 'Magic' ? MAGIC : []), ...TROUBLE];
};

/** Whether the Force or Level that the player picks is the limit of the action. */
export const strengthOf = (a: PlayAction): 'Force' | 'Level' | undefined =>
	!a.missing && (a.test.includes('[Force]') || /^(Alchemy|Ritual):/.test(a.name))
		? 'Force'
		: !a.missing && a.test.includes('[Level]')
			? 'Level'
			: undefined;

/** What opens the dice roller for an action, with the `strength` chosen where it has one. */
export function playRequest(
	a: PlayAction,
	roll: PlayRoll,
	extra?: { name: string; dice: number },
	strength?: number,
	vehicles: Parameters<typeof vehicleLimits>[1] = []
): RollRequest {
	const parts: PoolPart[] = [
		...roll.parts,
		...(extra ? [{ label: extra.name, value: extra.dice }] : [])
	];
	const versus = /\] v\. (.*)$| v\. (.*)$/.exec(a.test);
	const against = versus?.[1] ?? versus?.[2];
	const kind = strengthOf(a);
	const driving = isVehicleTest(a);
	const limits = driving ? vehicleLimits(a, vehicles) : [];
	const notes = [
		against && `Against ${against}.`,
		driving &&
			!limits.length &&
			"The limit is the vehicle's Handling. Choose Other… under Limit to type it."
	].filter(Boolean);
	return {
		dice: Math.max(
			0,
			parts.reduce((n, p) => n + p.value, 0)
		),
		label: extra ? `${a.name} (${extra.name})` : a.name,
		parts,
		...(notes.length ? { note: notes.join(' ') } : {}),
		...(kind && strength
			? { limit: { name: kind, value: strength } }
			: a.limit
				? { limit: a.limit.name }
				: limits.length
					? { limit: limits[0], limits }
					: {}),
		...(a.threshold ? { threshold: a.threshold } : {}),
		presets: [...focusPresets(roll.foci, a.limit), ...presetsOf(a, roll.name)]
	};
}

/** The Drain or Fading of dealing with a spirit or sprite: twice its hits, and at least 2. */
export const spiritDrain = (hits: number) => Math.max(2, hits * 2);

// ---------------------------------------------------------------- lifting

type Lift = NonNullable<RollRequest['lift']>;

/** What opens the dice roller to lift or carry more than is possible without a test. */
export const liftRequest = (d: Lift & Pick<DerivedValues, 'liftAndCarry'>): RollRequest => ({
	dice: d.liftAndCarry,
	label: 'Lift and carry',
	lift: d,
	note: `Without a test you lift ${d.liftLimit} kg, or ${d.overheadLimit} kg above your head, and carry ${d.carryLimit} kg. Each hit adds ${KG_PER_HIT.lift}, ${KG_PER_HIT.overhead} and ${KG_PER_HIT.carry} kg (SR5 p. 152).`
});

/** What the hits of the test make possible. */
export const lifted = (l: Lift, hits: number): string =>
	`You can lift ${l.liftLimit + hits * KG_PER_HIT.lift} kg, or ${l.overheadLimit + hits * KG_PER_HIT.overhead} kg above your head, or carry ${l.carryLimit + hits * KG_PER_HIT.carry} kg.`;

// ---------------------------------------------------------------- damage

/**
 * What is left of an attack's damage. Physical damage below the armor, after its AP, is Stun, and a
 * blow of more boxes than the Physical limit, or 10, knocks the character down (SR5 p. 169 and 194).
 */
export function takenDamage(
	hit: { damage: number; ap: number; physical: boolean },
	armor: number,
	knockdown: number,
	hits: number
): { boxes: number; physical: boolean; down: boolean } {
	const boxes = Math.max(0, hit.damage - hits);
	const left = Math.max(0, armor + hit.ap);
	return {
		boxes,
		physical: hit.physical && hit.damage >= left,
		down: boxes > 0 && (boxes > knockdown || boxes >= 10)
	};
}

/** How far from the target something that explodes can land: dice of metres (SR5 p. 182). */
export const SCATTER = [
	{ name: 'Standard grenade', dice: 1 },
	{ name: 'Aerodynamic grenade', dice: 2 },
	{ name: 'Grenade launcher', dice: 3 },
	{ name: 'Missile', dice: 4 },
	{ name: 'Rocket', dice: 5 },
	{ name: 'Area combat spell', dice: 2 }
] as const;

/**
 * Where it lands: each hit of the attack brings it a metre closer, and 2d6 on the Scatter Diagram give
 * the direction.
 */
export function scatter(
	dice: number,
	hits: number,
	d6: () => number
): { metres: number; direction: number } {
	const rolled = Array.from({ length: dice }, d6).reduce((n, x) => n + x, 0);
	return { metres: Math.max(0, rolled - hits), direction: d6() + d6() };
}

/** The Scatter Diagram in words: 7 goes on past the target, 2 and 12 come back (SR5 p. 182). */
export const scatterWay = (direction: number): string =>
	direction === 7
		? 'straight on past the target'
		: direction === 2 || direction === 12
			? 'back toward you'
			: `toward ${direction} on the Scatter Diagram, where 7 is straight on (SR5 p. 182)`;

/** What full condition monitors mean: out cold, dying or dead (SR5 p. 170 and 207 to 209). */
export function downState(
	d: Pick<DerivedValues, 'physicalCM' | 'stunCM' | 'cmOverflow'>,
	filled: Pick<Sheet['condition'], 'physical' | 'stun'>,
	attributes: Pick<Sheet['attributes'][number], 'abbrev' | 'totalValue'>[]
): { state: string; text: string } | undefined {
	const body = attributes.find((a) => a.abbrev === 'BOD')?.totalValue ?? 0;
	// Chummer counts the box that kills among the overflow. An A.I. has none and does not die this way.
	if (d.cmOverflow && filled.physical >= d.physicalCM + d.cmOverflow)
		return {
			state: 'Dead',
			text: 'The overflow is full. Burning a point of Edge can still save you.'
		};
	if (d.cmOverflow && filled.physical >= d.physicalCM)
		return {
			state: 'Dying',
			text: `You are out cold and take another box every ${body === 1 ? 'minute' : `${body} minutes`} until someone stabilizes you with First Aid or Medicine (3).`
		};
	if (d.stunCM && filled.stun >= d.stunCM)
		return {
			state: 'Unconscious',
			text: 'Every 2 boxes of further Stun damage are a box of Physical damage.'
		};
	return undefined;
}
