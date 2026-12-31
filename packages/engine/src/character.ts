// SPDX-License-Identifier: GPL-3.0-or-later
// The character document: the JSON stored for each character. It mirrors the .chum5 layout in
// camelCase (see Chummer/Backend/Characters/Character.cs: Save) but keeps only choices. Every total
// (attribute values, pools, essence, karma and nuyen balances) is recomputed by the engine.
import { z } from 'zod';

export const CHARACTER_SCHEMA_VERSION = 1;

const int = z.number().int();
const str = z.string();
const optStr = z.string().optional();

/** Raw XML of an item, kept from an import when the ruleset has no matching record. */
export const xmlNode: z.ZodType<XmlNode> = z.lazy(() =>
	z.object({
		n: str,
		a: z.record(str, str).optional(),
		t: optStr,
		c: z.array(xmlNode).optional()
	})
);
export interface XmlNode {
	n: string;
	a?: Record<string, string>;
	t?: string;
	c?: XmlNode[];
}

/** Fields every item has. */
const itemFields = {
	/** Instance id, unique within the character. */
	id: str,
	/** GUID of the data record (Chummer's sourceid); '' for custom items. */
	sourceId: z.string().default(''),
	/** Name when the item was added, shown if the record is missing from the ruleset. */
	name: str,
	category: optStr,
	/** The choice made when adding the item, e.g. the skill for Aptitude. */
	extra: optStr,
	/** Answers to the bonus's select prompts (selectskill, selectattribute...), keyed by prompt. */
	choices: z.record(str, str).optional(),
	source: optStr,
	page: optStr,
	notes: optStr,
	/** Imported XML for items the ruleset does not know; never dropped. */
	snapshot: xmlNode.optional(),
	/** The price picked for an item whose record costs Variable(min-max), as Chummer saves it. */
	cost: optStr,
	/** Instance id of the item whose bonus brought this one along. */
	addedBy: optStr,
	/** Bought with a black market discount: 10% off (ICanBlackMarketDiscount.DiscountCost). */
	discounted: z.boolean().optional(),
	/** Paid from a stolen gear allowance (IHasStolenProperty.Stolen). */
	stolen: z.boolean().optional()
};

export const quality = z.object({
	...itemFields,
	type: z.enum(['Positive', 'Negative', 'LifeModule']).default('Positive'),
	/** Where the quality came from: selected, metatype, metatype removed, life module and so on. */
	origin: z.string().default('Selected'),
	/** Leveled qualities are stored once per level, like Chummer does. */
	contributesToLimit: z.boolean().default(true),
	contributesToBP: z.boolean().default(true),
	free: z.boolean().default(false),
	/** Life modules: the stage, e.g. Nationality. */
	stage: optStr,
	/** Instance id of the item (a life module) whose bonus added this quality. */
	addedBy: optStr
});

export interface Gear {
	id: string;
	sourceId: string;
	name: string;
	category?: string;
	extra?: string;
	choices?: Record<string, string>;
	source?: string;
	page?: string;
	notes?: string;
	snapshot?: XmlNode;
	/** The price picked for a Variable(min-max) cost. */
	cost?: string;
	discounted?: boolean;
	stolen?: boolean;
	rating: number;
	qty: number;
	equipped: boolean;
	wirelessOn: boolean;
	location?: string;
	/** True for gear that came with its parent and costs nothing extra. */
	includedInParent: boolean;
	/** Bonded foci and similar. */
	bonded: boolean;
	/** The weapon a weapon focus is part of. Without it, the first weapon that `extra` names. */
	weaponId?: string;
	/** The item that granted this gear (<addgear>); it goes when that item does. */
	addedBy?: string;
	/** A cyberdeck's attributes after swaps; otherwise they come from the record. */
	matrixAttributes?: { attack: string; sleaze: string; dataProcessing: string; firewall: string };
	/** The matrix attribute the Overclocker quality raises. */
	overclocked?: string;
	matrixCMFilled?: number;
	/** The commlink or deck that counts for matrix initiative. */
	activeCommlink?: boolean;
	/** An A.I.'s home node. */
	homeNode?: boolean;
	children: Gear[];
}
export const gear: z.ZodType<Gear, unknown> = z.lazy(() =>
	z.object({
		...itemFields,
		rating: int.default(0),
		qty: z.number().default(1),
		equipped: z.boolean().default(true),
		wirelessOn: z.boolean().default(false),
		location: optStr,
		includedInParent: z.boolean().default(false),
		bonded: z.boolean().default(false),
		weaponId: optStr,
		addedBy: optStr,
		matrixAttributes: z
			.object({
				attack: z.string().max(100),
				sleaze: z.string().max(100),
				dataProcessing: z.string().max(100),
				firewall: z.string().max(100)
			})
			.optional(),
		overclocked: optStr,
		matrixCMFilled: int.optional(),
		activeCommlink: z.boolean().optional(),
		homeNode: z.boolean().optional(),
		children: z.array(gear).default([])
	})
) as unknown as z.ZodType<Gear, unknown>;

