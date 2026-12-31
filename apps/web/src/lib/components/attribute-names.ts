// SPDX-License-Identifier: GPL-3.0-or-later
export const ATTRIBUTE_NAMES: Record<string, string> = {
	BOD: 'Body',
	AGI: 'Agility',
	REA: 'Reaction',
	STR: 'Strength',
	CHA: 'Charisma',
	INT: 'Intuition',
	LOG: 'Logic',
	WIL: 'Willpower',
	EDG: 'Edge',
	MAG: 'Magic',
	MAGAdept: 'Magic (adept)',
	RES: 'Resonance',
	DEP: 'Depth'
};

/** A line of a sum, with an attribute written out: "Reaction" for "REA". */
export const partName = (label: string) =>
	Object.hasOwn(ATTRIBUTE_NAMES, label) ? ATTRIBUTE_NAMES[label] : label;
