// SPDX-License-Identifier: GPL-3.0-or-later
// The character sheet: every value the sheet shows, computed from the character's choices, the
// rules records and the improvements. Ties together computeAttribute, computeSkill,
// computeDerived and wareEssence the way Chummer's Character class does.
import { adeptPowers, mentorQuestions, type PowerQuestion } from './adept-powers.ts';
import { weaponClips } from './ammo.ts';
import { legalityOf, type Legality } from './legality.ts';
import { earned } from './expenses.ts';
import { armorCapacityRemaining } from './capacity.ts';
import { createImprovements, valueToDec } from './bonus.ts';
import { buildSettings } from './build.ts';
import { weaponStats, type WeaponRanges, type WeaponStats } from './weapons.ts';
import {
	lifestyleIncrement,
	lifestyleCost,
	lifestylePoints,
	type LifestyleIncrement,
	type LifestylePoints
} from './lifestyles.ts';
import { evaluate, needsEvaluation, processFixedValues, standardRound } from '@chummer/expr';
import {
	childNode,
	childNodes,
	numberOf,
	textOf,
	type ItemKind,
	type RulesIndex,
	type XmlNodeJson
} from '@chummer/data';
import { computeAttribute, type AttributeValues } from './attributes.ts';
import {
	LIMITS,
	weapon as weaponSchema,
	type AttributeName,
	type Character,
	type Cyberware,
	type Gear,
	type Weapon
} from './character.ts';
import { matrixDevices, type MatrixDevice } from './matrix.ts';
import { matrixActions, type MatrixPlay } from './matrix-actions.ts';
import { drugStats, type DrugStats } from './drugs.ts';
import { sustainingPenalty } from './effects.ts';
import {
	spiritForm,
	spiritType,
	traditionSpirits,
	type SpiritType,
	type TraditionSpirit
} from './spirits.ts';
import { vehicleStats, type VehicleStats } from './vehicles.ts';
import {
	armorEncumbrance,
	attributeEssence,
	computeDerived,
	type ArmorInput,
	type DerivedInput,
	type DerivedValues
} from './derived.ts';
import {
	attributeFormula,
	closeParts,
	derivedFormulas,
	improvementNamer,
	improvementParts,
	type Formula,
	type Formulas,
	type Namer,
	type PoolPart
} from './formulas.ts';
import { essenceLossImprovements, isEssenceLoss } from './essence-loss.ts';
import { redliner } from './redliner.ts';
import {
	roundAwayFromZero,
	wareEssence,
	wareEssenceFormula,
	wareEssencePrototypeInvariant,
	type WareEssence,
	type EssenceContext,
	type EssenceSettings
} from './essence.ts';
import { improvement, ownerOf, valueOf, type Improvement } from './improvement.ts';
import { defenses, type Defenses } from './defense.ts';
import {
	activeFoci,
	activeFocusForce,
	bestFocus,
	bindToWeapons,
	focusOptions,
	focusTest,
	oneFocus,
	type FocusOption
} from './foci.ts';
import { changesSheet } from './sustained-spells.ts';
import { playActions, type PlayAction } from './play-actions.ts';
import { metatypeQualities, naturalWeapons } from './metatype.ts';
import { attributeName } from './describe.ts';
import type { ImprovementType } from './improvement-types.ts';
import { cyberlimbTotals, limbAttributeTotal, type LimbContext, type LimbWare } from './limbs.ts';
import { comfortOf, type Comfort } from './comfort.ts';
import { penaltyParts, penaltySum, type TestPenalty } from './test-penalties.ts';
import { computeSkill, relevantImprovements, type SkillInput, type SkillValues } from './skills.ts';

export const CORE_ATTRIBUTES = ['BOD', 'AGI', 'REA', 'STR', 'CHA', 'INT', 'LOG', 'WIL', 'EDG'];

export interface SheetSettings extends EssenceSettings {
	/** Specialization bonus, 2 by default (SpecializationBonus). */
	specializationBonus?: number;
	/** Limb count setting, 6 by default. */
	limbCount?: number;
	/** Martial arts give their specialization option for free (FreeMartialArtSpecialization). */
	freeMartialArtSpecialization?: boolean;
	/** ExcludeLimbSlot: limb slots that do not count towards the cyberlimb average. */
	excludeLimbSlots?: string[];
	/** CyberlimbAttributeBonusCap, 4 by default. */
	cyberlimbAttributeBonusCap?: number;
	/** DontUseCyberlimbCalculation: cyberlimbs do not change STR and AGI. */
	dontUseCyberlimbCalculation?: boolean;
	/** RedlinerExcludes: limb slots Redliner does not count. */
	redlinerExcludes?: string[];
}

export interface SheetContext {
	rules: RulesIndex;
	improvements: readonly Improvement[];
	settings?: SheetSettings;
	/** Dice lost on some tests for reasons Chummer does not know, such as withdrawal. */
	testPenalties?: readonly TestPenalty[];
}

export interface SheetAttribute extends AttributeValues {
	/** Augmentations shown as "+n". */
	augmented: number;
	/** How the total adds up. */
	formula?: Formula;
}

export interface SheetSkill {
	id: string;
	name: string;
	attribute: string;
	category: string;
	group?: string;
	rating: number;
	/** Learned rating plus rating improvements; what karma upgrades start from. */
	totalBaseRating: number;
	ratingMaximum: number;
	pool: number;
	/** Pool with the best specialization, when the skill has one. */
	specializations: { name: string; pool: number; expertise: boolean; free?: boolean }[];
	/** Specializations to suggest: the skill's <specs> and SkillSpecializationOption names. */
	suggestedSpecializations?: string[];
	breakdown: PoolPart[];
	knowledge: boolean;
	native: boolean;
	canDefault: boolean;
}

export interface SheetItem {
	id: string;
	name: string;
	category?: string;
	source?: string;
	page?: string;
	notes?: string;
	extra?: string;
	/** Restricted or forbidden, for belongings; left out when legal. */
	legality?: 'R' | 'F';
}

export interface SheetQuality extends SheetItem {
	type: string;
	karma: number;
	rating: number;
	/** Set when a DisableQuality improvement suppresses it: the name of what does. */
	suppressedBy?: string;
	/** Comes with the metatype, and is not one of the document's own. */
	fromMetatype?: boolean;
}

export interface SheetSpell extends SheetItem {
	type: string;
	range: string;
	damage: string;
	duration: string;
	dv: string;
	descriptors: string;
	pool: number;
	breakdown: PoolPart[];
	/** Foci that count for some spells of a ritual only. */
	foci?: FocusOption[];
}

export interface SheetPower extends SheetItem {
	/** Its levels, bought and free. */
	rating: number;
	points: number;
	/** How many of the levels a mentor spirit or a qi focus gives. */
	free?: number;
	/** Only there while something gives it: not one of the character's own. */
	granted?: boolean;
}

export interface SheetComplexForm extends SheetItem {
	target: string;
	duration: string;
	fv: string;
	pool: number;
	breakdown: PoolPart[];
}

/** Who aims a vehicle's weapon: a gunner aboard, a rigger from afar, or the vehicle's own Pilot. */
export interface WeaponOperation {
	by: 'Manual' | 'Remote' | 'Pilot';
	pool: number;
	breakdown: PoolPart[];
}

export interface SheetWeapon extends SheetItem {
	type: 'Melee' | 'Ranged';
	location?: string;
	equipped: boolean;
	damage: string;
	ap: string;
	mode: string;
	rc: string;
	accuracy: string;
	ammo: string;
	/** Firing modes in Chummer's order. */
	modes: string[];
	/** Rounds per clip, and whether the weapon needs ammunition at all. */
	capacity: number;
	requireAmmo: boolean;
	/** Each clip's rounds left and loaded ammunition. */
	clips: { rounds: number; ammo?: string }[];
	activeClip: number;
	ranges?: WeaponRanges;
	alternateRanges?: WeaponRanges;
	reach: number;
	skill: string;
	pool: number;
	breakdown: PoolPart[];
	/** Part of the body, such as fists or claws: not an item of the document. */
	natural?: boolean;
	/** The ways to fire a vehicle's weapon. The first is the one `pool` and `breakdown` show. */
	operations?: WeaponOperation[];
	/** How the damage, AP, accuracy and recoil compensation add up. */
	formulas: WeaponStats['formulas'];
	accessories: string[];
}

export interface SheetArmor extends SheetItem {
	rating: number;
	equipped: boolean;
	location?: string;
	mods: string[];
	/** How the rating adds up. */
	formula: Formula;
	/** Armor capacity left, when the armor has a capacity. */
	capacityLeft?: number;
}

export interface SheetWare extends SheetItem {
	kind: 'Cyberware' | 'Bioware';
	grade: string;
	rating: number;
	essence: number;
	/** How the Essence adds up, unless it is simply as listed. */
	formula?: Formula;
	location?: string;
	children: SheetWare[];
}

export interface SheetGear extends SheetItem {
	rating: number;
	qty: number;
	equipped: boolean;
	location?: string;
	children: SheetGear[];
}

export interface SheetVehicle extends SheetItem {
	handling: string;
	accel: string;
	speed: string;
	pilot: string;
	body: string;
	armor: string;
	sensor: string;
	seats: string;
	deviceRating: number;
	drone: boolean;
	physicalCM: number;
	physicalCMFilled: number;
	matrixCM: number;
	matrixCMFilled: number;
	autosofts: VehicleStats['autosofts'];
	formulas: VehicleStats['formulas'];
	location?: string;
	mods: string[];
	weapons: SheetWeapon[];
	gear: SheetGear[];
}

export interface SheetLifestyle extends SheetItem {
	baseLifestyle: string;
	/** Months paid, or days or weeks as `increment` says. */
	months: number;
	/** What one of them costs. */
	cost: number;
	/** How the cost adds up, unless it is simply as listed. */
	formula?: Formula;
	increment: LifestyleIncrement;
	styleType: Character['lifestyles'][number]['styleType'];
	/** Advanced lifestyle points (comforts, area, security and LP). */
	points: LifestylePoints;
}

