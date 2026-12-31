// SPDX-License-Identifier: GPL-3.0-or-later
// How each number on the sheet is worked out, line by line, for the player to read. The numbers
// themselves come from derived.ts, attributes.ts and so on; every line here is one term of those
// ports, and the lines of a formula add up to its total. CHUMMER: Chummer shows the same in the
// tooltips of its main window; the wording here is our own.
import { standardRound } from '@chummer/expr';
import type { AttributeInput, AttributeValues } from './attributes.ts';
import type { Character } from './character.ts';
import {
	computeArmor,
	DEFAULT_SETTINGS,
	type DerivedInput,
	type DerivedValues,
	type Movement
} from './derived.ts';
import { augmentedValueOf, ownerOf, valueOf, type Improvement } from './improvement.ts';
import type { ImprovementType } from './improvement-types.ts';
import { penaltyParts } from './test-penalties.ts';

/** One line of a formula. */
export interface PoolPart {
	label: string;
	value: number;
}

export interface Formula {
	/** Tells apart the formulas of a value made of two numbers, such as initiative and its dice. */
	label?: string;
	parts: PoolPart[];
	/** What the parts add up to; as text where the sheet shows more than a number, such as "8P". */
	total: number | string;
}

/** The values of the sheet that have a formula besides attributes, skills, spells and weapons. */
export type FormulaKey =
	| 'essence'
	| 'armor'
	| 'limitPhysical'
	| 'limitMental'
	| 'limitSocial'
	| 'limitAstral'
	| 'physicalCM'
	| 'stunCM'
	| 'woundModifier'
	| 'initiative'
	| 'astralInitiative'
	| 'matrixInitiative'
	| 'matrixInitiativeCold'
	| 'matrixInitiativeHot'
	| 'composure'
	| 'judgeIntentions'
	| 'memory'
	| 'liftAndCarry'
	| 'dodge'
	| 'damageResistance'
	| 'movement'
	| 'streetCred'
	| 'notoriety'
	| 'publicAwareness'
	| 'drain'
	| 'powerPoints';

export type Formulas = Partial<Record<FormulaKey, Formula[]>>;

/** Says where an improvement comes from, such as "Muscle Toner". */
export type Namer = (i: Improvement) => string;

/** Sums such as 6 - 0.1 - 0.2 without the noise of binary fractions. */
const clean = (n: number) => Math.round(n * 1e6) / 1e6 || 0;

const SOURCES: Partial<Record<Improvement['source'], string>> = {
	EssenceLoss: 'Essence loss',
	EssenceLossChargen: 'Essence loss',
	ArmorEncumbrance: 'Armor encumbrance',
	BurnedEdge: 'Burned',
	Heritage: 'Priority talent'
};

/** Names improvements after the item in the document that gives them. */
export function improvementNamer(doc: Character): Namer {
	let names: Map<string, string> | undefined;
	const walk = (v: unknown, into: Map<string, string>) => {
		if (Array.isArray(v)) for (const x of v) walk(x, into);
		else if (v && typeof v === 'object') {
			const o = v as Record<string, unknown>;
			if (typeof o.id === 'string' && typeof o.name === 'string' && o.name && !into.has(o.id))
				into.set(o.id, o.name);
			for (const x of Object.values(o)) walk(x, into);
		}
	};
	return (i) => {
		if (i.custom) return i.customName?.trim() || 'Custom improvement';
		if (!names) {
			names = new Map();
			walk(doc, names);
			if (doc.tradition) names.set('tradition', doc.tradition.name);
			names.set('metatype', doc.metatype.metavariant?.name ?? doc.metatype.name);
		}
		if (i.sourceName.startsWith('SEEKER_')) return 'Redliner';
		if (i.source === 'ArmorEncumbrance') return 'Armor too heavy for STR';
		return (
			names.get(ownerOf(i.sourceName)) ??
			SOURCES[i.source] ??
			// "MartialArtTechnique" reads as "Martial art technique".
			i.source.replace(/(?<=[a-z])[A-Z]/g, (c) => ` ${c.toLowerCase()}`)
		);
	};
}

/** Lines for improvements: one per item, without those that add nothing. */
export function improvementParts(
	used: readonly Improvement[],
	name: Namer,
	value: (i: Improvement) => number = (i) => i.value
): PoolPart[] {
	const sums = new Map<string, number>();
	for (const i of used) {
		const v = value(i);
		if (v) sums.set(name(i), (sums.get(name(i)) ?? 0) + v);
	}
	return [...sums].map(([label, v]) => ({ label, value: clean(v) })).filter((p) => p.value);
}