export interface Cyberware {
	id: string;
	sourceId: string;
	name: string;
	category?: string;
	extra?: string;
	choices?: Record<string, string>;
	source?: string;
	page?: string;
	notes?: string;
	snapshot?: XmlNode;
	/** The price picked for a Variable(min-max) cost. */
	cost?: string;
	discounted?: boolean;
	stolen?: boolean;
	kind: 'Cyberware' | 'Bioware';
	grade: string;
	rating: number;
	/** Limb side (Left/Right) for limbs and their parts. */
	location?: string;
	/** True when it came with its parent (a cyberlimb's built-in parts). */
	includedInParent: boolean;
	/** Essence discount from qualities or prototype transhuman, as a fraction 0..1. */
	essenceDiscount: number;
	/** The item whose bonus brought it along; it goes when that item does. */
	addedBy?: string;
	/** Bought with Prototype Transhuman essence. */
	prototypeTranshuman: boolean;
	/** Customised limb attributes (STR and AGI points bought for a cyberlimb). */
	limbStrength?: number;
	limbAgility?: number;
	wirelessOn: boolean;
	children: Cyberware[];
	gear: Gear[];
}
export const cyberware: z.ZodType<Cyberware, unknown> = z.lazy(() =>
	z.object({
		...itemFields,
		kind: z.enum(['Cyberware', 'Bioware']).default('Cyberware'),
		grade: z.string().default('Standard'),
		rating: int.default(0),
		location: optStr,
		includedInParent: z.boolean().default(false),
		essenceDiscount: z.number().default(0),
		prototypeTranshuman: z.boolean().default(false),
		limbStrength: int.optional(),
		limbAgility: int.optional(),
		wirelessOn: z.boolean().default(false),
		children: z.array(cyberware).default([]),
		gear: z.array(gear).default([])
	})
) as unknown as z.ZodType<Cyberware, unknown>;

export const weaponAccessory = z.object({
	...itemFields,
	mount: optStr,
	extraMount: optStr,
	rating: int.default(0),
	equipped: z.boolean().default(true),
	includedInParent: z.boolean().default(false),
	wirelessOn: z.boolean().default(false),
	gear: z.array(gear).default([])
});

/** Weapon fields Weapon.Load takes from the save rather than the record. */
export const SAVED_WEAPON_FIELDS = ['spec', 'spec2', 'accuracy'] as const;
export type SavedWeaponField = (typeof SAVED_WEAPON_FIELDS)[number];

export interface Weapon {
	id: string;
	sourceId: string;
	name: string;
	category?: string;
	extra?: string;
	choices?: Record<string, string>;
	source?: string;
	page?: string;
	notes?: string;
	snapshot?: XmlNode;
	/** The price picked for a Variable(min-max) cost. */
	cost?: string;
	discounted?: boolean;
	stolen?: boolean;
	equipped: boolean;
	location?: string;
	/** Name of the active firing mode / ammo, for the sheet. */
	activeAmmo?: string;
	includedInParent: boolean;
	/**
	 * Weapon.ParentID for a cyberware weapon (Weapon.Cyberware): the cyberware it is part of,
	 * whose cyberlimb STR and AGI it uses.
	 */
	cyberwareId?: string;
	/** Saved fields that differ from the record's (Weapon.Load). */
	saved?: Partial<Record<SavedWeaponField, string>>;
	wirelessOn: boolean;
	accessories: z.infer<typeof weaponAccessory>[];
	underbarrel: Weapon[];
	/**
	 * Port of Clip.cs: the weapon's clips. Loaded rounds are a gear item taken out of the
	 * character's ammunition; `rounds` is how many are left.
	 */
	clips: WeaponClip[];
	/** Index of the clip in use. */
	activeClip: number;
}

