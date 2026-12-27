// SPDX-License-Identifier: GPL-3.0-or-later
// Smart groups: sorts belongings into a few everyday groups by the category Chummer's data
// gives them, or by legality, location or whether they are equipped.
// Nothing is stored on the character, so new purchases and imports are grouped by themselves and
// the .chum5 export is unchanged. CHUMMER: only has the hand-made locations, which stay as they are.

export type GroupKind = 'gear' | 'weapon' | 'armor' | 'ware' | 'vehicle';
export type GroupMode = 'type' | 'legality' | 'location' | 'equipped';

interface TypeGroup {
	id: string;
	title: string;
	categories: string[];
}

/** Every gear group in the order shown, with the gear.xml categories that belong to it. */
const GEAR_GROUPS: TypeGroup[] = [
	{ id: 'medical', title: 'Medical', categories: ['Biotech'] },
	{
		id: 'drugs',
		title: 'Drugs and toxins',
		categories: ['Drugs', 'Custom Drugs', 'Drug Grades', 'BTLs', 'Toxins']
	},
	{ id: 'ammo', title: 'Ammo and explosives', categories: ['Ammunition', 'Explosives'] },
	{
		id: 'id',
		title: 'IDs, licenses and money',
		categories: ['ID/Credsticks', 'Currency']
	},
	{
		id: 'electronics',
		title: 'Commlinks and electronics',
		categories: [
			'Commlinks',
			'Cyberdecks',
			'Cyberterminals',
			'Rigger Command Consoles',
			'Commlink/Cyberdeck Form Factors',
			'Commlink Accessories',
			'Custom Cyberdeck Attributes',
			'Cyberdeck Modules',
			'Electronics Accessories',
			'Electronic Modification',
			'Electronic Parts',
			'Matrix Accessories',
			'Booster Chips',
			'Communications and Countermeasures',
			'RFID Tags',
			'PI-Tac'
		]
	},
	{
		id: 'software',
		title: 'Software and data',
		categories: [
			'Common Programs',
			'Hacking Programs',
			'Commlink Apps',
			'Autosofts',
			'Skillsofts',
			'Software',
			'Software Tweaks',
			'PI-Tac Programs',
			'Paydata'
		]
	},
	{
		id: 'senses',
		title: 'Vision, audio and sensors',
		categories: [
			'Vision Devices',
			'Vision Enhancements',
			'Audio Devices',
			'Audio Enhancements',
			'Sensors',
			'Sensor Functions',
			'Sensor Housings',
			'Reporter Gear'
		]
	},
	{
		id: 'infiltration',
		title: 'Break-in and disguise',
		categories: [
			'Breaking and Entering Gear',
			'Security Devices',
			'Grapple Gun',
			'Extraction Devices',
			'Disguises',
			'Tools of the Trade',
			'Tailored Perfume/Cologne'
		]
	},
	{
		id: 'magic',
		title: 'Magic',
		categories: [
			'Foci',
			'Formulae',
			'Magical Supplies',
			'Magical Compounds',
			'Magical Plants',
			'Alchemical Tools',
			// Spelled this way in gear.xml.
			'Alchemical Preperations',
			'Appearance Modification'
		]
	},
	{
		id: 'tools',
		title: 'Tools and survival',
		categories: ['Tools', 'Survival Gear', 'Chemicals', 'Nanogear', 'Armor Enhancements']
	},
	{
		id: 'everyday',
		title: 'Everyday items',
		categories: [
			'Entertainment',
			'Food',
			'Tir Tairngire Beverages',
			'Housewares',
			'Miscellany',
			'Metatype-Specific',
			'Musical Instruments',
			'Printing'
		]
	},
	{ id: 'services', title: 'Services and contracts', categories: ['Contracts/Upkeep', 'Services'] },
	{ id: 'animals', title: 'Animals', categories: ['Animals', 'Critter Gear'] }
];