/** The lines, and one more named `rest` for what is left to the total: a cap, or rounding. */
export function closeParts(parts: PoolPart[], total: number, rest = 'Rounding'): PoolPart[] {
	const left = clean(total - parts.reduce((n, p) => n + p.value, 0));
	return left ? [...parts, { label: rest, value: left }] : parts;
}

export interface AttributeFormulaInput {
	input: AttributeInput;
	values: AttributeValues;
	improvements: readonly Improvement[];
	created?: boolean;
	/** Whether replaced limbs count towards the value. */
	limbs?: boolean;
}

/** The lines of computeAttribute. */
export function attributeFormula(a: AttributeFormulaInput, name: Namer): Formula {
	const { input, values: v, improvements: list } = a;
	const o = { created: a.created };
	const used = (improvedName: string) => valueOf(list, 'Attribute', { ...o, improvedName }).used;
	const augmented = (improvedName: string) =>
		improvementParts(
			augmentedValueOf(list, 'Attribute', { ...o, improvedName }).used,
			name,
			(i) => i.augmented * i.rating
		);
	const natural = closeParts(
		[
			{ label: 'Metatype minimum', value: v.metatypeMinimum },
			...improvementParts(
				[...used(input.abbrev), ...used(input.abbrev + 'Base')],
				name,
				(i) => i.min * i.rating
			),
			{ label: 'Points', value: input.base },
			...improvementParts(
				valueOf(list, 'Attributelevel', { ...o, improvedName: input.abbrev }).used,
				name
			),
			...augmented(input.abbrev + 'Base'),
			{ label: 'Raised with karma', value: input.karma }
		].filter((p) => p.value),
		v.value,
		v.value === v.totalMaximum ? `Maximum of ${v.totalMaximum}` : 'Minimum'
	);
	const meat = closeParts(
		[...natural, ...augmented(input.abbrev)],
		v.value + v.attributeModifiers,
		'Most that augmentations can add'
	);
	return {
		parts: closeParts(
			meat,
			v.totalValue,
			a.limbs
				? 'Average with cyberlimbs'
				: v.totalValue === v.totalAugmentedMaximum
					? `Augmented maximum of ${v.totalAugmentedMaximum}`
					: 'Minimum'
		),
		total: v.totalValue
	};
}

/** The lines of computeArmor: the armor worn, what is worn with it, and improvements. */
function armorParts(input: DerivedInput, name: Namer): PoolPart[] {
	const a = computeArmor(input);
	const stacked = a.stacked.map((s) => ({ label: s.name, value: s.value })).filter((p) => p.value);
	return [
		...(a.worn ? [{ label: a.worn.name, value: a.worn.totalArmor }] : []),
		...closeParts(stacked, a.stackedTotal, 'Accessories add at most your Strength'),
		...improvementParts(a.improvements, name)
	];
}