export interface Sheet {
	name: string;
	alias: string;
	metatype: string;
	metavariant?: string;
	buildMethod: string;
	created: boolean;
	karma: number;
	nuyen: number;
	essence: number;
	/** Totals, as Chummer's TotalStreetCred, TotalNotoriety and TotalPublicAwareness. */
	streetCred: number;
	notoriety: number;
	publicAwareness: number;
	/** 0 unless something changes it. */
	astralReputation: number;
	/** The parts each total is made of, for the career screen. */
	reputation: {
		manual: Record<'streetCred' | 'notoriety' | 'publicAwareness', number>;
		burnt: number;
	};
	/** Prototype transhuman essence: the most the character may have, and what its ware uses. */
	prototypeTranshuman?: { max: number; used: number };
	attributes: SheetAttribute[];
	specialAttributes: SheetAttribute[];
	derived: DerivedValues;
	/** How the numbers above and the other totals are worked out. */
	formulas: Formulas;
	condition: { physical: number; stun: number; edge: number };
	/** Dice to recover from damage by resting, before testPenalties on Healing (healingParts). */
	recovery: { physical: number; stun: number };
	skills: SheetSkill[];
	knowledgeSkills: SheetSkill[];
	/**
	 * Skill groups with a rating: their member skills, and `broken` when a member has ranks of its
	 * own (Chummer's SkillGroup.IsBroken: the group can no longer be raised as a whole).
	 */
	skillGroups: ({ name: string; rating: number } & SkillGroupState)[];
	qualities: SheetQuality[];
	/** Critter powers: bought or from the metatype, and `free` ones items give (critterpowers). */
	critterPowers: (SheetItem & { rating: number; free?: boolean })[];
	magic?: {
		kind: 'Magician' | 'Adept' | 'Mystic Adept' | 'Aspected' | 'Technomancer';
		tradition?: string;
		drainAttributes?: string;
		drainPool?: number;
		initiateGrade: number;
		/** The Force of all bonded foci in use: above Magic they can be addictive. */
		activeFoci: number;
		mentor?: string;
		spells: SheetSpell[];
		powers: SheetPower[];
		/** What is still picked for the adept powers of the mentor spirit. */
		mentorPowers?: PowerQuestion[];
		powerPoints?: { used: number; available: number };
		complexForms: SheetComplexForm[];
		spirits: {
			id: string;
			name: string;
			/** The type, such as "Spirit of Fire", when `name` is the spirit's own name. */
			type: string;
			kind: string;
			force: number;
			services: number;
			bound: boolean;
			fettered: boolean;
			/** The optional powers picked for it. */
			optionalPowers: string[];
		}[];
		/** The spirits or sprites the character can call, and the spell categories they cover. */
		callable: TraditionSpirit[];
		/** The rules for every type in `spirits` and `callable`; see spiritStats. */
		spiritTypes: SpiritType[];
		/** Metamagics; `free` ones come from a quality or tradition (addmetamagic). */
		metamagics: (SheetItem & { free?: boolean })[];
	};
	weapons: SheetWeapon[];
	armor: SheetArmor[];
	cyberware: SheetWare[];
	gear: SheetGear[];
	/** Commlinks, decks and other devices with matrix attributes. */
	matrixDevices: MatrixDevice[];
	/** Matrix actions and defenses with their dice. */
	matrix: MatrixPlay;
	/** The dice against attacks, spells, toxins and the like. */
	defenses: Defenses;
	/** What the character can do in play besides the Matrix, with the dice for it. */
	actions: PlayAction[];
	/** The Overclocker quality: one device attribute can be raised by 1. */
	overclocker: boolean;
	/** Named limit modifiers: the user's own and those from items. They only show; Chummer adds
	 * none of them to the limit, as most hold only under a condition. */
	limitModifiers: {
		id: string;
		name: string;
		/** Empty when a character imported from Chummer does not say which limit it is. */
		limit: string;
		bonus: number;
		condition: string;
		custom: boolean;
	}[];
	sustained: {
		id: string;
		kind: Character['sustained'][number]['kind'];
		objectId: string;
		name: string;
		force: number;
		netHits: number;
		self: boolean;
		/** Its net hits change the sheet when it is on the character (see sustained-spells.ts). */
		changesSheet: boolean;
	}[];
	/** Dice lost to sustaining (negative or 0). */
	sustainingPenalty: number;
	/** Dice lost on some tests only, such as in withdrawal; already taken off the pools. */
	testPenalties: TestPenalty[];
	/** With Creature of Comfort: the lifestyle it needs, and the one it is staying at. */
	comfort: Comfort | null;
	/** Purchase options the character's bonuses allow. */
	purchase: { blackMarketDiscount: boolean; stolenAllowance: number };
	drugs: DrugStats[];
	customImprovements: Character['customImprovements'];
	vehicles: SheetVehicle[];
	lifestyles: SheetLifestyle[];
	contacts: Character['contacts'];
	notes: {
		description: string;
		background: string;
		concept: string;
		notes: string;
		gameNotes: string;
	};
	identity: Character['identity'];
}

const DRAIN_ATTRIBUTE = /\{?\b(BOD|AGI|REA|STR|CHA|INT|LOG|WIL|EDG|MAGAdept|MAG|RES|DEP)\b\}?/g;

const KNOWLEDGE_ATTRIBUTE: Record<string, string> = {
	Academic: 'LOG',
	Professional: 'LOG',
	Interest: 'INT',
	Street: 'INT',
	Language: 'INT'
};

/** Weapon category to the active skill it uses. Port of Weapon.cs: GetSkillDictionaryKey. */
export function weaponSkillName(category: string, useSkillSpec = ''): string {
	switch (category) {
		case 'Bows':
		case 'Crossbows':
			return 'Archery';
		case 'Assault Rifles':
		case 'Carbines':
		case 'Machine Pistols':
		case 'Submachine Guns':
			return 'Automatics';
		case 'Blades':
			return 'Blades';
		case 'Clubs':
		case 'Improvised Weapons':
			return 'Clubs';
		case 'Exotic Melee Weapons':
			return `Exotic Melee Weapon (${useSkillSpec})`;
		case 'Exotic Ranged Weapons':
		case 'Special Weapons':
			return `Exotic Ranged Weapon (${useSkillSpec})`;
		case 'Flamethrowers':
			return 'Exotic Ranged Weapon (Flamethrowers)';
		case 'Laser Weapons':
			return 'Exotic Ranged Weapon (Laser Weapons)';
		case 'Assault Cannons':
		case 'Grenade Launchers':
		case 'Missile Launchers':
		case 'Light Machine Guns':
		case 'Medium Machine Guns':
		case 'Heavy Machine Guns':
			return 'Heavy Weapons';
		case 'Shotguns':
		case 'Sniper Rifles':
		case 'Sporting Rifles':
			return 'Longarms';
		case 'Throwing Weapons':
			return 'Throwing Weapons';
		case 'Unarmed':
			return 'Unarmed Combat';
		default:
			return 'Pistols';
	}
}

/** Replace {STR} and similar with attribute totals, then evaluate the parts in brackets. */
export function fillAttributes(text: string, attr: (a: string) => number, rating = 0): string {
	const filled = text
		.replace(/\{(\w+)\}/g, (_, a: string) => String(attr(a)))
		.replace(/\bRating\b/g, String(rating));
	return filled.replace(/\(([^()]*)\)/g, (whole, inner: string) => {
		if (!needsEvaluation(inner) || /^[\d\s+\-*/.]+$/.test(inner)) {
			try {
				return String(evaluate(inner));
			} catch {
				return whole;
			}
		}
		return whole;
	});
}

const numeric = (text: string | undefined, rating = 0): number => {
	if (!text) return 0;
	const t = processFixedValues(text, rating).replace(/\bRating\b/g, String(rating));
	if (!needsEvaluation(t)) return Number(t);
	try {
		return evaluate(t);
	} catch {
		return 0;
	}
};

/** Build the whole sheet for a character. */
const TALENT_FIELD: Record<string, string> = { MAG: 'magic', RES: 'resonance', DEP: 'depth' };

/**
 * The minimum of MAG, RES or DEP that the talent picked in the special priority sets, as text,
 * or undefined. Port of the talent handling in Chummer/Forms/Creation/SelectMetatypePriority.cs,
 * which sets the attribute's MetatypeMinimum (saved as <metatypemin>).
 */
export function talentMinimum(
	doc: Character,
	rules: RulesIndex,
	abbrev: string
): string | undefined {
	const letter = doc.priorities?.special?.[0];
	const talent = doc.priorities?.talent;
	const field = TALENT_FIELD[abbrev];
	if (!letter || !talent || !field) return undefined;
	const rows = rules.bundle.files['priorities.xml']?.priorities ?? [];
	const row = rows.find(
		(r) => textOf(r.node, 'category') === 'Talent' && textOf(r.node, 'value') === letter
	);
	const node = childNodes(childNode(row?.node, 'talents'), 'talent').find(
		(t) => textOf(t, 'value') === talent
	);
	return textOf(node, field);
}

/**
 * A weapon's record with the fields Weapon.Load took from the save (Weapon.saved) in place of the
 * record's own.
 */
function withSaved(node: XmlNodeJson | undefined, saved: Weapon['saved']): XmlNodeJson | undefined {
	if (!node || !saved) return node;
	const keys = Object.keys(saved) as (keyof typeof saved)[];
	return {
		...node,
		c: [
			...(node.c ?? []).filter((c) => !keys.includes(c.n as keyof typeof saved)),
			...keys.map((k) => ({ n: k, t: saved[k] }))
		]
	};
}

/**
 * The Essence of bioware that Prototype Transhuman leaves uncounted: Character.PrototypeTranshuman,
 * which the PrototypeTranshuman improvement adds to (ImprovementManager's PrototypeTranshuman case;
 * 1 when it names no amount).
 */
export function prototypeTranshumanAllowance(improvements: readonly Improvement[]): number {
	const proto = improvements.filter((i) => i.type === 'PrototypeTranshuman' && i.enabled);
	return proto.some((i) => !i.improvedName)
		? 1
		: proto.reduce((n, i) => n + valueToDec(i.improvedName, i.rating), 0);
}

