// SPDX-License-Identifier: GPL-3.0-or-later
// Which gear is used up, so that the sheet can offer to use it. Chummer's data does not say, so this
// goes by category and name. Ammunition is left out: weapons load and fire it.

/** Categories of gear.xml in which everything is used up. */
const CATEGORIES = new Set([
	'Drugs',
	'BTLs',
	'Toxins',
	'Food',
	'Tir Tairngire Beverages',
	'Magical Compounds',
	'Magical Plants',
	// Spelled this way in gear.xml.
	'Alchemical Preperations',
	'Tailored Perfume/Cologne'
]);

/** The start of a name, for things in categories that also hold what lasts. */
const STARTS =
	/^((Mini|Micro)?grenade|Torpedo Grenade|Rocket|Missile|Micro-Torpedo):|^(Slap Patch|Restraints?, Plastic\b|Light Stick|Magnesium Torch|Micro Flares|Matches|Miniwelder Fuel|Cigar\b|Pack of Cigarettes|Cold Medicine|Chewing Gum|Betel Nut Gum|Roll of |Tube of |Can of |House Paint|Gasoline|Disposable|C-Squared|Glue Solvent|Thermite Burning Bar|Catalyst Stick|Hold-Fast Adhesive|Ultra-Glide|Atomizer Cartridge|HemostatiX|Litre of Milk|Several Days|Extra Compressed|Universal Sealant|Smart Corrosives|Nantidotes|Tool Cleanser|Aqua |Astral Powder|Orichalcum$|Pet Treats|Pet Food|Baby Food)/i;
/** The same for a word anywhere in the name. */
const HAS = /\b(Supplies|Reagents|per dram|Lodge Materials|Circle Materials|Binding Materials)\b/i;
/** Explosives themselves, not what sets them off or holds them. */
const EXPLOSIVE =
	/Explosive|Dynamite|Nitroglycerin|TNT|Ammonium Nitrate|ANFO|Cord|Charge|Detonator|Fuse/i;

export const isConsumable = (it: { name: string; category?: string }): boolean =>
	CATEGORIES.has(it.category ?? '') ||
	(it.category === 'Explosives' && EXPLOSIVE.test(it.name)) ||
	STARTS.test(it.name) ||
	HAS.test(it.name);