/** The lines of computeDerived, for the values the sheet shows. */
export function derivedFormulas(
	input: DerivedInput,
	d: DerivedValues,
	name: Namer,
	/** The names of what `input.cyberwareEssence` lists. */
	wareNames: readonly string[] = []
): Formulas {
	const list = input.improvements;
	const o = { created: input.created };
	const settings = { ...DEFAULT_SETTINGS, ...input.settings };
	const attr = input.attributeTotal;
	const ai = !!input.ai;
	const home = input.homeNode;
	const at = (abbrev: string): PoolPart => ({ label: abbrev, value: attr(abbrev) });
	const imps = (...types: ImprovementType[]) =>
		types.flatMap((t) => improvementParts(valueOf(list, t, o).used, name));
	const one = (total: number, parts: PoolPart[], rest?: string): Formula[] => [
		{ parts: closeParts(parts, total, rest), total }
	];
	const nonzero = (label: string, value: number | undefined): PoolPart[] =>
		value ? [{ label, value }] : [];
	const wounds = nonzero('Wounds', d.woundModifier);
	const penalties = [...wounds, ...nonzero('Sustaining', input.sustainingPenalty)];
	const mental = [...penalties, ...penaltyParts(input.testPenalties, 'WIL')];
	const physical = [...penalties, ...penaltyParts(input.testPenalties, 'STR')];
	/** A term that is itself worked out, in words: "(STR 3 × 2 + BOD 4) ÷ 3, rounded up". */
	const third = (total: number, bonus: ImprovementType, ...terms: string[]) => {
		const parts = imps(bonus);
		const added = standardRound(valueOf(list, bonus, o).value);
		return one(total, [
			{ label: `(${terms.join(' + ')}) ÷ 3, rounded up`, value: total - added },
			...closeParts(parts, added)
		]);
	};
	const say = (abbrev: string, times = '') => `${abbrev} ${attr(abbrev)}${times}`;

	// Port of Character.cs: Essence.
	const essence =
		valueOf(list, 'CyborgEssence', o).used.length > 0
			? one(
					d.essence,
					improvementParts(valueOf(list, 'CyborgEssence', o).used, name, () => 0.1)
				)
			: one(clean(d.essence), [
					{ label: 'Metatype', value: input.essenceMaximum },
					...imps('EssencePenalty'),
					...improvementParts(
						valueOf(list, 'EssencePenaltyT100', o).used,
						name,
						(i) => i.value / 100
					),
					...(input.cyberwareEssence ?? []).flatMap((e, i) =>
						nonzero(wareNames[i] ?? 'Augmentation', -clean(e))
					)
				]);

	const homeDP = home ? Math.max(home.dataProcessing, home.pilot ?? 0) : 0;
	const mentalBase = d.limitMental - standardRound(valueOf(list, 'MentalLimit', o).value);
	const fromLogic = Math.ceil((attr('LOG') * 2 + attr('INT') + attr('WIL')) / 3);
	const limitMental =
		ai && home && mentalBase > fromLogic
			? one(d.limitMental, [{ label: 'Home node', value: mentalBase }, ...imps('MentalLimit')])
			: third(d.limitMental, 'MentalLimit', say('LOG', ' × 2'), say('INT'), say('WIL'));
	const limitSocial = third(
		d.limitSocial,
		'SocialLimit',
		...(ai && home ? [say('CHA'), `home node's Data Processing ${homeDP}`] : [say('CHA', ' × 2')]),
		say('WIL'),
		`Essence ${standardRound(d.essence)}`
	);

	// Port of PhysicalCM and StunCM: 8 boxes and half the attribute.
	const boxes = (total: number, abbrev: string, bonus: ImprovementType) =>
		one(total, [
			{ label: 'Base', value: 8 },
			{ label: `${say(abbrev)} ÷ 2, rounded up`, value: Math.ceil(attr(abbrev) / 2) },
			...imps(bonus)
		]);

	// Port of RefreshWoundPenalties.
	const lost = (track: string, filled: number, max: number, offset: number): PoolPart[] =>
		nonzero(
			`${track}, ${Math.min(filled, max)} of ${max} boxes`,
			Math.trunc(Math.min(0, offset - Math.min(filled, max)) / d.cmThreshold)
		);
	const ignored = (type: ImprovementType) => valueOf(list, type, o).used.length > 0;

	const initiative = (
		value: number,
		valueParts: PoolPart[],
		dice: number,
		diceParts: PoolPart[],
		max: number
	): Formula[] => [
		{
			label: 'Score',
			parts: closeParts(valueParts, value, value ? 'Rounding' : 'Never below 0'),
			total: value
		},
		{
			label: 'Dice',
			parts: closeParts(diceParts, dice, dice === max ? `At most ${max} dice` : 'Rounding'),
			total: dice
		}
	];
	const ownScore = [at('INT'), at('REA'), ...imps('Initiative'), ...wounds];
	const ownDice = [
		{ label: 'Base', value: settings.minInitiativeDice },
		...imps('InitiativeDice', 'InitiativeDiceAdd')
	];
	const aiInitiative = initiative(
		d.matrixInitiativeValue,
		[at('INT'), ...nonzero('Home node', homeDP), ...wounds],
		d.matrixInitiativeDice,
		[
			{ label: 'A.I.', value: settings.minHotSimInitiativeDice },
			...imps('MatrixInitiativeDice', 'MatrixInitiativeDiceAdd')
		],
		settings.maxInitiativeDice
	);
	const sim = (value: number, dice: number, label: string, base: number, max: number) =>
		ai
			? aiInitiative
			: initiative(
					value,
					[
						at('INT'),
						...nonzero("Device's Data Processing", input.activeCommlinkDataProcessing),
						...imps('MatrixInitiative'),
						...wounds
					],
					dice,
					[{ label, value: base }, ...imps('MatrixInitiativeDice')],
					max
				);

	// Port of CalculatedMovement: a rate per point of an attribute.
	const m = d.movement.ground;
	const rate = (key: keyof Movement & ('walk' | 'run'), label: string): Formula => {
		const agi = input.agiNatural ?? attr('AGI');
		const used = (
			key === 'walk'
				? (['WalkSpeed', 'WalkMultiplier', 'WalkMultiplierPercent'] as const)
				: (['RunSpeed', 'RunMultiplier', 'RunMultiplierPercent'] as const)
		).flatMap((t) => valueOf(list, t, { ...o, improvedName: 'Ground' }).used);
		const from = improvementParts(used, name).map((p) => p.label);
		return {
			label,
			parts: agi
				? [
						{
							label: `AGI ${agi} × ${Math.round((m[key] / agi) * 100) / 100} m${from.length ? ` (with ${from.join(', ')})` : ''}`,
							value: m[key]
						}
					]
				: [],
			total: m[key]
		};
	};

	return {
		essence,
		armor: one(d.armor, armorParts(input, name)),
		limitPhysical: ai
			? one(d.limitPhysical, nonzero("Home node's Handling", home?.handling))
			: third(d.limitPhysical, 'PhysicalLimit', say('STR', ' × 2'), say('BOD'), say('REA')),
		limitMental,
		limitSocial,
		limitAstral: one(d.limitAstral, [
			{
				label: `The higher of Mental ${d.limitMental} and Social ${d.limitSocial}`,
				value: d.limitAstral
			}
		]),
		physicalCM:
			ai && home?.physicalCM !== undefined
				? one(d.physicalCM, [{ label: 'Home node', value: d.physicalCM }])
				: boxes(d.physicalCM, ai ? 'DEP' : 'BOD', 'PhysicalCM'),
		stunCM: ai ? one(d.stunCM, nonzero('Home node', d.stunCM)) : boxes(d.stunCM, 'WIL', 'StunCM'),
		woundModifier: one(
			d.woundModifier,
			[
				...(ignored('IgnoreCMPenaltyPhysical')
					? []
					: lost(
							'Physical',
							input.physicalCMFilled ?? 0,
							d.physicalCM,
							d.physicalCMThresholdOffset
						)),
				...(ignored('IgnoreCMPenaltyStun')
					? []
					: lost('Stun', input.stunCMFilled ?? 0, d.stunCM, d.stunCMThresholdOffset))
			],
			'Encumbrance'
		),
		initiative: initiative(
			d.initiativeValue,
			ownScore,
			d.initiativeDice,
			ownDice,
			settings.maxInitiativeDice
		),
		astralInitiative: initiative(
			d.astralInitiativeValue,
			[{ label: `${say('INT')} × 2`, value: attr('INT') * 2 }, ...wounds],
			d.astralInitiativeDice,
			[{ label: 'Astral', value: settings.minAstralInitiativeDice }],
			settings.maxAstralInitiativeDice
		),
		matrixInitiative: ai
			? aiInitiative
			: initiative(
					d.matrixInitiativeValue,
					ownScore,
					d.matrixInitiativeDice,
					[...ownDice, ...imps('MatrixInitiativeDiceAdd')],
					settings.maxInitiativeDice
				),
		matrixInitiativeCold: sim(
			d.matrixInitiativeColdValue,
			d.matrixInitiativeColdDice,
			'Cold sim',
			settings.minColdSimInitiativeDice,
			settings.maxColdSimInitiativeDice
		),
		matrixInitiativeHot: sim(
			d.matrixInitiativeHotValue,
			d.matrixInitiativeHotDice,
			'Hot sim',
			settings.minHotSimInitiativeDice,
			settings.maxHotSimInitiativeDice
		),
		composure: one(d.composure, [at('WIL'), at('CHA'), ...imps('Composure'), ...mental]),
		judgeIntentions: one(d.judgeIntentions, [
			at('INT'),
			at('CHA'),
			...imps('JudgeIntentions', 'JudgeIntentionsOffense'),
			...mental
		]),
		memory: one(d.memory, [at('LOG'), at('WIL'), ...imps('Memory'), ...mental]),
		liftAndCarry: one(d.liftAndCarry, [at('STR'), at('BOD'), ...imps('LiftAndCarry'), ...physical]),
		dodge: one(d.dodge, [at('REA'), at('INT'), ...imps('Dodge'), ...physical]),
		damageResistance: one(d.damageResistance, [
			ai ? { label: "Home node's Body", value: home?.body ?? 0 } : at('BOD'),
			{ label: 'Armor', value: d.armor },
			...imps('DamageResistance')
		]),
		movement: [rate('walk', 'Walk'), rate('run', 'Run')]
	};
}