export function buildSheet(doc: Character, ctx: SheetContext): Sheet {
	const { rules } = ctx;
	const testPenalties = [...(ctx.testPenalties ?? [])];
	let list = ctx.improvements;
	const created = doc.created;
	const o = { created };
	// The settings file's sheet options, unless the caller gives its own.
	const fromRules = buildSettings(doc, rules).sheet;
	const settings: SheetSettings = {
		...fromRules,
		...ctx.settings
	};
	const nameOf = improvementNamer(doc);
	const record = (kind: ItemKind, it: { sourceId?: string; name: string; snapshot?: unknown }) =>
		(rules.find(kind, it.sourceId ?? '', it.name)?.node ??
			(it.snapshot as XmlNodeJson | undefined)) as XmlNodeJson | undefined;
	const base = (it: {
		id?: string;
		name: string;
		category?: string;
		source?: string;
		page?: string;
		notes?: string;
		extra?: string;
	}): SheetItem => ({
		id: it.id ?? it.name,
		name: it.name,
		category: it.category,
		source: it.source,
		page: it.page,
		notes: it.notes,
		extra: it.extra
	});

	// Metatype limits, from the metavariant when it has its own.
	const metaNode = record('metatype', doc.metatype);
	// CHUMMER: a shapeshifter's metavariant is its human form; the limits stay the metatype's.
	const variantNode =
		doc.metatype.metavariant && doc.metatype.category !== 'Shapeshifter'
			? childNodes(childNode(metaNode, 'metavariants'), 'metavariant').find(
					(v) =>
						textOf(v, 'id')?.toLowerCase() === doc.metatype.metavariant?.sourceId.toLowerCase() ||
						textOf(v, 'name') === doc.metatype.metavariant?.name
				)
			: undefined;
	const limit = (abbrev: string, kind: 'min' | 'max' | 'aug', fallback: number) => {
		const saved = kind === 'min' ? doc.attributes[abbrev as AttributeName]?.metatypeMin : undefined;
		if (saved !== undefined) return saved;
		const talentValue = kind === 'min' ? talentMinimum(doc, rules, abbrev) : undefined;
		if (talentValue !== undefined) return numeric(talentValue);
		const key = `${abbrev.toLowerCase()}${kind}`;
		const t = textOf(variantNode, key) ?? textOf(metaNode, key);
		return t === undefined ? fallback : numeric(t);
	};

	// Cyberware, needed by both STR/AGI (cyberlimbs) and essence.
	const legality = legalityOf(rules);
	const restricted = (l: Legality) => (l ? { legality: l } : {});
	const ware = (w: Cyberware): { node?: XmlNodeJson; w: Cyberware } => ({
		node: record(w.kind === 'Bioware' ? 'bioware' : 'cyberware', w),
		w
	});
	const toLimb = (w: Cyberware): LimbWare => {
		const node = ware(w).node;
		return {
			name: w.name,
			category: w.category ?? textOf(node, 'category') ?? '',
			limbSlot: textOf(node, 'limbslot') ?? '',
			limbSlotCount: numberOf(node, 'limbslotcount', 1),
			inheritAttributes: childNode(node, 'inheritattributes') !== undefined,
			plugsIntoModularMount: textOf(node, 'plugsintomodularmount'),
			rating: w.rating,
			children: w.children.map(toLimb)
		};
	};
	const limbs = doc.cyberware.map(toLimb);
	const redlinerBonus = redliner(list, limbs, {
		created,
		exclude: settings.redlinerExcludes
	}).bonus;
	const maxLimbs = (settings.limbCount ?? 6) + valueOf(list, 'AddLimb', o).value;
	const limbContexts = new Map<'AGI' | 'STR', LimbContext>();
	/**
	 * Port of Weapon.cs: ProcessAttributesInXPath and GetDicePool for Weapon.Cyberware: a cyberware
	 * weapon uses the STR and AGI of the cyberware it belongs to, or of the first parent that has
	 * them (a cyberlimb), and the character's where none does.
	 */
	const cyberwareWeaponAttributes = (id: string): { STR: number; AGI: number } | undefined => {
		const path: Cyberware[] = [];
		const find = (list: readonly Cyberware[]): boolean =>
			list.some((w) => {
				path.push(w);
				if (w.id === id || find(w.children)) return true;
				path.pop();
				return false;
			});
		if (!find(doc.cyberware)) return undefined;
		const total = (w: Cyberware, abbrev: 'AGI' | 'STR') => {
			const ctx = limbContexts.get(abbrev);
			return ctx ? limbAttributeTotal(toLimb(w), abbrev, ctx) : 0;
		};
		for (const w of path.reverse()) {
			const STR = total(w, 'STR');
			const AGI = total(w, 'AGI');
			if (STR || AGI) return { STR: STR || attrTotal('STR'), AGI: AGI || attrTotal('AGI') };
		}
		return undefined;
	};

	// Attributes.
	const totals = new Map<string, number>();
	const attrTotal = (a: string) => totals.get(a.toUpperCase()) ?? totals.get(a) ?? 0;
	// Essence.
	const gradeEssence = (w: Cyberware) => {
		const g = rules.find(w.kind === 'Bioware' ? 'biowareGrade' : 'cyberwareGrade', '', w.grade);
		return g ? numberOf(g.node, 'ess', 1) : 1;
	};
	const toEssence = (w: Cyberware, grade = gradeEssence(w)): WareEssence => {
		const node = ware(w).node;
		return {
			sourceId: w.sourceId,
			name: w.name,
			grade: w.grade,
			ess: textOf(node, 'ess') ?? '0',
			rating: w.rating,
			minRating: numeric(textOf(node, 'minrating'), w.rating),
			kind: w.kind,
			category: w.category ?? textOf(node, 'category'),
			gradeEssence: grade,
			essenceDiscount: w.essenceDiscount,
			forceGrade: textOf(node, 'forcegrade'),
			geneware: childNode(node, 'isgeneware') !== undefined,
			addToParentEss: childNode(node, 'addtoparentess') !== undefined,
			prototypeTranshuman: w.prototypeTranshuman,
			children: w.children.map((c) => toEssence(c, grade))
		};
	};
	const essenceCtx: EssenceContext = {
		improvements: list,
		created,
		attributeTotal: attrTotal,
		settings,
		nameOf
	};
	const essenceOf = (w: Cyberware) => wareEssence(toEssence(w), essenceCtx);

	// Essence loss takes MAG, RES and DEP down: drop any saved copy and work it out again from the
	// Essence left, so it follows the implants the character has now.
	if (doc.magEnabled || doc.resEnabled || doc.depEnabled) {
		const withoutLoss = list.filter((i) => !isEssenceLoss(i));
		const lossCtx = { ...essenceCtx, improvements: withoutLoss };
		const essenceInput = {
			improvements: withoutLoss,
			created,
			essenceMaximum: limit('ESS', 'max', 6),
			cyberwareEssence: doc.cyberware.map((w) => wareEssence(toEssence(w), lossCtx))
		};
		list = [
			...withoutLoss,
			...essenceLossImprovements({
				essence: {
					MAG: attributeEssence(essenceInput, 'MAG'),
					RES: attributeEssence(essenceInput, 'RES'),
					DEP: attributeEssence(essenceInput, 'DEP')
				},
				metatypeMaximum: limit('ESS', 'max', 6),
				essenceAtSpecialStart: doc.essenceAtSpecialStart,
				improvements: withoutLoss,
				created,
				essenceDecimals: settings.essenceDecimals,
				dontRoundEssenceInternally: settings.dontRoundEssenceInternally
			})
		];
		essenceCtx.improvements = list;
	}
	const computeOne = (abbrev: string): SheetAttribute => {
		const choice = doc.attributes[abbrev as keyof Character['attributes']] ?? { base: 0, karma: 0 };
		const limbAttr = abbrev === 'AGI' || abbrev === 'STR' ? abbrev : undefined;
		let limbCount = 0;
		const input = {
			abbrev,
			metatypeMin: limit(abbrev, 'min', 1),
			metatypeMax: limit(abbrev, 'max', 6),
			metatypeAugMax: limit(abbrev, 'aug', 10),
			base: choice.base,
			karma: choice.karma,
			shapeshifter: doc.metatype.category === 'Shapeshifter'
		};
		const v = computeAttribute(input, {
			improvements: list,
			created,
			critter: doc.critter,
			ai: doc.ai,
			metatypeCategory: doc.metatype.category,
			depthTotal: abbrev === 'EDG' && doc.ai ? attrTotal('DEP') : undefined,
			cyberlimbs:
				limbAttr && !settings.dontUseCyberlimbCalculation
					? (m) => {
							const limbCtx: LimbContext = {
								maxLimbs,
								excludeLimbSlots: settings.excludeLimbSlots,
								bonusCap: settings.cyberlimbAttributeBonusCap,
								...m,
								bonus:
									redlinerBonus +
									standardRound(
										valueOf(list, 'CyberlimbAttributeBonus', { created, improvedName: limbAttr })
											.value
									)
							};
							limbContexts.set(limbAttr, limbCtx);
							const totals = cyberlimbTotals(limbs, limbAttr, limbCtx);
							limbCount = totals.count;
							return totals;
						}
					: undefined
		});
		totals.set(abbrev, v.totalValue);
		return {
			...v,
			augmented: v.totalValue - v.value,
			formula: attributeFormula(
				{ input, values: v, improvements: list, created, limbs: limbCount > 0 },
				nameOf
			)
		};
	};
	const specialNames = [
		...(doc.depEnabled ? ['DEP'] : []),
		...(doc.magEnabled ? ['MAG'] : []),
		...(doc.resEnabled ? ['RES'] : [])
	];
	const specialAttributes = specialNames.map(computeOne);

	// Port of Power.cs: TotalMaximumLevels and TotalRating: a power with levels counts only as
	// many as MAG allows, and when that changes Chummer makes the power's improvements again at
	// the new rating (none at 0). Essence loss that takes MAG to 0 leaves Mystic Armor nothing.
	if (doc.magEnabled) {
		const mag = attrTotal('MAG');
		const allowed = adeptPowers(doc, list, rules, mag);
		for (const [n, made] of adeptPowers(doc, list, rules).entries()) {
			const { power: p, node, total } = allowed[n]!;
			const bonus = childNode(node, 'bonus');
			if (total >= made.total || textOf(node, 'levels') !== 'True' || !bonus) continue;
			if (!JSON.stringify(bonus).includes('Rating')) continue;
			list = list.filter((i) => !(i.source === 'Power' && i.sourceName === p.id));
			if (total > 0)
				list = [
					...list,
					...createImprovements(bonus, {
						source: 'Power',
						sourceName: p.id,
						rating: total,
						friendlyName: p.name,
						forcedValue: p.extra ?? '',
						lookup: (file, nameOrId) => rules.record(file, nameOrId)?.node
					}).improvements
				];
		}
		essenceCtx.improvements = list;
	}
	// Armor.
	const isFalse = (node: XmlNodeJson | undefined, key: string) => textOf(node, key) === 'False';
	const armorInputs: ArmorInput[] = doc.armor.map((a) => {
		const node = record('armor', a);
		const armorValue = textOf(node, 'armor') ?? '0';
		const mods = a.mods
			.filter((m) => m.equipped)
			.map((m) => {
				const mod = record('armorMod', m);
				return { armor: numeric(textOf(mod, 'armor'), m.rating), node: mod };
			});
		const modTotal = mods.reduce((n, m) => n + m.armor, 0);
		const weighingMods = mods
			.filter((m) => !isFalse(m.node, 'encumbrance'))
			.reduce((n, m) => n + m.armor, 0);
		return {
			id: a.id,
			name: a.name,
			equipped: a.equipped,
			armorValue,
			armorOverrideValue: textOf(node, 'armoroverride'),
			totalArmor: numeric(armorValue.replace(/^\+/, ''), a.rating) + modTotal,
			totalOverrideArmor: numeric(textOf(node, 'armoroverride'), a.rating) + modTotal,
			customFitName: a.mods.find((m) => m.equipped && m.name === 'Custom Fit (Stack)')?.extra,
			modIds: a.mods.map((m) => m.id),
			encumbers: !isFalse(node, 'encumbrance'),
			encumberingArmor: numeric(armorValue.replace(/^\+/, ''), a.rating) + weighingMods,
			encumberingOverrideArmor: numeric(textOf(node, 'armoroverride'), a.rating) + weighingMods
		};
	});

	// Port of Character.cs: RefreshArmorEncumbrance: worked out again for the armor worn now, in place
	// of any saved copy.
	const armorRules = buildSettings(doc, rules);
	list = list.filter((i) => i.source !== 'ArmorEncumbrance');
	const encumbered = armorRules.noArmorEncumbrance
		? 0
		: armorEncumbrance(
				armorInputs,
				computeOne('STR').totalValue,
				armorRules.uncappedArmorAccessoryBonuses
			);
	if (encumbered)
		list = [
			...list,
			...['AGI', 'REA'].map((improvedName) =>
				improvement({
					type: 'Attribute',
					source: 'ArmorEncumbrance',
					sourceName: '',
					improvedName,
					uniqueName: 'precedence-1',
					augmented: encumbered,
					rating: 1
				})
			)
		];
	essenceCtx.improvements = list;
	const attributes = CORE_ATTRIBUTES.map(computeOne);

	// Port of Character.cs: PrototypeTranshuman (from ImprovementManager's PrototypeTranshuman case)
	// and PrototypeTranshumanEssenceUsed.
	const protoMax = prototypeTranshumanAllowance(list);
	const prototypeTranshuman = list.some((i) => i.type === 'PrototypeTranshuman' && i.enabled)
		? {
				max: protoMax,
				used: roundAwayFromZero(
					doc.cyberware
						.filter((w) => w.prototypeTranshuman)
						.reduce((n, w) => n + wareEssencePrototypeInvariant(toEssence(w), essenceCtx), 0),
					settings?.essenceDecimals ?? 2
				)
			}
		: undefined;
	const cyberware = doc.cyberware.map(function sheetWare(w: Cyberware): SheetWare {
		const node = ware(w).node;
		const formula = wareEssenceFormula(toEssence(w), essenceCtx);
		return {
			...base({ ...w, category: w.category ?? textOf(node, 'category') }),
			...restricted(legality.ware(w)),
			kind: w.kind,
			grade: w.grade,
			rating: w.rating,
			essence: essenceOf(w),
			...(formula ? { formula } : {}),
			location: w.location,
			children: w.children.map(sheetWare)
		};
	});

	// Port of Character.cs: RefreshSustainingPenaltiesAsync.
	const sustainPenalty = sustainingPenalty(
		doc.sustained,
		list,
		buildSettings(doc, rules).dicePenaltySustaining
	);
	const matrixInput = {
		node: (g: Gear) => record('gear', g),
		attr: attrTotal,
		improvements: list,
		nameOf
	};
	const devices = matrixDevices(doc, matrixInput);
	const activeDevice = devices.find((d) => d.active);
	const homeDevice = doc.ai ? devices.find((d) => d.homeNode) : undefined;
	const derivedInput: DerivedInput = {
		improvements: list,
		sustainingPenalty: sustainPenalty,
		testPenalties,
		...(activeDevice ? { activeCommlinkDataProcessing: activeDevice.dataProcessing } : {}),
		...(homeDevice
			? { homeNode: { dataProcessing: homeDevice.dataProcessing, matrixCM: homeDevice.matrixCM } }
			: {}),
		created,
		attributeTotal: attrTotal,
		essenceMaximum: limit('ESS', 'max', 6),
		cyberwareEssence: doc.cyberware.map(essenceOf),
		ai: doc.ai,
		physicalCMFilled: doc.condition.physical,
		stunCMFilled: doc.condition.stun,
		armor: armorInputs,
		settings: { uncappedArmorAccessoryBonuses: armorRules.uncappedArmorAccessoryBonuses },
		movement: {
			walk: textOf(variantNode, 'walk') ?? textOf(metaNode, 'walk') ?? '2/1/0',
			run: textOf(variantNode, 'run') ?? textOf(metaNode, 'run') ?? '4/0/0',
			sprint: textOf(variantNode, 'sprint') ?? textOf(metaNode, 'sprint') ?? '2/1/0'
		}
	};
	const derived = computeDerived(derivedInput);
	totals.set('ESS', derived.essence);

	// Skills.
	const specBonus = settings.specializationBonus ?? 2;
	// Port of SkillGroup.FreeLevels: SkillGroupLevel improvements (life modules) add karma levels.
	const groupRating = new Map(
		doc.skillGroups.map((g) => [g.name, { base: g.base, karma: g.karma }])
	);
	for (const name of new Set(
		list.filter((i) => i.type === 'SkillGroupLevel').map((i) => i.improvedName)
	)) {
		const free = Math.round(
			valueOf(list, 'SkillGroupLevel', { created, improvedName: name }).value
		);
		const g = groupRating.get(name) ?? { base: 0, karma: 0 };
		groupRating.set(name, { base: g.base, karma: g.karma + free });
	}
	// Port of SkillGroup.FreeBase: SkillGroupBase improvements (a priority talent's skill group)
	// add free base points.
	for (const name of new Set(
		list.filter((i) => i.type === 'SkillGroupBase').map((i) => i.improvedName)
	)) {
		const free = standardRound(
			valueOf(list, 'SkillGroupBase', { created, improvedName: name }).value
		);
		const g = groupRating.get(name) ?? { base: 0, karma: 0 };
		groupRating.set(name, { base: g.base + free, karma: g.karma });
	}
	const skillCtx = {
		improvements: list,
		attributeTotal: attrTotal,
		created,
		critter: doc.critter,
		// Port of Skill.cs: PoolOtherAttribute: wounds and sustaining both cost dice.
		woundModifier: derived.woundModifier + sustainPenalty,
		testPenalties,
		isFocus: focusTest(doc)
	};
	const toSheetSkill = (
		id: string,
		v: SkillValues,
		attribute: string,
		category: string,
		specs: { name: string; expertise: boolean; free?: boolean }[],
		extra: {
			input: SkillInput;
			group?: string;
			knowledge: boolean;
			native: boolean;
			suggested?: string[];
		}
	): SheetSkill => {
		const attr = attrTotal(attribute);
		const pool = Number.isFinite(v.pool) ? v.pool : 0;
		// CHUMMER: Chummer only names a SwapSkillSpecAttribute improvement (Master Debater) in the pool's
		// tooltip. Here the specialization's dice use its attribute when that is better.
		const specPool = (spec: string) => {
			const swap = list.find(
				(i) =>
					i.type === 'SwapSkillSpecAttribute' &&
					i.enabled &&
					i.target === v.name &&
					i.exclude === spec
			);
			return swap && Math.max(pool, computeSkill(extra.input, skillCtx, swap.improvedName).pool);
		};
		const breakdown: PoolPart[] = [];
		if (v.rating > 0) breakdown.push({ label: 'Rating', value: v.rating });
		else if (v.canDefault) breakdown.push({ label: 'Defaulting', value: v.defaultModifier });
		breakdown.push({ label: attribute, value: attr });
		breakdown.push(
			...closeParts(
				improvementParts(
					relevantImprovements(extra.input, list, extra.input.attribute, skillCtx.isFocus).filter(
						(i) => !i.addToRating
					),
					nameOf
				),
				v.poolModifiers
			)
		);
		const before = breakdown.reduce((n, p) => n + p.value, 0);
		const others = penaltyParts(testPenalties, attribute, category);
		const lost = derived.woundModifier + sustainPenalty + penaltySum(others);
		if (pool > 0 || (before > 0 && before + lost <= 0)) {
			if (derived.woundModifier) breakdown.push({ label: 'Wounds', value: derived.woundModifier });
			if (sustainPenalty) breakdown.push({ label: 'Sustaining', value: sustainPenalty });
			breakdown.push(...others);
		}
		return {
			id,
			name: v.name,
			attribute,
			category,
			group: extra.group,
			rating: v.rating,
			totalBaseRating: v.totalBaseRating,
			ratingMaximum: v.ratingMaximum,
			pool,
			specializations: specs.map((s) => {
				const own = specPool(s.name) ?? pool;
				return {
					name: s.name,
					expertise: s.expertise,
					...(s.free ? { free: true } : {}),
					pool: own > 0 ? own + (s.expertise ? specBonus + 1 : specBonus) : 0
				};
			}),
			...(extra.suggested?.length ? { suggestedSpecializations: extra.suggested } : {}),
			breakdown: closeParts(
				breakdown,
				pool,
				before + lost <= 0
					? 'Never below 0'
					: v.rating > 0 || v.canDefault
						? 'Not available'
						: 'Cannot be used untrained'
			),
			knowledge: extra.knowledge,
			native: extra.native,
			canDefault: v.canDefault
		};
	};
	/**
	 * Port of Skill.cs: Enabled: a skill that needs a fly or swim movement (Flight, Swimming for
	 * some critters) is disabled while the character has none, unless a SkillEnableMovement
	 * improvement enables it.
	 */
	const movementAllows = (name: string, node: XmlNodeJson | undefined) => {
		if (list.some((i) => i.type === 'SkillEnableMovement' && i.enabled && i.improvedName === name))
			return true;
		const has = (m: { walk: number; run: number; sprint: number }) =>
			!!(m.walk || m.run || m.sprint);
		if (textOf(node, 'requiresflymovement') === 'True' && !has(derived.movement.fly)) return false;
		if (textOf(node, 'requiresswimmovement') === 'True' && !has(derived.movement.swim))
			return false;
		return true;
	};
	const skillInputs = new Map<string, SkillInput>();
	const activeSkill = (
		s: Pick<Character['skills'][number], 'sourceId' | 'name' | 'base' | 'karma' | 'specializations'>
	) => {
		const node = record('skill', s);
		// Port of Skill.RecacheAttribute: a SwapSkillAttribute improvement (Empathic Listener) names the
		// attribute the skill uses.
		const attribute =
			list.find((i) => i.type === 'SwapSkillAttribute' && i.enabled && i.target === s.name)
				?.improvedName ??
			textOf(node, 'attribute') ??
			'AGI';
		const category = textOf(node, 'category') ?? '';
		const group = textOf(node, 'skillgroup') || undefined;
		const g = group ? groupRating.get(group) : undefined;
		const input: SkillInput = {
			name: s.name,
			attribute,
			category,
			group,
			basePoints: s.base,
			karmaPoints: s.karma,
			groupBase: g?.base,
			groupKarma: g?.karma,
			allowDefault: textOf(node, 'default') !== 'False',
			enabled: movementAllows(s.name, node)
		};
		skillInputs.set(s.name, input);
		const v = computeSkill(input, skillCtx);
		// Port of AddImprovementCollection.addskillspecialization and addskillspecializationoption
		// (with FreeMartialArtSpecialization): specializations improvements give are free.
		const granted = list
			.filter(
				(i) =>
					i.improvedName === s.name &&
					i.enabled !== false &&
					(i.type === 'SkillSpecialization' ||
						i.type === 'SkillExpertise' ||
						(i.type === 'SkillSpecializationOption' &&
							i.source === 'MartialArt' &&
							settings.freeMartialArtSpecialization))
			)
			.map((i) => ({
				name: i.uniqueName ?? '',
				expertise: i.type === 'SkillExpertise',
				free: true
			}))
			.filter((x, idx, all) => x.name && all.findIndex((y) => y.name === x.name) === idx)
			.filter((x) => !s.specializations.some((y) => y.name === x.name));
		// Port of Skill.cs: CGLSpecializations.
		const suggested = [
			...childNodes(childNode(node, 'specs'), 'spec').map((x) => x.t ?? ''),
			...list
				.filter((i) => i.type === 'SkillSpecializationOption' && i.improvedName === s.name)
				.map((i) => i.uniqueName ?? '')
		]
			.filter((n, idx, all) => n && all.indexOf(n) === idx)
			.sort((a, b) => a.localeCompare(b));
		return toSheetSkill(
			s.sourceId || s.name,
			v,
			attribute,
			category,
			[...s.specializations, ...granted],
			{ input, group, knowledge: false, native: false, suggested }
		);
	};
	const skills = doc.skills.map(activeSkill);
	// Skills the document does not list but improvements give levels to (life modules) or whose
	// group has a rating are shown too, as Chummer lists every skill with a rating.
	{
		const listed = new Set(doc.skills.map((s) => s.name));
		const extra = new Set(list.filter((i) => i.type === 'SkillLevel').map((i) => i.improvedName));
		const groups = new Set(
			[...groupRating].filter(([, g]) => g.base + g.karma > 0).map(([n]) => n)
		);
		if (groups.size)
			for (const r of rules.bundle.files['skills.xml']?.skills ?? [])
				if (groups.has(textOf(r.node, 'skillgroup') ?? '')) extra.add(r.name);
		for (const name of extra) {
			if (listed.has(name) || !rules.find('skill', '', name)) continue;
			const s = activeSkill({ sourceId: '', name, base: 0, karma: 0, specializations: [] });
			if (s.rating > 0) skills.push(s);
		}
	}
	// Port of SkillsSection.KnowsoftSkills: the skills of knowsofts and linguasofts are there while
	// something runs them (SkillsoftAccess).
	const softs =
		valueOf(list, 'SkillsoftAccess', o).value > 0
			? list.filter(
					(i) =>
						i.type === 'Skillsoft' &&
						i.enabled &&
						!doc.knowledgeSkills.some((k) => k.id === i.improvedName || k.name === i.improvedName)
				)
			: [];
	const softSkills = [...new Map(softs.map((i) => [i.improvedName, i])).values()]
		// A saved improvement whose skill is gone names it by an id only.
		.filter((i) => !/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(i.improvedName))
		.map((i): Character['knowledgeSkills'][number] => ({
			id: `soft-${i.improvedName}`,
			name: i.improvedName,
			type:
				i.target ||
				textOf(rules.find('knowledgeSkill', '', i.improvedName)?.node, 'category') ||
				'Professional',
			base: 0,
			karma: 0,
			sourceId: '',
			native: false,
			specializations: []
		}));
	const knowledgeSkills = [...doc.knowledgeSkills, ...softSkills].map((k) => {
		const attribute = KNOWLEDGE_ATTRIBUTE[k.type] ?? 'LOG';
		const input: SkillInput = {
			name: k.name,
			attribute,
			category: k.type,
			basePoints: k.base,
			karmaPoints: k.karma,
			knowledge: true,
			id: k.id,
			// Port of KnowledgeSkill.Type: "Language skills are defaultable by RAW, knowledge
			// skills are not" (skills.xml agrees: only its languages have <default>True).
			allowDefault: k.type === 'Language',
			nativeLanguage: k.native
		};
		const v = computeSkill(input, skillCtx);
		return toSheetSkill(k.id, v, attribute, k.type, k.specializations, {
			input,
			knowledge: true,
			native: k.native
		});
	});
	const skillByName = new Map(skills.map((s) => [s.name, s]));
	// Chummer gives every character every active skill; a skill the document does not list is
	// unrated and may default.
	const skillNamed = (name: string): SheetSkill | undefined => {
		let s = skillByName.get(name);
		if (!s && rules.find('skill', '', name)) {
			s = activeSkill({ sourceId: '', name, base: 0, karma: 0, specializations: [] });
			skillByName.set(name, s);
		}
		return s;
	};
	/** The improvements to a recovery pool. CHUMMER: Essence is rounded down when it is added. */
	const recoveryBonus = (value: ImprovementType, essence: ImprovementType) =>
		standardRound(valueOf(list, value, { created }).value) +
		(valueOf(list, essence, { created }).used.length ? Math.trunc(derived.essence) : 0);
	// Port of Chummer/Backend/Characters/Character.cs: StunCMNaturalRecovery and
	// PhysicalCMNaturalRecovery. Wounds do not lower them.
	const stunRecovery = () =>
		// Matrix damage of an A.I. does not heal by itself.
		doc.ai
			? 0
			: attrTotal('BOD') +
				attrTotal('WIL') +
				recoveryBonus('StunCMRecovery', 'AddESStoStunCMRecovery');
	const physicalRecovery = () => {
		let pool = 2 * attrTotal('BOD');
		if (doc.ai) {
			// CHUMMER: 0 with a vehicle as the home node. Here only gear can be one.
			skillNamed('Software');
			const software = skillInputs.get('Software');
			pool = software
				? computeSkill({ ...software, attribute: 'DEP' }, skillCtx).pool
				: attrTotal('DEP') - 1;
			if (!Number.isFinite(pool)) pool = 0;
		}
		return pool + recoveryBonus('PhysicalCMRecovery', 'AddESStoPhysicalCMRecovery');
	};
	/** What poolFor adds up. */
	const partsFor = (name: string, spec?: string): PoolPart[] => {
		const s = skillNamed(name);
		const sp = spec ? s?.specializations.find((x) => x.name === spec) : undefined;
		if (!s || s.pool <= 0) return [{ label: name, value: s?.pool ?? 0 }];
		return closeParts(s.breakdown, sp ? sp.pool : s.pool, `Specialization (${spec})`);
	};
	const poolFor = (name: string, spec?: string) => {
		const s = skillNamed(name);
		if (!s) return 0;
		const sp = spec ? s.specializations.find((x) => x.name === spec) : undefined;
		return sp ? sp.pool : s.pool;
	};

	/** A skill with an attribute that need not be its own (Skill.PoolOtherAttribute). */
	const skillWith = (name: string, attribute: string) => {
		const s = skillNamed(name);
		const input = skillInputs.get(name);
		return (
			s &&
			input && {
				values: computeSkill(input, skillCtx, attribute),
				specializations: s.specializations
			}
		);
	};
	const foci = activeFoci(doc);
	const weaponDice = bindToWeapons(list, doc.weapons);
	/** The dice of the focus already in a skill's pool, such as a power focus. */
	const focusIn = (skill: string) => {
		skillNamed(skill);
		const input = skillInputs.get(skill);
		return input ? computeSkill(input, skillCtx).focusDice : 0;
	};
	/** The initiate grade of a character with this metamagic, and undefined without it. */
	const gradeWith = (name: string) =>
		doc.magEnabled &&
		(doc.metamagics.some((m) => m.name === name) ||
			list.some((i) => i.type === 'Metamagic' && i.enabled && i.improvedName === name))
			? doc.initiationGrades.filter((g) => !g.technomancer).length
			: undefined;
	const matrix = matrixActions({
		rules,
		devices,
		attr: attrTotal,
		skill: skillWith,
		specializationBonus: specBonus,
		improvements: list,
		woundModifier: derived.woundModifier,
		sustainingPenalty: sustainPenalty,
		technomancer: doc.technomancer,
		echoes: doc.metamagics.flatMap((m) => (m.kind === 'Echo' ? [m.name] : [])),
		testPenalties
	});

	// Qualities.
	// Port of Quality.cs: Suppressed, by a DisableQuality improvement that names the quality or its
	// id. CHUMMER: Chummer then disables improvements whose source name is the quality's id string
	// (its data id, which no improvement carries), so its bonuses stay in force here too.
	const disabling = list.filter((i) => i.type === 'DisableQuality' && i.enabled !== false);
	const qualities: SheetQuality[] = doc.qualities.map((q) => {
		const node = record('quality', q);
		const by = disabling.find(
			(i) =>
				i.improvedName === q.name ||
				(!!q.sourceId && i.improvedName.toLowerCase() === q.sourceId.toLowerCase())
		);
		return {
			...base({ ...q, category: q.category ?? textOf(node, 'category') }),
			type: q.type,
			karma: numeric(textOf(node, 'karma')),
			rating: 1,
			...(by ? { suppressedBy: itemName(doc, by.sourceName) ?? by.source } : {})
		};
	});
	for (const q of metatypeQualities(doc, rules))
		qualities.push({
			...base({
				id: `metatype-${q.name}`,
				name: q.name,
				category: q.type,
				source: textOf(q.node, 'source'),
				page: textOf(q.node, 'page'),
				extra: q.extra
			}),
			type: q.type,
			karma: 0,
			rating: 1,
			fromMetatype: true
		});

	// Weapons.
	const ruleSettings = buildSettings(doc, rules);
	const weaponSettings = {
		moreLethalGameplay: ruleSettings.moreLethalGameplay,
		unarmedImprovementsApplyToWeapons: ruleSettings.unarmedImprovementsApplyToWeapons,
		restrictRecoil: ruleSettings.restrictRecoil
	};
	const rangeRecords = (rules.bundle.files['ranges.xml']?.ranges ?? []).map((r) => ({
		name: r.name,
		node: r.node
	}));
	const rangeType = (w: Weapon) => typeOf(record('weapon', w));
	const typeOf = (node: XmlNodeJson | undefined) =>
		textOf(node, 'type') === 'Melee' ? 'Melee' : 'Ranged';
	/** The vehicle a weapon is mounted on. */
	interface Mount {
		vehicle: Character['vehicles'][number];
		stats: ReturnType<typeof vehicleStats>;
	}
	const equippedGear = (items: Gear[]): Gear[] =>
		items.filter((g) => g.equipped).flatMap((g) => [g, ...equippedGear(g.children)]);
	const bookOn = (code: string) =>
		!rules.bundle.enabledBooks.length || rules.bundle.enabledBooks.includes(code);
	/**
	 * Port of Weapon.cs: GetDicePool for a vehicle's weapon: each way it can be fired (FiringMode).
	 * CHUMMER: a weapon in a drone's arm uses the arm's AGI with its Pilot; here it uses the Pilot
	 * itself, and the gunnery specialization counts in every mode that rolls the Gunnery skill.
	 */
	const mountedPools = (
		w: Weapon,
		type: SheetWeapon['type'],
		category: string,
		smartgun: boolean,
		{ vehicle, stats }: Mount
	): WeaponOperation[] => {
		const carried = equippedGear(vehicle.gear);
		const categoryDice = valueOf(list, 'WeaponCategoryDice', { ...o, improvedName: category });
		const specName =
			(rules.bundle.files['weapons.xml']?.categories ?? []).find((c) => c.name === category)?.node.a
				?.gunneryspec ?? '';
		const gunnery = (by: 'Manual' | 'Remote', attribute: string): WeaponOperation => {
			const s = skillNamed('Gunnery');
			const input = skillInputs.get('Gunnery');
			if (!s || !input) return { by, pool: 0, breakdown: [] };
			const v = computeSkill(input, skillCtx, attribute);
			if (v.pool <= 0) return { by, pool: 0, breakdown: [{ label: 'Gunnery', value: 0 }] };
			const spec = s.specializations.find((x) => x.name === specName);
			const own = valueOf(list, 'Smartlink', o).value;
			const aboard = by === 'Manual' ? [] : carried;
			const smartlink = smartgun
				? aboard.reduce(
						(n, g) =>
							Math.max(
								n,
								valueToDec(textOf(childNode(record('gear', g), 'bonus'), 'smartlink'), g.rating)
							),
						own
					)
				: 0;
			const breakdown = [
				{ label: `Gunnery + ${attribute}`, value: v.pool },
				...(spec
					? [{ label: `Specialization (${spec.name})`, value: specBonus + +spec.expertise }]
					: []),
				...(smartlink ? [{ label: 'Smartlink', value: smartlink }] : []),
				...(categoryDice.value
					? closeParts(improvementParts(categoryDice.used, nameOf), categoryDice.value)
					: [])
			];
			return { by, pool: Math.max(0, penaltySum(breakdown)), breakdown };
		};
		const pilot = (): WeaponOperation => {
			const name =
				type === 'Melee' && bookOn('R5')
					? '[Weapon] Melee Autosoft'
					: '[Weapon] Targeting Autosoft';
			const console = doc.gear.find(
				(g) =>
					g.activeCommlink &&
					(g.category ?? textOf(record('gear', g), 'category')) === 'Rigger Command Consoles'
			);
			const fits = (g: Gear) => g.name === name && g.extra === w.name;
			const soft =
				(console && equippedGear(doc.gear).find(fits)) ?? equippedGear(vehicle.gear).find(fits);
			const smart =
				smartgun &&
				(bookOn('R5')
					? carried.some((g) => g.name === 'Smartsoft')
					: carried.some(
							(g) =>
								g.name === 'Camera' && g.children.some((c) => c.name === 'Smartlink' && c.equipped)
						));
			const breakdown = [
				{ label: 'Pilot', value: stats.pilot },
				soft
					? { label: 'Targeting autosoft', value: soft.rating }
					: { label: 'No autosoft for this weapon', value: -1 },
				...(smart ? [{ label: 'Smartsoft', value: 1 }] : [])
			];
			return { by: 'Pilot', pool: Math.max(0, penaltySum(breakdown)), breakdown };
		};
		const ways = [gunnery('Manual', 'AGI'), gunnery('Remote', 'LOG'), pilot()];
		// A drone has no room for a gunner.
		return stats.drone ? [ways[2]!, ways[1]!] : ways;
	};
	const toWeapon = (
		w: Weapon,
		parent?: Weapon,
		mount?: Mount,
		natural?: XmlNodeJson
	): SheetWeapon => {
		const node = natural ?? withSaved(record('weapon', w), w.saved);
		const category = w.category ?? textOf(node, 'category') ?? '';
		const type = typeOf(node);
		// Underbarrel weapons that come with their parent weapon (and are of the same type) inherit
		// the parent weapon's built-in smartgun features.
		const parentSmartguns =
			parent && w.includedInParent && rangeType(parent) === type
				? parent.accessories.filter(
						(a) => a.name.startsWith('Smartgun') && a.includedInParent && a.equipped
					)
				: [];
		const useSkill = textOf(node, 'useskill');
		let skill =
			useSkill ??
			weaponSkillName(
				category === 'Special Weapons' && textOf(node, 'range') ? textOf(node, 'range')! : category,
				textOf(node, 'useskillspec') ?? ''
			);
		if (useSkill && textOf(node, 'useskillspec'))
			skill = `${useSkill} (${textOf(node, 'useskillspec')})`;
		const s = skillNamed(skill);
		const limbAttrs = w.cyberwareId ? cyberwareWeaponAttributes(w.cyberwareId) : undefined;
		const attr = limbAttrs
			? (a: string) =>
					a.toUpperCase() === 'STR' || a.toUpperCase() === 'AGI'
						? limbAttrs[a.toUpperCase() as 'STR' | 'AGI']
						: attrTotal(a)
			: attrTotal;
		const breakdown: PoolPart[] = [];
		// Skill.PoolOtherAttribute: the skill's pool with the cyberlimb's attribute in place of the
		// character's.
		const limbShift =
			s && limbAttrs && (s.attribute === 'STR' || s.attribute === 'AGI') && s.pool > 0
				? limbAttrs[s.attribute] - attrTotal(s.attribute)
				: 0;
		let pool = s ? s.pool + limbShift : 0;
		// A skill without dice has nothing more to lose.
		const others = s && s.pool > 0 ? penaltyParts(testPenalties, s.attribute, s.category) : [];
		if (s) breakdown.push({ label: skill, value: pool - penaltySum(others) }, ...others);
		// Port of Weapon.GetDicePool: the specialization is looked up by name, then category,
		// then the weapon's own <spec> and <spec2> (e.g. Semi-Automatics for the Ares Predator V).
		const specNamed = (n: string | undefined) =>
			n ? s?.specializations.find((x) => x.name === n) : undefined;
		const spec =
			specNamed(w.name) ??
			specNamed(category) ??
			specNamed(textOf(node, 'spec')) ??
			specNamed(textOf(node, 'spec2'));
		if (spec && pool > 0) {
			breakdown.push({ label: `Specialization (${spec.name})`, value: spec.pool - s!.pool });
			pool += spec.pool - s!.pool;
		}
		const add = (value: number, parts: PoolPart[]) => {
			if (!value) return;
			breakdown.push(...closeParts(parts, value));
			pool += value;
		};
		// Port of Weapon.HasWirelessSmartgun.
		const smartgun =
			w.wirelessOn &&
			[...w.accessories, ...parentSmartguns].some(
				(a) => a.name.startsWith('Smartgun') && a.equipped && a.wirelessOn
			);
		if (smartgun) {
			const { value } = valueOf(list, 'Smartlink', o);
			add(value, [{ label: 'Smartlink', value }]);
		}
		for (const { value, used } of [
			valueOf(list, 'WeaponCategoryDice', { ...o, improvedName: category }),
			valueOf(weaponDice, 'WeaponSpecificDice', { ...o, improvedName: w.id }),
			...(w.name !== w.id
				? [valueOf(weaponDice, 'WeaponSpecificDice', { ...o, improvedName: w.name })]
				: [])
		])
			add(value, improvementParts(used, nameOf));
		const operations = mount && mountedPools(w, type, category, smartgun, mount);
		const clip = w.clips[w.activeClip];
		const stats = weaponStats({
			name: w.name,
			category,
			skill: useSkill ?? skill,
			rating: numberOf(node, 'rating'),
			wirelessOn: w.wirelessOn,
			node,
			accessories: w.accessories.map((a) => ({
				name: a.name,
				rating: a.rating,
				equipped: a.equipped,
				wirelessOn: a.wirelessOn,
				node: record('accessory', a)
			})),
			ammo: clip?.ammo
				? {
						node: record('gear', clip.ammo),
						rating: clip.ammo.rating,
						children: flatGear(clip.ammo.children)
							.filter((g) => g.equipped)
							.map((g) => ({ node: record('gear', g), rating: g.rating }))
					}
				: undefined,
			attr,
			// Port of Weapon.cs: a vehicle's weapon hits with the vehicle's strength and handling.
			physicalLimit: mount ? numeric(mount.stats.handling) : derived.limitPhysical,
			...(mount ? { strength: mount.stats.body } : {}),
			improvements: list,
			created,
			settings: weaponSettings,
			ranges: rangeRecords,
			nameOf,
			parentSmartguns: parentSmartguns.map((a) => ({
				name: a.name,
				rating: a.rating,
				equipped: a.equipped,
				wirelessOn: a.wirelessOn,
				node: record('accessory', a)
			}))
		});
		return {
			...base({ ...w, category }),
			...restricted(legality.weapon(w)),
			type,
			location: w.location,
			equipped: w.equipped,
			damage: stats.damage,
			ap: stats.ap,
			mode: stats.mode,
			modes: stats.modes,
			rc: stats.rc,
			accuracy: stats.accuracy,
			ammo: stats.ammo,
			capacity: stats.capacity,
			requireAmmo: stats.requireAmmo,
			clips: weaponClips(rules, w).map((c) => ({ rounds: c.rounds, ammo: c.ammo?.name })),
			activeClip: w.activeClip,
			...(stats.ranges ? { ranges: stats.ranges } : {}),
			...(stats.alternateRanges ? { alternateRanges: stats.alternateRanges } : {}),
			reach:
				numberOf(node, 'reach') +
				w.accessories
					.filter((a) => a.equipped)
					.reduce((n, a) => n + numberOf(record('accessory', a), 'reach'), 0) +
				(type === 'Melee' && !mount ? reachBonus(w.name, category, skill) : 0),
			skill: operations ? 'Gunnery' : skill,
			pool: operations ? operations[0]!.pool : Math.max(0, pool),
			breakdown: operations ? operations[0]!.breakdown : breakdown,
			...(operations ? { operations } : {}),
			...(natural ? { natural: true } : {}),
			formulas: stats.formulas,
			accessories: w.accessories.map((a) => a.name)
		};
	};
	/** Port of Weapon.cs: TotalReach: what the character adds to a melee weapon's reach. */
	const reachBonus = (name: string, category: string, skill: string) =>
		valueOf(list, 'Reach', { ...o, improvedName: name, includeNonImproved: true }).value +
		valueOf(list, 'WeaponCategoryReach', {
			...o,
			improvedName: category === 'Unarmed' ? 'Unarmed Combat' : category
		}).value +
		(name === 'Unarmed Attack' ||
		(skill === 'Unarmed Combat' && ruleSettings.unarmedImprovementsApplyToWeapons)
			? valueOf(list, 'UnarmedReach', o).value
			: 0);
	const weapons = [
		...doc.weapons.flatMap((w) => [toWeapon(w), ...w.underbarrel.map((u) => toWeapon(u, w))]),
		...naturalWeapons(doc, rules).map((n) =>
			toWeapon(
				weaponSchema.parse({ id: n.id, name: n.name, equipped: true }),
				undefined,
				undefined,
				n.node
			)
		)
	];

	/**
	 * What a skill adds to a test that has its attribute already: its rating and bonuses, without
	 * wounds, and the named specialization.
	 */
	const skillDice = (name: string, specialization?: string): PoolPart[] => {
		const s = skillNamed(name);
		const input = skillInputs.get(name);
		if (!s || !input) return [];
		const v = computeSkill(input, skillCtx);
		if (v.rating <= 0) return [];
		const spec = s.specializations.find((x) => x.name === specialization);
		return [
			{ label: name, value: v.rating },
			...(v.poolModifiers ? [{ label: 'Modifiers', value: v.poolModifiers }] : []),
			...(spec
				? [{ label: `Specialization (${spec.name})`, value: specBonus + +spec.expertise }]
				: [])
		];
	};
	/** The dice of a weapon focus, which also count when parrying. */
	const focusDice = (id: string, name: string): PoolPart[] =>
		[...new Set([id, name])].flatMap((improvedName) =>
			improvementParts(
				valueOf(weaponDice, 'WeaponSpecificDice', { ...o, improvedName }).used,
				nameOf
			)
		);

	// Armor for the sheet.
	const armorModParts = (a: Character['armor'][number], total: number): PoolPart[] => {
		const mods = a.mods
			.filter((m) => m.equipped)
			.map((m) => ({
				label: m.name,
				value: numeric(textOf(record('armorMod', m), 'armor'), m.rating)
			}))
			.filter((p) => p.value);
		return [{ label: a.name, value: total - mods.reduce((n, p) => n + p.value, 0) }, ...mods];
	};
	const armor: SheetArmor[] = doc.armor.map((a, i) => ({
		...base({ ...a, category: a.category ?? textOf(record('armor', a), 'category') }),
		...restricted(legality.armor(a)),
		rating: armorInputs[i]!.totalArmor,
		equipped: a.equipped,
		location: a.location,
		mods: a.mods.map((m) => m.name),
		formula: {
			parts: armorModParts(a, armorInputs[i]!.totalArmor),
			total: armorInputs[i]!.totalArmor
		},
		capacityLeft: armorCapacityRemaining(a, rules)
	}));

	// Gear.
	const toGear = (g: Gear): SheetGear => ({
		...base({ ...g, category: g.category ?? textOf(record('gear', g), 'category') }),
		...restricted(legality.gear(g)),
		rating: g.rating,
		qty: g.qty,
		equipped: g.equipped,
		location: g.location,
		children: g.children.map(toGear)
	});
	const gear = doc.gear.map(toGear);

	// Vehicles.
	const vehicles: SheetVehicle[] = doc.vehicles.map((v) => {
		const node = record('vehicle', v);
		const category = v.category ?? textOf(node, 'category') ?? '';
		const st = vehicleStats({
			category,
			node,
			mods: v.mods.map((m) => ({
				name: m.name,
				rating: m.rating,
				equipped: m.equipped,
				includedInParent: m.includedInParent,
				node: record('vehicleMod', m)
			})),
			gear: flatGear(v.gear).map((g) => ({
				name: g.name,
				category: g.category ?? textOf(record('gear', g), 'category'),
				rating: g.rating,
				extra: g.extra
			})),
			physicalCMFilled: v.physicalCMFilled,
			matrixCMFilled: v.matrixCMFilled
		});
		return {
			...base({ ...v, category }),
			...restricted(legality.vehicle(v)),
			handling: st.handling,
			accel: st.accel,
			speed: st.speed,
			pilot: String(st.pilot),
			body: String(st.body),
			armor: String(st.armor),
			sensor: String(st.sensor),
			seats: String(st.seats),
			deviceRating: st.deviceRating,
			drone: st.drone,
			physicalCM: st.physicalCM,
			physicalCMFilled: st.physicalCMFilled,
			matrixCM: st.matrixCM,
			matrixCMFilled: st.matrixCMFilled,
			autosofts: st.autosofts,
			formulas: st.formulas,
			location: v.location,
			mods: v.mods.map((m) => m.name),
			weapons: [
				...v.weapons,
				...v.weaponMounts.flatMap((m) => m.weapons),
				...v.mods.flatMap((m) => m.weapons)
			].map((w) => toWeapon(w, undefined, { vehicle: v, stats: st })),
			gear: v.gear.map(toGear)
		};
	});

	// Lifestyles.
	const lifestyles: SheetLifestyle[] = doc.lifestyles.map((l) => {
		return {
			...base(l),
			baseLifestyle: l.baseLifestyle,
			months: l.months,
			...lifestyleCost(doc, l, rules, list, nameOf),
			increment: lifestyleIncrement(l, rules),
			styleType: l.styleType,
			points: lifestylePoints(l, rules)
		};
	});

	// Magic and resonance.
	const { formulas: reputationFormulas, ...reputationTotals } = reputation(
		doc,
		rules,
		list,
		nameOf
	);
	const formulas: Formulas = {
		...derivedFormulas(
			derivedInput,
			derived,
			nameOf,
			doc.cyberware.map((w) => w.name)
		),
		...reputationFormulas
	};
	let magic: Sheet['magic'];
	if (doc.magEnabled || doc.resEnabled) {
		const kind: NonNullable<Sheet['magic']>['kind'] = doc.resEnabled
			? 'Technomancer'
			: doc.adept && doc.magician
				? 'Mystic Adept'
				: doc.adept
					? 'Adept'
					: doc.magician
						? 'Magician'
						: 'Aspected';
		const tNode = doc.tradition ? record('tradition', doc.tradition) : undefined;
		// Port of Chummer/Backend/Uniques/Tradition.cs: DrainExpression. Adepts who are not also
		// magicians resist with Body + Willpower, whatever their tradition says.
		// CHUMMER: with no tradition at all Chummer shows 0. An adept's drain does not come from the
		// tradition, and files with a blank one (which Chummer does total) import as having none.
		const drainAttributes =
			doc.adept && !doc.magician
				? '{BOD} + {WIL}'
				: (doc.tradition?.drain ?? textOf(tNode, 'drain'));
		// Saved characters may write "WIL + CHA" where the data has "{WIL} + {CHA}".
		const resistance = valueOf(list, doc.resEnabled ? 'FadingResistance' : 'DrainResistance', o);
		// CHUMMER: Chummer leaves these out of the drain pool. Centering adds the initiate grade, which a
		// centering focus raises by its Force (SR5 p. 319 and 325).
		const grade = gradeWith('Centering');
		const centering: PoolPart[] =
			grade === undefined
				? []
				: [
						...(grade ? [{ label: 'Centering', value: grade }] : []),
						...oneFocus('Centering Focus', bestFocus(foci, 'Centering Focus'), 0)
					];
		const drainPool = drainAttributes
			? numeric(drainAttributes.replace(DRAIN_ATTRIBUTE, (_, a: string) => String(attrTotal(a)))) +
				resistance.value +
				penaltySum(centering)
			: undefined;
		if (drainAttributes && drainPool !== undefined)
			formulas.drain = [
				{
					parts: closeParts(
						[
							...[...drainAttributes.matchAll(DRAIN_ATTRIBUTE)].map(([, a]) => ({
								label: a!,
								value: attrTotal(a!)
							})),
							...improvementParts(resistance.used, nameOf),
							...centering
						],
						drainPool
					),
					total: drainPool
				}
			];
		const spellSkill = (category: string, alchemical: boolean) =>
			alchemical ? 'Alchemy' : category === 'Rituals' ? 'Ritual Spellcasting' : 'Spellcasting';
		// Port of ImprovementManager.EvaluateImprovementCondition for the one condition that the data
		// puts on spell categories: a spellcasting focus does not help a preparation.
		const castable = list.map((i) =>
			i.type === 'SpellCategory' && i.condition === 'not(/spell/alchemical)'
				? { ...i, condition: '' }
				: i
		);
		const spells: SheetSpell[] = doc.spells.map((s) => {
			const node = record('spell', s);
			const category = s.category ?? textOf(node, 'category') ?? '';
			const skill = spellSkill(category, s.alchemical);
			const descriptors = textOf(node, 'descriptor') ?? '';
			const relevant = spellImprovements(list, s, category, descriptors);
			const sum = (...types: string[]) =>
				relevant.filter((i) => types.includes(i.type)).reduce((n, i) => n + i.value, 0);
			const forCategory = valueOf(s.alchemical ? list : castable, 'SpellCategory', {
				...o,
				improvedName: category
			});
			// Port of the focus check in Spell.cs: RelevantImprovements: a spellcasting focus adds only
			// what it has over a power focus. CHUMMER: Chummer leaves ritual spellcasting foci
			// out. A ritual that casts a spell needs a focus of the spell's category, which the player
			// knows; any other ritual can use every one (SR5 p. 320).
			const ofFocus = forCategory.used.filter(skillCtx.isFocus);
			const counted = focusIn(skill);
			const ritual = skill === 'Ritual Spellcasting';
			const castsSpell = /(^|,)\s*Spell\s*(,|$)/.test(descriptors);
			const best = ofFocus.reduce<Improvement | undefined>(
				(a, b) => (a && a.value >= b.value ? a : b),
				undefined
			);
			const focusParts =
				ritual && !castsSpell
					? oneFocus(
							'Ritual Spellcasting Focus',
							bestFocus(foci, 'Ritual Spellcasting Focus'),
							counted
						)
					: best
						? oneFocus(nameOf(best), best.value, counted)
						: [];
			const pool =
				poolFor(skill, category) +
				forCategory.value -
				ofFocus.reduce((n, i) => n + i.value, 0) +
				penaltySum(focusParts) +
				Math.round(sum('SpellDicePool'));
			const options =
				ritual && castsSpell ? focusOptions(foci, 'Ritual Spellcasting Focus', counted) : [];
			const breakdown = closeParts(
				[
					...partsFor(skill, category),
					...improvementParts(
						[
							...forCategory.used.filter((i) => !ofFocus.includes(i)),
							...relevant.filter((i) => i.type === 'SpellDicePool')
						],
						nameOf
					),
					...focusParts
				],
				pool
			);
			const damage = textOf(node, 'damage') ?? '';
			// Port of Spell.DisplayDamage. CHUMMER: Chummer always shows the bonus ("0P"); the sheet
			// shows it only when there is one.
			const damageBonus = Math.round(sum('SpellCategoryDamage', 'SpellDescriptorDamage'));
			return {
				...base({ ...s, name: spellName(s), category }),
				type: textOf(node, 'type') ?? '',
				range: textOf(node, 'range') ?? '',
				damage:
					damageBonus && (damage === 'P' || damage === 'S') ? `${damageBonus}${damage}` : damage,
				duration: textOf(node, 'duration') ?? '',
				dv: spellDv(
					textOf(node, 'dv') ?? '',
					sum('DrainValue', 'SpellCategoryDrain', 'SpellDescriptorDrain'),
					relevant.some((i) =>
						['DrainValue', 'SpellCategoryDrain', 'SpellDescriptorDrain'].includes(i.type)
					),
					s.limited,
					s.extended && !/(^|,)\s*Extended Area\s*(,|$)/i.test(descriptors)
				),
				descriptors,
				pool,
				breakdown,
				...(options.length ? { foci: options } : {})
			};
		});
		const adept = adeptPowers(doc, list, rules, attrTotal('MAG'));
		const powers: SheetPower[] = adept.map(({ power: p, node, free, total, granted, ...cost }) => {
			let { points } = cost;
			if (p.discountedAdeptWay)
				points -= numeric(textOf(childNode(node, 'adeptwaydiscount'), 'adeptwayreduction')) || 0;
			if (p.discountedGeas) points -= Math.min(0.25 * points, 2);
			return {
				...base(p),
				rating: total,
				points: Math.max(0, points),
				...(free > 0 ? { free } : {}),
				...(granted ? { granted } : {})
			};
		});
		const complexForms: SheetComplexForm[] = doc.complexForms.map((c) => {
			const node = record('complexForm', c);
			// Port of ComplexForm.cs: CalculatedFv: FadingValue for every form or for this one.
			const fading = valueOf(list, 'FadingValue', {
				...o,
				improvedName: c.name,
				includeNonImproved: true
			});
			return {
				...base(c),
				target: textOf(node, 'target') ?? '',
				duration: textOf(node, 'duration') ?? '',
				fv: spellDv(textOf(node, 'fv') ?? '', fading.value, fading.used.length > 0, false, false),
				pool: poolFor('Software'),
				breakdown: partsFor('Software')
			};
		});
		const powerPoints = valueOf(list, 'AdeptPowerPoints', o);
		const ownPoints = doc.magician ? doc.magSplitAdept : attrTotal('MAG');
		if (doc.adept)
			formulas.powerPoints = [
				{
					label: 'Available',
					parts: [
						{ label: doc.magician ? 'Magic for adept powers' : 'MAG', value: ownPoints },
						...improvementParts(powerPoints.used, nameOf)
					],
					total: ownPoints + powerPoints.value
				}
			];
		const mentor = doc.mentorSpirits[0]?.name;
		const questions = mentorQuestions(doc, rules, skills);
		const callable =
			doc.magician || kind === 'Technomancer' ? traditionSpirits(doc, rules, list) : [];
		const form = spiritForm(doc, rules);
		const types = new Map<string, SpiritType>();
		for (const [of, name] of [
			...callable.map((s) => [kind === 'Technomancer' ? 'Sprite' : 'Spirit', s.name] as const),
			...doc.spirits.map((s) => [s.kind, s.name] as const)
		]) {
			const type = types.has(name) ? undefined : spiritType(rules, of, name, form);
			if (type) types.set(name, type);
		}
		magic = {
			kind,
			tradition: doc.tradition?.name,
			drainAttributes,
			drainPool,
			initiateGrade: doc.initiationGrades.length,
			activeFoci: activeFocusForce(doc),
			mentor,
			mentorPowers: questions.length ? questions : undefined,
			spells,
			powers,
			powerPoints: doc.adept
				? {
						used: powers.reduce((n, p) => n + p.points, 0),
						available: ownPoints + powerPoints.value
					}
				: undefined,
			complexForms,
			spirits: doc.spirits.map((s) => ({
				id: s.id,
				name: s.crittername || s.name,
				type: s.name,
				kind: s.kind,
				force: s.force,
				services: s.services,
				bound: s.bound,
				fettered: s.fettered,
				optionalPowers: s.optionalPowers ?? []
			})),
			callable,
			spiritTypes: [...types.values()],
			metamagics: [
				...doc.metamagics.map(base),
				// Port of AddImprovementCollection.addmetamagic: granted metamagics, at grade -1.
				...list
					.filter((i) => i.type === 'Metamagic' && i.enabled !== false && i.improvedName)
					.filter((i) => !doc.metamagics.some((m) => m.name === i.improvedName))
					.map((i) => {
						const r = rules.find('metamagic', '', i.improvedName);
						return {
							...base({
								id: `granted-${i.improvedName}`,
								name: r?.name ?? i.improvedName,
								source: textOf(r?.node, 'source'),
								page: textOf(r?.node, 'page')
							}),
							free: true
						};
					})
					.filter((m, idx, all) => all.findIndex((x) => x.id === m.id) === idx)
			]
		};
	}

	// Port of AddImprovementCollection.critterpowers and optionalpowers: granted powers (grade -1)
	// alongside the document's own, with CritterPowerLevel improvements added to the rating.
	const powerLevels = (name: string) =>
		list
			.filter(
				(i) => i.type === 'CritterPowerLevel' && i.enabled !== false && i.improvedName === name
			)
			.reduce((n, i) => n + i.value, 0);
	const critterPowers: Sheet['critterPowers'] = [
		...doc.critterPowers.map((c) => ({
			...base(c),
			rating: c.rating + powerLevels(c.name),
			...(c.free ? { free: true } : {})
		})),
		...list
			.filter((i) => i.type === 'CritterPower' && i.enabled !== false && i.improvedName)
			.map((i, n) => {
				const r = rules.find('critterPower', '', i.improvedName);
				return {
					...base({
						id: `granted-${n}-${i.improvedName}`,
						name: r?.name ?? i.improvedName,
						category: textOf(r?.node, 'category'),
						source: textOf(r?.node, 'source'),
						page: textOf(r?.node, 'page'),
						extra: i.target
					}),
					rating: i.rating + powerLevels(i.improvedName),
					free: true
				};
			})
	];

	const sum = (type: 'Karma' | 'Nuyen') =>
		doc.expenses.filter((e) => e.type === type).reduce((n, e) => n + e.amount, 0);

	return {
		name: doc.identity.name || doc.identity.alias,
		alias: doc.identity.alias,
		metatype: doc.metatype.name,
		metavariant: doc.metatype.metavariant?.name,
		buildMethod: doc.buildMethod,
		created,
		karma: sum('Karma'),
		nuyen: sum('Nuyen'),
		essence: derived.essence,
		prototypeTranshuman,
		...reputationTotals,
		attributes,
		specialAttributes,
		derived,
		formulas,
		condition: { ...doc.condition },
		recovery: { physical: physicalRecovery(), stun: stunRecovery() },
		skills,
		knowledgeSkills,
		skillGroups: doc.skillGroups.map((g) => ({
			name: g.name,
			rating: g.base + g.karma,
			...skillGroupState(doc, rules, skills, g.name)
		})),
		qualities,
		critterPowers,
		magic,
		weapons,
		armor,
		cyberware,
		gear,
		matrixDevices: devices,
		matrix,
		defenses: defenses({
			doc,
			rules,
			derivedInput,
			derived,
			nameOf,
			sustainingPenalty: sustainPenalty,
			testPenalties,
			skill: skillDice,
			spellDefense: (category) => {
				const dice = attrTotal('MAG') > 0 ? skillDice('Counterspelling') : [];
				if (!dice.length) return [];
				const grade = gradeWith('Shielding');
				return [
					...dice,
					// SR5 p. 326: Shielding adds the initiate grade to spell defense only.
					...(grade ? [{ label: 'Shielding', value: grade }] : []),
					...oneFocus(
						`Counterspelling Focus (${category})`,
						bestFocus(foci, 'Counterspelling Focus', category),
						focusIn('Counterspelling')
					)
				];
			},
			melee: weapons
				.filter((w) => w.type === 'Melee' && w.equipped)
				.map((w) => ({
					name: w.name,
					skill: w.skill,
					accuracy: Number.parseInt(w.accuracy, 10) || 0,
					reach: w.reach,
					bonus: focusDice(w.id, w.name)
				}))
		}),
		actions: playActions({
			rules,
			attr: attrTotal,
			skill: skillWith,
			specializationBonus: specBonus,
			improvements: list,
			created,
			derived,
			sustainingPenalty: sustainPenalty,
			testPenalties,
			nameOf,
			techniques: new Set(doc.martialArts.flatMap((m) => m.techniques.map((t) => t.name))),
			weaponSkills: [...new Set(weapons.filter((w) => w.equipped).map((w) => w.skill))],
			foci,
			spiritsOf: (category) =>
				(magic?.callable ?? [])
					.filter((s) => (s.categories as string[]).includes(category.toLowerCase()))
					.map((s) => s.name)
		}),
		overclocker: list.some((i) => i.type === 'Overclocker' && i.enabled),
		limitModifiers: [
			...doc.limitModifiers.map((m) => ({
				id: m.id,
				name: m.name,
				limit: m.limit,
				bonus: m.bonus,
				condition: m.condition,
				custom: true
			})),
			...list
				.filter((i) => i.type === 'LimitModifier' && i.enabled && !i.custom)
				.map((i, n) => ({
					id: `${i.sourceName}-${n}`,
					name: itemName(doc, ownerOf(i.sourceName)) ?? i.source,
					// Chummer names a saved improvement after its LimitModifier's id, not after the limit.
					limit: (LIMITS as readonly string[]).includes(i.improvedName) ? i.improvedName : '',
					bonus: i.value,
					condition: i.condition ?? '',
					custom: false
				}))
		],
		sustained: doc.sustained.map((x) => {
			const from =
				x.kind === 'Spell'
					? doc.spells
					: x.kind === 'ComplexForm'
						? doc.complexForms
						: doc.critterPowers;
			const source = from.find((o) => o.id === x.objectId);
			const name = source && x.kind === 'Spell' ? spellName(source) : source?.name;
			return {
				...x,
				name: name ?? '',
				changesSheet: x.kind === 'Spell' && !!source && changesSheet(source)
			};
		}),
		sustainingPenalty: sustainPenalty,
		testPenalties,
		comfort: comfortOf(doc),
		purchase: {
			blackMarketDiscount: list.some((i) => i.type === 'BlackMarketDiscount' && i.enabled),
			stolenAllowance: valueOf(list, 'Nuyen', { created, improvedName: 'Stolen' }).value
		},
		customImprovements: doc.customImprovements,
		drugs: doc.drugs.map((d) => drugStats(d, rules, { attribute: attrTotal, improvements: list })),
		vehicles,
		lifestyles,
		contacts: doc.contacts,
		notes: {
			description: doc.identity.description,
			background: doc.identity.background,
			concept: doc.identity.concept,
			notes: doc.identity.notes,
			gameNotes: doc.identity.gameNotes
		},
		identity: doc.identity
	};
}