export interface WeaponClip {
	ammo?: Gear;
	rounds: number;
}
export const weapon: z.ZodType<Weapon, unknown> = z.lazy(() =>
	z.object({
		...itemFields,
		equipped: z.boolean().default(true),
		location: optStr,
		activeAmmo: optStr,
		includedInParent: z.boolean().default(false),
		cyberwareId: optStr,
		/**
		 * Fields Weapon.Load reads from the save, never from the record again (<spec>, <spec2>,
		 * <accuracy>), where the save differs from the record.
		 */
		saved: z.partialRecord(z.enum(SAVED_WEAPON_FIELDS), z.string()).optional(),
		wirelessOn: z.boolean().default(false),
		accessories: z.array(weaponAccessory).default([]),
		underbarrel: z.array(weapon).default([]),
		clips: z.array(z.object({ ammo: gear.optional(), rounds: int.default(0) })).default([]),
		activeClip: int.default(0)
	})
) as unknown as z.ZodType<Weapon, unknown>;

export const armorMod = z.object({
	...itemFields,
	rating: int.default(0),
	equipped: z.boolean().default(true),
	includedInParent: z.boolean().default(false),
	wirelessOn: z.boolean().default(false),
	gear: z.array(gear).default([])
});

export const armor = z.object({
	...itemFields,
	rating: int.default(0),
	equipped: z.boolean().default(true),
	location: optStr,
	wirelessOn: z.boolean().default(false),
	mods: z.array(armorMod).default([]),
	gear: z.array(gear).default([])
});

export const vehicleMod = z.object({
	...itemFields,
	rating: int.default(0),
	includedInParent: z.boolean().default(false),
	equipped: z.boolean().default(true),
	weapons: z.array(weapon).default([]),
	/** Drone limbs and similar ware fitted through the mod. */
	cyberware: z.array(cyberware).default([])
});

export const weaponMount = z.object({
	...itemFields,
	includedInParent: z.boolean().default(false),
	/** Options chosen for the mount: visibility, flexibility, control. */
	options: z.array(z.object({ sourceId: z.string().default(''), name: str })).default([]),
	weapons: z.array(weapon).default([]),
	mods: z.array(vehicleMod).default([])
});

export const vehicle = z.object({
	...itemFields,
	location: optStr,
	mods: z.array(vehicleMod).default([]),
	weaponMounts: z.array(weaponMount).default([]),
	weapons: z.array(weapon).default([]),
	gear: z.array(gear).default([]),
	physicalCMFilled: int.default(0),
	matrixCMFilled: int.default(0)
});

export const skill = z.object({
	/** Skill GUID from skills.xml (Chummer's suid). */
	sourceId: str,
	name: str,
	/** The record from the ruleset the character came from, when its ruleset has none. */
	snapshot: xmlNode.optional(),
	base: int.default(0),
	karma: int.default(0),
	/** Port of Skill.BuyWithKarma: specializations are bought with karma, not skill points. */
	buyWithKarma: z.boolean().optional(),
	specializations: z
		.array(
			z.object({
				name: str,
				free: z.boolean().default(false),
				expertise: z.boolean().default(false)
			})
		)
		.default([])
});

export const knowledgeSkill = z.object({
	id: str,
	sourceId: z.string().default(''),
	name: str,
	/** Knowledge skill category: Academic, Interest, Language, Professional, Street. */
	type: str,
	base: int.default(0),
	karma: int.default(0),
	/** Native language. */
	native: z.boolean().default(false),
	/** Port of Skill.BuyWithKarma: specializations are bought with karma, not knowledge points. */
	buyWithKarma: z.boolean().optional(),
	specializations: z
		.array(
			z.object({
				name: str,
				free: z.boolean().default(false),
				expertise: z.boolean().default(false)
			})
		)
		.default([])
});

