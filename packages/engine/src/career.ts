// SPDX-License-Identifier: GPL-3.0-or-later
// Career mode: karma and nuyen are spent from the expense log, and every purchase records how to
// undo it. Ports the career-mode parts of Chummer/Backend: the UpgradeKarmaCost properties of
// Attributes/Attribute.Core.cs, Skills/Skill.cs, Skills/KnowledgeSkill.cs and Skills/SkillGroup.cs,
// Uniques/InitiationGrade.cs: KarmaCost, and the ExpenseLogEntry undo records.
import { allGear, bondingProblem, focusBindingKarma, stackedFocusBindingKarma } from './foci.ts';
import { freeSpells, pickFreeSpells } from './free-spells.ts';
import type { DataRecord, RulesIndex } from '@chummer/data';
import { childNode, numberOf, textOf } from '@chummer/data';
import {
	aiProgramKarma,
	buildSettings,
	initiationCost,
	nuyenOfItems,
	specializationKarma,
	qualityBP,
	type BuildCheck,
	type BuildSettings
} from './build.ts';
export { initiationCost } from './build.ts';
import type { AttributeName, Character } from './character.ts';
import { collectImprovements } from './collect.ts';
import { earned, expenseDate, isManualExpense, nextExpenseDate } from './expenses.ts';
import { valueOf, type Improvement } from './improvement.ts';
import { lifestyleMonthlyCost, MAX_LIFESTYLE_PAID } from './lifestyles.ts';
import {
	attributeUpgradeKarmaCost,
	complexFormKarmaCost,
	skillGroupUpgradeKarmaCost,
	skillUpgradeKarmaCost,
	spellKarmaCost
} from './karma-costs.ts';
import { requirementView } from './requirement-view.ts';
import type { RequirementView } from './requirements.ts';
import {
	applyCommand,
	CommandError,
	findItem,
	gradeTaken,
	type Command,
	type CommandContext
} from './commands.ts';
import { buildSheet, skillGroupState, type Sheet } from './sheet.ts';
import type { WishCommand } from './wishlist.ts';

export type CareerCommand =
	| {
			type: 'addExpense';
			kind: 'Karma' | 'Nuyen';
			/** Positive when gained, negative when spent. */
			amount: number;
			reason: string;
			/** When it happened, `YYYY-MM-DD` with an optional time; now when left out. */
			date?: string;
			/** A refund does not count as earned. */
			refund?: boolean;
	  }
	/** Change an entry's date and reason, and the amount of one added by hand. */
	| { type: 'editExpense'; index: number; date?: string; reason?: string; amount?: number }
	| { type: 'improveAttribute'; abbrev: AttributeName }
	/** Lose a point of Edge for good. */
	| { type: 'burnEdge' }
	| { type: 'improveSkill'; name: string }
	| { type: 'improveKnowledgeSkill'; id: string }
	| { type: 'improveSkillGroup'; name: string }
	/** Add a specialization to an active skill (by name) or knowledge skill (by id). */
	| { type: 'learnSpecialization'; skill: string; name: string }
	| { type: 'learnSpell'; name: string; sourceId?: string; extra?: string }
	| { type: 'learnComplexForm'; name: string; sourceId?: string; extra?: string }
	/** Learn a martial art, or a technique of one (parentId), with karma. */
	| {
			type: 'learnMartialArt';
			name: string;
			sourceId?: string;
			parentId?: string;
	  }
	/** Buy an item with nuyen; the item is an addItem command. */
	/**
	 * Buy an item with nuyen. Port of the purchase forms' Free checkbox (no charge) and Markup
	 * (a percentage on top of the price).
	 */
	| {
			type: 'buy';
			item: Extract<Command, { type: 'addItem' }>;
			free?: boolean;
			markup?: number;
	  }
	/** Take a quality: positive ones cost karma, negative ones give none in play. */
	| { type: 'takeQuality'; name: string; sourceId?: string; extra?: string }
	/** Remove a quality: buying off a negative one costs karma. */
	| { type: 'removeQuality'; id: string }
	/** Add a metamagic (or echo) to an initiation (or submersion) grade, given as parentId. */
	| {
			type: 'learnMetamagic';
			name: string;
			sourceId?: string;
			parentId: string;
			art?: boolean;
			/** An adept power enhancement instead of a metamagic. */
			enhancement?: boolean;
	  }
	/** Install an A.I. program (karma) or learn a critter power (its karma). */
	| { type: 'learnAIProgram'; name: string; sourceId?: string; extra?: string }
	| { type: 'learnCritterPower'; name: string; sourceId?: string; rating?: number; extra?: string }
	/** Sell an item for a percentage (50 by default) of what it and its contents cost. */
	| {
			type: 'sell';
			kind: Extract<Command, { type: 'removeItem' }>['kind'];
			id: string;
			percent?: number;
	  }
	/** Mystic adepts: buy a power point with karma. */
	| { type: 'buyPowerPoint' }
	/** Pay another month of a lifestyle. */
	/** Pay a lifestyle for `count` more months, or days or weeks if it is priced by those. */
	| { type: 'payLifestyle'; id: string; count?: number }
	| { type: 'initiate'; group?: boolean; ordeal?: boolean; schooling?: boolean }
	| { type: 'bondFocus'; gearId: string }
	| { type: 'bondStackedFocus'; id: string }
	| { type: 'undoExpense'; index: number };

/** Edit commands that cost nothing and may be used in career mode as they are. */
export const FREE_CAREER_COMMANDS = [
	'setIdentity',
	'updateItem',
	'removeItem',
	'addContact',
	'updateContact',
	'removeContact',
	'addKnowledgeSkill',
	'setTradition',
	'setTraditionSpirit',
	'setMentorPower',
	// Summoning and binding in play cost services and reagents, not karma.
	'addSpirit',
	'updateSpirit',
	'removeSpirit',
	'unbondFocus',
	'createStackedFocus',
	'unbondStackedFocus',
	'setReputation',
	'addLocation',
	'removeLocation',
	'reloadWeapon',
	'unloadWeapon',
	'fireWeapon',
	'setActiveClip',
	'swapMatrixAttributes',
	'setOverclocked',
	'setActiveCommlink',
	'setHomeNode',
	'setMatrixDamage',
	'setVehicleDamage',
	'useGear',
	'useDose',
	'setLifestyle',
	'addCalendarWeek',
	'updateCalendarWeek',
	'removeCalendarWeek',
	'changeCalendarStart',
	'setHouseRule',
	'clearHouseRules',
	'setDrugActive',
	'addCustomImprovement',
	'updateCustomImprovement',
	'removeCustomImprovement',
	'addLimitModifier',
	'removeLimitModifier',
	'sustain',
	'updateSustained',
	'dropSustained',
	'stayAt'
] as const satisfies readonly Command['type'][];