/** The name of the item with this instance id, anywhere in the document. */
function itemName(doc: Character, id: string): string | undefined {
	const walk = (v: unknown): string | undefined => {
		if (Array.isArray(v)) {
			for (const x of v) {
				const hit = walk(x);
				if (hit) return hit;
			}
		} else if (v && typeof v === 'object') {
			const o = v as Record<string, unknown>;
			if (o.id === id && typeof o.name === 'string') return o.name;
			for (const x of Object.values(o)) {
				const hit = walk(x);
				if (hit) return hit;
			}
		}
		return undefined;
	};
	return walk(doc);
}

/**
 * The improvements that touch one spell's pool, damage or drain.
 * Port of Chummer/Backend/Uniques/Spell.cs: RelevantImprovements (SpellCategory is handled by
 * the caller, with focus stacking).
 */
export function spellImprovements(
	list: readonly Improvement[],
	spell: { name: string; sourceId?: string },
	category: string,
	descriptors: string
): Improvement[] {
	const has = new Set(
		descriptors
			.split(',')
			.map((d) => d.trim())
			.filter(Boolean)
	);
	return list.filter((i) => {
		if (i.enabled === false) return false;
		switch (i.type) {
			case 'SpellDicePool':
				return (
					i.improvedName === spell.name || (!!spell.sourceId && i.improvedName === spell.sourceId)
				);
			case 'SpellCategoryDamage':
			case 'SpellCategoryDrain':
				return i.improvedName === category;
			case 'SpellDescriptorDamage':
			case 'SpellDescriptorDrain': {
				if (!has.size) return false;
				// CHUMMER: the last plain descriptor decides; any NOT(x) the spell has refuses.
				let allow = false;
				for (const d of i.improvedName.split(',').filter(Boolean)) {
					if (d.startsWith('NOT')) {
						if (has.has(d.replace(/^NOT\(/, '').replace(/\)$/, ''))) return false;
					} else allow = has.has(d);
				}
				return allow;
			}
			case 'DrainValue':
				return !i.improvedName || i.improvedName === spell.name;
			default:
				return false;
		}
	});
}