export const skillGroup = z.object({ name: str, base: int.default(0), karma: int.default(0) });

export const spell = z.object({
	...itemFields,
	limited: z.boolean().default(false),
	extended: z.boolean().default(false),
	alchemical: z.boolean().default(false),
	freeBonus: z.boolean().default(false),
	grade: int.default(0)
});

export const power = z.object({
	...itemFields,
	rating: int.default(1),
	/** Levels gained for free from qualities or foci are derived; these are bought levels. */
	discountedAdeptWay: z.boolean().default(false),
	discountedGeas: z.boolean().default(false)
});

export const complexForm = z.object({ ...itemFields, grade: int.default(0) });
export const aiProgram = z.object({
	...itemFields,
	/** Granted (by the metatype or an item): costs no karma. */
	free: z.boolean().default(false)
});
export const critterPower = z.object({
	...itemFields,
	rating: int.default(0),
	/** Free (from the metatype) or bought. */
	free: z.boolean().default(false),
	grade: int.default(0)
});

export const martialArt = z.object({
	...itemFields,
	free: z.boolean().default(false),
	techniques: z.array(z.object({ ...itemFields })).default([])
});

export const metamagic = z.object({
	...itemFields,
	/** Echo for technomancers, metamagic for the awakened. */
	kind: z.enum(['Metamagic', 'Echo']).default('Metamagic'),
	grade: int.default(0),
	paidWithKarma: z.boolean().default(false)
});

export const art = z.object({ ...itemFields, grade: int.default(0) });
export const enhancement = z.object({ ...itemFields, grade: int.default(0) });

export const initiationGrade = z.object({
	id: str,
	grade: int,
	/** Submersion for technomancers. */
	technomancer: z.boolean().default(false),
	group: z.boolean().default(false),
	ordeal: z.boolean().default(false),
	schooling: z.boolean().default(false)
});

export const contact = z.object({
	id: str,
	name: z.string().default(''),
	role: z.string().default(''),
	location: z.string().default(''),
	connection: int.default(1),
	loyalty: int.default(1),
	type: z.enum(['Contact', 'Enemy', 'Pet']).default('Contact'),
	group: z.boolean().default(false),
	family: z.boolean().default(false),
	blackmail: z.boolean().default(false),
	free: z.boolean().default(false),
	notes: optStr,
	/** Another character in the app that plays this contact (Chummer's linked character file). */
	linkedCharacter: optStr,
	/**
	 * The contact of a campaign that this is. The app keeps the name, role, location, connection, group
	 * and `about` the same as there; the rest is the character's own.
	 */
	campaignContact: optStr,
	/** What the GM says about a campaign's contact. */
	about: optStr
});

export const spirit = z.object({
	id: str,
	/** Spirit or sprite type, e.g. "Spirit of Fire". */
	name: str,
	crittername: optStr,
	kind: z.enum(['Spirit', 'Sprite']).default('Spirit'),
	force: int.default(1),
	services: int.default(0),
	bound: z.boolean().default(true),
	fettered: z.boolean().default(false),
	/** The optional powers picked for it. Chummer has no place for them in its files. */
	optionalPowers: z.array(z.string()).optional(),
	notes: optStr,
	/** Another character in the app that plays this spirit (Chummer's linked character file). */
	linkedCharacter: optStr
});

export const lifestyle = z.object({
	...itemFields,
	/** The base lifestyle, e.g. "Middle". */
	baseLifestyle: z.string().default(''),
	months: int.default(1),
	/** Roommates share the cost. */
	roommates: int.default(0),
	percentage: z.number().default(100),
	primaryTenant: z.boolean().default(true),
	/** Roommates pay their share of the cost. */
	splitCost: z.boolean().default(false),
	/** Paid by a trust fund: the lifestyle itself costs nothing. */
	trustFund: z.boolean().default(false),
	/** Port of Lifestyle.StyleType: advanced lifestyles buy comforts, area and security points. */
	styleType: z.enum(['Standard', 'Advanced', 'BoltHole', 'Safehouse']).default('Standard'),
	/** Points bought above the base lifestyle's minimum (Lifestyle.Comforts, Area, Security). */
	comforts: int.default(0),
	area: int.default(0),
	security: int.default(0),
	/** Extra lifestyle points, for lifestyles that allow them (Traveler). */
	bonusLP: int.default(0),
	qualities: z
		.array(
			z.object({
				...itemFields,
				/** Came with the lifestyle: costs nothing and changes nothing. */
				builtIn: z.boolean().default(false),
				free: z.boolean().default(false)
			})
		)
		.default([])
});

