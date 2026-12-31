// SPDX-License-Identifier: GPL-3.0-or-later
// Edit commands: pure functions from one character document to the next. The browser sends
// commands; the server applies them to the stored document, checks the result and saves it, so a
// client cannot save what the commands do not allow.
import { mentorQuestions, withAnswer } from './adept-powers.ts';
import {
	childNode,
	childNodes,
	numberOf,
	textOf,
	type ItemKind,
	type RulesIndex,
	type XmlNodeJson
} from '@chummer/data';
import {
	ATTRIBUTE_NAMES,
	parseCharacter,
	type AttributeName,
	type Character,
	type Cyberware,
	type Gear,
	type Weapon
} from './character.ts';
import type { Improvement } from './improvement.ts';
import { collectImprovements } from './collect.ts';
import {
	optionalPowerCount,
	SPIRIT_CATEGORIES,
	spiritOptions,
	spiritType,
	type SpiritCategory
} from './spirits.ts';
import { lifeModuleChoices, lifeModuleNode, lifeModulePrompts } from './lifemodules.ts';
import { resolveMentorChoices } from './mentors.ts';
import { answerPrompt, itemPrompt, weaponLabels } from './prompts.ts';
import { allowedSides, requirementParent, requirementView } from './requirement-view.ts';
import { requirementsMet } from './requirements.ts';
import { processFilterOperation } from './filter.ts';
import { innerText } from './bonus.ts';
import { allGear, createStackedFocus, StackError } from './foci.ts';
import { grantItems, removeGranted } from './grants.ts';
import { buildSettings } from './build.ts';
import { HouseRuleError, applyHouseRuleCommand, type HouseRuleCommand } from './house-rules.ts';
import { CalendarError, applyCalendarCommand, type CalendarCommand } from './calendar.ts';
import { buildSheet, type Sheet } from './sheet.ts';
import { AmmoError, applyAmmoCommand, type AmmoCommand } from './ammo.ts';
import { MatrixError, applyMatrixCommand, type MatrixCommand } from './matrix.ts';
import { applyComfortCommand, type ComfortCommand } from './comfort.ts';
import { EffectError, applyEffectCommand, type EffectCommand } from './effects.ts';
import { DrugError, applyDrugCommand, newDrug, type DrugCommand } from './drugs.ts';
import { includedWeapon, includedWeaponParts, vehicleWeapons } from './included-items.ts';
import { evaluateCost } from './item-costs.ts';
import {
	LifestyleError,
	applyLifestyleCommand,
	lifestylePoints,
	type LifestyleCommand
} from './lifestyles.ts';

export class CommandError extends Error {
	override name = 'CommandError';
}

export const IDENTITY_FIELDS = [
	'name',
	'alias',
	'playerName',
	'sex',
	'age',
	'eyes',
	'hair',
	'skin',
	'height',
	'weight',
	'description',
	'background',
	'concept'
] as const;
export type IdentityField = (typeof IDENTITY_FIELDS)[number];

/** Kinds of items the add, update and remove commands handle, and where they live. */
export const ITEM_LISTS = {
	quality: 'qualities',
	spell: 'spells',
	power: 'powers',
	complexForm: 'complexForms',
	gear: 'gear',
	weapon: 'weapons',
	armor: 'armor',
	cyberware: 'cyberware',
	bioware: 'cyberware',
	vehicle: 'vehicles',
	/** Nested kinds: added with a parentId, found inside their parent's list. */
	accessory: 'weapons',
	armorMod: 'armor',
	vehicleMod: 'vehicles',
	lifestyle: 'lifestyles',
	lifestyleQuality: 'lifestyles',
	technique: 'martialArts',
	martialArt: 'martialArts',
	metamagic: 'metamagics',
	echo: 'metamagics',
	art: 'arts',
	mentorSpirit: 'mentorSpirits',
	drug: 'drugs',
	aiProgram: 'aiPrograms',
	critterPower: 'critterPowers',
	enhancement: 'enhancements'
} as const satisfies Partial<Record<ItemKind, keyof Character>>;
export type ListKind = keyof typeof ITEM_LISTS;

/** Port of Contact.cs: EntityType, IsGroup, Family and Blackmail. */
export interface ContactFlags {
	/** An enemy instead of a contact; enemies cost karma when the settings track them. */
	enemy?: boolean;
	/** A group contact, paid for as a positive quality. */
	group?: boolean;
	family?: boolean;
	blackmail?: boolean;
}

function contactFlags(cmd: ContactFlags): Partial<Character['contacts'][number]> {
	const out: Partial<Character['contacts'][number]> = {};
	if (cmd.enemy !== undefined) out.type = cmd.enemy ? 'Enemy' : 'Contact';
	if (cmd.group !== undefined) out.group = !!cmd.group;
	if (cmd.family !== undefined) out.family = !!cmd.family;
	if (cmd.blackmail !== undefined) out.blackmail = !!cmd.blackmail;
	return out;
}

export type LocationList = keyof Character['locations'];

export type Command =
	| { type: 'setIdentity'; field: IdentityField; value: string }
	| { type: 'setMetatype'; name: string; metavariant?: string }
	| {
			type: 'setPriority';
			category: 'metatype' | 'attributes' | 'special' | 'skills' | 'resources';
			value: string;
	  }
	| { type: 'setTalent'; talent: string; skills?: string[] }
	| { type: 'setAttribute'; abbrev: AttributeName; base?: number; karma?: number }
	| { type: 'setSkill'; name: string; base?: number; karma?: number }
	| { type: 'setSkillGroup'; name: string; base?: number; karma?: number }
	| { type: 'addSpecialization'; skill: string; name: string }
	| { type: 'removeSpecialization'; skill: string; name: string }
	| { type: 'addKnowledgeSkill'; name: string; kind: string; native?: boolean }
	| { type: 'setKnowledgeSkill'; id: string; base?: number; karma?: number }
	| { type: 'removeKnowledgeSkill'; id: string }
	| {
			type: 'addItem';
			kind: ListKind;
			name: string;
			sourceId?: string;
			rating?: number;
			extra?: string;
			grade?: string;
			qty?: number;
			/** Add inside this item (gear in gear, accessories on weapons, ware in ware). */
			parentId?: string;
			location?: string;
			/** Weapon accessories: the mount to use (accessoryMountOptions). */
			mount?: string;
			/** Mentor spirits: the bonus choices, in the order mentorPrompts asks for them. */
			choices?: string[];
			/** Black market discount (needs a BlackMarketDiscount improvement). */
			discounted?: boolean;
			/** Paid from the stolen gear allowance (needs a Nuyen "Stolen" improvement). */
			stolen?: boolean;
			/** Drugs: build a custom drug from these components instead of a catalog drug. */
			components?: { name: string; sourceId?: string; level?: number }[];
	  }
	| {
			type: 'updateItem';
			kind: ListKind;
			id: string;
			rating?: number;
			qty?: number;
			equipped?: boolean;
			wirelessOn?: boolean;
			location?: string;
			months?: number;
			notes?: string;
			/** Cyberware and bioware bought with prototype transhuman essence. */
			prototypeTranshuman?: boolean;
	  }
	| { type: 'removeItem'; kind: ListKind; id: string }
	/** Initiate (or submerge) at creation; career mode pays with the 'initiate' command. */
	| {
			type: 'addInitiationGrade';
			technomancer?: boolean;
			group?: boolean;
			ordeal?: boolean;
			schooling?: boolean;
	  }
	/** Take back the highest grade, with its metamagics or echoes. */
	| { type: 'removeInitiationGrade'; technomancer?: boolean }
	| { type: 'setTradition'; name: string }
	/** The spirit a custom tradition has for a spell category, or '' for none. */
	| { type: 'setTraditionSpirit'; category: SpiritCategory; name: string }
	/** The skill, attribute or power that a choice of the mentor spirit asks for (mentorPowers). */
	| { type: 'setMentorPower'; choice: 1 | 2; index: number; value: string }
	/** Mystic adepts: power points bought with karma. */
	| { type: 'setPowerPoints'; value: number }
	/** Life module build: add a module or one of its versions by id. `choice` answers its prompt. */
	| { type: 'addLifeModule'; id: string; choice?: string }
	| ({
			type: 'addContact';
			name: string;
			role?: string;
			connection?: number;
			loyalty?: number;
			/** The campaign's contact that it is. */
			campaignContact?: string;
	  } & ContactFlags)
	| ({
			type: 'updateContact';
			id: string;
			name?: string;
			role?: string;
			location?: string;
			notes?: string;
			connection?: number;
			loyalty?: number;
			/** A character id, or null to unlink. */
			linkedCharacter?: string | null;
			/** Makes it a contact of the campaign. */
			campaignContact?: string;
	  } & ContactFlags)
	| { type: 'removeContact'; id: string }
	/** Bind a spirit (magicians) or register a sprite (technomancers). */
	| { type: 'addSpirit'; name: string; force: number; services: number; fettered?: boolean }
	| {
			type: 'updateSpirit';
			id: string;
			force?: number;
			services?: number;
			fettered?: boolean;
			/** The optional powers picked when it was summoned. */
			optionalPowers?: string[];
			/** A character id, or null to unlink. */
			linkedCharacter?: string | null;
	  }
	| { type: 'removeSpirit'; id: string }
	/** Bond a focus: a gear item of the Foci category. */
	| { type: 'bondFocus'; gearId: string; target?: string }
	| { type: 'unbondFocus'; gearId: string }
	/** Stack foci into one stacked focus, and bond or unbond a stack. */
	| { type: 'createStackedFocus'; gearIds: string[] }
	| { type: 'bondStackedFocus'; id: string }
	| { type: 'unbondStackedFocus'; id: string }
	| { type: 'setNuyenKarma'; karma: number }
	/** Load, fire and unload weapons (see ammo.ts). */
	| AmmoCommand
	/** Cyberdeck attributes, overclocking, the active commlink and matrix damage (see matrix.ts). */
	| MatrixCommand
	/** Custom improvements, custom limit modifiers and sustained spells (see effects.ts). */
	| EffectCommand
	| ComfortCommand
	| DrugCommand
	| LifestyleCommand
	| CalendarCommand
	| HouseRuleCommand
	/** Add or remove a named location that gear, armor, weapons or vehicles can be filed under. */
	| { type: 'addLocation' | 'removeLocation'; list: LocationList; name: string }
	/** Manual adjustments to street cred, notoriety and public awareness, and burnt street cred. */
	/** Damage boxes on a vehicle's or drone's physical and matrix condition monitors. */
	| { type: 'setVehicleDamage'; id: string; physical?: number; matrix?: number }
	/** Use up some of a gear item, such as a stim patch: one unless `count` says more. */
	| { type: 'useGear'; id: string; count?: number }
	| {
			type: 'setReputation';
			streetCred?: number;
			notoriety?: number;
			publicAwareness?: number;
			burntStreetCred?: number;
	  };