export type AnyCommand = Command | CareerCommand | WishCommand;

export interface CareerContext extends CommandContext {
	/** Today's date for expense entries, ISO 8601. */
	now?: () => string;
	/** Karma may go below zero, for example for training that ends before the karma is earned. */
	debt?: boolean;
}

/** Karma and nuyen left, and karma earned (gains that are not refunds). */
export function balances(doc: Character): { karma: number; nuyen: number; karmaEarned: number } {
	let karma = 0;
	let nuyen = 0;
	for (const e of doc.expenses) {
		if (e.type === 'Karma') karma += e.amount;
		else nuyen += e.amount;
	}
	return { karma, nuyen: Math.round(nuyen * 100) / 100, karmaEarned: earned(doc, 'Karma') };
}

/** A typed amount: whole karma, or nuyen to the hundredth. */
function expenseAmount(kind: 'Karma' | 'Nuyen', amount: unknown): number {
	const n =
		typeof amount !== 'number' || !Number.isFinite(amount) || Math.abs(amount) > 1e9
			? 0
			: kind === 'Karma'
				? Math.trunc(amount)
				: Math.round(amount * 100) / 100;
	if (n === 0) throw new CommandError('Enter an amount.');
	return n;
}

function typedDate(date: unknown): string {
	const d = expenseDate(date);
	if (!d) throw new CommandError('Enter a date.');
	return d;
}

/** Upgrade costs of the character's attributes and skills, or -1 at the maximum. */
export interface UpgradeCosts {
	attributes: Record<string, number>;
	skills: Record<string, number>;
	knowledgeSkills: Record<string, number>;
	skillGroups: Record<string, number>;
	spell: number;
	complexForm: number;
	/** KarmaTechnique: a martial art technique after the style's first. */
	technique: number;
	/** KarmaMysticAdeptPowerPoint: a power point for a mystic adept. */
	powerPoint: number;
	/** KarmaMetamagic: a metamagic or echo after a grade's first. */
	metamagic: number;
	/** Karma for a new specialization: active skills by name, knowledge skills by id. */
	specializations: Record<string, number>;
	/** Karma to buy off each negative quality, by id. */
	buyOff: Record<string, number>;
	initiation: number;
}

export function upgradeCosts(doc: Character, sheet: Sheet, rules: RulesIndex): UpgradeCosts {
	const k = buildSettings(doc, rules).karma;
	const improvements = collectImprovements(doc, rules).improvements;
	const o = { created: true };
	const attributes: Record<string, number> = {};
	// Port of CharacterAttrib.UpgradeKarmaCost.
	for (const a of [...sheet.attributes, ...sheet.specialAttributes])
		attributes[a.abbrev] = attributeUpgradeKarmaCost(
			a.abbrev,
			a.value,
			a.totalMaximum,
			k,
			improvements,
			o
		);
	// Port of Skill.UpgradeKarmaCost and KnowledgeSkill.UpgradeKarmaCost.
	const skills: Record<string, number> = {};
	for (const s of sheet.skills) skills[s.name] = skillUpgradeKarmaCost(s, k, improvements, o);
	const knowledgeSkills: Record<string, number> = {};
	for (const s of sheet.knowledgeSkills)
		knowledgeSkills[s.id] = skillUpgradeKarmaCost(s, k, improvements, o);
	// Port of SkillGroup.UpgradeKarmaCost: the group's rating is its lowest member's.
	const skillGroups: Record<string, number> = {};
	for (const g of rules.bundle.files['skills.xml']?.skillgroups ?? []) {
		const members = (rules.bundle.files['skills.xml']?.skills ?? []).filter(
			(r) => textOf(r.node, 'skillgroup') === g.name
		);
		if (!members.length) continue;
		const own = members.map((m) => sheet.skills.find((s) => s.name === m.name));
		skillGroups[g.name] = skillGroupUpgradeKarmaCost(
			{
				name: g.name,
				categories: [
					...new Set(members.map((m) => textOf(m.node, 'category') ?? '').filter(Boolean))
				],
				rating: Math.min(...own.map((s) => s?.totalBaseRating ?? 0)),
				ratingMaximum: Math.min(...own.map((s) => s?.ratingMaximum ?? 12))
			},
			k,
			improvements,
			o
		);
	}
	const grade = doc.initiationGrades.length;
	return {
		attributes,
		skills,
		knowledgeSkills,
		skillGroups,
		spell: spellKarmaCost('Spells', k, improvements, o),
		complexForm: complexFormKarmaCost(k, improvements, o),
		technique: k.technique,
		metamagic: k.metamagic,
		powerPoint: k.mysticAdeptPowerPoint,
		specializations: Object.fromEntries([
			...sheet.skills.map((s) => [s.name, specializationKarma(s, false, k, improvements)]),
			...sheet.knowledgeSkills.map((s) => [s.id, specializationKarma(s, true, k, improvements)])
		]),
		buyOff: Object.fromEntries(
			doc.qualities
				.filter((q) => q.type === 'Negative')
				.map((q) => [
					q.id,
					careerQualityKarma(rules.find('quality', q.sourceId, q.name)?.node, k, () =>
						requirementView(doc, rules, { improvements, sheet })
					)
				])
		),
		initiation: initiationCost(
			grade + 1,
			{ technomancer: doc.resEnabled && !doc.magEnabled },
			buildSettings(doc, rules)
		)
	};
}

/** What a character learns in play from the rules lists. */
export type LearnKind =
	| 'skill'
	| 'spell'
	| 'complexForm'
	| 'martialArt'
	| 'technique'
	| 'quality'
	| 'metamagic'
	| 'echo'
	| 'art'
	| 'enhancement'
	| 'aiProgram'
	| 'critterPower';

/**
 * Karma to learn a record in play, for the commands that charge it and the lists that show it.
 * -1 for a skill at its maximum. `parentId` is the martial art of a technique, or the grade of a
 * metamagic or echo.
 */