export const drug = z.object({
	...itemFields,
	qty: z.number().default(1),
	grade: z.string().default('Standard'),
	/** A dose has been taken: the drug's effects apply (Chummer's improvement group for it). */
	active: z.boolean().default(false),
	components: z.array(z.object({ ...itemFields, level: int.default(0) })).default([])
});

export const focus = z.object({
	/** Gear instance id of the bonded focus. */
	gearId: str,
	/** What it is bound to: a spell, power or skill name. */
	target: z.string().default('')
});

export const stackedFocus = z.object({
	id: str,
	/** The "Stacked Focus" gear item that stands for the stack in the gear list. */
	gearId: str,
	bonded: z.boolean().default(false),
	/** Ids of the stacked foci (as Chummer saves them). */
	gearIds: z.array(str).default([]),
	/** The stacked foci themselves: stacking takes them out of the gear list. */
	gear: z.array(gear).default([])
});

export const tradition = z.object({
	sourceId: z.string().default(''),
	name: str,
	/** Custom traditions pick their own drain attributes and spirits. */
	drain: optStr,
	spirits: z
		.object({
			combat: optStr,
			detection: optStr,
			health: optStr,
			illusion: optStr,
			manipulation: optStr
		})
		.default({}),
	/** Resonance stream for technomancers. */
	stream: z.boolean().default(false)
});

export const expense = z.object({
	date: str,
	amount: z.number(),
	reason: z.string().default(''),
	type: z.enum(['Karma', 'Nuyen']),
	/** Refunds do not count toward karma earned. */
	refund: z.boolean().default(false),
	/** Spent karma that counts toward karma earned (a karma and nuyen exchange in Chummer). */
	forceCareerVisible: z.boolean().optional(),
	/** What to undo when the entry is reversed, e.g. raising a skill. */
	undo: z.object({ kind: str, objectId: str, extra: optStr, qty: z.number().optional() }).optional()
});

/** Something the character may buy later: what the buy command takes, and whether it is ticked. */
export const wish = z.object({
	id: str,
	/** A kind of item bought with nuyen (WISH_KINDS). */
	kind: str,
	name: str,
	sourceId: z.string().default(''),
	extra: optStr,
	rating: int.optional(),
	grade: optStr,
	qty: int.optional(),
	/** The item it is fitted to: one the character has, or another wish. */
	parentId: optStr,
	discounted: z.boolean().optional(),
	stolen: z.boolean().optional(),
	free: z.boolean().optional(),
	markup: z.number().optional(),
	/** Counted in the plan's totals and bought with it. */
	planned: z.boolean().default(true)
});

/** Custom improvements a user added by hand; they count as choices. */
export const customImprovement = z.object({
	id: str,
	type: str,
	improvedName: z.string().default(''),
	value: z.number().default(0),
	min: int.default(0),
	max: int.default(0),
	augmented: z.number().default(0),
	augmentedMax: int.default(0),
	rating: int.default(1),
	uniqueName: optStr,
	condition: optStr,
	group: optStr,
	name: z.string().default(''),
	enabled: z.boolean().default(true),
	notes: optStr
});

/** Port of Uniques/LimitModifier.cs: a named, often conditional, bonus to one limit. */
export const LIMITS = ['Physical', 'Mental', 'Social', 'Astral'] as const;
export const limitModifier = z.object({
	id: str,
	name: str,
	limit: z.enum(LIMITS),
	bonus: int.default(0),
	condition: z.string().default(''),
	notes: optStr
});