export interface CommandContext {
	rules: RulesIndex;
	newId: () => string;
}

const int = (v: unknown, what: string, min = 0, max = 100): number => {
	if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max)
		throw new CommandError(`${what} must be a whole number from ${min} to ${max}.`);
	return v;
};

const RECORD_KIND: Record<ListKind, ItemKind> = {
	quality: 'quality',
	spell: 'spell',
	power: 'power',
	complexForm: 'complexForm',
	gear: 'gear',
	weapon: 'weapon',
	armor: 'armor',
	cyberware: 'cyberware',
	bioware: 'bioware',
	vehicle: 'vehicle',
	accessory: 'accessory',
	armorMod: 'armorMod',
	vehicleMod: 'vehicleMod',
	lifestyle: 'lifestyle',
	lifestyleQuality: 'lifestyleQuality',
	technique: 'technique',
	martialArt: 'martialArt',
	metamagic: 'metamagic',
	echo: 'echo',
	art: 'art',
	mentorSpirit: 'mentorSpirit',
	drug: 'drug',
	aiProgram: 'aiProgram',
	critterPower: 'critterPower',
	enhancement: 'enhancement'
};

/**
 * Whether a metamagic suits the character: magicians who are not adepts see only those for
 * magicians, adepts who are not magicians only those for adepts, and a MetamagicLimit (from a
 * tradition) for the grade allows only the metamagics it names. Port of
 * SelectMetamagic.BuildMetamagicList.
 */
export function metamagicAllowed(
	doc: Character,
	node: XmlNodeJson | undefined,
	grade?: number,
	improvements: readonly Improvement[] = []
): boolean {
	if (grade !== undefined) {
		const limits = improvements
			.filter((i) => i.type === 'MetamagicLimit' && i.rating === grade && i.improvedName)
			.map((i) => i.improvedName);
		if (limits.length && !limits.includes(textOf(node, 'name') ?? '')) return false;
	}
	if (!doc.magEnabled || doc.magician === doc.adept) return true;
	return textOf(node, doc.magician ? 'magician' : 'adept') === 'True';
}

/**
 * The grades a character may pick for new cyberware or bioware. Leaves out None, grades that a
 * DisableCyberwareGrade or DisableBiowareGrade improvement names, Adapsin and Burnout's Way
 * grades unless the character has them (and then their plain twins), and at creation the grades
 * the gameplay settings ban. Port of SelectCyberware.PopulateGrades.
 */
export function wareGrades(
	doc: Character,
	kind: 'cyberware' | 'bioware',
	rules: RulesIndex,
	improvements: readonly Improvement[],
	opts: { banned?: readonly string[] } = {}
): string[] {
	const all = (
		rules.bundle.files[kind === 'bioware' ? 'bioware.xml' : 'cyberware.xml']?.grades ?? []
	).map((g) => g.name);
	const disabled = improvements
		.filter(
			(i) => i.type === (kind === 'bioware' ? 'DisableBiowareGrade' : 'DisableCyberwareGrade')
		)
		.map((i) => i.improvedName)
		.filter(Boolean);
	const has = (type: string) => improvements.some((i) => i.type === type);
	const variant = (name: string, mark: string, enabled: boolean) => {
		const is = name.includes(mark);
		if (!enabled) return !is;
		return is || !all.some((n) => n.includes(mark) && n !== name && n.includes(name));
	};
	const banned = doc.created ? [] : (opts.banned ?? []);
	return all.filter(
		(name) =>
			name !== 'None' &&
			!disabled.some((d) => name.includes(d)) &&
			variant(name, '(Adapsin)', kind === 'cyberware' && has('Adapsin')) &&
			variant(name, "Burnout's Way", has('BurnoutsWay')) &&
			!banned.some((b) => name === b || name.includes(b))
	);
}

/**
 * Whether the character may learn a spell: an AllowSpellCategory or AllowSpellRange improvement
 * lets it in, LimitSpellDescriptor and BlockSpellDescriptor narrow by descriptor, and
 * LimitSpellCategory improvements name the only categories allowed. Port of
 * SelectSpell.RefreshList.
 */
export function spellAllowed(
	node: XmlNodeJson | undefined,
	improvements: readonly Improvement[]
): boolean {
	const of = (type: string) =>
		improvements.filter((i) => i.type === type && i.enabled !== false).map((i) => i.improvedName);
	const category = textOf(node, 'category') ?? '';
	if (of('AllowSpellCategory').includes(category)) return true;
	if (of('AllowSpellRange').includes(textOf(node, 'range') ?? '')) return true;
	const descriptor = textOf(node, 'descriptor') ?? '';
	const limits = of('LimitSpellDescriptor');
	if (limits.length && !limits.some((l) => descriptor.includes(l))) return false;
	if (of('BlockSpellDescriptor').some((b) => descriptor.includes(b))) return false;
	// CHUMMER: SelectSpell drops a spell when any LimitSpellCategory names another category, so a
	// tradition with two (Christian Theurgy [Westphalian]: Combat and Health) can learn nothing.
	// Here the limits list the categories allowed.
	const categories = of('LimitSpellCategory');
	return !categories.length || categories.includes(category);
}

/** Talent picks and the switches they turn on. */
const TALENT_FLAGS: Record<string, Partial<Character>> = {
	Magician: { magEnabled: true, magician: true },
	'Aspected Magician': { magEnabled: true, magician: true },
	Enchanter: { magEnabled: true, magician: true },
	Explorer: { magEnabled: true, magician: true },
	Apprentice: { magEnabled: true, magician: true },
	Adept: { magEnabled: true, adept: true },
	'Mystic Adept': { magEnabled: true, adept: true, magician: true },
	Technomancer: { resEnabled: true, technomancer: true }
};
const NO_TALENT: Partial<Character> = {
	magEnabled: false,
	resEnabled: false,
	adept: false,
	magician: false,
	technomancer: false
};

/**
 * Link a contact or spirit to another character, or unlink it with null. The engine only checks
 * the shape of the id; the app checks that the character exists and the user may open it.
 */
/**
 * A new metatype or talent sets the special attributes' minimums again (SelectMetatypePriority),
 * so the ones Chummer saved no longer hold.
 */
function forgetSavedMinimums(doc: Character): void {
	for (const a of Object.values(doc.attributes)) if (a) delete a.metatypeMin;
}

function setLink(x: { linkedCharacter?: string }, id: string | null): void {
	if (id === null || id === '') delete x.linkedCharacter;
	else if (typeof id === 'string' && id.length <= 64 && /^[\w-]+$/.test(id)) x.linkedCharacter = id;
	else throw new CommandError('That is not a character id.');
}

/** Make a contact one of its campaign's. The engine only checks the id; the app fills in the rest. */
function setCampaignContact(doc: Character, c: Character['contacts'][number], id: string): void {
	if (typeof id !== 'string' || !/^[\w-]{1,64}$/.test(id))
		throw new CommandError('That is not a contact of a campaign.');
	if (doc.contacts.some((x) => x !== c && x.campaignContact === id))
		throw new CommandError('The character already has that contact.');
	c.campaignContact = id;
}

/** Walk nested items to find one by id. */
function findNested<T extends { id: string }>(
	list: T[],
	id: string,
	children: (t: T) => T[]
): { parent: T[]; item: T } | undefined {
	for (const it of list) {
		if (it.id === id) return { parent: list, item: it };
		const hit = findNested(children(it), id, children);
		if (hit) return hit;
	}
	return undefined;
}

/**
 * Port of Cyberware.cs: MinRating, MaxRating and ProcessAttributesInXPath for ware rated by its
 * cyberlimb (Customized Strength: {STRMinimum}+1 to {STRMaximum}). {STRMinimum} and {AGIMinimum}
 * are the limb's own minimum (3 unless the data says otherwise); {STRMaximum} and {AGIMaximum} are
 * the character's attribute maximum.
 */
function wareRatingBounds(
	doc: Character,
	cmd: Extract<Command, { type: 'addItem' }>,
	node: XmlNodeJson | undefined,
	ctx: CommandContext
): { min: number; max: number } | undefined {
	const minText = textOf(node, 'minrating');
	const maxText = textOf(node, 'rating');
	if (!minText?.includes('{') && !maxText?.includes('{')) return undefined;
	const kind = cmd.kind === 'bioware' ? 'bioware' : 'cyberware';
	const path: Cyberware[] = [];
	const find = (list: Cyberware[]): boolean =>
		list.some((w) => {
			path.push(w);
			if (w.id === cmd.parentId || find(w.children)) return true;
			path.pop();
			return false;
		});
	if (cmd.parentId) find(doc.cyberware);
	const limbNode = (w: Cyberware) => ctx.rules.find(kind, w.sourceId, w.name)?.node;
	const limb = [...path]
		.reverse()
		.map(limbNode)
		.find((n) => textOf(n, 'category') === 'Cyberlimb' || !!textOf(n, 'limbslot')?.trim());
	const sheet = buildSheet(doc, {
		rules: ctx.rules,
		improvements: collectImprovements(doc, ctx.rules).improvements
	});
	const maximum = (abbrev: string) =>
		sheet.attributes.find((a) => a.abbrev === abbrev)?.totalMaximum ?? 0;
	const tokens = {
		STRMinimum: () => (limb ? numberOf(limb, 'minstrength', 3) : 0),
		AGIMinimum: () => (limb ? numberOf(limb, 'minagility', 3) : 0),
		STRMaximum: () => maximum('STR'),
		AGIMaximum: () => maximum('AGI')
	};
	const value = (text: string | undefined) =>
		Math.trunc(evaluateCost(text?.replace(/[{}]/g, ''), 0, tokens));
	return { min: value(minText), max: value(maxText) };
}

