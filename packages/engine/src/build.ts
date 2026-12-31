// SPDX-License-Identifier: GPL-3.0-or-later
// Character creation: what a build may spend (priorities, karma, nuyen) and what it has spent,
// with the rules a finished build must meet.
// Port of the creation totals in Chummer/Forms/Character Forms/CharacterCreate.cs (CalculateBP and
// friends) and the costs in Chummer/Backend/Character Settings/CharacterSettings.cs.
import { drugStats } from './drugs.ts';
import { applyHouseRules } from './house-rules.ts';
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
import type { Character, Cyberware, Gear, Weapon } from './character.ts';
import { tooRareItems } from './availability.ts';
import { valueOf, type Improvement } from './improvement.ts';
import { lifeModuleNode } from './lifemodules.ts';
import { overCapacity } from './capacity.ts';
import {
	allGear,
	FOCUS_KARMA_KEYS,
	bondedFoci,
	focusBindingKarma,
	spiritKarma,
	stackedFocusBindingKarma
} from './foci.ts';
import { freeSpells as freeSpellsOf, pickFreeSpells } from './free-spells.ts';
import type { Sheet } from './sheet.ts';
import { roundAwayFromZero } from './essence.ts';
import { lifestyleMonthlyCost } from './lifestyles.ts';
import {
	armorTotalCost,
	itemPrices,
	gearTotalCost,
	vehicleTotalCost,
	wareTotalCost,
	weaponTotalCost,
	type ItemCostContext
} from './item-costs.ts';
import { requirementsMet, type RequirementView } from './requirements.ts';
import { requirementView } from './requirement-view.ts';
import {
	activeSkillKarmaCost,
	attributeKarmaCost,
	complexFormKarmaCost,
	knowledgeSkillKarmaCost,
	skillGroupKarmaCost,
	skillPointCost,
	spellKarmaCost
} from './karma-costs.ts';

export interface KarmaCosts {
	attribute: number;
	quality: number;
	specialization: number;
	knowledgeSpecialization: number;
	newKnowledgeSkill: number;
	newActiveSkill: number;
	newSkillGroup: number;
	improveKnowledgeSkill: number;
	improveActiveSkill: number;
	improveSkillGroup: number;
	spell: number;
	newComplexForm: number;
	contact: number;
	nuyenPerKarma: number;
	initiation: number;
	initiationFlat: number;
	/** Most karma left over at creation that carries into career mode. */
	carryover: number;
	/** Per service owed by a bound spirit or registered sprite. */
	spirit: number;
	/** Per point of Force of a fettered spirit. */
	spiritFettering: number;
	/** Each martial art technique after the first. */
	technique: number;
	metamagic: number;
	mysticAdeptPowerPoint: number;
	/** Character.AIProgramKarmaCost and AIAdvancedProgramKarmaCost before improvements. */
	newAIProgram: number;
	newAIAdvancedProgram: number;
	/** KarmaEnhancement: an adept power enhancement learned in play. */
	enhancement: number;
	/** Per point of Connection plus Loyalty of an enemy, when enemies are tracked. */
	enemy: number;
	/** Per point of Force to bond a focus, by focus type. */
	foci: Record<string, number>;
}

export interface BuildSettings {
	/** The settings record's id ('' when settings.xml has none). */
	id: string;
	name: string;
	buildMethod: Character['buildMethod'];
	/** Karma to build with (Chummer's BuildPoints). */
	buildKarma: number;
	qualityKarmaLimit: number;
	/** May go over the positive quality limit (ExceedPositiveQualities). */
	exceedPositiveQualities: boolean;
	/** Positive quality karma over the limit costs double (ExceedPositiveQualitiesCostDoubled). */
	exceedPositiveQualitiesCostDoubled: boolean;
	/** May go over the negative quality limit (ExceedNegativeQualities). */
	exceedNegativeQualities: boolean;
	/** Negative quality karma over the limit gives nothing (ExceedNegativeQualitiesNoBonus). */
	exceedNegativeQualitiesNoBonus: boolean;
	/** Enemies cost karma (EnableEnemyTracking). */
	enableEnemyTracking: boolean;
	/** Public awareness adds (street cred + notoriety) / 3. */
	useCalculatedPublicAwareness: boolean;
	moreLethalGameplay: boolean;
	unarmedImprovementsApplyToWeapons: boolean;
	restrictRecoil: boolean;
	/** NoArmorEncumbrance: add-on armor never slows its wearer. */
	noArmorEncumbrance: boolean;
	/** UncappedArmorAccessoryBonuses: add-on armor counts beyond the wearer's Strength. */
	uncappedArmorAccessoryBonuses: boolean;
	/** AllowHigherStackedFoci: stacks may pass Force 6. */
	allowHigherStackedFoci: boolean;
	/** Dice lost for each spell the character sustains (DicePenaltySustaining). */
	dicePenaltySustaining: number;
	/** Enemy karma counts against the negative quality limit (EnemyKarmaQualityLimit). */
	enemyKarmaQualityLimit: boolean;
	priorityTable: string;
	sumToTen: number;
	availability: number;
	/** Most karma that may be turned into nuyen. */
	nuyenMaxKarma: number;
	bannedGrades: string[];
	/** Check armor capacity and vehicle slots (EnforceCapacity). */
	enforceCapacity: boolean;
	/** Complex forms may pass Logic at creation (IgnoreComplexFormLimit). */
	ignoreComplexFormLimit: boolean;
	contactPointsExpression: string;
	knowledgePointsExpression: string;
	/** Most bound spirits and registered sprites. */
	boundSpiritExpression: string;
	registeredSpriteExpression: string;
	/** Sheet settings: the essence format's decimals, DoNotRoundEssenceInternally, LimbCount,
	 * ExcludeLimbSlot, CyberlimbAttributeBonusCap, DontUseCyberlimbCalculation,
	 * FreeMartialArtSpecialization and RedlinerExcludes. */
	sheet: {
		essenceDecimals: number;
		dontRoundEssenceInternally: boolean;
		limbCount: number;
		excludeLimbSlots: string[];
		cyberlimbAttributeBonusCap: number;
		dontUseCyberlimbCalculation: boolean;
		freeMartialArtSpecialization: boolean;
		redlinerExcludes: string[];
	};
	karma: KarmaCosts;
}

const DEFAULT_KARMA: KarmaCosts = {
	attribute: 5,
	quality: 1,
	specialization: 7,
	knowledgeSpecialization: 7,
	newKnowledgeSkill: 1,
	newActiveSkill: 2,
	newSkillGroup: 5,
	improveKnowledgeSkill: 1,
	improveActiveSkill: 2,
	improveSkillGroup: 5,
	spell: 5,
	newComplexForm: 4,
	contact: 1,
	nuyenPerKarma: 2000,
	initiation: 3,
	initiationFlat: 10,
	carryover: 7,
	spirit: 1,
	spiritFettering: 3,
	technique: 5,
	metamagic: 15,
	mysticAdeptPowerPoint: 5,
	newAIProgram: 5,
	newAIAdvancedProgram: 8,
	enhancement: 2,
	enemy: 1,
	foci: {}
};

const SETTINGS_FOR_METHOD: Record<Character['buildMethod'], string> = {
	Priority: 'Standard',
	SumtoTen: 'Sum-to-Ten',
	Karma: 'Point Buy',
	LifeModule: 'Life Modules'
};

/**
 * The gameplay settings of a build from settings.xml: by the document's settings id (or file name,
 * for an imported settings file) or name, or else the stock setting for its build method.
 */