/** Port of Uniques/SustainedObject.cs: something the character keeps running. */
export const SUSTAINED_KINDS = ['Spell', 'ComplexForm', 'CritterPower'] as const;
export const sustainedObject = z.object({
	id: str,
	kind: z.enum(SUSTAINED_KINDS),
	/** Instance id of the spell, complex form or critter power. */
	objectId: str,
	force: int.default(1),
	netHits: int.default(0),
	/** Sustained by the character, not a focus or spirit: costs dice. */
	self: z.boolean().default(true)
});

export const BUILD_METHODS = ['Priority', 'SumtoTen', 'Karma', 'LifeModule'] as const;
export const ATTRIBUTE_NAMES = [
	'BOD',
	'AGI',
	'REA',
	'STR',
	'CHA',
	'INT',
	'LOG',
	'WIL',
	'EDG',
	'MAG',
	'MAGAdept',
	'RES',
	'DEP',
	'ESS'
] as const;
export type AttributeName = (typeof ATTRIBUTE_NAMES)[number];

/** Points bought in an attribute: base (priority or sum-to-ten points) and karma. */
export const attributeChoice = z.object({
	base: int.default(0),
	karma: int.default(0),
	/**
	 * The metatype minimum Chummer saved for MAG, MAGAdept, RES or DEP. Attribute.Load reads
	 * <metatypemin> and keeps it until the metatype or talent sets it again
	 * (SelectMetatypePriority), so a character without Resonance keeps the 0 it was saved with.
	 */
	metatypeMin: int.optional()
});