/**
 * A spell's name with the choice made for it: "Increase [Attribute]" for LOG is "Increase Logic".
 * CHUMMER: Spell.cs: DisplayName appends the choice, "Increase [Attribute] (LOG)", which hides it at
 * the end of a long name. Names without a placeholder still get it appended.
 */
export function spellName(s: { name: string; extra?: string }): string {
	if (!s.extra) return s.name;
	const extra = attributeName(s.extra);
	const filled = s.name.replace(/\[[^\]]+\]/, () => extra);
	return filled === s.name ? `${s.name} (${extra})` : filled;
}

/**
 * A spell's drain value after its improvements: F-based values stay a formula ("F-1"), plain
 * ones are at least 2. Limited spells drain 2 less and extended ones (not Extended Area) 2 more.
 * Port of Spell.cs: CalculatedDv. CHUMMER: barehanded adepts are not handled.
 */
export function spellDv(
	dv: string,
	bonus: number,
	hasBonus: boolean,
	limited: boolean,
	extended: boolean
): string {
	const plain = /^[+-]?\d+(\.\d+)?$/.test(dv.trim());
	if (!limited && !extended && !hasBonus && plain) return dv;
	const force = /^[FL]/.exec(dv)?.[0];
	const rest = (force ? dv.slice(1) : dv).trim().replace(/^\+/, '') || '0';
	if (!/^[+-]?\d+(\.\d+)?$/.test(rest)) {
		// A formula such as "(F/2)-1"; append the change.
		const delta = bonus - (limited ? 2 : 0) + (extended ? 2 : 0);
		if (!delta) return dv;
		return `${dv}${delta > 0 ? '+' : ''}${delta}`;
	}
	let n = Number(rest) + bonus;
	if (limited) n -= 2;
	if (extended) n += 2;
	n = standardRound(n);
	if (force) return n > 0 ? `${force}+${n}` : n < 0 ? `${force}${n}` : force;
	return String(Math.max(n, 2));
}