export function buildSettings(doc: Character, rules: RulesIndex): BuildSettings {
	const all = rules.bundle.files['settings.xml']?.settings ?? [];
	const key = doc.settings.toLowerCase();
	const want = doc.settings.replace(/\.xml$/, '');
	const rec =
		// An imported settings file is keyed by its file name, which may be a stock setting's name.
		all.find((r) => r.id.toLowerCase() === key) ??
		all.find((r) => r.id.toLowerCase() === want.toLowerCase() || r.name.trim() === want) ??
		all.find((r) => r.name === SETTINGS_FOR_METHOD[doc.buildMethod]);
	const n = rec?.node;
	const k = childNode(n, 'karmacost');
	const kc = (key: string, d: number) => numberOf(k, key, d);
	const buildMethod = (textOf(n, 'buildmethod') as Character['buildMethod']) || doc.buildMethod;
	return applyHouseRules(stockSettings(), doc.houseRules);
	function stockSettings(): BuildSettings {
		return {
			id: rec?.id ?? '',
			name: rec?.name.trim() ?? SETTINGS_FOR_METHOD[doc.buildMethod],
			buildMethod,
			buildKarma: numberOf(n, 'buildpoints', doc.buildMethod === 'Karma' ? 800 : 25),
			qualityKarmaLimit: numberOf(n, 'qualitykarmalimit', 25),
			exceedPositiveQualities: textOf(n, 'exceedpositivequalities') === 'True',
			exceedPositiveQualitiesCostDoubled:
				textOf(n, 'exceedpositivequalitiescostdoubled') === 'True',
			exceedNegativeQualities: textOf(n, 'exceednegativequalities') === 'True',
			exceedNegativeQualitiesNoBonus: textOf(n, 'exceednegativequalitiesnobonus') === 'True',
			enableEnemyTracking: textOf(n, 'enableenemytracking') === 'True',
			useCalculatedPublicAwareness: textOf(n, 'usecalculatedpublicawareness') === 'True',
			moreLethalGameplay: textOf(n, 'morelethalgameplay') === 'True',
			unarmedImprovementsApplyToWeapons: textOf(n, 'unarmedimprovementsapplytoweapons') === 'True',
			restrictRecoil: textOf(n, 'restrictrecoil') !== 'False',
			noArmorEncumbrance: textOf(n, 'noarmorencumbrance') === 'True',
			uncappedArmorAccessoryBonuses: textOf(n, 'uncappedarmoraccessorybonuses') === 'True',
			allowHigherStackedFoci: textOf(n, 'allowhigherstackedfoci') === 'True',
			dicePenaltySustaining: Number(textOf(n, 'dicepenaltysustaining') ?? 2) || 0,
			enemyKarmaQualityLimit: textOf(n, 'enemykarmaqualitylimit') !== 'False',
			priorityTable: textOf(n, 'prioritytable') ?? 'Standard',
			sumToTen: numberOf(n, 'sumtoten', 10),
			availability: numberOf(n, 'availability', 12),
			nuyenMaxKarma: numberOf(n, 'nuyenmaxbp', 10),
			bannedGrades: childNodes(childNode(n, 'bannedwaregrades'), 'grade').map((g) => g.t ?? ''),
			enforceCapacity: textOf(n, 'enforcecapacity') !== 'False',
			ignoreComplexFormLimit: textOf(n, 'ignorecomplexformlimit') === 'True',
			contactPointsExpression: textOf(n, 'contactpointsexpression') ?? '{CHAUnaug} * 3',
			knowledgePointsExpression:
				textOf(n, 'knowledgepointsexpression') ?? '({INTUnaug} + {LOGUnaug}) * 2',
			boundSpiritExpression: textOf(n, 'boundspiritexpression') ?? '{CHA}',
			registeredSpriteExpression: textOf(n, 'registeredspriteexpression') ?? '{CHA}',
			sheet: {
				// Port of CharacterSettings.EssenceDecimals: the decimals of EssenceFormat.
				essenceDecimals: (textOf(n, 'essenceformat') ?? '#,0.00').split('.')[1]?.length ?? 0,
				dontRoundEssenceInternally: textOf(n, 'donotroundessenceinternally') === 'True',
				limbCount: numberOf(n, 'limbcount', 6),
				excludeLimbSlots: textOf(n, 'excludelimbslot') ? [textOf(n, 'excludelimbslot')!] : [],
				cyberlimbAttributeBonusCap: numberOf(n, 'cyberlimbattributebonuscap', 4),
				dontUseCyberlimbCalculation: textOf(n, 'dontusecyberlimbcalculation') === 'True',
				freeMartialArtSpecialization: textOf(n, 'freemartialartspecialization') === 'True',
				redlinerExcludes: childNode(n, 'redlinerexclusion')
					? childNodes(childNode(n, 'redlinerexclusion'), 'limb').map((l) => l.t ?? '')
					: ['skull', 'torso']
			},
			karma: {
				attribute: kc('karmaattribute', DEFAULT_KARMA.attribute),
				quality: kc('karmaquality', DEFAULT_KARMA.quality),
				specialization: kc('karmaspecialization', DEFAULT_KARMA.specialization),
				knowledgeSpecialization: kc(
					'karmaknospecialization',
					DEFAULT_KARMA.knowledgeSpecialization
				),
				newKnowledgeSkill: kc('karmanewknowledgeskill', DEFAULT_KARMA.newKnowledgeSkill),
				newActiveSkill: kc('karmanewactiveskill', DEFAULT_KARMA.newActiveSkill),
				newSkillGroup: kc('karmanewskillgroup', DEFAULT_KARMA.newSkillGroup),
				improveKnowledgeSkill: kc(
					'karmaimproveknowledgeskill',
					DEFAULT_KARMA.improveKnowledgeSkill
				),
				improveActiveSkill: kc('karmaimproveactiveskill', DEFAULT_KARMA.improveActiveSkill),
				improveSkillGroup: kc('karmaimproveskillgroup', DEFAULT_KARMA.improveSkillGroup),
				spell: kc('karmaspell', DEFAULT_KARMA.spell),
				newComplexForm: kc('karmanewcomplexform', DEFAULT_KARMA.newComplexForm),
				contact: kc('karmacontact', DEFAULT_KARMA.contact),
				nuyenPerKarma: numberOf(n, 'nuyenperbpwftm', DEFAULT_KARMA.nuyenPerKarma),
				initiation: kc('karmainitiation', DEFAULT_KARMA.initiation),
				initiationFlat: kc('karmainitiationflat', DEFAULT_KARMA.initiationFlat),
				carryover: kc('karmacarryover', DEFAULT_KARMA.carryover),
				spirit: kc('karmaspirit', DEFAULT_KARMA.spirit),
				spiritFettering: kc('karmaspiritfettering', DEFAULT_KARMA.spiritFettering),
				technique: kc('karmatechnique', DEFAULT_KARMA.technique),
				metamagic: kc('karmametamagic', DEFAULT_KARMA.metamagic),
				mysticAdeptPowerPoint: kc('karmamysadpp', DEFAULT_KARMA.mysticAdeptPowerPoint),
				newAIProgram: kc('karmanewaiprogram', DEFAULT_KARMA.newAIProgram),
				newAIAdvancedProgram: kc('karmanewaiadvancedprogram', DEFAULT_KARMA.newAIAdvancedProgram),
				enhancement: kc('karmaenhancement', DEFAULT_KARMA.enhancement),
				enemy: kc('karmaenemy', DEFAULT_KARMA.enemy),
				foci: Object.fromEntries(
					Object.entries(FOCUS_KARMA_KEYS).map(([name, key]) => [name, kc(key, 1)])
				)
			}
		};
	}
}

