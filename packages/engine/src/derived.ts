// SPDX-License-Identifier: GPL-3.0-or-later
// Derived character values: limits, condition monitors, wound modifiers, initiative, special
// attribute tests, essence, armor, movement and encumbrance.
// Port of Chummer/Backend/Characters/Character.cs (the properties named on each function).
import { penaltyParts, penaltySum, type TestPenalty } from './test-penalties.ts';
import { evaluate, standardRound } from '@chummer/expr';
import { ownerOf, valueOf, type Improvement, type ImprovementType } from './improvement.ts';

/** Character settings used here, with Chummer's defaults (Character Settings/CharacterSettings.cs). */
export interface DerivedSettings {
	minInitiativeDice?: number;
	maxInitiativeDice?: number;
	minAstralInitiativeDice?: number;
	maxAstralInitiativeDice?: number;
	minColdSimInitiativeDice?: number;
	maxColdSimInitiativeDice?: number;
	minHotSimInitiativeDice?: number;
	maxHotSimInitiativeDice?: number;
	liftLimitExpression?: string;
	carryLimitExpression?: string;
	encumbranceIntervalExpression?: string;
	doEncumbrancePenaltyWoundModifier?: boolean;
	encumbrancePenaltyWoundModifier?: number;
	uncappedArmorAccessoryBonuses?: boolean;
	cyberlegMovement?: boolean;
}

export const DEFAULT_SETTINGS: Required<DerivedSettings> = {
	minInitiativeDice: 1,
	maxInitiativeDice: 5,
	minAstralInitiativeDice: 3,
	maxAstralInitiativeDice: 5,
	minColdSimInitiativeDice: 3,
	maxColdSimInitiativeDice: 5,
	minHotSimInitiativeDice: 4,
	maxHotSimInitiativeDice: 5,
	liftLimitExpression: '{STR} * 15',
	carryLimitExpression: '{STR} * 10',
	encumbranceIntervalExpression: '15',
	doEncumbrancePenaltyWoundModifier: false,
	encumbrancePenaltyWoundModifier: 1,
	uncappedArmorAccessoryBonuses: false,
	cyberlegMovement: false
};

/** An equipped (or unequipped) armor, with its rating already worked out. */
export interface ArmorInput {
	/** Chummer's InternalId, which armor improvements carry as their sourceName. */
	id: string;
	name: string;
	equipped: boolean;
	/** The armor's <armor> text; a leading + or - marks an accessory that stacks. */
	armorValue: string;
	/** The <armoroverride> text, used with Custom Fit (Stack). */
	armorOverrideValue?: string;
	/** Armor.GetTotalArmor: rating plus mods. */
	totalArmor: number;
	/** Armor.GetTotalOverrideArmor. */
	totalOverrideArmor?: number;
	/** Extra of an equipped "Custom Fit (Stack)" mod: the armor this accessory was fitted to. */
	customFitName?: string;
	/** Ids of the armor's mods, whose improvements belong to this armor. */
	modIds?: readonly string[];
	/** <encumbrance>: whether an accessory's armor weighs on its wearer; it does unless told. */
	encumbers?: boolean;
	/** GetTotalArmor(true) and GetTotalOverrideArmor(true): without mods that do not encumber. */
	encumberingArmor?: number;
	encumberingOverrideArmor?: number;
}

/** An A.I.'s home node: a device or vehicle. */
export interface HomeNode {
	dataProcessing: number;
	/** Vehicles only: Pilot, used in place of Data Processing when higher. */
	pilot?: number;
	/** Vehicles only: Handling, the A.I.'s physical limit. */
	handling?: number;
	/** Vehicles only: TotalBody, what an A.I. resists damage with. */
	body?: number;
	/** Vehicles only: Sensor, used for the mental limit when higher. */
	sensor?: number;
	/** Vehicles only: the vehicle's physical condition monitor. */
	physicalCM?: number;
	matrixCM: number;
}