/** Apply one command. Returns a new document; the input is not changed. */
export function applyCommand(input: Character, cmd: Command, ctx: CommandContext): Character {
	const doc = structuredClone(input);
	const { rules } = ctx;
	switch (cmd.type) {
		case 'setIdentity': {
			if (!IDENTITY_FIELDS.includes(cmd.field)) throw new CommandError('Unknown field.');
			if (typeof cmd.value !== 'string' || cmd.value.length > 20_000)
				throw new CommandError('Text is too long.');
			doc.identity[cmd.field] = cmd.value;
			break;
		}
		case 'setMetatype': {
			const rec = rules.find('metatype', '', cmd.name);
			if (!rec) throw new CommandError(`Unknown metatype ${cmd.name}.`);
			let metavariant: Character['metatype']['metavariant'];
			if (cmd.metavariant) {
				const v = (childNode(rec.node, 'metavariants')?.c ?? []).find(
					(m) => textOf(m, 'name') === cmd.metavariant
				);
				if (!v) throw new CommandError(`Unknown metavariant ${cmd.metavariant}.`);
				metavariant = { sourceId: textOf(v, 'id') ?? '', name: cmd.metavariant };
			}
			doc.metatype = {
				sourceId: rec.id.toLowerCase(),
				name: rec.name,
				category: rec.category || 'Metahuman',
				metavariant
			};
			// Metatype limits change; start the attributes over at the new minimums.
			doc.attributes = {};
			// Port of Character.IsAI: Depth comes from the metatype's <enableattribute>DEP, and an A.I.
			// is a character with Depth and no Body.
			doc.depEnabled = childNodes(childNode(rec.node, 'bonus'), 'enableattribute').some(
				(e) => textOf(e, 'name')?.toUpperCase() === 'DEP'
			);
			doc.ai = doc.depEnabled && numberOf(rec.node, 'bodmax') === 0;
			forgetSavedMinimums(doc);
			break;
		}
		case 'setPriority': {
			if (doc.buildMethod !== 'Priority' && doc.buildMethod !== 'SumtoTen')
				throw new CommandError('Only priority builds have priorities.');
			if (!/^[A-E]$/.test(cmd.value)) throw new CommandError('Priorities are A to E.');
			doc.priorities ??= { talentSkills: [] };
			doc.priorities[cmd.category] = cmd.value;
			if (cmd.category === 'special') {
				doc.priorities.talent = undefined;
				doc.priorities.talentSkills = [];
				Object.assign(doc, NO_TALENT);
				forgetSavedMinimums(doc);
			}
			break;
		}
		case 'setTalent': {
			if (!(cmd.talent in TALENT_FLAGS) && cmd.talent !== '')
				throw new CommandError(`Unknown talent ${cmd.talent}.`);
			doc.priorities ??= { talentSkills: [] };
			doc.priorities.talent = cmd.talent || undefined;
			doc.priorities.talentSkills = (cmd.skills ?? []).slice(0, 3);
			Object.assign(doc, NO_TALENT, TALENT_FLAGS[cmd.talent] ?? {});
			forgetSavedMinimums(doc);
			break;
		}
		case 'setAttribute': {
			if (!ATTRIBUTE_NAMES.includes(cmd.abbrev)) throw new CommandError('Unknown attribute.');
			const cur = doc.attributes[cmd.abbrev] ?? { base: 0, karma: 0 };
			doc.attributes[cmd.abbrev] = {
				base: cmd.base === undefined ? cur.base : int(cmd.base, cmd.abbrev, 0, 20),
				karma: cmd.karma === undefined ? cur.karma : int(cmd.karma, cmd.abbrev, 0, 20)
			};
			break;
		}
		case 'setSkill': {
			const rec = rules.find('skill', '', cmd.name);
			if (!rec) throw new CommandError(`Unknown skill ${cmd.name}.`);
			let s = doc.skills.find((x) => x.name === rec.name);
			if (!s) {
				s = {
					sourceId: rec.id.toLowerCase(),
					name: rec.name,
					base: 0,
					karma: 0,
					specializations: []
				};
				doc.skills.push(s);
			}
			if (cmd.base !== undefined) s.base = int(cmd.base, cmd.name, 0, 13);
			if (cmd.karma !== undefined) s.karma = int(cmd.karma, cmd.name, 0, 13);
			if (!s.base && !s.karma && !s.specializations.length)
				doc.skills = doc.skills.filter((x) => x !== s);
			break;
		}
		case 'reloadWeapon':
		case 'unloadWeapon':
		case 'fireWeapon':
		case 'setActiveClip':
			try {
				applyAmmoCommand(doc, cmd, ctx);
			} catch (e) {
				if (e instanceof AmmoError) throw new CommandError(e.message);
				throw e;
			}
			break;
		case 'swapMatrixAttributes':
		case 'setOverclocked':
		case 'setActiveCommlink':
		case 'setHomeNode':
		case 'setMatrixDamage':
			try {
				applyMatrixCommand(doc, cmd, {
					node: (g) => ctx.rules.find('gear', g.sourceId, g.name)?.node ?? (g.snapshot as never),
					overclocker: collectImprovements(doc, ctx.rules).improvements.some(
						(i) => i.type === 'Overclocker'
					)
				});
			} catch (e) {
				if (e instanceof MatrixError) throw new CommandError(e.message);
				throw e;
			}
			break;
		case 'addLocation':
		case 'removeLocation': {
			if (!['gear', 'armor', 'weapons', 'vehicles'].includes(cmd.list))
				throw new CommandError('Unknown kind of location.');
			const name = String(cmd.name ?? '')
				.trim()
				.slice(0, 100);
			if (!name) throw new CommandError('Name the location.');
			const names = doc.locations[cmd.list];
			if (cmd.type === 'addLocation') {
				if (!names.includes(name)) names.push(name);
				break;
			}
			doc.locations[cmd.list] = names.filter((n) => n !== name);
			// Port of Location.cs: Remove: items in a removed location go back to no location.
			const items: { location?: string }[] = doc[cmd.list];
			for (const it of items) if (it.location === name) it.location = undefined;
			break;
		}
		case 'stayAt': {
			const problem = applyComfortCommand(doc, cmd);
			if (problem) throw new CommandError(problem);
			break;
		}
		case 'addCustomImprovement':
		case 'updateCustomImprovement':
		case 'removeCustomImprovement':
		case 'addLimitModifier':
		case 'removeLimitModifier':
		case 'sustain':
		case 'updateSustained':
		case 'dropSustained':
			try {
				applyEffectCommand(doc, cmd, ctx);
			} catch (e) {
				if (e instanceof EffectError) throw new CommandError(e.message);
				throw e;
			}
			break;
		case 'setHouseRule':
		case 'clearHouseRules':
		case 'setGameplayOption':
			try {
				applyHouseRuleCommand(doc, cmd, rules);
			} catch (e) {
				if (e instanceof HouseRuleError) throw new CommandError(e.message);
				throw e;
			}
			break;
		case 'addCalendarWeek':
		case 'updateCalendarWeek':
		case 'removeCalendarWeek':
		case 'changeCalendarStart':
			try {
				applyCalendarCommand(doc, cmd, ctx.newId);
			} catch (e) {
				if (e instanceof CalendarError) throw new CommandError(e.message);
				throw e;
			}
			break;
		case 'setLifestyle':
			try {
				applyLifestyleCommand(doc, cmd, rules);
			} catch (e) {
				if (e instanceof LifestyleError) throw new CommandError(e.message);
				throw e;
			}
			break;
		case 'useDose':
		case 'setDrugActive':
			try {
				applyDrugCommand(doc, cmd);
			} catch (e) {
				if (e instanceof DrugError) throw new CommandError(e.message);
				throw e;
			}
			break;
		case 'setVehicleDamage': {
			const v = doc.vehicles.find((x) => x.id === cmd.id);
			if (!v) throw new CommandError('Unknown vehicle.');
			if (cmd.physical !== undefined)
				v.physicalCMFilled = int(cmd.physical, 'Vehicle damage', 0, 99);
			if (cmd.matrix !== undefined) v.matrixCMFilled = int(cmd.matrix, 'Matrix damage', 0, 99);
			break;
		}
		case 'useGear': {
			const g = findItem(doc, 'gear', cmd.id)?.item as Gear | undefined;
			if (!g) throw new CommandError('Unknown item.');
			const count = int(cmd.count ?? 1, 'Quantity', 1, 10_000);
			// An imported quantity can be a fraction, whose last part is used up as one.
			if (count > Math.max(1, Math.ceil(g.qty)))
				throw new CommandError(`Only ${g.qty} of ${g.name} left.`);
			if (g.qty > count) {
				g.qty -= count;
				break;
			}
			// CHUMMER: like the career screen's button that lowers the quantity, the last one goes.
			const thrown = addedWeapons(g, rules);
			const left = applyCommand(doc, { type: 'removeItem', kind: 'gear', id: g.id }, ctx);
			// Port of Gear.cs: DeleteGear: the weapon it added, such as a grenade, goes with it. What
			// added a weapon is not saved, so it stays while other gear adds the same one.
			const kept = new Set(allGear(left).flatMap((x) => addedWeapons(x, rules)));
			left.weapons = left.weapons.filter(
				(w) => !(w.includedInParent && thrown.includes(w.name) && !kept.has(w.name))
			);
			return left;
		}
		case 'setReputation': {
			if (cmd.streetCred !== undefined)
				doc.streetCred = int(cmd.streetCred, 'Street cred', -100, 100);
			if (cmd.notoriety !== undefined) doc.notoriety = int(cmd.notoriety, 'Notoriety', -100, 100);
			if (cmd.publicAwareness !== undefined)
				doc.publicAwareness = int(cmd.publicAwareness, 'Public awareness', -100, 100);
			if (cmd.burntStreetCred !== undefined)
				doc.burntStreetCred = int(cmd.burntStreetCred, 'Burnt street cred', 0, 100);
			break;
		}
		case 'setSkillGroup': {
			const groups = rules.bundle.files['skills.xml']?.skillgroups ?? [];
			const known =
				groups.some((g) => g.name === cmd.name) ||
				(rules.bundle.files['skills.xml']?.skills ?? []).some(
					(s) => textOf(s.node, 'skillgroup') === cmd.name
				);
			if (!known) throw new CommandError(`Unknown skill group ${cmd.name}.`);
			let g = doc.skillGroups.find((x) => x.name === cmd.name);
			if (!g) {
				g = { name: cmd.name, base: 0, karma: 0 };
				doc.skillGroups.push(g);
			}
			if (cmd.base !== undefined) g.base = int(cmd.base, cmd.name, 0, 13);
			if (cmd.karma !== undefined) g.karma = int(cmd.karma, cmd.name, 0, 13);
			if (!g.base && !g.karma) doc.skillGroups = doc.skillGroups.filter((x) => x !== g);
			break;
		}
		case 'addSpecialization':
		case 'removeSpecialization': {
			const s =
				doc.skills.find((x) => x.name === cmd.skill) ??
				doc.knowledgeSkills.find((x) => x.id === cmd.skill || x.name === cmd.skill);
			if (!s) throw new CommandError(`Raise ${cmd.skill} before specializing.`);
			const name = String(cmd.name).trim().slice(0, 100);
			if (!name) throw new CommandError('Name the specialization.');
			if (cmd.type === 'removeSpecialization')
				s.specializations = s.specializations.filter((x) => x.name !== name);
			else if (!s.specializations.some((x) => x.name === name))
				s.specializations.push({ name, free: false, expertise: false });
			break;
		}
		case 'addKnowledgeSkill': {
			const kinds = ['Academic', 'Interest', 'Language', 'Professional', 'Street'];
			if (!kinds.includes(cmd.kind)) throw new CommandError('Unknown knowledge skill type.');
			const name = String(cmd.name).trim().slice(0, 100);
			if (!name) throw new CommandError('Name the knowledge skill.');
			const rec = rules.find('knowledgeSkill', '', name);
			doc.knowledgeSkills.push({
				id: ctx.newId(),
				sourceId: rec?.id.toLowerCase() ?? '',
				name,
				type: cmd.kind,
				base: 0,
				karma: 0,
				native: !!cmd.native && cmd.kind === 'Language',
				specializations: []
			});
			break;
		}
		case 'setKnowledgeSkill': {
			const s = doc.knowledgeSkills.find((x) => x.id === cmd.id);
			if (!s) throw new CommandError('Unknown knowledge skill.');
			if (cmd.base !== undefined) s.base = int(cmd.base, s.name, 0, 13);
			if (cmd.karma !== undefined) s.karma = int(cmd.karma, s.name, 0, 13);
			break;
		}
		case 'removeKnowledgeSkill':
			doc.knowledgeSkills = doc.knowledgeSkills.filter((x) => x.id !== cmd.id);
			break;
		case 'addItem':
			addItem(doc, cmd, ctx);
			break;
		case 'updateItem': {
			const found = findItem(doc, cmd.kind, cmd.id);
			if (!found) throw new CommandError('Unknown item.');
			const it = found.item as Record<string, unknown>;
			if (cmd.rating !== undefined && 'rating' in it) {
				const rec = rules.find(RECORD_KIND[cmd.kind], String(it.sourceId ?? ''), String(it.name));
				const max =
					Math.max(numberOf(rec?.node, 'rating'), numberOf(rec?.node, 'maxrating')) || 100;
				it.rating = int(cmd.rating, String(it.name), 0, max);
			}
			if (cmd.qty !== undefined && 'qty' in it) it.qty = int(cmd.qty, 'Quantity', 1, 10_000);
			if (cmd.equipped !== undefined && 'equipped' in it) it.equipped = !!cmd.equipped;
			if (cmd.wirelessOn !== undefined && 'wirelessOn' in it) it.wirelessOn = !!cmd.wirelessOn;
			if (cmd.months !== undefined && 'months' in it)
				it.months = int(cmd.months, 'Months', 1, 1200);
			if (cmd.location !== undefined) it.location = String(cmd.location).slice(0, 100) || undefined;
			if (cmd.notes !== undefined) it.notes = String(cmd.notes).slice(0, 20_000);
			if (cmd.prototypeTranshuman !== undefined && 'prototypeTranshuman' in it) {
				// Port of Cyberware.cs: PrototypeTranshuman: only top-level ware, and only at creation.
				if (doc.created) throw new CommandError('Prototype transhuman is set during creation.');
				if (found.parent !== doc.cyberware)
					throw new CommandError('Only whole pieces of ware can be prototype transhuman.');
				it.prototypeTranshuman = !!cmd.prototypeTranshuman;
			}
			break;
		}
		case 'addLifeModule':
			addLifeModule(doc, cmd, ctx);
			break;
		case 'addInitiationGrade': {
			const technomancer = !!cmd.technomancer;
			if (technomancer ? !doc.resEnabled : !doc.magEnabled)
				throw new CommandError(
					technomancer
						? 'Only emerged characters can submerge.'
						: 'Only awakened characters can initiate.'
				);
			doc.initiationGrades.push({
				id: ctx.newId(),
				grade: doc.initiationGrades.filter((g) => g.technomancer === technomancer).length + 1,
				technomancer,
				group: !!cmd.group,
				ordeal: !!cmd.ordeal,
				schooling: !!cmd.schooling
			});
			return doc;
		}
		case 'removeInitiationGrade': {
			const technomancer = !!cmd.technomancer;
			const top = doc.initiationGrades
				.filter((g) => g.technomancer === technomancer)
				.reduce<Character['initiationGrades'][number] | undefined>(
					(a, g) => (!a || g.grade > a.grade ? g : a),
					undefined
				);
			if (!top) throw new CommandError('There is no grade to take back.');
			doc.initiationGrades = doc.initiationGrades.filter((g) => g !== top);
			doc.metamagics = doc.metamagics.filter(
				(m) => m.grade !== top.grade || (m.kind === 'Echo') !== technomancer
			);
			if (!technomancer) doc.arts = doc.arts.filter((a) => a.grade !== top.grade);
			return doc;
		}
		case 'removeItem': {
			const found = findItem(doc, cmd.kind, cmd.id);
			if (!found) throw new CommandError('Unknown item.');
			found.parent.splice(found.parent.indexOf(found.item), 1);
			// Port of Cyberware.DeleteCyberware: the ware's weapons go with it.
			if (cmd.kind === 'cyberware' || cmd.kind === 'bioware') {
				const ware = new Set<string>();
				const walk = (list: Character['cyberware']) =>
					list.forEach((w) => (ware.add(w.id), walk(w.children)));
				walk(doc.cyberware);
				doc.weapons = doc.weapons.filter((w) => !w.cyberwareId || ware.has(w.cyberwareId));
			}
			// A bonded focus goes with its gear.
			if (doc.foci.length) {
				const left = new Set(allGear(doc).map((g) => g.id));
				doc.foci = doc.foci.filter((f) => left.has(f.gearId));
			}
			// Qualities and gear an item or life module added go with it.
			removeGranted(doc, cmd.id);
			doc.sustained = doc.sustained.filter((x) => x.objectId !== cmd.id);
			// Port of Gear.DeleteGear: removing a "Stacked Focus" item removes the stack.
			doc.stackedFoci = doc.stackedFoci.filter((s) => s.gearId !== cmd.id);
			if (cmd.kind === 'quality') {
				syncQualityFlags(doc);
				// The mentor spirit or paragon goes with the quality that chose it.
				if (
					!mentorQuality(doc, rules, 'selectmentorspirit') &&
					!mentorQuality(doc, rules, 'selectparagon')
				)
					doc.mentorSpirits = [];
			}
			break;
		}
		case 'setPowerPoints':
			if (!doc.adept || !doc.magician)
				throw new CommandError('Only mystic adepts buy power points.');
			doc.magSplitAdept = int(cmd.value, 'Power points', 0, 50);
			break;
		case 'setTradition': {
			const rec = rules.find('tradition', '', cmd.name);
			if (!rec) throw new CommandError(`Unknown tradition ${cmd.name}.`);
			doc.tradition = {
				sourceId: rec.id.toLowerCase(),
				name: rec.name,
				spirits: {},
				stream: false
			};
			break;
		}
		case 'setTraditionSpirit': {
			const custom = spiritOptions(doc, rules).custom;
			if (!doc.tradition || !custom.length)
				throw new CommandError('Only a custom tradition picks its spirits.');
			if (!SPIRIT_CATEGORIES.includes(cmd.category))
				throw new CommandError('Unknown spell category.');
			if (cmd.name && !custom.includes(cmd.name))
				throw new CommandError(`Unknown spirit ${cmd.name}.`);
			doc.tradition.spirits[cmd.category] = cmd.name || undefined;
			break;
		}
		case 'setMentorPower': {
			const mentor = doc.mentorSpirits[0];
			const question = mentorQuestions(doc, rules, requirementView(doc, rules).skills ?? []).find(
				(q) => q.choice === cmd.choice && q.index === cmd.index
			);
			if (!mentor || !question) throw new CommandError('The mentor spirit does not ask for that.');
			const value = String(cmd.value ?? '')
				.trim()
				.slice(0, 100);
			if (value && question.options && !question.options.includes(value))
				throw new CommandError(`Choose one of: ${question.options.join(', ')}.`);
			const key = `extra${question.choice}`;
			mentor.choices = {
				...mentor.choices,
				[key]: withAnswer(mentor.choices?.[key], question.index, value)
			};
			break;
		}
		case 'addSpirit': {
			const options = spiritOptions(doc, rules, collectImprovements(doc, rules).improvements);
			if (!options.names.includes(cmd.name))
				throw new CommandError(
					options.names.length
						? `Choose one of: ${options.names.join(', ')}.`
						: 'Pick a tradition or stream first.'
				);
			doc.spirits.push({
				id: ctx.newId(),
				name: cmd.name,
				kind: options.kind,
				force: int(cmd.force, 'Force', 1, 20),
				services: int(cmd.services, 'Services', 1, 50),
				bound: true,
				fettered: options.kind === 'Spirit' && !!cmd.fettered
			});
			break;
		}
		case 'updateSpirit': {
			const s = doc.spirits.find((x) => x.id === cmd.id);
			if (!s) throw new CommandError('Unknown spirit.');
			if (cmd.force !== undefined) s.force = int(cmd.force, 'Force', 1, 20);
			if (cmd.services !== undefined) s.services = int(cmd.services, 'Services', 1, 50);
			if (cmd.fettered !== undefined) s.fettered = s.kind === 'Spirit' && !!cmd.fettered;
			if (cmd.optionalPowers !== undefined) {
				const type = spiritType(rules, s.kind, s.name);
				const before = s.optionalPowers ?? [];
				const picked = [...new Set(cmd.optionalPowers)];
				if (picked.some((p) => !type?.optionalPowers.includes(p) && !before.includes(p)))
					throw new CommandError(`${s.name} can't have that power.`);
				// Lowering the Force can leave too many: they may still be taken off one at a time.
				const most = type ? optionalPowerCount(type, s.force) : 0;
				if (picked.length > most && picked.some((p) => !before.includes(p)))
					throw new CommandError(`${s.name} gets ${most} optional powers.`);
				s.optionalPowers = picked.length ? picked : undefined;
			}
			if (cmd.linkedCharacter !== undefined) setLink(s, cmd.linkedCharacter);
			break;
		}
		case 'removeSpirit':
			doc.spirits = doc.spirits.filter((x) => x.id !== cmd.id);
			break;
		case 'bondFocus': {
			const g = allGear(doc).find((x) => x.id === cmd.gearId);
			if (!g || g.category !== 'Foci') throw new CommandError('Only a focus can be bonded.');
			if (doc.foci.some((f) => f.gearId === g.id)) throw new CommandError(`${g.name} is bonded.`);
			doc.foci.push({ gearId: g.id, target: String(cmd.target ?? '').slice(0, 200) });
			g.bonded = true;
			break;
		}
		case 'createStackedFocus':
			try {
				createStackedFocus(doc, Array.isArray(cmd.gearIds) ? cmd.gearIds.map(String) : [], {
					allowHigher: buildSettings(doc, rules).allowHigherStackedFoci,
					newId: ctx.newId
				});
			} catch (e) {
				if (e instanceof StackError) throw new CommandError(e.message);
				throw e;
			}
			break;
		case 'bondStackedFocus':
		case 'unbondStackedFocus': {
			const s = doc.stackedFoci.find((x) => x.id === cmd.id);
			if (!s) throw new CommandError('Unknown stacked focus.');
			const bond = cmd.type === 'bondStackedFocus';
			if (bond && s.bonded) throw new CommandError('The stacked focus is bonded.');
			s.bonded = bond;
			break;
		}
		case 'unbondFocus': {
			doc.foci = doc.foci.filter((f) => f.gearId !== cmd.gearId);
			const g = allGear(doc).find((x) => x.id === cmd.gearId);
			if (g) g.bonded = false;
			break;
		}
		case 'addContact': {
			const c: Character['contacts'][number] = {
				id: ctx.newId(),
				name: String(cmd.name ?? '').slice(0, 200),
				role: String(cmd.role ?? '').slice(0, 200),
				location: '',
				connection: int(cmd.connection ?? 1, 'Connection', 1, 12),
				loyalty: int(cmd.loyalty ?? 1, 'Loyalty', 1, 6),
				type: 'Contact',
				group: false,
				family: false,
				blackmail: false,
				free: false,
				...contactFlags(cmd)
			};
			if (cmd.campaignContact !== undefined) setCampaignContact(doc, c, cmd.campaignContact);
			doc.contacts.push(c);
			break;
		}
		case 'updateContact': {
			const c = doc.contacts.find((x) => x.id === cmd.id);
			if (!c) throw new CommandError('Unknown contact.');
			if (cmd.name !== undefined) c.name = String(cmd.name).slice(0, 200);
			if (cmd.role !== undefined) c.role = String(cmd.role).slice(0, 200);
			if (cmd.location !== undefined) c.location = String(cmd.location).slice(0, 200);
			if (cmd.notes !== undefined) {
				if (typeof cmd.notes !== 'string' || cmd.notes.length > 20_000)
					throw new CommandError('Text is too long.');
				c.notes = cmd.notes || undefined;
			}
			if (cmd.connection !== undefined) c.connection = int(cmd.connection, 'Connection', 1, 12);
			if (cmd.loyalty !== undefined) c.loyalty = int(cmd.loyalty, 'Loyalty', 1, 6);
			Object.assign(c, contactFlags(cmd));
			if (cmd.linkedCharacter !== undefined) setLink(c, cmd.linkedCharacter);
			if (cmd.campaignContact !== undefined) setCampaignContact(doc, c, cmd.campaignContact);
			break;
		}
		case 'removeContact':
			doc.contacts = doc.contacts.filter((x) => x.id !== cmd.id);
			break;
		case 'setNuyenKarma':
			doc.nuyenBP = int(cmd.karma, 'Karma for nuyen', 0, 1000);
			break;
		default:
			throw new CommandError('Unknown command.');
	}
	return parseCharacter(doc);
}