export const character = z.object({
	schemaVersion: z.literal(CHARACTER_SCHEMA_VERSION),
	/** Character settings (gameplay option), by Chummer settings file or name. */
	settings: z.string().default('default.xml'),
	/** House rules: single settings changed from the gameplay option, by HOUSE_RULES key. */
	houseRules: z.record(z.string(), z.union([z.number(), z.boolean(), z.string()])).default({}),
	buildMethod: z.enum(BUILD_METHODS),
	/** Career mode once creation is finished. */
	/**
	 * Essence when the character gained MAG, RES or DEP (Character.EssenceAtSpecialStart), which sets
	 * how far Essence loss lowers their minimum. Unset means the metatype's maximum Essence.
	 */
	essenceAtSpecialStart: z.number().optional(),
	created: z.boolean().default(false),

	identity: z
		.object({
			name: z.string().default(''),
			alias: z.string().default(''),
			playerName: z.string().default(''),
			sex: z.string().default(''),
			age: z.string().default(''),
			eyes: z.string().default(''),
			hair: z.string().default(''),
			skin: z.string().default(''),
			height: z.string().default(''),
			weight: z.string().default(''),
			description: z.string().default(''),
			background: z.string().default(''),
			concept: z.string().default(''),
			notes: z.string().default(''),
			gameNotes: z.string().default(''),
			primaryArm: z.string().default('Right')
		})
		.default({
			name: '',
			alias: '',
			playerName: '',
			sex: '',
			age: '',
			eyes: '',
			hair: '',
			skin: '',
			height: '',
			weight: '',
			description: '',
			background: '',
			concept: '',
			notes: '',
			gameNotes: '',
			primaryArm: 'Right'
		}),

	metatype: z.object({
		sourceId: z.string().default(''),
		name: str,
		category: z.string().default('Metahuman'),
		/** The record from the ruleset the character came from, when its ruleset has none. */
		snapshot: xmlNode.optional(),
		metavariant: z.object({ sourceId: z.string().default(''), name: str }).optional()
	}),

	/** Priority and SumtoTen choices. */
	priorities: z
		.object({
			metatype: optStr,
			attributes: optStr,
			special: optStr,
			skills: optStr,
			resources: optStr,
			/** Talent picked in the special priority, e.g. "Mystic Adept". */
			talent: optStr,
			/** Skills picked for the talent's free skills. */
			talentSkills: z.array(str).default([])
		})
		.optional(),
	sumToTen: int.default(10),
	/** Starting karma for the build. */
	buildKarma: int.default(25),
	/** Nuyen bought with karma during creation. */
	nuyenBP: int.default(0),
	/** Mystic adept power points bought with Magic. */
	magSplitAdept: int.default(0),

	attributes: z.partialRecord(z.enum(ATTRIBUTE_NAMES), attributeChoice).default({}),
	/** Which special attributes the character has: set by qualities and priorities. */
	magEnabled: z.boolean().default(false),
	resEnabled: z.boolean().default(false),
	depEnabled: z.boolean().default(false),
	adept: z.boolean().default(false),
	magician: z.boolean().default(false),
	technomancer: z.boolean().default(false),
	ai: z.boolean().default(false),
	critter: z.boolean().default(false),

	skills: z.array(skill).default([]),
	skillGroups: z.array(skillGroup).default([]),
	knowledgeSkills: z.array(knowledgeSkill).default([]),

	qualities: z.array(quality).default([]),
	contacts: z.array(contact).default([]),
	spells: z.array(spell).default([]),
	powers: z.array(power).default([]),
	complexForms: z.array(complexForm).default([]),
	aiPrograms: z.array(aiProgram).default([]),
	critterPowers: z.array(critterPower).default([]),
	martialArts: z.array(martialArt).default([]),
	metamagics: z.array(metamagic).default([]),
	arts: z.array(art).default([]),
	enhancements: z.array(enhancement).default([]),
	initiationGrades: z.array(initiationGrade).default([]),
	spirits: z.array(spirit).default([]),
	foci: z.array(focus).default([]),
	stackedFoci: z.array(stackedFocus).default([]),
	tradition: tradition.optional(),
	mentorSpirits: z.array(z.object({ ...itemFields })).default([]),

	armor: z.array(armor).default([]),
	weapons: z.array(weapon).default([]),
	cyberware: z.array(cyberware).default([]),
	gear: z.array(gear).default([]),
	vehicles: z.array(vehicle).default([]),
	lifestyles: z.array(lifestyle).default([]),
	drugs: z.array(drug).default([]),
	/** What the character wants to buy, in the order it was added: a wish comes after its parent. */
	wishlist: z.array(wish).default([]),
	/** Named locations items can be filed under. */
	locations: z
		.object({
			gear: z.array(str).default([]),
			armor: z.array(str).default([]),
			weapons: z.array(str).default([]),
			vehicles: z.array(str).default([])
		})
		.default({ gear: [], armor: [], weapons: [], vehicles: [] }),

	customImprovements: z.array(customImprovement).default([]),
	/** Limit modifiers the user added by hand (Chummer's LimitModifier with candelete). */
	limitModifiers: z.array(limitModifier).default([]),
	/** Spells, complex forms and critter powers being sustained. */
	sustained: z.array(sustainedObject).default([]),
	expenses: z.array(expense).default([]),
	calendar: z
		.array(z.object({ id: str, year: int, month: int, week: int, notes: z.string().default('') }))
		.default([]),

	/** Damage taken, so the sheet can track it. */
	condition: z
		.object({
			physical: int.default(0),
			stun: int.default(0),
			/** Edge points spent; they come back at the end of a session or with a long rest. */
			edge: int.default(0)
		})
		.default({ physical: 0, stun: 0, edge: 0 }),
	/** With Creature of Comfort: the lifestyle it puts up with, while that is below what it needs. */
	stayingAt: optStr,
	streetCred: int.default(0),
	notoriety: int.default(0),
	publicAwareness: int.default(0),
	burntStreetCred: int.default(0),
	/**
	 * Edge burned below the metatype's minimum, once no bought points are left to lose. Chummer saves
	 * it as an improvement (ImprovementSource.BurnedEdge).
	 */
	burnedEdge: int.default(0),

	/** Books and custom data the character was made with (Chummer's sources list). */
	sources: z.array(str).default([])
});

export type Character = z.infer<typeof character>;
export type CharacterInput = z.input<typeof character>;

/** Parse and fill in defaults. Throws a ZodError for an invalid document. */
export const parseCharacter = (doc: unknown): Character => character.parse(doc);

/** A new, empty character document. */
export function newCharacter(
	input: Pick<CharacterInput, 'buildMethod' | 'metatype'> & Partial<CharacterInput>
): Character {
	return character.parse({ schemaVersion: CHARACTER_SCHEMA_VERSION, ...input });
}