export function learningKarma(
	doc: Character,
	rules: RulesIndex,
	ctx: { improvements?: readonly Improvement[]; view?: RequirementView } = {}
): (kind: LearnKind, rec: DataRecord | undefined, parentId?: string) => number {
	const k = buildSettings(doc, rules).karma;
	const improvements = ctx.improvements ?? collectImprovements(doc, rules).improvements;
	let { view } = ctx;
	const viewed = () => (view ??= requirementView(doc, rules, { improvements }));
	let sheet: Sheet | undefined;
	const o = { created: true };
	const metagenicFree = valueOf(improvements, 'MetageneticLimit').value > 0;
	/** Port of Character.cs: AllowFreeSpells: whether the character may still learn it for free. */
	const isFreeSpell = (rec: DataRecord | undefined) => {
		if (!rec || !improvements.some((i) => i.type.startsWith('FreeSpells'))) return false;
		sheet ??= buildSheet(doc, { rules, improvements });
		const spell = { id: 'new', sourceId: rec.id, name: rec.name };
		return pickFreeSpells(doc, [spell], freeSpells(doc, improvements, sheet), rules).has('new');
	};
	return (kind, rec, parentId) => {
		const node = rec?.node;
		switch (kind) {
			case 'skill': {
				sheet ??= buildSheet(doc, { rules, improvements });
				const own = sheet.skills.find((s) => s.name === rec?.name);
				return own ? skillUpgradeKarmaCost(own, k, improvements, o) : k.newActiveSkill;
			}
			// Port of CharacterCareer.cs: tsbAddSpell_Click (SpellKarmaCost of the spell's kind) and
			// the complex form equivalent (ComplexFormKarmaCost).
			case 'spell':
				if (isFreeSpell(rec)) return 0;
				return spellKarmaCost(
					rec?.category === 'Rituals' ? 'Rituals' : 'Spells',
					k,
					improvements,
					o
				);
			case 'complexForm':
				return complexFormKarmaCost(k, improvements, o);
			// Port of Uniques/MartialArt.cs: Purchase (the style's Cost, 7 by default) and
			// CharacterCareer.tsMartialArtsAddTechnique_Click (KarmaTechnique, but the first
			// technique of a style is free).
			case 'martialArt':
				return node && textOf(node, 'cost') ? numberOf(node, 'cost') : 7;
			case 'technique':
				return doc.martialArts.find((m) => m.id === parentId)?.techniques.length ? k.technique : 0;
			case 'quality': {
				// Positive metagenic qualities are free for changelings, and the Mentor Spirit for those on
				// the Beast's Way or the Spiritual Way.
				const free =
					(metagenicFree && textOf(node, 'metagenic') === 'True') ||
					(rec?.name === 'Mentor Spirit' &&
						doc.qualities.some(
							(x) => x.name === "The Beast's Way" || x.name === 'The Spiritual Way'
						));
				return rec?.category === 'Positive' && !free && textOf(node, 'contributetobp') !== 'False'
					? careerQualityKarma(node, k, viewed)
					: 0;
			}
			// The first of a grade is free.
			case 'metamagic':
			case 'echo': {
				const grade = doc.initiationGrades.find((g) => g.id === parentId);
				return grade && gradeTaken(doc, grade.grade) ? k.metamagic : 0;
			}
			case 'art':
				return 0;
			// Port of CharacterCareer.tsMetamagicAddEnhancement_Click: KarmaEnhancement each.
			case 'enhancement':
				return k.enhancement;
			// Port of CharacterCareer's A.I. program and critter power buttons: KarmaNewAIProgram (or
			// the advanced one), or the power's own karma.
			case 'aiProgram':
				return aiProgramKarma(
					{ sourceId: rec?.id ?? '', name: rec?.name ?? '', category: rec?.category },
					rules,
					k,
					improvements
				);
			case 'critterPower':
				return numberOf(node, 'karma');
		}
	};
}

/** On the undo record of a raise that brought back a burned point of Edge. */
const BURNED_EDGE = 'BurnedEdge';

/** The character's sheet, from scratch. */
function sheetOf(doc: Character, rules: RulesIndex): Sheet {
	return buildSheet(doc, { rules, improvements: collectImprovements(doc, rules).improvements });
}

/** Refuses a bond that goes past what Magic allows. */
function checkBonding(doc: Character, rules: RulesIndex) {
	const mag = sheetOf(doc, rules).specialAttributes.find((a) => a.abbrev === 'MAG')?.totalValue;
	const problem = bondingProblem(doc, mag ?? 0);
	if (problem) throw new CommandError(problem);
}

const today = () => new Date().toISOString();

function spend(
	doc: Character,
	ctx: CareerContext,
	entry: {
		type: 'Karma' | 'Nuyen';
		cost: number;
		reason: string;
		undo?: Character['expenses'][number]['undo'];
	}
) {
	const left = balances(doc)[entry.type === 'Karma' ? 'karma' : 'nuyen'];
	// What is free can be had in debt too.
	const owes = !!ctx.debt && entry.type === 'Karma';
	if (entry.cost > 0 && entry.cost > left && !owes)
		throw new CommandError(
			`Not enough ${entry.type.toLowerCase()}: ${entry.cost} needed, ${left} left.`
		);
	doc.expenses.push({
		date: nextExpenseDate(doc, (ctx.now ?? today)()),
		amount: -entry.cost,
		reason: entry.reason,
		type: entry.type,
		refund: false,
		undo: entry.undo
	});
}

const NUYEN_UNDO: Partial<Record<string, string>> = {
	gear: 'AddGear',
	weapon: 'AddWeapon',
	armor: 'AddArmor',
	cyberware: 'AddCyberware',
	bioware: 'AddBioware',
	vehicle: 'AddVehicle',
	lifestyle: 'AddLifestyle',
	accessory: 'AddWeaponAccessory',
	armorMod: 'AddArmorMod',
	vehicleMod: 'AddVehicleMod',
	drug: 'AddDrug'
};
const UNDO_KIND: Record<string, Extract<Command, { type: 'removeItem' }>['kind']> = {
	AddGear: 'gear',
	AddWeapon: 'weapon',
	AddWeaponAccessory: 'accessory',
	AddArmorMod: 'armorMod',
	AddVehicleMod: 'vehicleMod',
	AddArmor: 'armor',
	AddCyberware: 'cyberware',
	AddBioware: 'bioware',
	AddVehicle: 'vehicle',
	AddLifestyle: 'lifestyle',
	AddSpell: 'spell',
	AddComplexForm: 'complexForm',
	AddMartialArt: 'martialArt',
	AddMartialArtTechnique: 'technique',
	AddQuality: 'quality',
	AddMetamagic: 'metamagic',
	AddAIProgram: 'aiProgram',
	AddAIAdvancedProgram: 'aiProgram',
	AddCritterPower: 'critterPower',
	AddEnhancement: 'enhancement',
	AddDrug: 'drug'
};