/**
 * The drain or fading of a cast at a Force or Level: "F-3" at Force 6 is 3, and never under 2.
 * Undefined for values the rules leave to the cast ("Special").
 * Port of the minimum in Spell.cs: CalculatedDv.
 */
export function drainAt(dv: string, force: number): number | undefined {
	const text = dv.trim();
	if (/^\d+$/.test(text)) return Number(text);
	const m = /^[FL](?:([+-])(\d+))?$/.exec(text);
	if (!m) return undefined;
	return Math.max(2, force + (m[2] ? Number(`${m[1]}${m[2]}`) : 0));
}

/**
 * A weapon's accuracy with WeaponSkillAccuracy (by weapon name or skill) and WeaponAccuracy
 * ("[contains]text" in the weapon's name) improvements.
 * Port of Chummer/Backend/Equipment/Weapon.cs: TotalAccuracy (the improvement part).
 * CHUMMER: WeaponAccuracy without "[contains]" (the tusks in bioware.xml) is never applied.
 */
export function weaponAccuracy(
	accuracy: string,
	name: string,
	skill: string,
	list: readonly Improvement[]
): string {
	let bonus = 0;
	for (const i of list) {
		if (i.enabled === false) continue;
		if (
			i.type === 'WeaponSkillAccuracy' &&
			(i.improvedName === name || (!!skill && i.improvedName === skill))
		)
			bonus += i.value;
		else if (
			i.type === 'WeaponAccuracy' &&
			i.improvedName.startsWith('[contains]') &&
			name.toUpperCase().includes(i.improvedName.slice('[contains]'.length).toUpperCase())
		)
			bonus += i.value;
	}
	bonus = standardRound(bonus);
	if (!bonus || !/^-?\d+$/.test(accuracy.trim())) return accuracy;
	return String(Number(accuracy) + bonus);
}