/** Metatype movement strings, ground/swim/fly, e.g. walk "2/1/0", run "4/0/0", sprint "2/1/0". */
export interface MovementRates {
	walk: string;
	run: string;
	sprint: string;
}

export interface DerivedInput {
	improvements: readonly Improvement[];
	created?: boolean;
	/** TotalValue of an attribute by abbreviation. */
	attributeTotal: (abbrev: string) => number;
	/** ESS.MetatypeMaximum. */
	essenceMaximum: number;
	/** CalculatedESS of each piece of top-level cyberware and bioware. */
	cyberwareEssence?: readonly number[];
	ai?: boolean;
	homeNode?: HomeNode;
	/** Data Processing of the active commlink or cyberdeck. */
	activeCommlinkDataProcessing?: number;
	physicalCMFilled?: number;
	stunCMFilled?: number;
	sustainingPenalty?: number;
	testPenalties?: readonly TestPenalty[];
	armor?: readonly ArmorInput[];
	movement?: MovementRates;
	/** AGI without cyberlimb averaging (CalculatedTotalValue(false)); defaults to AGI's total. */
	agiNatural?: number;
	/** Cyberlegs: the lowest AGI among them and how many leg slots they fill. */
	cyberlegs?: { agi: number; slots: number };
	carriedWeight?: number;
	/** Hits on a lift and carry test (CurrentLiftCarryHits). */
	liftCarryHits?: number;
	settings?: DerivedSettings;
}

export interface Movement {
	walk: number;
	run: number;
	sprint: number;
}

/** What each hit on a lift and carry test adds, in kilograms (SR5 p. 152). */
export const KG_PER_HIT = { lift: 15, overhead: 5, carry: 10 } as const;

export interface DerivedValues {
	essence: number;
	limitPhysical: number;
	limitMental: number;
	limitSocial: number;
	limitAstral: number;
	physicalCM: number;
	stunCM: number;
	cmOverflow: number;
	cmThreshold: number;
	physicalCMThresholdOffset: number;
	stunCMThresholdOffset: number;
	encumbrance: number;
	woundModifier: number;
	initiativeValue: number;
	initiativeDice: number;
	astralInitiativeValue: number;
	astralInitiativeDice: number;
	matrixInitiativeValue: number;
	matrixInitiativeDice: number;
	matrixInitiativeColdValue: number;
	matrixInitiativeColdDice: number;
	matrixInitiativeHotValue: number;
	matrixInitiativeHotDice: number;
	composure: number;
	judgeIntentions: number;
	judgeIntentionsResist: number;
	memory: number;
	liftAndCarry: number;
	liftLimit: number;
	/** What the character can lift above the head. Chummer does not have it. */
	overheadLimit: number;
	carryLimit: number;
	dodge: number;
	damageResistance: number;
	armor: number;
	movement: { ground: Movement; swim: Movement; fly: Movement };
}

/**
 * Integer division rounded away from zero.
 * Port of Chummer/Backend/Static/Extensions/IntegerExtensions.cs: DivAwayFromZero.
 */
export function divAwayFromZero(a: number, b: number): number {
	if (b === 0) throw new RangeError('Division by zero');
	if (a === 0) return 0;
	const pa = a > 0 ? 1 : -1;
	const pb = b > 0 ? 1 : -1;
	return Math.trunc((a - pa + pa * pb * b) / b);
}

const ATTRIBUTE_TOKEN = /\{(\w+)\}/g;

/** Replace {STR} and the like with attribute totals and evaluate. Port of ProcessAttributesInXPath. */
function attributeExpression(expr: string, attr: (a: string) => number): number {
	const text = expr.replace(ATTRIBUTE_TOKEN, (_, a: string) => String(attr(a)));
	return evaluate(text);
}

export type EssenceInput = Pick<
	DerivedInput,
	'improvements' | 'created' | 'essenceMaximum' | 'cyberwareEssence'
>;