/**
 * Karma to take a quality in play, or to buy off a negative one: its karma (with its cost
 * discount) times KarmaQuality, doubled unless the quality says <doublecareer>False</doublecareer>.
 * Port of CharacterCareer.AddQuality and RemoveQuality (DontDoubleQualityPurchases and
 * DontDoubleQualityRefunds are off in every stock setting).
 */
function careerQualityKarma(
	node: Parameters<typeof textOf>[0],
	k: BuildSettings['karma'],
	view: () => RequirementView
) {
	const karma = Math.abs(qualityBP(node, view)) * k.quality;
	return textOf(node, 'doublecareer') === 'False' ? karma : karma * 2;
}

/**
 * The character with an item bought, what that costs with the markup, and the item's id. Nothing
 * is paid here, so it also prices an item before it is bought. A free item costs nothing.
 */
export function purchase(
	doc: Character,
	buy: Pick<Extract<CareerCommand, { type: 'buy' }>, 'item' | 'free' | 'markup'>,
	ctx: CareerContext
): { next: Character; cost: number; id: string } {
	const { rules } = ctx;
	const worth = (d: Character) =>
		nuyenOfItems(d, rules, { improvements: collectImprovements(d, rules).improvements });
	const ids: string[] = [];
	const next = applyCommand(
		doc,
		{ ...buy.item, type: 'addItem' },
		{ ...ctx, newId: () => (ids[ids.length] = ctx.newId()) }
	);
	const markup = buy.markup ?? 0;
	if (typeof markup !== 'number' || !Number.isFinite(markup) || markup < -99 || markup > 9999)
		throw new CommandError('Enter a markup from -99% to 9,999%.');
	const cost = Math.round((worth(next) - worth(doc)) * (100 + markup)) / 100;
	return { next, cost: buy.free ? 0 : cost, id: ids[0]! };
}

/**
 * A technomancer registers at most as many sprites as their Logic (SR5 p. 256, as the errata of
 * 02/07/2014 has it).
 * CHUMMER: Chummer checks only at creation, by default against Charisma (SR5 p. 98). A ruleset with a
 * RegisteredSpriteExpression that names something else than Charisma alone is left to the GM.
 */
function checkSpriteLimit(doc: Character, rules: RulesIndex) {
	const count = doc.spirits.filter((s) => s.kind === 'Sprite').length;
	if (!count) return;
	const { registeredSpriteExpression } = buildSettings(doc, rules);
	if (!/^\{(CHA|LOG)\}$/.test(registeredSpriteExpression.trim())) return;
	const logic = sheetOf(doc, rules).attributes.find((a) => a.abbrev === 'LOG')!.totalValue;
	if (count > logic)
		throw new CommandError(`Logic ${logic} allows no more than ${logic} registered sprites.`);
}