/** Medicine that gear.xml files under another category, mostly from Bullets & Bandages p. 19. */
const MEDICINE = new Set([
	'Crash',
	'Cryo',
	'HemoSynth',
	'NanoScan',
	'Neostigmine',
	'Ondansetron',
	'Sugammadex',
	'Liquid Nutrients',
	'Normal Saline',
	'Critter Medkit'
]);

/** The same for the other lists: weapons.xml, armor.xml, vehicles.xml, cyberware.xml and bioware.xml. */
const TYPE_GROUPS: Record<GroupKind, TypeGroup[]> = {
	gear: GEAR_GROUPS,
	weapon: [
		{
			id: 'pistols',
			title: 'Pistols and tasers',
			categories: ['Tasers', 'Holdouts', 'Light Pistols', 'Heavy Pistols', 'Machine Pistols']
		},
		{
			id: 'long-guns',
			title: 'SMGs, rifles and shotguns',
			categories: [
				'Submachine Guns',
				'Assault Rifles',
				'Carbines',
				'Sporting Rifles',
				'Sniper Rifles',
				'Shotguns'
			]
		},
		{
			id: 'heavy',
			title: 'Heavy weapons',
			categories: [
				'Light Machine Guns',
				'Medium Machine Guns',
				'Heavy Machine Guns',
				'Assault Cannons',
				'Flamethrowers',
				'Laser Weapons',
				'Grenade Launchers',
				'Missile Launchers'
			]
		},
		{ id: 'bows', title: 'Bows and crossbows', categories: ['Bows', 'Crossbows'] },
		{
			id: 'special',
			title: 'Exotic and underbarrel',
			categories: ['Exotic Ranged Weapons', 'Underbarrel Weapons', 'Micro-Drone Weapons']
		},
		{
			id: 'melee',
			title: 'Melee weapons',
			categories: ['Blades', 'Clubs', 'Exotic Melee Weapons', 'Improvised Weapons']
		},
		// Weapons that come with a gear item, most of them grenades.
		{ id: 'grenades', title: 'Grenades and gadgets', categories: ['Gear'] },
		{
			id: 'body',
			title: 'Unarmed, implanted and natural',
			categories: ['Unarmed', 'Cyberweapon', 'Bio-Weapon', 'Quality']
		}
	],
	armor: [
		{ id: 'armor', title: 'Armor', categories: ['Armor'] },
		{ id: 'specialty', title: 'Specialty armor', categories: ['Specialty Armor'] },
		{
			id: 'clothing',
			title: 'Clothing',
			categories: ['Clothing', 'High-Fashion Armor Clothing', 'Cloaks']
		}
	],
	ware: [
		{
			id: 'head',
			title: 'Head, eyes and ears',
			categories: ['Headware', 'Eyeware', 'Earware']
		},
		{
			id: 'body',
			title: 'Bodyware',
			categories: ['Bodyware', 'Auto Injector Mods', 'Special Biodrone Cyberware', 'Cybersuite']
		},
		{
			id: 'limbs',
			title: 'Cyberlimbs',
			categories: ['Cyberlimb', 'Cyberlimb Enhancement', 'Cyberlimb Accessory']
		},
		{
			id: 'weapons',
			title: 'Implanted weapons',
			categories: ['Cyber Implant Weapon', 'Cyber Implant Weapon Accessory', 'Bio-Weapons']
		},
		{
			id: 'nano',
			title: 'Nanoware',
			categories: ['Hard Nanoware', 'Soft Nanoware', 'Nanocybernetics']
		},
		{
			id: 'bio',
			title: 'Bioware',
			categories: [
				'Basic',
				'Cultured',
				'Chemical Gland Modifications',
				'Orthoskin Upgrades',
				'Symbionts'
			]
		},
		{
			id: 'cosmetic',
			title: 'Cosmetic',
			categories: ['Cosmetic Enhancement', 'Cosmetic Bioware', 'Biosculpting']
		},
		{
			id: 'genetics',
			title: 'Genetic treatments',
			categories: [
				'Genetic Restoration',
				'Phenotype Adjustment',
				'Exotic Metagenetics',
				'Transgenics',
				'Environmental Microadaptation',
				'Immunization',
				'Transgenic Alteration',
				'Complimentary Genetics'
			]
		}
	],
	vehicle: [
		{
			id: 'drones',
			title: 'Drones',
			categories: [
				'Drones: Micro',
				'Drones: Mini',
				'Drones: Small',
				'Drones: Medium',
				'Drones: Large',
				'Drones: Huge',
				'Drones: Anthro',
				'Drones: Missile'
			]
		},
		{ id: 'ground', title: 'Bikes, cars and trucks', categories: ['Bikes', 'Cars', 'Trucks'] },
		{
			id: 'water',
			title: 'Boats and submarines',
			categories: ['Boats', 'Submarines', 'Hovercraft']
		},
		{
			id: 'air',
			title: 'Aircraft',
			categories: ['Fixed-Wing Aircraft', 'LTAV', 'Rotorcraft', 'VTOL/VSTOL']
		},
		{
			id: 'work',
			title: 'Work, police and military',
			categories: ['Municipal/Construction', 'Corpsec/Police/Military']
		}
	]
};