/** Port of InitiationGrade.KarmaCost, with Chummer's default discounts. */
export function initiationCost(
	grade: number,
	opts: { technomancer: boolean; group?: boolean; ordeal?: boolean; schooling?: boolean },
	settings: BuildSettings
): number {
	const cost = settings.karma.initiationFlat + grade * settings.karma.initiation;
	// CHUMMER: CharacterSettings defaults; settings.xml does not carry these percentages. Worked
	// in whole percent so 0.9 does not pick up binary noise before rounding up.
	let percent = 100;
	if (opts.group) percent -= 10;
	if (opts.ordeal) percent -= opts.technomancer ? 20 : 10;
	if (opts.schooling) percent -= 10;
	// InitiationGrade.KarmaCost rounds with StandardRound, which rounds up.
	return Math.ceil((cost * percent) / 100);
}

/**
 * Contact points a contact costs: Connection plus Loyalty, one more for family, two more for
 * blackmail, changed by ContactKarmaDiscount and at least 2 plus ContactKarmaMinimum.
 */
// Port of Chummer/Backend/Characters/Contact.cs: ContactPoints
export function contactPoints(
	c: Pick<
		Character['contacts'][number],
		'free' | 'connection' | 'loyalty' | 'family' | 'blackmail'
	>,
	improvements: readonly Improvement[]
): number {
	if (c.free) return 0;
	let n = c.connection + c.loyalty + (c.family ? 1 : 0) + (c.blackmail ? 2 : 0);
	n += valueOf(improvements, 'ContactKarmaDiscount').value;
	n = Math.max(n, 2 + valueOf(improvements, 'ContactKarmaMinimum').value);
	return standardRound(n);
}

/**
 * A quality's karma: its <karma>, changed by its <costdiscount> when the discount's requirements
 * are met (added for positive qualities, taken away for negative ones). Port of
 * Uniques/Quality.cs: BP.
 */
export function qualityBP(node: XmlNodeJson | undefined, view: () => RequirementView): number {
	const bp = numberOf(node, 'karma');
	const discount = childNode(node, 'costdiscount');
	const value = discount && textOf(discount, 'value');
	if (!discount || !value || !requirementsMet(discount, view()).met) return bp;
	return textOf(node, 'category') === 'Negative' ? bp - Number(value) : bp + Number(value);
}

export interface SpecializedSkill {
	category?: string;
	totalBaseRating: number;
}

/**
 * Karma for a specialization: KarmaSpecialization (or KarmaKnoSpecialization), changed by the
 * skill category's SkillCategorySpecializationKarmaCost and ...Multiplier improvements whose
 * minimum the skill's base rating reaches. Port of Skills/Skill.cs: AddSpecialization.
 */
export function specializationKarma(
	skill: SpecializedSkill,
	knowledge: boolean,
	k: KarmaCosts,
	improvements: readonly Improvement[]
): number {
	const price = knowledge ? k.knowledgeSpecialization : k.specialization;
	const applies = (
		type: 'SkillCategorySpecializationKarmaCost' | 'SkillCategorySpecializationKarmaCostMultiplier'
	) =>
		skill.category
			? valueOf(improvements, type, { improvedName: skill.category }).used.filter(
					(i) => i.min <= skill.totalBaseRating
				)
			: [];
	const extra = applies('SkillCategorySpecializationKarmaCost').reduce((n, i) => n + i.value, 0);
	const multiplier = applies('SkillCategorySpecializationKarmaCostMultiplier').reduce(
		(n, i) => n * (i.value / 100),
		1
	);
	return multiplier !== 1
		? standardRound(price * multiplier + extra)
		: price + standardRound(extra);
}

/** Priority letters to sum-to-ten values. */
export const PRIORITY_VALUE: Record<string, number> = { A: 4, B: 3, C: 2, D: 1, E: 0 };
export const PRIORITY_CATEGORIES = [
	'metatype',
	'attributes',
	'special',
	'skills',
	'resources'
] as const;

/** The row of priorities.xml for a category and letter. */
export function priorityRow(
	rules: RulesIndex,
	category: string,
	letter: string | undefined,
	table = 'Standard'
): XmlNodeJson | undefined {
	if (!letter) return undefined;
	const rows = rules.bundle.files['priorities.xml']?.priorities ?? [];
	const matches = rows.filter(
		(r) => textOf(r.node, 'category') === category && textOf(r.node, 'value') === letter[0]
	);
	return (
		matches.find((r) => textOf(r.node, 'prioritytable') === table) ??
		matches.find((r) => !textOf(r.node, 'prioritytable')) ??
		matches[0]
	)?.node;
}

export interface Pool {
	/** What the pool is, e.g. "Attribute points". */
	label: string;
	used: number;
	available: number;
}

export interface BuildCheck {
	settings: BuildSettings;
	pools: {
		karma: Pool;
		nuyen: Pool;
		attributes?: Pool;
		special?: Pool;
		skills?: Pool;
		skillGroups?: Pool;
		knowledge: Pool;
		contacts: Pool;
		spells?: Pool;
		complexForms?: Pool;
		powerPoints?: Pool;
		/** The Stolen Gear allowance, when the character has one. */
		stolen?: Pool;
	};
	/** Karma spent, by what it was spent on. */
	karmaSpent: { label: string; karma: number }[];
	/** What each bought item costs in nuyen, by id, with what is fitted to it. */
	prices: Record<string, number>;
	/** The karma each quality and martial art costs, or gives when negative, by id. */
	karmaPrices: Record<string, number>;
	/** The spells a quality gives for free, by id. */
	freeSpells: string[];
	/** Rules a finished build breaks. Empty means the build is legal. */
	problems: string[];
}

const num = (text: string | undefined, rating = 0): number => {
	if (!text) return 0;
	let t = processFixedValues(text, rating).replace(/\bRating\b/g, String(rating));
	// Variable(20-100000) costs: the lowest value.
	t = t.replace(/^Variable\((\d+(?:\.\d+)?)-[^)]*\)$/, '$1');
	if (!needsEvaluation(t)) return Number(t) || 0;
	try {
		return evaluate(t);
	} catch {
		return 0;
	}
};

/** Karma to raise a value from `from` to `to`, each level costing level × multiplier. */
export function karmaForLevels(from: number, to: number, multiplier: number, newCost = 0): number {
	let total = 0;
	for (let level = from + 1; level <= to; level++)
		total += level === 1 && newCost ? newCost : level * multiplier;
	return total;
}

export interface BuildContext {
	rules: RulesIndex;
	improvements: readonly Improvement[];
	/** The sheet of the same document, for attribute values and power points. */
	sheet: Sheet;
}

/** Check a build in creation mode. */
/** SR5 p. 94: no device above this at creation. CHUMMER: Chummer only checks the availability. */
const MAX_DEVICE_RATING = 6;