/** Apply commands in order. */
export function applyCommands(
	doc: Character,
	commands: readonly Command[],
	ctx: CommandContext
): Character {
	return commands.reduce((d, c) => applyCommand(d, c, ctx), doc);
}

/** Whether a grade has its free metamagic (or a spell in its place), so that the next one costs karma. */
export const gradeTaken = (doc: Character, grade: number): boolean =>
	doc.metamagics.some((m) => m.grade === grade) ||
	doc.spells.some((x) => x.grade === grade && grade > 0);

export function findItem(
	doc: Character,
	kind: ListKind,
	id: string
): { parent: { id: string }[]; item: { id: string } } | undefined {
	const search = (list: { id: string }[]): ReturnType<typeof findItem> => {
		for (const it of list) {
			if (it.id === id) return { parent: list, item: it };
			const o = it as Record<string, unknown>;
			for (const key of [
				'children',
				'accessories',
				'mods',
				'gear',
				'underbarrel',
				'qualities',
				'techniques'
			])
				if (Array.isArray(o[key])) {
					const hit = search(o[key] as { id: string }[]);
					if (hit) return hit;
				}
		}
		return undefined;
	};
	return search(doc[ITEM_LISTS[kind]] as { id: string }[]);
}

/** The names of the weapons a gear item adds, such as the grenade to throw. */
const addedWeapons = (g: Gear, rules: RulesIndex): string[] =>
	childNodes(rules.find('gear', g.sourceId, g.name)?.node, 'addweapon').map((n) => n.t ?? '');