/** Apply one career-mode command. Creation-only commands are refused. */
export function applyCareerCommand(
	input: Character,
	cmd: AnyCommand,
	ctx: CareerContext
): Character {
	if (!input.created) throw new CommandError('The character is still being built.');
	// Removing a quality in play may cost or refund karma.
	if (cmd.type === 'removeItem' && cmd.kind === 'quality')
		return applyCareerCommand(input, { type: 'removeQuality', id: cmd.id }, ctx);
	// An edit that would make the character's things cost more (more months, a higher rating or
	// quantity) is a purchase, not a free edit.
	if (cmd.type === 'updateItem') {
		const worth = (d: Character) =>
			nuyenOfItems(d, ctx.rules, {
				improvements: collectImprovements(d, ctx.rules).improvements
			});
		const next = applyCommand(input, cmd, ctx);
		if (worth(next) > worth(input) + 0.005)
			throw new CommandError(
				cmd.months !== undefined
					? 'Pay for another month from the lifestyle instead.'
					: 'That would cost nuyen; buy it instead.'
			);
		return next;
	}
	if (cmd.type === 'addSpirit') {
		const next = applyCommand(input, cmd, ctx);
		checkSpriteLimit(next, ctx.rules);
		return next;
	}
	if ((FREE_CAREER_COMMANDS as readonly string[]).includes(cmd.type))
		return applyCommand(input, cmd as Command, ctx);
	const { rules } = ctx;
	let doc = structuredClone(input);
	const career = cmd as CareerCommand;
	switch (career.type) {
		case 'addExpense': {
			// Port of CharacterCareer.cs: cmdKarmaGained_Click, cmdKarmaSpent_Click, cmdNuyenGained_Click
			// and cmdNuyenSpent_Click. Spending more than is left is refused.
			if (career.kind !== 'Karma' && career.kind !== 'Nuyen')
				throw new CommandError('Unknown kind of expense.');
			const amount = expenseAmount(career.kind, career.amount);
			const left = balances(doc)[career.kind === 'Karma' ? 'karma' : 'nuyen'];
			if (amount < 0 && -amount > left)
				throw new CommandError(
					`Not enough ${career.kind.toLowerCase()}: ${-amount} needed, ${left} left.`
				);
			doc.expenses.push({
				date:
					career.date === undefined
						? nextExpenseDate(doc, (ctx.now ?? today)())
						: typedDate(career.date),
				amount,
				reason: String(career.reason ?? '').slice(0, 500),
				type: career.kind,
				refund: career.refund === true,
				undo: { kind: amount > 0 ? 'ManualAdd' : 'ManualSubtract', objectId: '' }
			});
			return doc;
		}
		case 'editExpense': {
			// Port of CharacterCareer.cs: lstKarma_DoubleClick and lstNuyen_DoubleClick.
			const entry = doc.expenses[career.index];
			if (!entry) throw new CommandError('That entry is not in the log.');
			if (career.amount !== undefined && career.amount !== entry.amount) {
				if (!isManualExpense(entry))
					throw new CommandError('Only entries added by hand can change their amount.');
				entry.amount = expenseAmount(entry.type, career.amount);
			}
			if (career.date !== undefined) entry.date = typedDate(career.date);
			if (career.reason !== undefined) entry.reason = String(career.reason).slice(0, 500);
			return doc;
		}
		case 'improveAttribute': {
			const costs = upgradeCosts(doc, sheetOf(doc, rules), rules);
			const cost = costs.attributes[career.abbrev];
			if (cost === undefined) throw new CommandError('Unknown attribute.');
			if (cost < 0) throw new CommandError(`${career.abbrev} is at its maximum.`);
			const cur = doc.attributes[career.abbrev] ?? { base: 0, karma: 0 };
			// Port of Attribute.Core.cs: Upgrade: raising Edge brings back burned points first.
			const unburn = career.abbrev === 'EDG' && doc.burnedEdge > 0;
			spend(doc, ctx, {
				type: 'Karma',
				cost,
				reason: `Improve ${career.abbrev}`,
				undo: {
					kind: 'ImproveAttribute',
					objectId: career.abbrev,
					...(unburn ? { extra: BURNED_EDGE } : {})
				}
			});
			if (unburn) {
				doc.burnedEdge -= 1;
				return doc;
			}
			return applyCommand(
				doc,
				{ type: 'setAttribute', abbrev: career.abbrev, karma: cur.karma + 1 },
				ctx
			);
		}
		case 'burnEdge': {
			// Port of Attribute.Core.cs: Degrade: a point bought with karma goes first, then one from
			// creation, then the metatype's own.
			const edgeOf = (d: Character) => sheetOf(d, rules).attributes.find((a) => a.abbrev === 'EDG');
			const own = doc.attributes.EDG;
			if (own && own.karma > 0) own.karma -= 1;
			else if (own && own.base > 0) own.base -= 1;
			else if ((edgeOf(doc)?.totalMinimum ?? 0) > 0) doc.burnedEdge += 1;
			else throw new CommandError('No Edge left to burn.');
			// Port of Character.cs: RefreshEDGDependentProperties: no more Edge is spent than there is.
			doc.condition.edge = Math.min(doc.condition.edge, edgeOf(doc)?.totalValue ?? 0);
			return doc;
		}
		case 'improveSkill': {
			const rec = rules.find('skill', '', career.name);
			if (!rec) throw new CommandError(`Unknown skill ${career.name}.`);
			const cost = learningKarma(doc, rules)('skill', rec);
			if (cost < 0) throw new CommandError(`${rec.name} is at its maximum.`);
			spend(doc, ctx, {
				type: 'Karma',
				cost,
				reason: `Improve ${rec.name}`,
				undo: { kind: 'ImproveSkill', objectId: rec.name }
			});
			const cur = doc.skills.find((s) => s.name === rec.name);
			return applyCommand(
				doc,
				{ type: 'setSkill', name: rec.name, karma: (cur?.karma ?? 0) + 1 },
				ctx
			);
		}
		case 'improveKnowledgeSkill': {
			const skill = doc.knowledgeSkills.find((s) => s.id === career.id);
			if (!skill) throw new CommandError('Unknown knowledge skill.');
			const cost = upgradeCosts(doc, sheetOf(doc, rules), rules).knowledgeSkills[skill.id]!;
			if (cost < 0) throw new CommandError(`${skill.name} is at its maximum.`);
			spend(doc, ctx, {
				type: 'Karma',
				cost,
				reason: `Improve ${skill.name}`,
				undo: { kind: 'ImproveSkill', objectId: skill.id }
			});
			return applyCommand(
				doc,
				{ type: 'setKnowledgeSkill', id: skill.id, karma: skill.karma + 1 },
				ctx
			);
		}
		case 'improveSkillGroup': {
			const groupSheet = sheetOf(doc, rules);
			const cost = upgradeCosts(doc, groupSheet, rules).skillGroups[career.name];
			if (cost === undefined) throw new CommandError(`Unknown skill group ${career.name}.`);
			if (cost < 0) throw new CommandError(`${career.name} is at its maximum.`);
			// Port of SkillGroup.CanUpgradeCareer: a broken group can't be raised as a whole.
			if (skillGroupState(doc, rules, groupSheet.skills, career.name).broken)
				throw new CommandError(
					`${career.name} is broken: raise its skills one at a time until they match again.`
				);
			spend(doc, ctx, {
				type: 'Karma',
				cost,
				reason: `Improve ${career.name} group`,
				undo: { kind: 'ImproveSkillGroup', objectId: career.name }
			});
			const cur = doc.skillGroups.find((g) => g.name === career.name);
			return applyCommand(
				doc,
				{ type: 'setSkillGroup', name: career.name, karma: (cur?.karma ?? 0) + 1 },
				ctx
			);
		}
		case 'learnSpecialization': {
			const sheet = sheetOf(doc, rules);
			const active = sheet.skills.find((x) => x.name === career.skill);
			const knowledge = sheet.knowledgeSkills.find((x) => x.id === career.skill);
			const skill = active ?? knowledge;
			if (!skill || skill.totalBaseRating === 0)
				throw new CommandError(
					`Raise ${skill?.name ?? doc.knowledgeSkills.find((x) => x.id === career.skill)?.name ?? career.skill} before specializing.`
				);
			const name = String(career.name).trim().slice(0, 100);
			if (skill.specializations.some((x) => x.name === name))
				throw new CommandError(`${skill.name} already has ${name}.`);
			const next = applyCommand(doc, { type: 'addSpecialization', skill: career.skill, name }, ctx);
			spend(next, ctx, {
				type: 'Karma',
				cost: specializationKarma(
					skill,
					!active,
					buildSettings(doc, rules).karma,
					collectImprovements(doc, rules).improvements
				),
				reason: `Learn specialization ${skill.name} (${name})`,
				undo: { kind: 'AddSpecialization', objectId: career.skill, extra: name }
			});
			return next;
		}
		case 'learnSpell':
		case 'learnComplexForm': {
			const spell = career.type === 'learnSpell';
			if (spell ? !doc.magician : !doc.technomancer)
				throw new CommandError(
					spell ? 'Only magicians learn spells.' : 'Only technomancers learn complex forms.'
				);
			const ids: string[] = [];
			const next = applyCommand(
				doc,
				{
					type: 'addItem',
					kind: spell ? 'spell' : 'complexForm',
					name: career.name,
					sourceId: career.sourceId,
					extra: career.extra
				},
				{ ...ctx, newId: () => (ids[ids.length] = ctx.newId()) }
			);
			const kind = spell ? 'spell' : 'complexForm';
			const rec = rules.find(kind, career.sourceId ?? '', career.name);
			const cost = learningKarma(doc, rules)(kind, rec);
			const learned = next.spells.find((s) => s.id === ids[0]);
			if (learned && !cost) learned.freeBonus = true;
			spend(next, ctx, {
				type: 'Karma',
				cost,
				reason: `Learn ${career.name}`,
				undo: { kind: spell ? 'AddSpell' : 'AddComplexForm', objectId: ids[0]! }
			});
			return next;
		}
		case 'learnMartialArt': {
			const kind = career.parentId ? 'technique' : 'martialArt';
			const cost = learningKarma(doc, rules)(
				kind,
				rules.find(kind, career.sourceId ?? '', career.name),
				career.parentId
			);
			const ids: string[] = [];
			const next = applyCommand(
				doc,
				{
					type: 'addItem',
					kind,
					name: career.name,
					sourceId: career.sourceId,
					parentId: career.parentId
				},
				{ ...ctx, newId: () => (ids[ids.length] = ctx.newId()) }
			);
			spend(next, ctx, {
				type: 'Karma',
				cost,
				reason: `Learn ${career.name}`,
				undo: {
					kind: kind === 'technique' ? 'AddMartialArtTechnique' : 'AddMartialArt',
					objectId: ids[0]!
				}
			});
			return next;
		}
		case 'learnAIProgram':
		case 'learnCritterPower': {
			const ai = career.type === 'learnAIProgram';
			const ids: string[] = [];
			const next = applyCommand(
				doc,
				{
					type: 'addItem',
					kind: ai ? 'aiProgram' : 'critterPower',
					name: career.name,
					sourceId: career.sourceId,
					...(career.extra ? { extra: career.extra } : {}),
					...(!ai && career.rating ? { rating: career.rating } : {})
				},
				{ ...ctx, newId: () => (ids[ids.length] = ctx.newId()) }
			);
			const karma = learningKarma(doc, rules);
			if (ai) {
				const p = next.aiPrograms.find((x) => x.id === ids[0])!;
				const advanced = p.category === 'Advanced Programs';
				spend(next, ctx, {
					type: 'Karma',
					cost: karma('aiProgram', rules.find('aiProgram', p.sourceId, p.name)),
					reason: `${advanced ? 'Advanced program' : 'A.I. program'} ${p.name}`,
					undo: { kind: advanced ? 'AddAIAdvancedProgram' : 'AddAIProgram', objectId: p.id }
				});
			} else {
				const c = next.critterPowers.find((x) => x.id === ids[0])!;
				spend(next, ctx, {
					type: 'Karma',
					cost: karma('critterPower', rules.find('critterPower', c.sourceId, c.name)),
					reason: `Critter power ${c.name}`,
					undo: { kind: 'AddCritterPower', objectId: c.id }
				});
			}
			return next;
		}
		case 'takeQuality': {
			const rec = rules.find('quality', career.sourceId ?? '', career.name);
			const ids: string[] = [];
			const next = applyCommand(
				doc,
				{
					type: 'addItem',
					kind: 'quality',
					name: career.name,
					sourceId: career.sourceId,
					...(career.extra ? { extra: career.extra } : {})
				},
				{ ...ctx, newId: () => (ids[ids.length] = ctx.newId()) }
			);
			const q = next.qualities.find((x) => x.id === ids[0])!;
			const positive = q.type === 'Positive';
			spend(next, ctx, {
				type: 'Karma',
				cost: learningKarma(doc, rules)('quality', rec),
				reason: `Add ${positive ? 'positive' : 'negative'} quality ${q.name}`,
				undo: { kind: 'AddQuality', objectId: q.id }
			});
			return next;
		}
		case 'removeQuality': {
			const q = doc.qualities.find((x) => x.id === career.id);
			if (!q) throw new CommandError('That quality is not on the character.');
			if (q.origin === 'Metatype' || q.origin === 'Improvement')
				throw new CommandError(`${q.name} comes with something else and cannot be removed.`);
			const node = rules.find('quality', q.sourceId, q.name)?.node;
			const k = buildSettings(doc, rules).karma;
			const next = applyCommand(doc, { type: 'removeItem', kind: 'quality', id: q.id }, ctx);
			const undo = { kind: 'RemoveQuality', objectId: q.sourceId, extra: q.extra };
			if (q.type === 'Negative') {
				spend(next, ctx, {
					type: 'Karma',
					cost: careerQualityKarma(node, k, () => requirementView(doc, rules)),
					reason: `Buy off ${q.name}`,
					undo
				});
			} else if (childNode(node, 'refundkarmaonremove')) {
				next.expenses.push({
					date: nextExpenseDate(doc, (ctx.now ?? today)()),
					amount: careerQualityKarma(node, k, () => requirementView(doc, rules)),
					reason: `Swap ${q.name}`,
					type: 'Karma',
					refund: true,
					undo
				});
			}
			return next;
		}
		case 'learnMetamagic': {
			const grade = doc.initiationGrades.find((g) => g.id === career.parentId);
			const ids: string[] = [];
			const next = applyCommand(
				doc,
				{
					type: 'addItem',
					kind: career.art
						? 'art'
						: career.enhancement
							? 'enhancement'
							: grade?.technomancer
								? 'echo'
								: 'metamagic',
					name: career.name,
					sourceId: career.sourceId,
					parentId: career.parentId
				},
				{ ...ctx, newId: () => (ids[ids.length] = ctx.newId()) }
			);
			const e = next.enhancements.find((x) => x.id === ids[0]);
			if (e)
				spend(next, ctx, {
					type: 'Karma',
					cost: buildSettings(doc, rules).karma.enhancement,
					reason: `Enhancement ${e.name}`,
					// CHUMMER: Chummer files the undo as AddSpell.
					undo: { kind: 'AddEnhancement', objectId: e.id }
				});
			const m = next.metamagics.find((x) => x.id === ids[0]);
			if (m?.paidWithKarma)
				spend(next, ctx, {
					type: 'Karma',
					cost: buildSettings(doc, rules).karma.metamagic,
					reason: `${m.kind === 'Echo' ? 'Echo' : 'Metamagic'} ${m.name}`,
					undo: { kind: 'AddMetamagic', objectId: m.id }
				});
			return next;
		}
		case 'sell': {
			// Port of Equipment/Gear.cs (and the other items'): SellAsync. The sale refunds a share of
			// the cost the item takes off the character, its contents included.
			if (!NUYEN_UNDO[career.kind] || career.kind === 'lifestyle')
				throw new CommandError('That cannot be sold.');
			const percent = career.percent ?? 50;
			if (
				typeof percent !== 'number' ||
				!Number.isFinite(percent) ||
				percent < 0 ||
				percent > 9999.99
			)
				throw new CommandError('Enter a percentage from 0 to 9,999.99.');
			const found = findItem(doc, career.kind, career.id);
			if (!found) throw new CommandError('That item is not on the character.');
			const name = (found.item as { name?: string }).name ?? '';
			const worth = (d: Character) =>
				nuyenOfItems(d, rules, { improvements: collectImprovements(d, rules).improvements });
			const next = applyCommand(doc, { type: 'removeItem', kind: career.kind, id: career.id }, ctx);
			const amount = Math.round((worth(doc) - worth(next)) * percent) / 100;
			next.expenses.push({
				date: nextExpenseDate(doc, (ctx.now ?? today)()),
				amount,
				reason: `Sold ${name}`,
				type: 'Nuyen',
				refund: false
			});
			return next;
		}
		case 'buyPowerPoint': {
			// Port of CharacterCareer.cmdIncreasePowerPoints_Click.
			if (!doc.adept || !doc.magician)
				throw new CommandError('Only mystic adepts buy power points.');
			const mag = sheetOf(doc, rules).specialAttributes.find((a) => a.abbrev === 'MAG')?.value ?? 0;
			if (doc.magSplitAdept + 1 > mag)
				throw new CommandError(`Power points cannot pass MAG ${mag}.`);
			spend(doc, ctx, {
				type: 'Karma',
				cost: buildSettings(doc, rules).karma.mysticAdeptPowerPoint,
				reason: 'Power point',
				undo: { kind: 'AddPowerPoint', objectId: '' }
			});
			doc.magSplitAdept += 1;
			return doc;
		}
		case 'payLifestyle': {
			// Port of Equipment/Lifestyle.cs: BuyExtraMonth.
			const l = doc.lifestyles.find((x) => x.id === career.id);
			if (!l) throw new CommandError('That lifestyle is not on the character.');
			// CHUMMER: Chummer pays one at a time. Several are one entry here, whose `qty` undoes them
			// all; Chummer's own undo of it takes back one.
			const count = career.count ?? 1;
			if (!Number.isInteger(count) || count < 1) throw new CommandError('Pay for 1 or more.');
			// CHUMMER: Chummer has no limit. Here a free lifestyle could be paid past the last date there is.
			if (l.months + count > MAX_LIFESTYLE_PAID)
				throw new CommandError('That is further ahead than a lifestyle can be paid.');
			const cost =
				Math.round(
					lifestyleMonthlyCost(doc, l, rules, collectImprovements(doc, rules).improvements) * 100
				) / 100;
			spend(doc, ctx, {
				type: 'Nuyen',
				cost: Math.round(cost * count * 100) / 100,
				reason: `Lifestyle ${l.name}`,
				undo: {
					kind: 'IncreaseLifestyle',
					objectId: l.id,
					...(count > 1 ? { qty: count } : {})
				}
			});
			l.months += count;
			return doc;
		}
		case 'buy': {
			const kind = career.item.kind;
			const undoKind = NUYEN_UNDO[kind];
			if (!undoKind) throw new CommandError('That cannot be bought with nuyen.');
			const { next, cost, id } = purchase(doc, career, ctx);
			if (career.free) return next;
			spend(next, ctx, {
				type: 'Nuyen',
				cost,
				reason: `Purchased ${career.item.name}`,
				undo: { kind: undoKind, objectId: id }
			});
			return next;
		}
		case 'initiate': {
			if (!doc.magEnabled && !doc.resEnabled)
				throw new CommandError('Only awakened or emerged characters can initiate.');
			const technomancer = doc.resEnabled && !doc.magEnabled;
			const grade = doc.initiationGrades.filter((g) => g.technomancer === technomancer).length + 1;
			// Port of CharacterCareer.cmdAddMetamagic_Click: the grade may not pass MAG (or RES).
			const abbrev = technomancer ? 'RES' : 'MAG';
			const limit =
				sheetOf(doc, rules).specialAttributes.find((a) => a.abbrev === abbrev)?.value ?? 0;
			if (grade > limit)
				throw new CommandError(`Grade ${grade} would be higher than ${abbrev} ${limit}.`);
			const cost = initiationCost(grade, { technomancer, ...career }, buildSettings(doc, rules));
			const id = ctx.newId();
			spend(doc, ctx, {
				type: 'Karma',
				cost,
				reason: `${technomancer ? 'Submersion' : 'Initiation'} grade ${grade}`,
				undo: { kind: 'ImproveInitiateGrade', objectId: id }
			});
			doc.initiationGrades.push({
				id,
				grade,
				technomancer,
				group: !!career.group,
				ordeal: !!career.ordeal,
				schooling: !!career.schooling
			});
			return doc;
		}
		case 'bondStackedFocus': {
			// Port of CharacterCareer's stacked focus bonding: StackedFocus.BindingCost in karma.
			const next = applyCommand(doc, { type: 'bondStackedFocus', id: career.id }, ctx);
			checkBonding(next, rules);
			const s = next.stackedFoci.find((x) => x.id === career.id)!;
			spend(next, ctx, {
				type: 'Karma',
				cost: stackedFocusBindingKarma(
					s,
					buildSettings(doc, rules).karma.foci,
					collectImprovements(next, rules).improvements
				),
				reason: `Bond ${next.gear.find((g) => g.id === s.gearId)?.name ?? 'stacked focus'}`,
				undo: { kind: 'BindStackedFocus', objectId: s.id }
			});
			return next;
		}
		case 'bondFocus': {
			// Port of CharacterCareer's focus bonding: the binding karma becomes a BindFocus expense.
			const next = applyCommand(doc, { type: 'bondFocus', gearId: career.gearId }, ctx);
			checkBonding(next, rules);
			const gear = allGear(next).find((g) => g.id === career.gearId)!;
			spend(next, ctx, {
				type: 'Karma',
				cost: focusBindingKarma(
					gear,
					buildSettings(doc, rules).karma.foci,
					collectImprovements(next, rules).improvements
				),
				reason: `Bond ${gear.name}`,
				undo: { kind: 'BindFocus', objectId: gear.id }
			});
			return next;
		}
		case 'undoExpense': {
			const entry = doc.expenses[career.index];
			if (!entry?.undo) throw new CommandError('That entry cannot be undone.');
			const { kind, objectId } = entry.undo;
			doc.expenses.splice(career.index, 1);
			// The target must still be there with something to take back; otherwise the entry came
			// from Chummer (whose undo ids point at its own objects) or was already undone by hand.
			const cannot = () =>
				new CommandError('That entry cannot be undone here; change the character by hand.');
			switch (kind) {
				case 'ManualAdd':
				case 'ManualSubtract':
					break;
				case 'ImproveAttribute': {
					if (entry.undo.extra === BURNED_EDGE) {
						doc.burnedEdge += 1;
						break;
					}
					const a = doc.attributes[objectId as AttributeName];
					if (!a?.karma) throw cannot();
					a.karma -= 1;
					break;
				}
				case 'ImproveSkill': {
					const s =
						doc.skills.find((x) => x.name === objectId) ??
						doc.knowledgeSkills.find((x) => x.id === objectId);
					if (!s?.karma) throw cannot();
					s.karma -= 1;
					break;
				}
				case 'ImproveSkillGroup': {
					const g = doc.skillGroups.find((x) => x.name === objectId);
					if (!g?.karma) throw cannot();
					g.karma -= 1;
					break;
				}
				case 'BindStackedFocus': {
					if (!doc.stackedFoci.some((s) => s.id === objectId && s.bonded)) throw cannot();
					doc = applyCommand(doc, { type: 'unbondStackedFocus', id: objectId }, ctx);
					break;
				}
				case 'BindFocus': {
					if (!doc.foci.some((f) => f.gearId === objectId)) throw cannot();
					doc = applyCommand(doc, { type: 'unbondFocus', gearId: objectId }, ctx);
					break;
				}
				case 'AddSpecialization': {
					const s =
						doc.skills.find((x) => x.name === objectId) ??
						doc.knowledgeSkills.find((x) => x.id === objectId);
					if (!s?.specializations.some((x) => x.name === entry.undo!.extra && !x.free))
						throw cannot();
					s.specializations = s.specializations.filter((x) => x.name !== entry.undo!.extra);
					break;
				}
				case 'AddPowerPoint':
					if (doc.magSplitAdept < 1) throw cannot();
					doc.magSplitAdept -= 1;
					break;
				case 'IncreaseLifestyle': {
					const l = doc.lifestyles.find((x) => x.id === objectId);
					const count = Math.max(1, entry.undo.qty ?? 1);
					if (!l || l.months <= count) throw cannot();
					l.months -= count;
					break;
				}
				case 'RemoveQuality': {
					// Port of CharacterCareer's undo of RemoveQuality: the quality comes back.
					try {
						doc = applyCommand(
							doc,
							{
								type: 'addItem',
								kind: 'quality',
								name: objectId,
								sourceId: objectId,
								...(entry.undo.extra ? { extra: entry.undo.extra } : {})
							},
							ctx
						);
					} catch {
						throw cannot();
					}
					break;
				}
				case 'ImproveInitiateGrade': {
					if (!doc.initiationGrades.some((g) => g.id === objectId)) throw cannot();
					doc.initiationGrades = doc.initiationGrades.filter((g) => g.id !== objectId);
					break;
				}
				default: {
					const list = UNDO_KIND[kind];
					if (!list) throw cannot();
					try {
						doc = applyCommand(doc, { type: 'removeItem', kind: list, id: objectId }, ctx);
					} catch {
						throw cannot();
					}
				}
			}
			return doc;
		}
		default:
			throw new CommandError('That change is only possible while building the character.');
	}
}