export function checkBuild(doc: Character, ctx: BuildContext): BuildCheck {
	const { rules, sheet } = ctx;
	const list = ctx.improvements;
	const o = { created: false };
	const settings = buildSettings(doc, rules);
	const k = settings.karma;
	const problems: string[] = [];
	const karmaSpent: { label: string; karma: number }[] = [];
	const spend = (label: string, karma: number) => {
		if (karma) karmaSpent.push({ label, karma });
	};
	const priority = doc.buildMethod === 'Priority' || doc.buildMethod === 'SumtoTen';
	const p = doc.priorities ?? { talentSkills: [] };
	const row = (category: string, letter: string | undefined) =>
		priority ? priorityRow(rules, category, letter, settings.priorityTable) : undefined;
	const record = (kind: ItemKind, it: { sourceId?: string; name: string; snapshot?: unknown }) =>
		(rules.find(kind, it.sourceId ?? '', it.name)?.node ??
			(it.snapshot as XmlNodeJson | undefined)) as XmlNodeJson | undefined;

	// Priorities.
	if (doc.buildMethod === 'Priority') {
		const letters = PRIORITY_CATEGORIES.map((c) => p[c]?.[0]);
		if (letters.some((l) => !l)) problems.push('Pick a priority for every category.');
		else if (new Set(letters).size !== letters.length)
			problems.push('Each priority letter can be used only once.');
	} else if (doc.buildMethod === 'SumtoTen') {
		const total = PRIORITY_CATEGORIES.reduce(
			(n, c) => n + (PRIORITY_VALUE[p[c]?.[0] ?? ''] ?? 0),
			0
		);
		if (PRIORITY_CATEGORIES.some((c) => !p[c]))
			problems.push('Pick a priority for every category.');
		if (total > settings.sumToTen)
			problems.push(`The priorities add up to ${total}, more than ${settings.sumToTen}.`);
	}

	// Metatype: special attribute points (priority) or karma (karma build).
	const heritage = row('Heritage', p.metatype);
	const metaInRow = childNodes(childNode(heritage, 'metatypes'), 'metatype').find(
		(m) => textOf(m, 'name') === doc.metatype.name
	);
	const variantInRow = doc.metatype.metavariant
		? childNodes(childNode(metaInRow, 'metavariants'), 'metavariant').find(
				(m) => textOf(m, 'name') === doc.metatype.metavariant?.name
			)
		: undefined;
	if (priority && heritage && !metaInRow)
		problems.push(`${doc.metatype.name} is not available at priority ${p.metatype}.`);
	if (priority) spend('Metatype', numberOf(variantInRow ?? metaInRow, 'karma'));
	else {
		const metaNode = record('metatype', doc.metatype);
		const variant = doc.metatype.metavariant
			? childNodes(childNode(metaNode, 'metavariants'), 'metavariant').find(
					(v) => textOf(v, 'name') === doc.metatype.metavariant?.name
				)
			: undefined;
		spend('Metatype', numberOf(variant ?? metaNode, 'karma'));
	}

	// Attributes.
	const allAttrs = [...sheet.attributes, ...sheet.specialAttributes];
	const physicalMental = sheet.attributes.filter((a) => a.abbrev !== 'EDG');
	const special = allAttrs.filter((a) => ['EDG', 'MAG', 'RES', 'DEP'].includes(a.abbrev));
	const choice = (abbrev: string) =>
		doc.attributes[abbrev as keyof Character['attributes']] ?? { base: 0, karma: 0 };
	let attributeKarma = 0;
	for (const a of allAttrs) {
		const c = choice(a.abbrev);
		// Port of Attribute.Core.cs: DoBaseFix, which Character.Load runs on every attribute of a
		// character in creation: levels above the maximum (after Essence loss, say) are dropped,
		// base first while the base alone is over it, then karma.
		let from = a.totalBase;
		const dropped = Math.min(from - a.totalMaximum, c.base);
		if (dropped > 0) from = Math.max(from - dropped, a.totalMinimum);
		const karma = Math.min(c.karma, Math.max(a.totalMaximum - from, 0));
		attributeKarma += attributeKarmaCost(a.abbrev, from, karma, k, list, o);
		if (a.value > a.totalMaximum) problems.push(`${a.abbrev} is above its maximum.`);
	}
	spend('Attributes', attributeKarma);
	const atMax = sheet.attributes.filter(
		(a) => a.abbrev !== 'EDG' && a.value >= a.totalMaximum && a.totalMaximum > 0
	);
	if (atMax.length > 1)
		problems.push(
			`Only one physical or mental attribute may be at its maximum (${atMax.map((a) => a.abbrev).join(', ')}).`
		);
	const attributesPool: Pool | undefined = priority
		? {
				label: 'Attribute points',
				used: physicalMental.reduce((n, a) => n + choice(a.abbrev).base, 0),
				available: numberOf(row('Attributes', p.attributes), 'attributes')
			}
		: undefined;
	const specialPool: Pool | undefined = priority
		? {
				label: 'Special attribute points',
				used: special.reduce((n, a) => n + choice(a.abbrev).base, 0),
				available: numberOf(variantInRow ?? metaInRow, 'value')
			}
		: undefined;
	if (!priority && allAttrs.some((a) => choice(a.abbrev).base))
		problems.push('A karma build buys attributes with karma only.');

	// Talent.
	const talent = childNodes(childNode(row('Talent', p.special), 'talents'), 'talent').find(
		(t) => textOf(t, 'value') === p.talent
	);
	if (priority && p.talent && !talent)
		problems.push(`${p.talent} is not available at priority ${p.special}.`);

	// Skills. Port of Skill.cs: CurrentSpCost and CurrentKarmaCost, SkillGroup.cs: CurrentSpCost
	// and CurrentKarmaCost, and KnowledgeSkill.cs: CurrentSpCost and CurrentKarmaCost.
	let skillPoints = 0;
	let skillKarma = 0;
	let specKarma = 0;
	const specKarmaOf = (skill: SpecializedSkill | undefined, knowledge: boolean) =>
		specializationKarma(skill ?? { totalBaseRating: 0 }, knowledge, k, list);
	const groupOf = (name: string | undefined) =>
		name ? doc.skillGroups.find((g) => g.name === name) : undefined;
	const groupMembers = (name: string) => sheet.skills.filter((x) => x.group === name);
	// The lowest rating among a group's skills: the group's own rating.
	const groupUpper = (name: string) => {
		const members = groupMembers(name);
		return members.length ? Math.min(...members.map((m) => m.totalBaseRating)) : 0;
	};
	for (const s of doc.skills) {
		const sk = sheet.skills.find((x) => x.name === s.name);
		const group = groupOf(sk?.group);
		// A priority talent's free levels are SkillBase improvements (talentSkillImprovements).
		const freeBase = Math.round(valueOf(list, 'SkillBase', { ...o, improvedName: s.name }).value);
		// Port of Skill.ForcedBuyWithKarma: a skill raised only with karma pays for its
		// specializations with karma; so does one whose group has points (SpecializationsBreakSkillGroups).
		const paidSpecs = s.specializations.filter((sp) => !sp.free).length;
		const specsWithKarma =
			!priority ||
			!!s.buyWithKarma ||
			(s.karma > 0 && s.base + freeBase === 0) ||
			!!(group && (group.base > 0 || group.karma > 0));
		skillPoints += skillPointCost(
			{
				name: s.name,
				category: sk?.category,
				basePoints: s.base,
				specializations: specsWithKarma ? 0 : paidSpecs,
				knowledge: false
			},
			list,
			o
		);
		if (sk)
			skillKarma += activeSkillKarmaCost(
				{
					name: s.name,
					category: sk.category,
					lower: sk.totalBaseRating - s.karma - (group?.karma ?? 0),
					totalBaseRating: sk.totalBaseRating,
					group: group && sk.group ? { karma: group.karma, upper: groupUpper(sk.group) } : undefined
				},
				k,
				list,
				o
			);
		if (specsWithKarma) for (let n = 0; n < paidSpecs; n++) specKarma += specKarmaOf(sk, false);
	}
	let groupPoints = 0;
	let groupKarma = 0;
	for (const g of doc.skillGroups) {
		groupPoints += g.base;
		const members = groupMembers(g.name);
		groupKarma += skillGroupKarmaCost(
			{
				name: g.name,
				categories: [...new Set(members.map((m) => m.category))],
				karma: g.karma,
				upper: members.length ? groupUpper(g.name) : g.base + g.karma
			},
			k,
			list,
			o
		);
	}
	spend('Active skills', skillKarma);
	spend('Skill groups', groupKarma);
	if (!priority && (skillPoints || groupPoints))
		problems.push('A karma build buys skills with karma only.');
	for (const s of sheet.skills)
		if (s.rating > 6 + valueOf(list, 'Skill', { ...o, improvedName: s.name }).used.length)
			problems.push(`${s.name} is above rating 6.`);

	// Knowledge skills.
	const natural = (abbrev: string) => allAttrs.find((a) => a.abbrev === abbrev)?.value ?? 0;
	const fill = (expr: string) =>
		num(
			expr.replace(/\{(\w+?)(Unaug)?\}/g, (_, a: string, unaug?: string) =>
				String(unaug ? natural(a) : (allAttrs.find((x) => x.abbrev === a)?.totalValue ?? 0))
			)
		);
	let knowledgePoints = 0;
	let knowledgeKarma = 0;
	for (const s of doc.knowledgeSkills) {
		if (s.native) continue;
		const sk = sheet.knowledgeSkills.find((x) => x.id === s.id);
		const paidSpecs = s.specializations.filter((sp) => !sp.free).length;
		const specsWithKarma = !!s.buyWithKarma || s.base === 0;
		knowledgePoints += skillPointCost(
			{
				name: s.name,
				category: sk?.category,
				basePoints: s.base,
				specializations: specsWithKarma ? 0 : paidSpecs,
				knowledge: true
			},
			list,
			o
		);
		if (sk)
			knowledgeKarma += knowledgeSkillKarmaCost(
				{
					name: s.name,
					category: sk.category,
					lower: sk.totalBaseRating - s.karma,
					totalBaseRating: sk.totalBaseRating
				},
				k,
				list,
				o
			);
		if (specsWithKarma) for (let n = 0; n < paidSpecs; n++) specKarma += specKarmaOf(sk, true);
	}
	const knowledgeFree =
		standardRound(fill(settings.knowledgePointsExpression)) +
		standardRound(valueOf(list, 'FreeKnowledgeSkills', o).value);
	// Port of SkillsSection.cs: SkillPointsSpentOnKnoskills: with priorities, knowledge points over
	// the free amount come out of the active skill points.
	const knowledgeSpill = priority ? Math.max(0, knowledgePoints - knowledgeFree) : 0;
	skillPoints += knowledgeSpill;
	spend('Knowledge skills', knowledgeKarma);
	spend('Specializations', specKarma);

	// Life modules. CHUMMER: their karma is spent like a quality's but not limited.
	spend(
		'Life modules',
		doc.qualities
			.filter((q) => q.type === 'LifeModule')
			.reduce((n, q) => n + numberOf(lifeModuleNode(rules, q.sourceId || q.name), 'karma'), 0)
	);

	// Qualities.
	let cachedView: RequirementView | undefined;
	const view = () =>
		(cachedView ??= requirementView(doc, rules, { improvements: ctx.improvements, sheet }));
	const karmaPrices: Record<string, number> = {};
	let positive = 0;
	let negative = 0;
	let positiveLimit = 0;
	let negativeLimit = 0;
	// Changelings: metagenic qualities count against their own limit, not the quality limit.
	// Port of Quality.cs: ContributeToLimit and ContributeToMetagenicLimit.
	const metagenicLimit = Math.round(valueOf(ctx.improvements, 'MetageneticLimit').value);
	let metagenicPositive = 0;
	let metagenicNegative = 0;
	// Port of Quality.cs: ContributeToBP. A FreeQuality improvement (by id or name) makes a quality
	// free, and so does the Mentor Spirit for those on the Beast's Way or the Spiritual Way.
	const freeQualities = new Set(
		list.filter((i) => i.type === 'FreeQuality').map((i) => i.improvedName.toLowerCase())
	);
	const mentorFree = doc.qualities.some(
		(q) => q.name === "The Beast's Way" || q.name === 'The Spiritual Way'
	);
	for (const q of doc.qualities) {
		if (q.free || !q.contributesToBP || q.type === 'LifeModule') continue;
		if (!['Selected', 'LifeModule', 'Improvement'].includes(q.origin)) continue;
		if (freeQualities.has(q.sourceId.toLowerCase()) || freeQualities.has(q.name.toLowerCase()))
			continue;
		if (q.name === 'Mentor Spirit' && mentorFree) continue;
		const node = record('quality', q);
		const karma = qualityBP(node, view) * k.quality;
		// Changelings pay for metagenic qualities through their own limit, not with karma.
		if (metagenicLimit > 0 && textOf(node, 'metagenic') === 'True') {
			if (karma >= 0) metagenicPositive += karma;
			else metagenicNegative -= karma;
			continue;
		}
		karmaPrices[q.id] = karma;
		if (karma >= 0) positive += karma;
		else negative -= karma;
		if (!q.contributesToLimit) continue;
		if (karma >= 0) positiveLimit += karma;
		else negativeLimit -= karma;
	}
	// Port of Character.cs: PositiveQualityKarma, PositiveQualityLimitKarma, NegativeQualityKarma
	// and NegativeQualityLimitKarma. Group contacts count as positive qualities and enemies as
	// negative ones; FreePositiveQualities and FreeNegativeQualities (life modules) come off.
	const positiveUncapped = positive - positiveLimit;
	const negativeUncapped = negative - negativeLimit;
	const groupContactKarma =
		doc.contacts
			.filter((c) => c.type === 'Contact' && c.group && !c.free)
			.reduce((n, c) => n + contactPoints(c, list), 0) * k.contact;
	const enemyKarma =
		settings.enableEnemyTracking && k.enemy > 0
			? doc.contacts
					.filter((c) => c.type === 'Enemy' && !c.free)
					.reduce((n, c) => n + c.connection + c.loyalty, 0) * k.enemy
			: 0;
	const freePositive = standardRound(valueOf(list, 'FreePositiveQualities').value * k.quality);
	const freeNegative = standardRound(valueOf(list, 'FreeNegativeQualities').value);
	positiveLimit += groupContactKarma - freePositive;
	positive = positiveLimit;
	// Port of Character.cs: PositiveQualityKarma and CharacterCreate.CalculateBP: qualities that
	// can be bought with spell points (Mastery qualities) are paid with free spells first, one
	// spell for each KarmaSpell of their karma, when spells cost no more than KarmaSpell.
	const freeSpells = priority ? numberOf(talent, 'spells') : 0;
	let spellsForQualities = 0;
	if (freeSpells > 0 && k.spell !== 0 && spellKarmaCost('Spells', k, list, o) <= k.spell) {
		const mastery = doc.qualities
			.filter((q) => textOf(record('quality', q), 'canbuywithspellpoints') === 'True')
			.reduce((n, q) => n + qualityBP(record('quality', q), view), 0);
		if (mastery !== 0)
			spellsForQualities = Math.min(freeSpells, Math.trunc((mastery * k.quality) / k.spell));
		positive -= spellsForQualities * k.spell;
	}
	if (settings.exceedPositiveQualitiesCostDoubled && positive > settings.qualityKarmaLimit)
		positive += positive - settings.qualityKarmaLimit;
	positive += positiveUncapped;
	const noBonus = (n: number) =>
		settings.exceedNegativeQualitiesNoBonus ? Math.min(n, settings.qualityKarmaLimit) : n;
	negative = noBonus(negativeLimit - enemyKarma + freeNegative) + negativeUncapped;
	negativeLimit = noBonus(
		negativeLimit - (settings.enemyKarmaQualityLimit ? enemyKarma : 0) + freeNegative
	);
	if (metagenicPositive > metagenicLimit)
		problems.push(
			`Positive metagenic qualities cost ${metagenicPositive} karma, more than ${metagenicLimit}.`
		);
	if (metagenicNegative > metagenicLimit)
		problems.push(
			`Negative metagenic qualities give ${metagenicNegative} karma, more than ${metagenicLimit}.`
		);
	if (positiveLimit > settings.qualityKarmaLimit && !settings.exceedPositiveQualities)
		problems.push(
			`Positive qualities cost ${positiveLimit} karma, more than ${settings.qualityKarmaLimit}.`
		);
	if (negativeLimit > settings.qualityKarmaLimit && !settings.exceedNegativeQualities)
		problems.push(
			`Negative qualities give ${negativeLimit} karma, more than ${settings.qualityKarmaLimit}.`
		);
	// Port of CharacterCreate.CalculateBP: one point more positive than negative metagenic karma
	// is paid with a karma.
	spend('Metagenic balance', metagenicPositive - metagenicNegative === 1 ? 1 : 0);
	spend('Positive qualities', positive);
	spend('Negative qualities', -negative);

	// Spells, complex forms, power points.
	// Free spells pay for spells first, then rituals, then preparations, each at its own
	// SpellKarmaCost. Port of CharacterCreate.CalculateBP.
	// Free spells that paid for Mastery qualities (above) are used up.
	// Those a quality gives for free come off first.
	const counted = doc.spells.filter((s) => !s.freeBonus && s.grade === 0);
	const qualityFree = pickFreeSpells(doc, counted, freeSpellsOf(doc, list, sheet), rules);
	const bought = counted.filter((s) => !qualityFree.has(s.id));
	const paidSpells = bought.length + spellsForQualities;
	let freeLeft = freeSpells - spellsForQualities;
	let spellKarma = 0;
	for (const [kind, test] of [
		['Spells', (s: (typeof bought)[number]) => !s.alchemical && s.category !== 'Rituals'],
		['Rituals', (s: (typeof bought)[number]) => !s.alchemical && s.category === 'Rituals'],
		['Preparations', (s: (typeof bought)[number]) => s.alchemical]
	] as const) {
		const n = bought.filter(test).length;
		const free = Math.min(n, freeLeft);
		freeLeft -= free;
		spellKarma += (n - free) * spellKarmaCost(kind, k, list, o);
	}
	spend('Spells', spellKarma);
	// Mystic adepts buy power points with karma. Port of CharacterCreate.CalculateBP.
	// CHUMMER: the PrioritySpellsAsAdeptPowers option (off by default) is not applied.
	const mystic = doc.adept && doc.magician;
	spend('Power points', mystic ? doc.magSplitAdept * k.mysticAdeptPowerPoint : 0);
	const freeForms = priority ? numberOf(talent, 'cfp') : 0;
	spend(
		'Complex forms',
		Math.max(0, doc.complexForms.length - freeForms) * complexFormKarmaCost(k, list, o)
	);
	// Martial arts: the style's cost (7 by default), which includes its first technique, then
	// KarmaTechnique for each further one. Port of CharacterCreate.CalculateBP.
	spend(
		'Martial arts',
		doc.martialArts
			.filter((m) => !m.free)
			.reduce((n, m) => {
				const node = record('martialArt', m);
				if (textOf(node, 'isquality') === 'True') return n;
				const cost = textOf(node, 'cost');
				const karma = (cost ? num(cost) : 7) + Math.max(m.techniques.length - 1, 0) * k.technique;
				karmaPrices[m.id] = karma;
				return n + karma;
			}, 0)
	);
	// A.I. programs past the free ones the priority gives (advanced slots take ordinary programs
	// too), then critter powers. Port of CharacterCreate.CalculateBP.
	{
		const paid = doc.aiPrograms.filter((p) => !p.free);
		const advanced = (p: (typeof paid)[number]) =>
			(p.category ?? textOf(record('aiProgram', p), 'category')) === 'Advanced Programs';
		let normalUsed = paid.filter((p) => !advanced(p)).length;
		const advancedUsed = paid.length - normalUsed;
		const normalLimit = priority ? numberOf(talent, 'ainormalprogramlimit') : 0;
		const advancedLimit = priority ? numberOf(talent, 'aiadvancedprogramlimit') : 0;
		if (normalUsed > normalLimit && advancedUsed < advancedLimit)
			normalUsed -= Math.min(normalUsed - normalLimit, advancedLimit - advancedUsed);
		const one = (category: string) =>
			aiProgramKarma(
				{ id: '', sourceId: '', name: '', category, free: false },
				rules,
				k,
				ctx.improvements
			);
		spend(
			'A.I. programs',
			Math.max(0, normalUsed - normalLimit) * one('Common Programs') +
				Math.max(0, advancedUsed - advancedLimit) * one('Advanced Programs')
		);
	}
	// CHUMMER: every critter power's karma counts, granted ones included (they have none).
	spend(
		'Critter powers',
		doc.critterPowers.reduce((n, c) => n + numberOf(record('critterPower', c), 'karma'), 0)
	);
	// Initiation: each grade's karma, and KarmaMetamagic for each metamagic or echo after a
	// grade's first. Port of CharacterCreate.CalculateBP.
	spend(
		'Initiation',
		doc.initiationGrades.reduce(
			(n, g) =>
				n +
				initiationCost(g.grade, g, settings) +
				k.metamagic * Math.max(doc.metamagics.filter((m) => m.grade === g.grade).length - 1, 0),
			0
		) +
			// CHUMMER: creation charges 2 karma an enhancement, whatever KarmaEnhancement says.
			doc.enhancements.length * 2
	);
	// Foci and spirits. Port of CharacterCreate.CalculateBP.
	const gearById = new Map(allGear(doc).map((g) => [g.id, g]));
	spend(
		'Foci',
		doc.foci.reduce((n, f) => {
			const g = gearById.get(f.gearId);
			return n + (g ? focusBindingKarma(g, k.foci, ctx.improvements) : 0);
		}, 0) +
			doc.stackedFoci
				.filter((s) => s.bonded)
				.reduce((n, s) => n + stackedFocusBindingKarma(s, k.foci, ctx.improvements), 0)
	);
	const spiritCost = spiritKarma(doc, k);
	spend('Spirits', spiritCost.spirits);
	spend('Sprites', spiritCost.sprites);
	const attr = (abbrev: string) =>
		[...sheet.attributes, ...sheet.specialAttributes].find((a) => a.abbrev === abbrev);
	// Port of Character.BoundSpiritLimit and RegisteredSpriteLimit and MaxSpiritForce (MAG at
	// creation).
	for (const [kind, what, expression] of [
		['Spirit', 'bound spirits', settings.boundSpiritExpression],
		['Sprite', 'registered sprites', settings.registeredSpriteExpression]
	] as const) {
		const count = doc.spirits.filter((s) => s.kind === kind).length;
		const limit = standardRound(fill(expression));
		const attribute = /^\{(\w+?)(?:Unaug)?\}$/.exec(expression.trim())?.[1];
		if (count > limit)
			problems.push(
				attribute
					? `${count} ${what}, more than ${attribute} ${limit} allows.`
					: `${count} ${what}, more than the limit of ${limit}.`
			);
	}
	// Port of SelectionShared.cs: GetSpellLimitAsync and IsSpellLimitReachedAsync: spells, rituals and
	// preparations each up to twice Magic.
	const attrTotal = (abbrev: string) => attr(abbrev)?.totalValue ?? 0;
	if (doc.magEnabled) {
		const limit = attrTotal('MAG') * 2 + Math.trunc(valueOf(ctx.improvements, 'SpellLimit').value);
		const isRitual = (s: (typeof doc.spells)[number]) =>
			(s.category ?? textOf(record('spell', s), 'category')) === 'Rituals';
		for (const [what, count] of [
			['spells', doc.spells.filter((s) => !s.alchemical && !isRitual(s)).length],
			['rituals', doc.spells.filter((s) => !s.alchemical && isRitual(s)).length],
			['alchemical preparations', doc.spells.filter((s) => s.alchemical).length]
		] as const)
			if (count > limit)
				problems.push(`${count} ${what}, more than ${limit} at creation (Magic × 2).`);
	}
	// CHUMMER: the form that enforces this is not in the ported source. The limit is Logic (SR5 p. 98)
	// with the ComplexFormLimit improvements, unless the setting turns it off.
	if (doc.technomancer && !settings.ignoreComplexFormLimit) {
		const limit =
			attrTotal('LOG') + Math.trunc(valueOf(ctx.improvements, 'ComplexFormLimit').value);
		if (doc.complexForms.length > limit)
			problems.push(
				`${doc.complexForms.length} complex forms, more than ${limit} at creation (Logic).`
			);
	}
	// CHUMMER: Gear.RefreshSingleFocusRating allows five times Magic, the limit in play. At creation it
	// is twice Magic (SR5 p. 98). There can be no more foci than Magic at any time (SR5 p. 318).
	{
		const { count, force } = bondedFoci(doc);
		const magic = attrTotal('MAG');
		const limit = magic * 2;
		if (count > magic) problems.push(`${count} bonded foci, more than ${magic} (Magic).`);
		if (force > limit)
			problems.push(`Bonded foci of Force ${force}, more than ${limit} at creation (Magic × 2).`);
	}
	const strong = sheet.matrixDevices.filter((d) => d.deviceRating > MAX_DEVICE_RATING);
	if (strong.length)
		problems.push(
			`Device rating above ${MAX_DEVICE_RATING} at creation: ${strong.map((d) => d.name).join(', ')}.`
		);
	const mag = doc.magEnabled ? (attr('MAG')?.value ?? 0) : 0;
	for (const s of doc.spirits)
		if (s.kind === 'Spirit' && s.force > mag)
			problems.push(`${s.name} has Force ${s.force}, more than MAG ${mag}.`);
	if (settings.enforceCapacity) {
		const over = overCapacity(doc, rules);
		if (over.length) problems.push(`Over capacity: ${over.join(', ')}.`);
	}
	// Port of CharacterCreate.cs: ValidateCharacter (essence, tradition, languages, specializations).
	const minEssence = 0.01;
	if (sheet.essence < minEssence)
		problems.push(
			`Essence ${sheet.essence} is too low: free up ${roundAwayFromZero(minEssence - sheet.essence, 2)} essence.`
		);
	// CHUMMER: a technomancer with no stream uses the Default stream, so only magic needs a pick.
	if (doc.magEnabled && !doc.tradition) problems.push('Pick a tradition.');
	const natives = doc.knowledgeSkills.filter((s) => s.native).length;
	const nativeLimit = 1 + Math.round(valueOf(ctx.improvements, 'NativeLanguageLimit').value);
	if (natives > nativeLimit)
		problems.push(`${natives} native languages, more than ${nativeLimit}.`);
	const multiSpec = doc.skills.filter((s) => s.specializations.length > 1).map((s) => s.name);
	if (multiSpec.length)
		problems.push(`Only one specialization per skill at creation: ${multiSpec.join(', ')}.`);
	// Port of CharacterCreate.cs: ValidateCharacter (Message_OverPrototypeLimit).
	const proto = sheet.prototypeTranshuman;
	if (proto && proto.used > proto.max)
		problems.push(`Prototype transhuman ware uses ${proto.used} essence, more than ${proto.max}.`);
	// Port of CharacterCareer.cmdAddMetamagic_Click: the grade may not pass Magic (or Resonance).
	for (const technomancer of [false, true]) {
		const grade = doc.initiationGrades.filter((g) => g.technomancer === technomancer).length;
		const abbrev = technomancer ? 'RES' : 'MAG';
		const limit = sheet.specialAttributes.find((a) => a.abbrev === abbrev)?.value ?? 0;
		if (grade > limit)
			problems.push(
				`${technomancer ? 'Submersion' : 'Initiation'} grade ${grade} is higher than ${abbrev} ${limit}.`
			);
	}
	const magTotal = sheet.specialAttributes.find((a) => a.abbrev === 'MAG')?.value ?? 0;
	if (doc.adept && doc.magician && doc.magSplitAdept > magTotal)
		problems.push(`${doc.magSplitAdept} power points bought, more than MAG ${magTotal}.`);
	const pp = sheet.magic?.powerPoints;
	if (pp && pp.used > pp.available)
		problems.push(`Adept powers use ${pp.used} power points, more than ${pp.available}.`);

	// Contacts.
	const contactFree = fill(settings.contactPointsExpression);
	// Port of Character.cs: ContactPointsUsed and CharacterCreate.CalculateBP. Group contacts are
	// paid as positive qualities; with Friends in High Places, contacts of Connection 8 or more
	// come from their own pool of CHA x 4. CHUMMER: points over the pool cost a karma each,
	// whatever KarmaContact is.
	const highPlaces = list.some((i) => i.type === 'FriendsInHighPlaces' && i.enabled !== false);
	const highPlacesFree = highPlaces ? natural('CHA') * 4 : 0;
	let contactUsed = 0;
	let highPlacesUsed = 0;
	for (const c of doc.contacts) {
		if (c.type !== 'Contact' || c.group) continue;
		const cost = contactPoints(c, list);
		if (highPlaces && c.connection >= 8) highPlacesUsed += cost;
		else contactUsed += cost;
	}
	spend(
		'Contacts',
		Math.max(0, contactUsed - contactFree) + Math.max(0, highPlacesUsed - highPlacesFree)
	);
	// Port of CharacterCreate.ValidateCharacter: Message_HighContact.
	const tooHigh = doc.contacts.filter(
		(c) => c.type === 'Contact' && contactPoints(c, list) > 7 && !(highPlaces && c.connection >= 8)
	);
	for (const c of tooHigh)
		problems.push(`${c.name || 'A contact'} costs ${contactPoints(c, list)} points, more than 7.`);
	const highOver = doc.contacts
		.filter((c) => highPlaces && c.type === 'Contact' && c.connection >= 8)
		.map((c) => contactPoints(c, list))
		.filter((n) => n > 7)
		.reduce((a, b) => a + b, 0);
	if (highOver > highPlacesFree)
		problems.push(
			`Friends in High Places contacts over 7 points cost ${highOver}, more than ${highPlacesFree}.`
		);

	// Nuyen.
	// Port of Character.cs: TotalNuyenMaximumBP (NuyenMaxBP improvements, e.g. Born Rich) and
	// TotalStartingNuyen: karma turned into nuyen (up to that maximum), plus Nuyen improvements
	// other than the Stolen allowance (e.g. In Debt).
	const nuyenMaxKarma = Math.max(
		settings.nuyenMaxKarma + valueOf(ctx.improvements, 'NuyenMaxBP').value,
		0
	);
	if (doc.nuyenBP > nuyenMaxKarma)
		problems.push(`At most ${nuyenMaxKarma} karma can be turned into nuyen.`);
	spend('Nuyen', doc.nuyenBP);
	const nuyenAvailable =
		(priority ? numberOf(row('Resources', p.resources), 'resources') : 0) +
		Math.min(doc.nuyenBP, nuyenMaxKarma) * k.nuyenPerKarma +
		valueOf(ctx.improvements, 'Nuyen').value -
		valueOf(ctx.improvements, 'Nuyen', { improvedName: 'Stolen' }).value;
	// Port of Cyberware.cs: CheckBannedGrades, for the character's own ware and its parts.
	const checkGrades = (list: readonly Cyberware[]) => {
		for (const w of list) {
			if (!w.includedInParent && settings.bannedGrades.includes(w.grade))
				problems.push(`${w.grade} is not allowed at creation (${w.name}).`);
			checkGrades(w.children);
		}
	};
	// Port of Character.cs: CalculateNuyenCreateMode: with a stolen gear allowance, stolen items are
	// paid from it and the rest from the character's nuyen.
	const stolenAllowance = valueOf(ctx.improvements, 'Nuyen', { improvedName: 'Stolen' }).value;
	const stolenUsed = stolenAllowance
		? nuyenOfItems(doc, rules, { improvements: ctx.improvements, stolen: 'only' })
		: 0;
	const attributeTotal = (abbrev: string) =>
		[...sheet.attributes, ...sheet.specialAttributes].find((a) => a.abbrev === abbrev)
			?.totalValue ?? 0;
	const attributeMaximum = (abbrev: string) =>
		sheet.attributes.find((a) => a.abbrev === abbrev)?.totalMaximum ?? 0;
	const nuyen = nuyenOfItems(doc, rules, {
		...(stolenAllowance ? { stolen: 'exclude' as const } : {}),
		improvements: ctx.improvements,
		attributeTotal,
		attributeMaximum
	});
	checkGrades(doc.cyberware);
	const tooRare = tooRareItems(doc, settings.availability, {
		rules,
		improvements: ctx.improvements,
		attributeTotal,
		attributeMaximum
	});
	if (tooRare.length)
		problems.push(
			`Availability above ${settings.availability} at creation: ${tooRare.join(', ')}.`
		);

	const karmaUsed = karmaSpent.reduce((n, s) => n + s.karma, 0);
	const pools: BuildCheck['pools'] = {
		karma: { label: 'Karma', used: karmaUsed, available: settings.buildKarma },
		nuyen: { label: 'Nuyen', used: Math.round(nuyen * 100) / 100, available: nuyenAvailable },
		...(stolenAllowance
			? {
					stolen: {
						label: 'Stolen gear',
						used: Math.round(stolenUsed * 100) / 100,
						available: stolenAllowance
					}
				}
			: {}),
		attributes: attributesPool,
		special: specialPool,
		skills: priority
			? {
					label: 'Skill points',
					used: skillPoints,
					available: numberOf(row('Skills', p.skills), 'skills')
				}
			: undefined,
		skillGroups: priority
			? {
					label: 'Skill group points',
					used: groupPoints,
					available: numberOf(row('Skills', p.skills), 'skillgroups')
				}
			: undefined,
		knowledge: {
			label: 'Knowledge points',
			used: knowledgePoints - knowledgeSpill,
			available: knowledgeFree
		},
		contacts: { label: 'Contact points', used: contactUsed, available: contactFree },
		spells: freeSpells
			? { label: 'Free spells', used: Math.min(paidSpells, freeSpells), available: freeSpells }
			: undefined,
		complexForms: freeForms
			? {
					label: 'Free complex forms',
					used: Math.min(doc.complexForms.length, freeForms),
					available: freeForms
				}
			: undefined,
		powerPoints: pp ? { label: 'Power points', used: pp.used, available: pp.available } : undefined
	};
	for (const pool of Object.values(pools))
		if (pool && pool !== pools.knowledge && pool.used > pool.available + 1e-9)
			problems.push(`${pool.label}: ${pool.used} used of ${pool.available}.`);
	// CHUMMER: a karma build cannot spend more knowledge points than it has; past the free ones
	// they are charged as karma, one per point.
	if (!priority && knowledgePoints > knowledgeFree) {
		const extra = (knowledgePoints - knowledgeFree) * k.newKnowledgeSkill;
		spend('Extra knowledge points', extra);
		pools.karma.used += extra;
		if (pools.karma.used > pools.karma.available)
			problems.push(`Karma: ${pools.karma.used} used of ${pools.karma.available}.`);
	}
	const prices = itemPrices(doc, {
		rules,
		improvements: ctx.improvements,
		attributeTotal,
		attributeMaximum
	});
	return {
		settings,
		pools,
		karmaSpent,
		prices,
		karmaPrices,
		freeSpells: [...qualityFree],
		problems
	};
}