/** Essence after the metatype maximum, penalties and implants. Port of Character.cs: Essence. */
export function computeEssence(input: EssenceInput): number {
	const list = input.improvements;
	const o = { created: input.created };
	if (has(list, 'CyborgEssence', o)) return 0.1;
	let ess = input.essenceMaximum;
	ess += valueOf(list, 'EssencePenalty', o).value;
	ess += valueOf(list, 'EssencePenaltyT100', o).value / 100;
	for (const e of input.cyberwareEssence ?? []) ess -= e;
	return ess;
}

/** Essence with the attribute-specific penalties (Essence(true, "MAG")). */
export function attributeEssence(input: EssenceInput, abbrev: string): number {
	const types: Record<string, ImprovementType> = {
		MAG: 'EssencePenaltyMAGOnlyT100',
		MAGADEPT: 'EssencePenaltyMAGOnlyT100',
		RES: 'EssencePenaltyRESOnlyT100',
		DEP: 'EssencePenaltyDEPOnlyT100'
	};
	const base = computeEssence(input);
	if (has(input.improvements, 'CyborgEssence', { created: input.created })) return base;
	const type = types[abbrev.toUpperCase()];
	if (!type) return base;
	return base + valueOf(input.improvements, type, { created: input.created }).value / 100;
}

function has(list: readonly Improvement[], type: ImprovementType, o: { created?: boolean }) {
	return valueOf(list, type, o).used.length > 0;
}

interface ArmorRating {
	value: number;
	fromEquippedArmorImprovements: number;
	/** The worn armor that gives the value; none when only accessories and improvements count. */
	worn?: ArmorInput;
	/** Accessories that add to it, before the cap of the character's Strength. */
	stacked: { name: string; value: number }[];
	/** What `stacked` really adds. */
	stackedTotal: number;
	/** The improvements that count with this armor. */
	improvements: Improvement[];
}

/**
 * Armor rating from equipped armor and improvements.
 * Port of Character.cs: GetArmorRatingWithImprovement.
 */
export function computeArmor(
	input: DerivedInput,
	damageType: ImprovementType = 'Armor'
): ArmorRating {
	const list = input.improvements;
	const o = { created: input.created };
	const base = valueOf(list, damageType, o);
	let baseValue = base.value;
	const used = [...base.used];
	if (damageType !== 'Armor') {
		const extra = valueOf(list, 'Armor', o);
		baseValue += extra.value;
		used.push(...extra.used);
	}
	const armors = (input.armor ?? []).filter((a) => a.equipped);
	if (!armors.length)
		return {
			value: standardRound(baseValue),
			fromEquippedArmorImprovements: 0,
			stacked: [],
			stackedTotal: 0,
			improvements: used
		};

	let general = baseValue;
	const perArmor = new Map(armors.map((a) => [a, baseValue]));
	const owners = new Map<Improvement, ArmorInput>();
	for (const imp of used) {
		if (imp.source !== 'Armor' && imp.source !== 'ArmorMod') continue;
		const owner =
			armors.find((a) => a.id === ownerOf(imp.sourceName)) ??
			armors.find((a) => a.modIds?.includes(ownerOf(imp.sourceName)));
		if (!owner) continue;
		owners.set(imp, owner);
		general -= imp.value;
		for (const a of armors) if (a !== owner) perArmor.set(a, perArmor.get(a)! - imp.value);
	}

	const settings = { ...DEFAULT_SETTINGS, ...input.settings };
	const strength = settings.uncappedArmorAccessoryBonuses
		? Number.MAX_SAFE_INTEGER
		: input.attributeTotal('STR');
	const stacks = (v: string | undefined) => !!v && (v.startsWith('+') || v.startsWith('-'));
	const stacking = new Map(armors.map((a) => [a, [] as ArmorRating['stacked']]));
	const bare: ArmorRating['stacked'] = [];
	let naked = 0;
	for (const a of armors) {
		if (!stacks(a.armorValue) && !stacks(a.armorOverrideValue)) continue;
		const fit = a.customFitName ?? '';
		for (const inner of armors) {
			if (inner === a || stacks(inner.armorValue)) continue;
			if (!fit || fit !== inner.name) {
				if (stacks(a.armorValue)) stacking.get(inner)!.push({ name: a.name, value: a.totalArmor });
			} else if (stacks(a.armorOverrideValue)) {
				stacking.get(inner)!.push({ name: a.name, value: a.totalOverrideArmor ?? 0 });
			}
		}
		if (stacks(a.armorValue)) bare.push({ name: a.name, value: a.totalArmor });
		if (naked < strength && stacks(a.armorValue)) naked = Math.min(naked + a.totalArmor, strength);
	}

	let highest = 0;
	let best: ArmorRating | undefined;
	for (const a of armors) {
		if (stacks(a.armorValue)) continue;
		const stacked = stacking.get(a)!;
		const stackedTotal = Math.min(
			stacked.reduce((n, s) => n + s.value, 0),
			strength
		);
		const v = a.totalArmor + stackedTotal + standardRound(perArmor.get(a)!);
		if (v > highest) {
			highest = v;
			best = {
				value: v,
				fromEquippedArmorImprovements: standardRound(perArmor.get(a)! - general),
				worn: a,
				stacked,
				stackedTotal,
				improvements: used.filter((i) => (owners.get(i) ?? a) === a)
			};
		}
	}
	return (
		best ?? {
			value: naked + standardRound(general),
			fromEquippedArmorImprovements: 0,
			stacked: bare,
			stackedTotal: naked,
			improvements: used.filter((i) => !owners.has(i))
		}
	);
}