/** Karma-build magic qualities switch the matching flags. */
function syncQualityFlags(doc: Character) {
	if (doc.buildMethod === 'Priority' || doc.buildMethod === 'SumtoTen') return;
	const has = (n: string) => doc.qualities.some((q) => q.name === n);
	Object.assign(doc, NO_TALENT);
	for (const [name, flags] of Object.entries(TALENT_FLAGS))
		if (has(name)) Object.assign(doc, flags);
}

/**
 * Port of the life module part of Chummer's frmCreate (add a LifeModule quality from
 * SelectLifeModule.SelectedNode) and of AddImprovementCollection.addqualities, which adds the
 * module's qualities as children that do not cost karma unless contributetobp is True.
 */
function addLifeModule(
	doc: Character,
	cmd: Extract<Command, { type: 'addLifeModule' }>,
	ctx: CommandContext
) {
	if (doc.buildMethod !== 'LifeModule')
		throw new CommandError('Life modules are only for the Life Modules build method.');
	const choice = lifeModuleChoices(ctx.rules).find((c) => c.id === cmd.id.toLowerCase());
	const node = choice && lifeModuleNode(ctx.rules, choice.id);
	if (!choice || !node) throw new CommandError('That life module is not in the ruleset.');
	// Every prompt needs one of its options, in order.
	const prompts = lifeModulePrompts(node);
	const answers = (cmd.choice ?? '')
		.split(',')
		.map((a) => a.trim())
		.filter(Boolean);
	if (answers.length !== prompts.length || prompts.some((p, i) => !p.options.includes(answers[i]!)))
		throw new CommandError(
			prompts.length
				? `Choose ${prompts.map((p) => `one ${p.label.toLowerCase()} (${p.options.join(', ')})`).join(' and ')}.`
				: `${choice.name} has nothing to choose.`
		);
	const id = ctx.newId();
	doc.qualities.push({
		id,
		sourceId: choice.id,
		name: choice.name,
		category: 'LifeModule',
		extra: answers.length ? answers.join(', ') : undefined,
		source: choice.source || undefined,
		page: choice.page || undefined,
		type: 'LifeModule',
		origin: 'LifeModule',
		contributesToLimit: false,
		contributesToBP: true,
		free: false,
		stage: choice.stage
	});
	for (const add of childNodes(childNode(childNode(node, 'bonus'), 'addqualities'), 'addquality')) {
		const rec = ctx.rules.find('quality', add.t ?? '', add.t ?? '');
		if (!rec) continue;
		const count = Math.max(1, Number(add.a?.rating ?? 1) || 1);
		for (let i = 0; i < count; i++)
			doc.qualities.push({
				id: ctx.newId(),
				sourceId: rec.id.toLowerCase(),
				name: rec.name,
				category: rec.category || undefined,
				extra: add.a?.select || undefined,
				source: rec.source || undefined,
				page: rec.page || undefined,
				type: textOf(rec.node, 'category') === 'Negative' ? 'Negative' : 'Positive',
				origin: 'LifeModule',
				contributesToLimit: false,
				contributesToBP: add.a?.contributetobp?.toLowerCase() === 'true',
				free: add.a?.contributetobp?.toLowerCase() !== 'true',
				addedBy: id
			});
	}
	syncQualityFlags(doc);
}

/**
 * The node requirements are checked on. Lifestyle qualities are <quality> elements of
 * lifestyles.xml; as "lifestylequality" their limit counts the lifestyle's qualities and honours
 * <allowmultiple>. CHUMMER: Chummer checks the <quality> element, whose default limit of 1
 * counts the character's qualities instead.
 */
export function requirementNode(kind: string, node: XmlNodeJson): XmlNodeJson {
	return kind === 'lifestyleQuality' ? { ...node, n: 'lifestylequality' } : node;
}

/**
 * The techniques a martial art can still learn: those it lists, or any technique for a style with
 * <alltechniques> and none yet. Port of SelectMartialArtTechnique's constructor.
 */
export function allowedTechniques(
	artNode: XmlNodeJson | undefined,
	art: { techniques: readonly { name: string }[] },
	rules: RulesIndex
): string[] {
	const taken = new Set(art.techniques.map((t) => t.name));
	if (!childNode(artNode, 'alltechniques'))
		return childNodes(childNode(artNode, 'techniques'), 'technique')
			.map((t) => innerText(t).trim())
			.filter((name) => name && !taken.has(name));
	if (art.techniques.length) return [];
	return (rules.bundle.files['martialarts.xml']?.techniques ?? [])
		.map((r) => r.name)
		.filter((name) => !taken.has(name));
}

/**
 * Standard lifestyles take core lifestyle qualities and contracts only, as SelectLifestyleQuality
 * filters them (source SR5 or category Contracts); advanced ones take any.
 */
export function lifestyleQualityAllowed(
	node: XmlNodeJson | undefined,
	styleType: Character['lifestyles'][number]['styleType'] = 'Standard'
): boolean {
	if (styleType !== 'Standard') return true;
	return textOf(node, 'source') === 'SR5' || textOf(node, 'category') === 'Contracts';
}

/**
 * Qualities an item's bonus adds: each <addqualities><addquality> and the quality picked for
 * <selectquality>. They go with the item. Port of AddImprovementCollection.cs: addqualities,
 * selectquality and AddQuality: free and outside the quality limit unless contributetobp="True".
 */