/**
 * Karma for an A.I. program: Character.AIProgramKarmaCost, or AIAdvancedProgramKarmaCost for
 * "Advanced Programs", with the NewAIProgramKarmaCost improvements and their multipliers.
 * Programs an item or the metatype grants (no karma) are free.
 */
export function aiProgramKarma(
	p: Pick<Character['aiPrograms'][number], 'sourceId' | 'name' | 'category'> & {
		id?: string;
		free?: boolean;
	},
	rules: RulesIndex,
	k: Pick<BuildSettings['karma'], 'newAIProgram' | 'newAIAdvancedProgram'>,
	improvements: readonly Improvement[] = []
): number {
	if (p.free) return 0;
	const category =
		p.category ?? textOf(rules.find('aiProgram', p.sourceId, p.name)?.node, 'category');
	const advanced = category === 'Advanced Programs';
	const type = advanced ? 'NewAIAdvancedProgramKarmaCost' : 'NewAIProgramKarmaCost';
	let cost = advanced ? k.newAIAdvancedProgram : k.newAIProgram;
	let multiplier = 1;
	for (const i of improvements) {
		if (!i.enabled) continue;
		if (i.type === type) cost += i.value;
		else if (i.type === `${type}Multiplier`) multiplier *= i.value / 100;
	}
	return Math.max(standardRound(cost * multiplier), 0);
}