/**
 * What add-on armor beyond the character's Strength takes off AGI and REA, 0 or negative.
 * Port of Chummer/Backend/Characters/Character.cs: ArmorEncumbrance.
 */
export function armorEncumbrance(
	worn: readonly ArmorInput[],
	strength: number,
	uncapped = false
): number {
	const armors = worn.filter((a) => a.equipped);
	const encumbers = (a: ArmorInput) => a.encumbers !== false;
	if (!armors.some(encumbers)) return 0;
	const signed = (v: string | undefined) => !!v && /^[+-]/.test(v);
	const stacks = new Map(armors.map((a) => [a, { armor: 0, weight: 0 }]));
	let naked = 0;
	for (const a of armors) {
		if (!signed(a.armorValue) && !signed(a.armorOverrideValue)) continue;
		const weight = signed(a.armorValue) ? (a.encumberingArmor ?? a.totalArmor) : 0;
		for (const [inner, stack] of stacks) {
			if (inner === a || signed(inner.armorValue)) continue;
			if (!a.customFitName || a.customFitName !== inner.name) {
				if (signed(a.armorValue)) stack.armor += a.totalArmor;
				if (encumbers(a)) stack.weight += weight;
			} else if (signed(a.armorOverrideValue)) {
				stack.armor += a.totalOverrideArmor ?? 0;
				if (encumbers(a)) stack.weight += a.encumberingOverrideArmor ?? a.totalOverrideArmor ?? 0;
			}
		}
		if (encumbers(a)) naked += weight;
	}
	let highest = 0;
	let lowest = Infinity;
	for (const [a, stack] of stacks) {
		if (signed(a.armorValue)) continue;
		const total = a.totalArmor + (uncapped ? stack.armor : Math.min(stack.armor, strength));
		if (total > highest || (total === highest && stack.weight < lowest))
			[highest, lowest] = [total, stack.weight];
	}
	if (lowest === Infinity) lowest = naked;
	return lowest > strength + 1 ? Math.trunc((strength - lowest) / 2) : 0;
}

const MOVEMENT_INDEX = { Ground: 0, Swim: 1, Fly: 2 } as const;
type MovementType = keyof typeof MOVEMENT_INDEX;