function grantQualities(
	doc: Character,
	node: XmlNodeJson,
	addedBy: string,
	chosen: string | undefined,
	ctx: CommandContext
) {
	const bonus = childNode(node, 'bonus');
	const entries = childNodes(childNode(bonus, 'addqualities'), 'addquality');
	const select = childNode(bonus, 'selectquality');
	if (select && chosen) {
		const picked = childNodes(select, 'quality').find((q) => q.t?.trim() === chosen);
		if (picked) entries.push(picked);
	}
	for (const add of entries) {
		const name = add.t?.trim() ?? '';
		const rec = ctx.rules.find('quality', name, name);
		if (!rec) continue;
		const counts = add.a?.contributetobp?.toLowerCase() === 'true';
		const count = Math.max(1, Number(add.a?.rating ?? 1) || 1);
		for (let i = 0; i < count; i++)
			doc.qualities.push({
				id: ctx.newId(),
				sourceId: rec.id.toLowerCase(),
				name: rec.name,
				category: rec.category || undefined,
				extra: add.a?.select || undefined,
				source: rec.source || undefined,
				page: rec.page || undefined,
				type: textOf(rec.node, 'category') === 'Negative' ? 'Negative' : 'Positive',
				origin: 'Improvement',
				contributesToLimit: counts,
				contributesToBP: counts,
				free: !counts,
				addedBy
			});
	}
	if (entries.length) syncQualityFlags(doc);
}

/**
 * Gear an item's bonus adds: each <addgear>, such as a technomancer's Living Persona. Port of
 * AddImprovementCollection.cs: addgear: the gear is free and goes with the item.
 */
function grantGear(doc: Character, node: XmlNodeJson, addedBy: string, ctx: CommandContext) {
	for (const add of childNodes(childNode(node, 'bonus'), 'addgear')) {
		const name = textOf(add, 'name') ?? '';
		const rec = ctx.rules.find('gear', '', name);
		if (!rec) continue;
		doc.gear.push({
			id: ctx.newId(),
			sourceId: rec.id.toLowerCase(),
			name: rec.name,
			category: rec.category || undefined,
			source: rec.source || undefined,
			page: rec.page || undefined,
			rating: numberOf(add, 'rating'),
			qty: numberOf(add, 'quantity', 1) || 1,
			equipped: true,
			wirelessOn: false,
			includedInParent: true,
			bonded: false,
			addedBy,
			children: []
		});
	}
}

/**
 * The mods, gear, weapon mounts and weapons a vehicle comes with. Port of Vehicle.cs: Create:
 * each <mods><name> (with its rating and select attributes), each <gears><gear>, then the weapon
 * mounts and weapons (vehicleWeapons), all included in the vehicle's price.
 */
function vehicleBuiltIns(node: XmlNodeJson, ctx: CommandContext) {
	const mods: Character['vehicles'][number]['mods'] = [];
	for (const m of childNodes(childNode(node, 'mods'), 'name')) {
		const name = m.t?.trim() ?? '';
		const rec = ctx.rules.find('vehicleMod', '', name);
		if (!rec) continue;
		mods.push({
			id: ctx.newId(),
			sourceId: rec.id.toLowerCase(),
			name: rec.name,
			category: rec.category || undefined,
			source: rec.source || undefined,
			page: rec.page || undefined,
			extra: m.a?.select || undefined,
			rating: Number(m.a?.rating ?? 0) || 0,
			includedInParent: true,
			equipped: true,
			weapons: [],
			cyberware: []
		});
	}
	const gear: Gear[] = [];
	for (const g of childNodes(childNode(node, 'gears'), 'gear')) {
		const name = textOf(g, 'name') ?? '';
		const rec = ctx.rules.find('gear', '', name);
		if (!rec) continue;
		gear.push({
			id: ctx.newId(),
			sourceId: rec.id.toLowerCase(),
			name: rec.name,
			category: rec.category || undefined,
			source: rec.source || undefined,
			page: rec.page || undefined,
			extra: textOf(g, 'select') || undefined,
			rating: numberOf(g, 'rating'),
			qty: numberOf(g, 'qty', 1) || 1,
			equipped: true,
			wirelessOn: false,
			includedInParent: true,
			bonded: false,
			children: []
		});
	}
	const weaponMounts = vehicleWeapons(node, mods, ctx);
	return { mods, gear, weaponMounts };
}

/**
 * A vehicle mod's rating. Port of SelectVehicleMod: a <rating> of "body" or "Seats" caps the
 * rating at the vehicle's Body or seats; "qty" mods (tires) go up to 20.
 */
function vehicleModRating(
	node: XmlNodeJson,
	v: Character['vehicles'][number],
	asked: number | undefined,
	fallback: number,
	ctx: CommandContext
): number {
	const text = (textOf(node, 'rating') ?? '').trim().toLowerCase();
	if (!['body', 'seats', 'qty'].includes(text)) return fallback;
	const vNode = ctx.rules.find('vehicle', v.sourceId, v.name)?.node;
	const max = text === 'qty' ? 20 : numberOf(vNode, text === 'body' ? 'body' : 'seats');
	if (asked === undefined) return Math.min(1, max);
	return int(asked, textOf(node, 'name') ?? 'Rating', 0, max);
}

const PRICED_KINDS = new Set<ListKind>([
	'drug',
	'gear',
	'weapon',
	'armor',
	'cyberware',
	'bioware',
	'vehicle',
	'accessory',
	'armorMod',
	'vehicleMod'
]);

/**
 * Port of the purchase forms' Black Market Discount and Stolen checkboxes: each needs the bonus
 * that allows it (BlackMarketDiscount, or a Nuyen improvement named "Stolen").
 * The discount is limited to categories whose blackmarket attribute names a BlackMarketDiscount
 * improvement's improved name: port of Character.cs: GenerateBlackMarketMappings and
 * RefreshBlackMarketDiscounts. A weapon accessory goes by its weapon's category.
 * CHUMMER: RefreshBlackMarketDiscounts does not check drugs, so any drug can be discounted.
 */
function purchaseOptions(
	doc: Character,
	cmd: Extract<Command, { type: 'addItem' }>,
	ctx: CommandContext
): { discounted?: true; stolen?: true } {
	if (!cmd.discounted && !cmd.stolen) return {};
	if (!PRICED_KINDS.has(cmd.kind)) throw new CommandError('Only things bought with nuyen can be.');
	const list = collectImprovements(doc, ctx.rules).improvements;
	const discounts = list.filter((i) => i.type === 'BlackMarketDiscount' && i.enabled);
	if (cmd.discounted && !discounts.length)
		throw new CommandError(
			'A black market discount needs a quality such as Black Market Pipeline.'
		);
	// Like the purchase forms' checkbox, which is off for a category the discount does not cover,
	// the discount is dropped rather than refused.
	let discounted = !!cmd.discounted;
	if (discounted && cmd.kind !== 'drug') {
		const category = blackMarketCategory(doc, cmd, ctx);
		const names = new Set(discounts.map((i) => i.improvedName));
		if (category !== undefined && !blackMarketCategories(ctx, cmd.kind, names).has(category))
			discounted = false;
	}
	if (
		cmd.stolen &&
		!list.some((i) => i.type === 'Nuyen' && i.improvedName === 'Stolen' && i.enabled)
	)
		throw new CommandError('Stolen gear needs a quality such as Stolen Gear.');
	return {
		...(discounted ? { discounted: true } : {}),
		...(cmd.stolen ? { stolen: true } : {})
	};
}

/** The category lists that RefreshBlackMarketDiscounts maps for each kind of item. */
const BLACK_MARKET_LISTS: Partial<Record<ListKind, readonly [string, string]>> = {
	armor: ['armor.xml', 'categories'],
	armorMod: ['armor.xml', 'modcategories'],
	bioware: ['bioware.xml', 'categories'],
	cyberware: ['cyberware.xml', 'categories'],
	gear: ['gear.xml', 'categories'],
	vehicle: ['vehicles.xml', 'categories'],
	vehicleMod: ['vehicles.xml', 'modcategories'],
	weapon: ['weapons.xml', 'categories'],
	accessory: ['weapons.xml', 'categories']
};

/** Port of Character.cs: GenerateBlackMarketMappings. */
function blackMarketCategories(
	ctx: CommandContext,
	kind: ListKind,
	names: ReadonlySet<string>
): Set<string> {
	const out = new Set<string>();
	const where = BLACK_MARKET_LISTS[kind];
	if (!where) return out;
	for (const r of ctx.rules.bundle.files[where[0]]?.[where[1]] ?? []) {
		const keys = (r.node.a?.blackmarket ?? '').split(',').map((x) => x.trim());
		if (keys.some((k) => k && names.has(k))) out.add(r.name);
	}
	return out;
}

/** The category the discount is checked against, or undefined when it cannot be told. */
function blackMarketCategory(
	doc: Character,
	cmd: Extract<Command, { type: 'addItem' }>,
	ctx: CommandContext
): string | undefined {
	if (cmd.kind === 'accessory') {
		const weapon = cmd.parentId ? findItem(doc, 'weapon', cmd.parentId)?.item : undefined;
		return (weapon as { category?: string } | undefined)?.category;
	}
	const kind = RECORD_KIND[cmd.kind];
	return kind ? (ctx.rules.find(kind, cmd.sourceId ?? '', cmd.name)?.category ?? '') : undefined;
}

type AddItem = Extract<Command, { type: 'addItem' }>;

const RATED_KINDS: readonly ListKind[] = [
	'gear',
	'armor',
	'cyberware',
	'bioware',
	'accessory',
	'armorMod',
	'vehicleMod'
];

/** The lowest and highest rating a record can be added at; `max` is 0 for one without ratings. */
function ratingBounds(doc: Character, cmd: AddItem, node: XmlNodeJson, ctx: CommandContext) {
	const ware =
		cmd.kind === 'cyberware' || cmd.kind === 'bioware'
			? wareRatingBounds(doc, cmd, node, ctx)
			: undefined;
	return {
		min: ware?.min ?? numberOf(node, 'minrating'),
		max: ware?.max ?? Math.max(numberOf(node, 'rating'), numberOf(node, 'maxrating')),
		// Vehicle mods rated by the vehicle's Body or seats are checked in vehicleModRating.
		choosable:
			RATED_KINDS.includes(cmd.kind) &&
			!(
				cmd.kind === 'vehicleMod' &&
				['body', 'seats', 'qty'].includes((textOf(node, 'rating') ?? '').trim().toLowerCase())
			)
	};
}

/** What the buyer decides about an item: its rating, and for gear how many come in a box. */
export function purchaseChoices(
	doc: Character,
	item: AddItem,
	ctx: CommandContext
): { rating?: { min: number; max: number }; box?: number } {
	const kind = RECORD_KIND[item.kind];
	const node = kind && ctx.rules.find(kind, item.sourceId ?? '', item.name)?.node;
	if (!node) return {};
	const b = ratingBounds(doc, item, node, ctx);
	const min = Math.max(b.min, 1);
	return {
		...(b.choosable && b.max > min ? { rating: { min, max: b.max } } : {}),
		...(item.kind === 'gear' ? { box: Math.max(1, numberOf(node, 'costfor', 1)) } : {})
	};
}