/**
 * Nuyen cost of every item the character owns: gear, ware, weapons, armor, vehicles and drugs,
 * then lifestyle months and 10,000 nuyen for each initiation grade with schooling.
 * Port of Character.cs: CalculateNuyenCreateMode, with each item's TotalCost (item-costs.ts).
 */
export function nuyenOfItems(
	doc: Character,
	rules: RulesIndex,
	hooks: {
		/** For LifestyleCost, GenetechCostMultiplier and DealerConnection improvements. */
		improvements?: readonly Improvement[];
		/** Port of CalculatedStolenTotalCost: count only stolen items, or only the rest. */
		stolen?: 'only' | 'exclude';
		/** Attribute totals for costs that name an attribute. */
		attributeTotal?: (abbrev: string) => number;
		/** Attribute maximums for ratings capped by one ({AGIMaximum}). */
		attributeMaximum?: (abbrev: string) => number;
	} = {}
): number {
	const ctx: ItemCostContext = {
		rules,
		improvements: hooks.improvements,
		attributeTotal: hooks.attributeTotal,
		attributeMaximum: hooks.attributeMaximum
	};
	const stolen = hooks.stolen;
	let nuyen = 0;
	for (const g of doc.gear) nuyen += gearTotalCost(g, ctx, undefined, stolen);
	// The "Stacked Focus" item costs what its foci cost (cmdCreateStackedFocus_Click).
	for (const s of doc.stackedFoci)
		for (const g of s.gear) nuyen += gearTotalCost(g, ctx, undefined, stolen);
	for (const w of doc.cyberware) nuyen += wareTotalCost(w, ctx, undefined, undefined, stolen);
	for (const w of doc.weapons) {
		nuyen += weaponTotalCost(w, ctx, stolen);
		// CHUMMER: loaded rounds are still the character's ammunition, so they keep their cost.
		const clips = (x: Weapon): Gear[] => [
			...(x.clips ?? []).flatMap((c) => (c.ammo ? [c.ammo] : [])),
			...x.underbarrel.flatMap(clips)
		];
		for (const a of clips(w)) nuyen += gearTotalCost(a, ctx, undefined, stolen);
	}
	for (const a of doc.armor) nuyen += armorTotalCost(a, ctx, stolen);
	for (const v of doc.vehicles) nuyen += vehicleTotalCost(v, ctx, stolen);
	// Port of Drug.TotalCost: the cost per dose times the doses.
	for (const d of doc.drugs) {
		if (stolen && !!d.stolen !== (stolen === 'only')) continue;
		nuyen += drugStats(d, rules).totalCost;
	}
	if (stolen === 'only') return nuyen;
	// Port of Lifestyle.cs: TotalCost: the monthly cost times the months bought.
	for (const l of doc.lifestyles)
		nuyen += lifestyleMonthlyCost(doc, l, rules, hooks.improvements) * l.months;
	// CalculateNuyenCreateMode: initiation schooling costs 10,000 nuyen a grade.
	nuyen += 10000 * doc.initiationGrades.filter((g) => g.schooling).length;
	return nuyen;
}