export function applyCareerCommands(
	doc: Character,
	commands: readonly AnyCommand[],
	ctx: CareerContext
): Character {
	return commands.reduce((d, c) => applyCareerCommand(d, c, ctx), doc);
}

/** The starting nuyen roll for a lifestyle: its dice and nuyen per pip. */
export function startingNuyenDice(
	doc: Character,
	rules: RulesIndex,
	lifestyleId?: string
): { lifestyleId: string; name: string; dice: number; multiplier: number } | undefined {
	const l = doc.lifestyles.find((x) => x.id === lifestyleId) ?? doc.lifestyles[0];
	if (!l) return undefined;
	const node = rules.find('lifestyle', '', l.baseLifestyle || l.name)?.node;
	return {
		lifestyleId: l.id,
		name: l.name,
		dice: numberOf(node, 'dice'),
		multiplier: numberOf(node, 'multiplier')
	};
}

/**
 * The lifestyles a starting nuyen roll can use. A character without a lifestyle gets Street when
 * creation ends, so Street is offered with an empty id.
 */
export function startingNuyenOptions(
	doc: Character,
	rules: RulesIndex
): { lifestyleId: string; name: string; dice: number; multiplier: number }[] {
	if (!doc.lifestyles.length) {
		const node = rules.find('lifestyle', '', 'Street')?.node;
		return [
			{
				lifestyleId: '',
				name: 'Street',
				dice: numberOf(node, 'dice'),
				multiplier: numberOf(node, 'multiplier')
			}
		];
	}
	return doc.lifestyles.map((l) => startingNuyenDice(doc, rules, l.id)!);
}