function addItem(doc: Character, cmd: AddItem, ctx: CommandContext) {
	if (cmd.kind === 'drug') {
		try {
			doc.drugs.push({ ...newDrug(ctx.rules, cmd, ctx.newId), ...purchaseOptions(doc, cmd, ctx) });
		} catch (e) {
			if (e instanceof DrugError) throw new CommandError(e.message);
			throw e;
		}
		return;
	}
	const kind = RECORD_KIND[cmd.kind];
	if (!kind) throw new CommandError('Unknown kind of item.');
	const rec = ctx.rules.find(kind, cmd.sourceId ?? '', cmd.name);
	if (!rec) throw new CommandError(`${cmd.name} is not in the ruleset.`);
	const node = rec.node;
	const { min: minRating, max: maxRating, choosable } = ratingBounds(doc, cmd, node, ctx);
	const rating =
		cmd.rating === undefined || !choosable
			? Math.max(minRating, maxRating ? 1 : 0)
			: int(cmd.rating, rec.name, minRating, maxRating || 0);
	const base = {
		id: ctx.newId(),
		sourceId: rec.id.toLowerCase(),
		name: rec.name,
		category: rec.category || undefined,
		source: rec.source || undefined,
		page: rec.page || undefined,
		extra: cmd.extra ? String(cmd.extra).slice(0, 200) : undefined,
		...purchaseOptions(doc, cmd, ctx)
	};
	const wareParent =
		(cmd.kind === 'cyberware' || cmd.kind === 'bioware') && cmd.parentId
			? findNested(doc.cyberware, cmd.parentId, (x) => x.children)?.item
			: undefined;
	// The bonus's selection (selectskill, selectattribute, selecttext) is answered by the extra,
	// and so is the side of a limb.
	let side: string | undefined;
	let grantedChoice: string | undefined;
	let weaponId: string | undefined;
	const view = requirementView(doc, ctx.rules);
	const parent = requirementParent(doc, ctx.rules, cmd.kind, cmd.parentId);
	if (cmd.kind !== 'mentorSpirit') {
		const prompt = itemPrompt(node, doc, ctx.rules, {
			skills: view.skills,
			parentSide: wareParent?.location,
			sides: textOf(node, 'selectside') !== undefined ? allowedSides(node, view, parent) : undefined
		});
		const answer = answerPrompt(prompt, rec.name, base.extra);
		if (typeof answer === 'string') throw new CommandError(answer);
		base.extra = answer.extra;
		if (prompt?.label === 'Side') {
			side = answer.extra;
			base.extra = undefined;
		} else if (prompt?.label === 'Quality') {
			grantedChoice = answer.extra;
			base.extra = undefined;
		} else if (prompt?.label === 'Weapon') {
			// A weapon focus is one weapon, even when the character has two of a name.
			const weapon = weaponLabels(doc.weapons).find((w) => w.label === answer.extra)?.weapon;
			weaponId = weapon?.id;
			base.extra = weapon?.name ?? answer.extra;
		} else if (textOf(node, 'selectside') !== undefined) side = wareParent?.location;
	}
	const location = cmd.location ? String(cmd.location).slice(0, 100) : undefined;
	// Port of SelectionShared.cs: RequirementsMetCoreAsync, as the selection forms call it.
	const req = requirementsMet(requirementNode(cmd.kind, node), view, { parent, location: side });
	if (!req.met) throw new CommandError(`${rec.name}: ${req.reasons.join('; ')}.`);
	if (cmd.kind !== 'mentorSpirit') {
		grantQualities(doc, node, base.id, grantedChoice, ctx);
		grantGear(doc, node, base.id, ctx);
		grantItems(doc, node, base.id, base.extra, ctx);
	}
	switch (cmd.kind) {
		case 'quality': {
			const type = textOf(node, 'category') === 'Negative' ? 'Negative' : 'Positive';
			doc.qualities.push({
				...base,
				type,
				origin: 'Selected',
				contributesToLimit: textOf(node, 'contributetolimit') !== 'False',
				contributesToBP: true,
				free: false
			});
			syncQualityFlags(doc);
			return;
		}
		case 'spell':
			if (!spellAllowed(node, collectImprovements(doc, ctx.rules).improvements))
				throw new CommandError(`${rec.name} is not a spell this character can learn.`);
			doc.spells.push({
				...base,
				limited: false,
				extended: false,
				alchemical: false,
				freeBonus: false,
				grade: 0
			});
			return;
		case 'power':
			doc.powers.push({
				...base,
				rating: textOf(node, 'levels') === 'True' ? int(cmd.rating ?? 1, rec.name, 1, 20) : 1,
				discountedAdeptWay: false,
				discountedGeas: false
			});
			return;
		case 'complexForm':
			doc.complexForms.push({ ...base, grade: 0 });
			return;
		case 'martialArt':
			doc.martialArts.push({ ...base, free: false, techniques: [] });
			return;
		case 'technique': {
			const art = doc.martialArts.find((m) => m.id === cmd.parentId);
			if (!art) throw new CommandError('Pick the martial art to add it to.');
			const artNode = ctx.rules.find('martialArt', art.sourceId, art.name)?.node;
			if (!allowedTechniques(artNode, art, ctx.rules).includes(rec.name))
				throw new CommandError(`${art.name} does not teach ${rec.name}.`);
			art.techniques.push({ ...base });
			return;
		}
		case 'enhancement': {
			// Port of Enhancement.cs: an adept power enhancement belongs to an initiation grade, like a
			// metamagic art, and costs nothing beyond the grade.
			const grade = doc.initiationGrades.find((g) => g.id === cmd.parentId && !g.technomancer);
			if (!grade) throw new CommandError('Pick the initiation grade to add it to.');
			doc.enhancements.push({ ...base, grade: grade.grade });
			return;
		}
		case 'aiProgram':
			// Port of AIProgram.cs: A.I.s run programs of their own (programs.xml).
			if (!doc.ai) throw new CommandError('Only an A.I. has programs of its own.');
			if (doc.aiPrograms.some((p) => p.name === rec.name && (p.extra ?? '') === (base.extra ?? '')))
				throw new CommandError(`${rec.name} is already installed.`);
			doc.aiPrograms.push({ ...base, category: textOf(node, 'category'), free: false });
			return;
		case 'critterPower':
			// Port of CritterPower.cs: Create. Rated powers keep the rating chosen.
			doc.critterPowers.push({
				...base,
				category: textOf(node, 'category'),
				rating: textOf(node, 'rating') !== undefined || cmd.rating ? (cmd.rating ?? 1) : 0,
				free: false,
				grade: 0
			});
			return;
		case 'art': {
			// Port of CharacterCareer.tsMetamagicAddArt_Click: arts belong to an initiation grade and
			// cost nothing.
			const grade = doc.initiationGrades.find((g) => g.id === cmd.parentId && !g.technomancer);
			if (!grade) throw new CommandError('Pick the initiation grade to add it to.');
			doc.arts.push({ ...base, grade: grade.grade });
			return;
		}
		case 'metamagic':
		case 'echo': {
			// Port of CharacterCareer.tsMetamagicAddMetamagic_Click: a metamagic (or echo) belongs to
			// an initiation (or submersion) grade; one a grade comes free, more cost KarmaMetamagic.
			const echo = cmd.kind === 'echo';
			const grade = doc.initiationGrades.find((g) => g.id === cmd.parentId);
			if (!grade || grade.technomancer !== echo)
				throw new CommandError(
					echo
						? 'Pick the submersion grade to add it to.'
						: 'Pick the initiation grade to add it to.'
				);
			if (!echo && !metamagicAllowed(doc, node))
				throw new CommandError(`${rec.name} is not for ${doc.adept ? 'adepts' : 'magicians'}.`);
			if (
				!echo &&
				!metamagicAllowed(doc, node, grade.grade, collectImprovements(doc, ctx.rules).improvements)
			)
				throw new CommandError(
					`Your tradition does not allow ${rec.name} at grade ${grade.grade}.`
				);
			doc.metamagics.push({
				...base,
				kind: echo ? 'Echo' : 'Metamagic',
				grade: grade.grade,
				paidWithKarma: gradeTaken(doc, grade.grade)
			});
			return;
		}
		case 'mentorSpirit': {
			// Port of AddImprovementCollection.selectmentorspirit and selectparagon: the Mentor Spirit
			// (or Paragon) quality picks the mentor, and the quality's extra names it.
			const paragon = !!ctx.rules.record('paragons.xml', rec.id || rec.name);
			const quality = mentorQuality(
				doc,
				ctx.rules,
				paragon ? 'selectparagon' : 'selectmentorspirit'
			);
			if (!quality)
				throw new CommandError(
					paragon ? 'Take the Paragon quality first.' : 'Take the Mentor Spirit quality first.'
				);
			const choices = resolveMentorChoices(
				node,
				{ adept: doc.adept, magician: doc.magician },
				(cmd.choices ?? []).map(String)
			);
			if (typeof choices === 'string') throw new CommandError(choices);
			quality.extra = rec.name;
			doc.mentorSpirits = [{ ...base, choices: Object.keys(choices).length ? choices : undefined }];
			return;
		}
		case 'gear': {
			const g: Gear = {
				...base,
				rating,
				// Port of Gear.cs: Create: a new item comes in its <costfor> quantity (boxes of 10 rounds).
				qty:
					cmd.qty === undefined
						? Math.max(1, numberOf(node, 'costfor', 1))
						: int(cmd.qty, 'Quantity', 1, 10_000),
				equipped: true,
				wirelessOn: false,
				location,
				includedInParent: false,
				bonded: false,
				...(weaponId ? { weaponId } : {}),
				children: []
			};
			if (cmd.parentId) {
				const parent = findNested(doc.gear, cmd.parentId, (x) => x.children);
				if (!parent) throw new CommandError('Unknown parent item.');
				parent.item.children.push(g);
			} else doc.gear.push(g);
			return;
		}
		case 'weapon':
			doc.weapons.push({
				...base,
				equipped: true,
				location,
				includedInParent: false,
				wirelessOn: false,
				...includedWeaponParts(node, ctx),
				clips: [],
				activeClip: 0
			});
			return;
		case 'armor':
			doc.armor.push({
				...base,
				rating,
				equipped: true,
				location,
				wirelessOn: false,
				mods: [],
				gear: []
			});
			return;
		case 'cyberware':
		case 'bioware': {
			const grades =
				ctx.rules.bundle.files[cmd.kind === 'bioware' ? 'bioware.xml' : 'cyberware.xml']?.grades;
			const grade = cmd.grade ?? 'Standard';
			if (!grades?.some((g) => g.name === grade)) throw new CommandError(`Unknown grade ${grade}.`);
			// Port of SelectCyberware: a grade an improvement disables cannot be picked.
			const improvements = collectImprovements(doc, ctx.rules).improvements;
			if (
				improvements.some(
					(i) =>
						i.type === (cmd.kind === 'bioware' ? 'DisableBiowareGrade' : 'DisableCyberwareGrade') &&
						i.improvedName &&
						grade.includes(i.improvedName)
				)
			)
				throw new CommandError(`${grade} is not available to this character.`);
			// Port of Character.cs: a DisableBioware improvement (Sensitive System) bars all bioware.
			if (
				cmd.kind === 'bioware' &&
				improvements.some((i) => i.type === 'DisableBioware' && i.enabled)
			)
				throw new CommandError('This character cannot have bioware.');
			const w: Cyberware = {
				...base,
				kind: cmd.kind === 'bioware' ? 'Bioware' : 'Cyberware',
				grade,
				rating,
				location: side,
				includedInParent: false,
				essenceDiscount: 0,
				prototypeTranshuman: false,
				wirelessOn: false,
				children: [],
				gear: []
			};
			if (cmd.parentId) {
				if (!wareParent) throw new CommandError('Unknown parent item.');
				wareParent.children.push({ ...w, grade: wareParent.grade });
			} else doc.cyberware.push(w);
			// Port of Cyberware.cs: Create (<addweapon>): the ware's weapons (claws, spurs, hand
			// razors) are added at no cost, with ParentID pointing at the ware.
			// CHUMMER: the addweapon rating attribute is not used; no cyberware in the data sets one.
			for (const add of childNodes(node, 'addweapon')) {
				const weaponRec = add.t ? ctx.rules.find('weapon', '', add.t.trim()) : undefined;
				if (weaponRec) doc.weapons.push({ ...includedWeapon(weaponRec, ctx), cyberwareId: w.id });
			}
			return;
		}
		case 'vehicle':
			doc.vehicles.push({
				...base,
				location,
				weapons: [],
				...vehicleBuiltIns(node, ctx),
				physicalCMFilled: 0,
				matrixCMFilled: 0
			});
			return;
		case 'accessory': {
			const w = findNested(doc.weapons, cmd.parentId ?? '', (x) => x.underbarrel)?.item;
			if (!w) throw new CommandError('Pick the weapon to fit it to.');
			if (!accessoryFits(w, node, ctx.rules))
				throw new CommandError(`${rec.name} does not fit ${w.name}.`);
			const options = accessoryMountOptions(w, node, ctx.rules);
			const mount = cmd.mount ?? options[0];
			if (!mount || !options.includes(mount))
				throw new CommandError(`${rec.name} has no free mount on ${w.name}.`);
			w.accessories.push({
				...base,
				mount: mount === 'None' ? undefined : mount,
				rating,
				equipped: true,
				includedInParent: false,
				wirelessOn: false,
				gear: []
			});
			return;
		}
		case 'armorMod': {
			// Capacity is checked with the build (overCapacity).
			const a = doc.armor.find((x) => x.id === cmd.parentId);
			if (!a) throw new CommandError('Pick the armor to fit it to.');
			a.mods.push({
				...base,
				rating,
				equipped: true,
				includedInParent: false,
				wirelessOn: false,
				gear: []
			});
			return;
		}
		case 'vehicleMod': {
			// Slots are checked with the build (overCapacity).
			const v = doc.vehicles.find((x) => x.id === cmd.parentId);
			if (!v) throw new CommandError('Pick the vehicle to fit it to.');
			v.mods.push({
				...base,
				rating: vehicleModRating(node, v, cmd.rating, rating, ctx),
				includedInParent: false,
				equipped: true,
				weapons: [],
				cyberware: []
			});
			return;
		}
		case 'lifestyleQuality': {
			const l = doc.lifestyles.find((x) => x.id === cmd.parentId);
			if (!l) throw new CommandError('Pick the lifestyle to add it to.');
			if (!lifestyleQualityAllowed(node, l.styleType))
				throw new CommandError(`${rec.name} needs an advanced lifestyle.`);
			l.qualities.push({ ...base, builtIn: false, free: false });
			// The advanced lifestyle form refuses qualities the lifestyle points cannot pay for.
			if (l.styleType !== 'Standard' && lifestylePoints(l, ctx.rules).totalLP < 0)
				throw new CommandError(`${rec.name} needs more lifestyle points than there are.`);
			return;
		}
		case 'lifestyle':
			doc.lifestyles.push({
				...base,
				name: cmd.extra || rec.name,
				extra: undefined,
				baseLifestyle: rec.name,
				months: 1,
				roommates: 0,
				percentage: 100,
				primaryTenant: true,
				splitCost: false,
				trustFund: false,
				styleType: 'Standard',
				comforts: 0,
				area: 0,
				security: 0,
				bonusLP: 0,
				qualities: []
			});
			return;
	}
}