/** Whether a skill group can still be raised, and its member skills. */
export interface SkillGroupState {
	skills: string[];
	/** In play: the members no longer share one rating, so the group can't be raised. */
	broken: boolean;
	/** In creation: the group can take skill group points (priority builds only). */
	canUsePoints: boolean;
	/** In creation: the group can take karma. */
	canUseKarma: boolean;
}

/**
 * Port of Chummer/Backend/Skills/SkillGroup.cs: BaseUnbroken, KarmaUnbroken, HasAnyBreakingSkills and
 * UpdateIsBroken, with Chummer's default settings (AllowSkillRegrouping and
 * SpecializationsBreakSkillGroups on; StrictSkillGroupsInCreateMode and UsePointsOnBrokenGroups off).
 */
export function skillGroupState(
	doc: Character,
	rules: RulesIndex,
	sheetSkills: Pick<SheetSkill, 'name' | 'totalBaseRating' | 'specializations'>[],
	group: string
): SkillGroupState {
	const skills = skillGroupSkills(rules, group);
	const own = skills.map((n) => doc.skills.find((s) => s.name === n));
	const priority = doc.buildMethod === 'Priority' || doc.buildMethod === 'SumtoTen';
	const high = Math.max(0, ...own.map((s) => s?.base ?? 0));
	const canUseKarma =
		skills.length > 0 && own.every((s) => (s?.base ?? 0) + (s?.karma ?? 0) >= high);
	const canUsePoints = skills.length > 0 && priority && own.every((s) => !s?.base);
	let broken = false;
	if (doc.created && skills.length > 1) {
		const members = skills.map((n) => sheetSkills.find((s) => s.name === n));
		// CHUMMER: SpecializationsBreakSkillGroups counts only bought specializations here.
		broken =
			members.some((m) => m?.specializations.some((x) => !x.free)) ||
			members.some((m) => (m?.totalBaseRating ?? 0) !== (members[0]?.totalBaseRating ?? 0));
	}
	return { skills, broken, canUsePoints, canUseKarma };
}