const OTHER = { id: 'other', title: 'Other' };
const byCategory = Object.fromEntries(
	Object.entries(TYPE_GROUPS).map(([kind, groups]) => [
		kind,
		new Map(groups.flatMap((g) => g.categories.map((c) => [c, g.id])))
	])
) as Record<GroupKind, Map<string, string>>;

export interface Groupable {
	name: string;
	category?: string;
	location?: string;
	legality?: 'R' | 'F';
	equipped?: boolean;
}

export interface ItemGroup<T> {
	id: string;
	title: string;
	items: T[];
}

/** The smart group an item belongs to; custom items and unknown categories go to `other`. */
export const typeGroup = (kind: GroupKind, it: Groupable): string =>
	kind === 'gear' && MEDICINE.has(it.name)
		? 'medical'
		: (byCategory[kind].get(it.category ?? '') ?? OTHER.id);

/** Items in the order of the groups; groups with nothing in them are left out. */
function pick<T>(
	items: readonly T[],
	of: (it: T) => string,
	order: { id: string; title: string }[]
): ItemGroup<T>[] {
	return order.flatMap(({ id, title }) => {
		const list = items.filter((it) => of(it) === id);
		return list.length ? [{ id, title, items: list }] : [];
	});
}

/** Ware and vehicles are never equipped, and ware is stored nowhere: those go by type instead. */
const modeOf = (kind: GroupKind, mode: GroupMode): GroupMode =>
	(mode === 'location' && kind === 'ware') ||
	(mode === 'equipped' && (kind === 'ware' || kind === 'vehicle'))
		? 'type'
		: mode;

export function groupItems<T extends Groupable>(
	kind: GroupKind,
	items: readonly T[],
	mode: GroupMode
): ItemGroup<T>[] {
	switch (modeOf(kind, mode)) {
		case 'legality':
			return pick(items, (it) => it.legality ?? 'legal', [
				{ id: 'legal', title: 'Legal' },
				{ id: 'R', title: 'Restricted' },
				{ id: 'F', title: 'Forbidden' }
			]);
		case 'equipped':
			return pick(items, (it) => (it.equipped === false ? 'off' : 'on'), [
				{ id: 'on', title: 'Equipped' },
				{ id: 'off', title: 'Not equipped' }
			]);
		case 'location': {
			const names = [...new Set(items.map((it) => it.location ?? ''))].sort((a, b) =>
				a === '' ? 1 : b === '' ? -1 : a.localeCompare(b)
			);
			return pick(
				items,
				(it) => it.location ?? '',
				names.map((n) => ({ id: n, title: n || 'No location' }))
			);
		}
		default:
			return pick(items, (it) => typeGroup(kind, it), [...TYPE_GROUPS[kind], OTHER]);
	}
}

/** A list longer than this is worth grouping; a shorter one is easier to read as it is. */
export const GROUP_OVER = 8;