export interface DocumentProblem {
	message: string;
}

/**
 * Hard rules every saved document must meet, whatever its build state: values within their limits
 * and items that exist in the ruleset. A document that breaks one is not saved.
 */
export function hardProblems(
	doc: Character,
	ctx: { rules: RulesIndex; improvements: readonly Improvement[]; sheet?: Sheet }
): string[] {
	const sheet = ctx.sheet ?? buildSheet(doc, ctx);
	const out: string[] = [];
	for (const a of [...sheet.attributes, ...sheet.specialAttributes]) {
		const c = doc.attributes[a.abbrev as AttributeName] ?? { base: 0, karma: 0 };
		const raw = a.totalMinimum + c.base + c.karma;
		if (raw > a.totalMaximum)
			out.push(`${a.abbrev} ${raw} is above its maximum of ${a.totalMaximum}.`);
	}
	for (const s of [...sheet.skills, ...sheet.knowledgeSkills]) {
		const choice =
			doc.skills.find((x) => x.name === s.name) ?? doc.knowledgeSkills.find((x) => x.id === s.id);
		const learned = (choice?.base ?? 0) + (choice?.karma ?? 0);
		const max = doc.created ? 12 : 6;
		if (learned > max + 1) out.push(`${s.name} is above rating ${max}.`);
	}
	return out;
}

/** The quality whose bonus selects a mentor spirit (selectmentorspirit) or paragon (selectparagon). */
function mentorQuality(doc: Character, rules: RulesIndex, handler: string) {
	return doc.qualities.find(
		(q) =>
			!!childNode(
				childNode(rules.find('quality', q.sourceId ?? '', q.name)?.node, 'bonus'),
				handler
			)
	);
}

/**
 * The weapon's free accessory mounts. Port of Weapon.cs: GetAccessoryMounts: its accessory mounts,
 * plus those its equipped accessories add, less those they use, then Internal and None. A weapon
 * with no mounts at all has only None.
 * CHUMMER: Chummer also takes the mounts of underbarrel weapons; this port does not store those.
 */
export function weaponAccessoryMounts(weapon: Weapon, rules: RulesIndex): Set<string> {
	const wnode = rules.find('weapon', weapon.sourceId, weapon.name)?.node;
	const slots = childNodes(childNode(wnode, 'accessorymounts'), 'mount').flatMap((m) =>
		m.t ? [m.t] : []
	);
	const accessories = weapon.accessories.filter((a) => a.equipped);
	const adds = accessories.map(
		(a) => textOf(rules.find('accessory', a.sourceId, a.name)?.node, 'addmount') ?? ''
	);
	if (!slots.length && adds.every((m) => !m)) return new Set(['None']);
	const count = new Map<string, number>();
	const bump = (m: string, d: number) => count.set(m, (count.get(m) ?? 0) + d);
	for (const m of slots) bump(m, 1);
	accessories.forEach((a, i) => {
		for (const m of adds[i]!.split('/').filter(Boolean)) bump(m, 1);
		if (a.mount && count.has(a.mount)) bump(a.mount, -1);
		if (a.extraMount && count.has(a.extraMount)) bump(a.extraMount, -1);
	});
	const free = new Set([...count].filter(([, n]) => n > 0).map(([m]) => m));
	free.add('Internal');
	free.add('None');
	return free;
}

/**
 * The mounts an accessory can go on: its own mounts (split on "/") that the weapon has free, then
 * "None". Port of SelectWeaponAccessory.UpdateGearInfo.
 */
export function accessoryMountOptions(
	weapon: Weapon,
	accessory: XmlNodeJson | undefined,
	rules: RulesIndex
): string[] {
	const free = weaponAccessoryMounts(weapon, rules);
	const own = (textOf(accessory, 'mount') ?? '').split('/').filter(Boolean);
	if (!own.includes('None')) own.push('None');
	return own.filter((m) => free.has(m));
}

/**
 * Whether an accessory fits a weapon: a free mount for it (and for its extra mount), and the
 * weapon details it requires or forbids. Port of Weapon.cs: CheckAccessoryRequirements; its
 * RequirementsMet call is made by addItem for every item.
 */
export function accessoryFits(
	weapon: Weapon,
	accessory: XmlNodeJson | undefined,
	rules: RulesIndex
): boolean {
	if (!accessory) return false;
	const mounts = [...weaponAccessoryMounts(weapon, rules)];
	const split = (s: string | undefined) => new Set((s ?? '').split('/').filter(Boolean));
	const possible = split(textOf(accessory, 'mount'));
	const extra = split(textOf(accessory, 'extramount'));
	let mountFound = possible.size === 0;
	let extraFound = extra.size === 0;
	if (!mountFound && !extraFound) {
		const same = possible.size === extra.size && [...possible].every((m) => extra.has(m));
		if (!same)
			for (const m of mounts) {
				if (possible.has(m)) {
					if (!extra.has(m)) mountFound = true;
				} else if (extra.has(m)) extraFound = true;
				if (mountFound && extraFound) break;
			}
		if (!mountFound || !extraFound)
			for (const m of mounts) {
				if (!mountFound && possible.has(m)) mountFound = true;
				else if (!extraFound && extra.has(m)) extraFound = true;
				if (mountFound && extraFound) break;
			}
	} else if (!mountFound) mountFound = mounts.some((m) => possible.has(m));
	else if (!extraFound) extraFound = mounts.some((m) => extra.has(m));
	if (!mountFound || !extraFound) return false;
	const wnode = rules.find('weapon', weapon.sourceId, weapon.name)?.node;
	const forbidden = childNode(childNode(accessory, 'forbidden'), 'weapondetails');
	if (forbidden && processFilterOperation(wnode, forbidden, false)) return false;
	const required = childNode(childNode(accessory, 'required'), 'weapondetails');
	return !required || processFilterOperation(wnode, required, false);
}