/**
 * Finish creation: the character enters career mode. Port of CharacterCreate.cs: the finish checks
 * and SaveCharacterAsCreated. A character without a lifestyle gets Street. Leftover karma carries
 * over up to the setting's carryover; nuyen is the leftover (up to 5,000, CharacterSettings'
 * NuyenCarryover) plus the starting nuyen roll of a lifestyle: the dice result times its multiplier.
 * Both become expense entries that can be undone.
 */
export function startCareer(
	input: Character,
	build: BuildCheck,
	ctx: CareerContext & { startingNuyen?: { lifestyleId?: string; roll: number } }
): Character {
	let doc = structuredClone(input);
	if (!doc.lifestyles.length && ctx.rules.find('lifestyle', '', 'Street'))
		doc = applyCommand(doc, { type: 'addItem', kind: 'lifestyle', name: 'Street' }, ctx);
	const dice = startingNuyenDice(doc, ctx.rules, ctx.startingNuyen?.lifestyleId);
	let rolled = 0;
	if (dice && dice.dice > 0 && dice.multiplier > 0) {
		const roll = ctx.startingNuyen?.roll;
		if (
			typeof roll !== 'number' ||
			!Number.isInteger(roll) ||
			roll < dice.dice ||
			roll > dice.dice * 6
		)
			throw new CommandError(
				`Roll ${dice.dice}D6 for ${dice.name}: enter a result from ${dice.dice} to ${dice.dice * 6}.`
			);
		rolled = roll * dice.multiplier;
	}
	const date = (ctx.now ?? today)();
	const karma = Math.max(
		0,
		Math.min(build.pools.karma.available - build.pools.karma.used, build.settings.karma.carryover)
	);
	const leftover = Math.max(
		0,
		Math.min(build.pools.nuyen.available - build.pools.nuyen.used, NUYEN_CARRYOVER)
	);
	if (karma)
		doc.expenses.push({
			date,
			amount: karma,
			reason: 'Starting Karma',
			type: 'Karma',
			refund: false,
			undo: { kind: 'ManualAdd', objectId: '' }
		});
	doc.expenses.push({
		date,
		amount: Math.round((leftover + rolled) * 100) / 100,
		reason: 'Starting Nuyen',
		type: 'Nuyen',
		refund: false,
		undo: { kind: 'ManualAdd', objectId: '' }
	});
	for (const s of doc.spells) if (build.freeSpells.includes(s.id)) s.freeBonus = true;
	doc.created = true;
	return doc;
}

/** CharacterSettings.NuyenCarryover default; settings.xml does not set it. */
const NUYEN_CARRYOVER = 5000;