/** Port of WalkingRate, RunningRate and SprintingRate: an improvement wins, else the metatype. */
function baseRate(
	input: DerivedInput,
	improvementType: ImprovementType,
	rates: string | undefined,
	kind: MovementType
): number {
	const imps = input.improvements.filter(
		(i) => i.enabled && i.type === improvementType && i.improvedName === kind
	);
	if (imps.length) return Math.max(...imps.map((i) => i.value));
	const part = (rates ?? '').split('/').filter(Boolean)[MOVEMENT_INDEX[kind]];
	if (part === undefined) return Number.MIN_SAFE_INTEGER;
	const n = Number(part);
	return Number.isNaN(n) ? Number.MIN_SAFE_INTEGER : n;
}

/**
 * Walk, run and sprint rates in metres. Port of Character.cs: CalculatedMovement.
 * CHUMMER: a missing metatype rate is decimal.MinValue in Chummer; it is kept as a very low number
 * here, so a character without a fly rate shows no flying.
 */
export function computeMovement(input: DerivedInput, kind: MovementType): Movement {
	const list = input.improvements;
	const settings = { ...DEFAULT_SETTINGS, ...input.settings };
	const o = { created: input.created, improvedName: kind };
	const m = input.movement;
	const clean = (n: number) => (n <= Number.MIN_SAFE_INTEGER ? 0 : n);
	let sprint =
		clean(baseRate(input, 'SprintSpeed', m?.sprint, kind)) +
		valueOf(list, 'SprintBonus', o).value / 100;
	let run =
		clean(baseRate(input, 'RunSpeed', m?.run, kind)) + valueOf(list, 'RunMultiplier', o).value;
	let walk =
		clean(baseRate(input, 'WalkSpeed', m?.walk, kind)) + valueOf(list, 'WalkMultiplier', o).value;
	if (walk === 0 && run === 0 && sprint === 0) return { walk: 0, run: 0, sprint: 0 };
	sprint *= 1 + valueOf(list, 'SprintBonusPercent', o).value / 100;
	run *= 1 + valueOf(list, 'RunMultiplierPercent', o).value / 100;
	walk *= 1 + valueOf(list, 'WalkMultiplierPercent', o).value / 100;
	if (kind === 'Swim') {
		const half = (input.attributeTotal('AGI') + input.attributeTotal('STR')) * 0.5;
		walk *= half;
		run *= half;
	} else {
		let agi = input.agiNatural ?? input.attributeTotal('AGI');
		// CHUMMER: only Ground passes blnUseCyberlegs.
		if (kind === 'Ground' && settings.cyberlegMovement && input.cyberlegs?.slots) {
			if (input.cyberlegs.slots >= 2) agi = input.cyberlegs.agi;
		}
		walk *= agi;
		run *= agi;
	}
	return { walk: round2(walk), run: round2(run), sprint: round2(sprint) };
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Every derived value, in the order Chummer's properties depend on each other. */
export function computeDerived(input: DerivedInput): DerivedValues {
	const list = input.improvements;
	const o = { created: input.created };
	const settings = { ...DEFAULT_SETTINGS, ...input.settings };
	const attr = input.attributeTotal;
	const val = (t: ImprovementType) => valueOf(list, t, o).value;
	const int = (t: ImprovementType) => standardRound(val(t));
	const ai = !!input.ai;
	const home = input.homeNode;
	const homeDP = home ? Math.max(home.dataProcessing, home.pilot ?? 0) : 0;
	const essence = computeEssence(input);

	// Port of LimitPhysical, LimitMental, LimitSocial and LimitAstral.
	const limitPhysical = ai
		? (home?.handling ?? 0)
		: divAwayFromZero(attr('STR') * 2 + attr('BOD') + attr('REA'), 3) + int('PhysicalLimit');
	let mentalBase = divAwayFromZero(attr('LOG') * 2 + attr('INT') + attr('WIL'), 3);
	if (ai && home) mentalBase = Math.max(mentalBase, home.sensor ?? 0, home.dataProcessing);
	const limitMental = mentalBase + int('MentalLimit');
	const socialBase = ai && home ? attr('CHA') + homeDP : attr('CHA') * 2;
	const limitSocial =
		divAwayFromZero(socialBase + attr('WIL') + standardRound(essence), 3) + int('SocialLimit');
	const limitAstral = Math.max(limitMental, limitSocial);

	// Port of PhysicalCM, StunCM, CMOverflow and CMThreshold.
	let physicalCM: number;
	if (ai && home?.physicalCM !== undefined) physicalCM = home.physicalCM;
	else {
		physicalCM = 8 + divAwayFromZero(ai ? attr('DEP') : attr('BOD'), 2) + int('PhysicalCM');
	}
	const stunCM = ai ? (home?.matrixCM ?? 0) : 8 + divAwayFromZero(attr('WIL'), 2) + int('StunCM');
	const cmOverflow = ai ? 0 : attr('BOD') + int('CMOverflow') + 1;
	const cmThreshold = 3 + int('CMThreshold');

	// Port of PhysicalCMThresholdOffset and StunCMThresholdOffset.
	const ignorePhysical = has(list, 'IgnoreCMPenaltyPhysical', o);
	const ignoreStun = has(list, 'IgnoreCMPenaltyStun', o);
	const offset = val('CMThresholdOffset');
	const shared = val('CMSharedThresholdOffset');
	const physicalFilled = input.physicalCMFilled ?? 0;
	const stunFilled = input.stunCMFilled ?? 0;
	const offsetFor = (otherFilled: number) =>
		standardRound(
			Math.max(offset, offset + shared - Math.max(otherFilled - cmThreshold - offset, 0))
		);
	const physicalCMThresholdOffset = ignorePhysical
		? Number.MAX_SAFE_INTEGER
		: ai || ignoreStun
			? standardRound(offset + shared)
			: offsetFor(stunFilled);
	const stunCMThresholdOffset =
		ai || ignoreStun
			? Number.MAX_SAFE_INTEGER
			: ignorePhysical
				? standardRound(offset + shared)
				: offsetFor(physicalFilled);

	// Port of CarryLimit, LiftLimit, EncumbranceInterval and Encumbrance.
	// CHUMMER: adds 10 kg for each hit to both. The book has 15 for lifting (SR5 p. 152).
	const hits = input.liftCarryHits ?? 0;
	const carryLimit =
		attributeExpression(settings.carryLimitExpression, attr) + hits * KG_PER_HIT.carry;
	const liftLimit =
		attributeExpression(settings.liftLimitExpression, attr) + hits * KG_PER_HIT.lift;
	const overheadLimit = attr('STR') * 5 + hits * KG_PER_HIT.overhead;
	let interval = attributeExpression(settings.encumbranceIntervalExpression, attr);
	// CHUMMER: guards the division with the smallest decimal.
	if (interval <= 0) interval = 1e-28;
	const carried = input.carriedWeight ?? 0;
	const encumbrance = carried > carryLimit ? -standardRound((carried - carryLimit) / interval) : 0;

	// Port of RefreshWoundPenalties. Integer division truncates, as in C#.
	const penalty = (filled: number, max: number, offsetValue: number) =>
		Math.trunc(Math.min(0, offsetValue - Math.min(filled, max)) / cmThreshold);
	const stunPenalty = ignoreStun ? 0 : penalty(stunFilled, stunCM, stunCMThresholdOffset);
	const physicalPenalty = ignorePhysical
		? 0
		: penalty(physicalFilled, physicalCM, physicalCMThresholdOffset);
	let woundModifier = physicalPenalty + stunPenalty;
	if (settings.doEncumbrancePenaltyWoundModifier)
		woundModifier += encumbrance * settings.encumbrancePenaltyWoundModifier;
	const sustaining = input.sustainingPenalty ?? 0;
	const mental = sustaining + penaltySum(penaltyParts(input.testPenalties, 'WIL'));
	const physical = sustaining + penaltySum(penaltyParts(input.testPenalties, 'STR'));

	// Port of InitiativeValue, InitiativeDice and the astral and matrix variants.
	const initiativeValue = Math.max(
		attr('INT') + attr('REA') + woundModifier + int('Initiative'),
		0
	);
	const initiativeDice = Math.min(
		settings.minInitiativeDice + int('InitiativeDice') + int('InitiativeDiceAdd'),
		settings.maxInitiativeDice
	);
	const astralInitiativeValue = attr('INT') * 2 + woundModifier;
	const astralInitiativeDice = Math.min(
		settings.minAstralInitiativeDice,
		settings.maxAstralInitiativeDice
	);
	const matrixInitiativeValue = ai ? attr('INT') + woundModifier + homeDP : initiativeValue;
	const matrixInitiativeDice = Math.min(
		(ai ? settings.minHotSimInitiativeDice + int('MatrixInitiativeDice') : initiativeDice) +
			int('MatrixInitiativeDiceAdd'),
		settings.maxInitiativeDice
	);
	const deviceValue =
		attr('INT') +
		(input.activeCommlinkDataProcessing ?? 0) +
		woundModifier +
		int('MatrixInitiative');
	const matrixInitiativeColdValue = ai ? matrixInitiativeValue : deviceValue;
	const matrixInitiativeHotValue = ai ? matrixInitiativeValue : deviceValue;
	const matrixInitiativeColdDice = ai
		? matrixInitiativeDice
		: Math.min(
				settings.minColdSimInitiativeDice + int('MatrixInitiativeDice'),
				settings.maxColdSimInitiativeDice
			);
	const matrixInitiativeHotDice = ai
		? matrixInitiativeDice
		: Math.min(
				settings.minHotSimInitiativeDice + int('MatrixInitiativeDice'),
				settings.maxHotSimInitiativeDice
			);

	// Port of Composure, JudgeIntentions, JudgeIntentionsResist, Memory and LiftAndCarry.
	const composure = attr('WIL') + attr('CHA') + int('Composure') + woundModifier + mental;
	const judgeIntentions =
		attr('INT') +
		attr('CHA') +
		standardRound(val('JudgeIntentions') + val('JudgeIntentionsOffense')) +
		woundModifier +
		mental;
	const judgeIntentionsResist =
		attr('CHA') +
		attr('WIL') +
		standardRound(val('JudgeIntentions') + val('JudgeIntentionsDefense'));
	const memory = attr('LOG') + attr('WIL') + int('Memory') + woundModifier + mental;
	const armor = computeArmor(input).value;
	const liftAndCarry = attr('STR') + attr('BOD') + int('LiftAndCarry') + woundModifier + physical;

	return {
		essence,
		limitPhysical,
		limitMental,
		limitSocial,
		limitAstral,
		physicalCM,
		stunCM,
		cmOverflow,
		cmThreshold,
		physicalCMThresholdOffset,
		stunCMThresholdOffset,
		encumbrance,
		woundModifier,
		initiativeValue,
		initiativeDice,
		astralInitiativeValue,
		astralInitiativeDice,
		matrixInitiativeValue,
		matrixInitiativeDice,
		matrixInitiativeColdValue,
		matrixInitiativeColdDice,
		matrixInitiativeHotValue,
		matrixInitiativeHotDice,
		composure,
		judgeIntentions,
		judgeIntentionsResist,
		memory,
		liftAndCarry,
		liftLimit,
		overheadLimit,
		carryLimit,
		// Port of Character.Dodge.
		// Reaction leads, so what lowers Physical tests lowers it.
		dodge: attr('REA') + attr('INT') + int('Dodge') + woundModifier + physical,
		armor,
		// Port of Character.DamageResistancePool. Wounds and sustaining do not lower it.
		// CHUMMER: an A.I. uses the Body of its home vehicle and nothing elsewhere.
		damageResistance: (ai ? (home?.body ?? 0) : attr('BOD')) + armor + int('DamageResistance'),
		movement: {
			ground: computeMovement(input, 'Ground'),
			swim: computeMovement(input, 'Swim'),
			fly: computeMovement(input, 'Fly')
		}
	};
}