/** The active skills in a skill group, from skills.xml. */
export function skillGroupSkills(rules: RulesIndex, group: string): string[] {
	return (rules.bundle.files['skills.xml']?.skills ?? [])
		.filter((r) => textOf(r.node, 'skillgroup') === group)
		.map((r) => r.name);
}

/** Every skill group in skills.xml with its member skills, for pickers. */
export function skillGroupList(rules: RulesIndex): { name: string; skills: string[] }[] {
	const names = new Set<string>();
	for (const r of rules.bundle.files['skills.xml']?.skillgroups ?? []) names.add(r.name);
	for (const r of rules.bundle.files['skills.xml']?.skills ?? []) {
		const g = textOf(r.node, 'skillgroup');
		if (g) names.add(g);
	}
	return [...names]
		.sort((a, b) => a.localeCompare(b))
		.map((name) => ({ name, skills: skillGroupSkills(rules, name) }))
		.filter((g) => g.skills.length);
}

/**
 * Port of Chummer/Backend/Characters/Character.cs: CareerKarma, CalculatedStreetCred,
 * TotalStreetCred, CalculatedNotoriety, TotalNotoriety, CalculatedPublicAwareness and
 * TotalPublicAwareness. The document's values are the player's manual adjustments.
 */
export function reputation(
	doc: Character,
	rules: RulesIndex,
	list: readonly Improvement[],
	nameOf: Namer = improvementNamer(doc)
): Pick<
	Sheet,
	'streetCred' | 'notoriety' | 'publicAwareness' | 'astralReputation' | 'reputation' | 'formulas'
> {
	const o = { created: doc.created };
	const v = (type: ImprovementType) => standardRound(valueOf(list, type, o).value);
	const careerKarma = earned(doc, 'Karma');
	const divisor = 10 + v('StreetCredMultiplier');
	const calculatedStreetCred =
		(divisor > 0 ? Math.floor(careerKarma / divisor) : 0) - doc.burntStreetCred;
	const streetCred = Math.max(calculatedStreetCred + doc.streetCred + v('StreetCred'), 0);
	const notoriety = v('Notoriety') - Math.floor(doc.burntStreetCred / 2) + doc.notoriety;
	let calculatedAwareness = v('PublicAwareness');
	if (buildSettings(doc, rules).useCalculatedPublicAwareness)
		calculatedAwareness += Math.floor((streetCred + notoriety) / 3);
	// Port of Character.TotalPublicAwareness: an Erased improvement caps it at 1.
	let publicAwareness = doc.publicAwareness + calculatedAwareness;
	if (publicAwareness >= 1 && valueOf(list, 'Erased', o).used.length) publicAwareness = 1;
	const from = (type: ImprovementType) => improvementParts(valueOf(list, type, o).used, nameOf);
	const formula = (total: number, parts: PoolPart[], rest?: string): Formula[] => [
		{
			parts: closeParts(
				parts.filter((p) => p.value),
				total,
				rest
			),
			total
		}
	];
	return {
		streetCred,
		notoriety,
		publicAwareness,
		// Port of Character.AstralReputation. CHUMMER: the document keeps no adjustment by hand.
		astralReputation: v('AstralReputation'),
		reputation: {
			manual: {
				streetCred: doc.streetCred,
				notoriety: doc.notoriety,
				publicAwareness: doc.publicAwareness
			},
			burnt: doc.burntStreetCred
		},
		formulas: {
			streetCred: formula(
				streetCred,
				[
					{
						label: `Career karma ${careerKarma} ÷ ${divisor}, rounded down`,
						value: calculatedStreetCred + doc.burntStreetCred
					},
					...from('StreetCred'),
					{ label: 'Burnt', value: -doc.burntStreetCred },
					{ label: 'Adjusted by hand', value: doc.streetCred }
				],
				streetCred ? 'Rounding' : 'Never below 0'
			),
			notoriety: formula(notoriety, [
				...from('Notoriety'),
				{
					label: 'Half of the burnt street cred, rounded down',
					value: -Math.floor(doc.burntStreetCred / 2)
				},
				{ label: 'Adjusted by hand', value: doc.notoriety }
			]),
			publicAwareness: formula(
				publicAwareness,
				[
					...from('PublicAwareness'),
					{
						label: `(Street cred ${streetCred} + notoriety ${notoriety}) ÷ 3, rounded down`,
						value: calculatedAwareness - v('PublicAwareness')
					},
					{ label: 'Adjusted by hand', value: doc.publicAwareness }
				],
				'Erased: at most 1'
			)
		}
	};
}

/** Every gear item under a list, depth first. */
function flatGear(list: readonly Gear[]): Gear[] {
	return list.flatMap((g) => [g, ...flatGear(g.children)]);
}
