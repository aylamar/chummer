// SPDX-License-Identifier: GPL-3.0-or-later
// Which limit a roll most likely has. Chummer lists the limits and its dice roller ignores them, so
// this is not a port: it follows the Shadowrun 5e limit rules, and the player can change the answer.
import type { DerivedValues } from './derived.ts';

export type LimitName = 'Physical' | 'Mental' | 'Social' | 'Astral';

const BY_ATTRIBUTE: Record<string, LimitName> = {
	BOD: 'Physical',
	AGI: 'Physical',
	REA: 'Physical',
	STR: 'Physical',
	LOG: 'Mental',
	INT: 'Mental',
	WIL: 'Mental',
	CHA: 'Social'
};

/** Skills whose usual tests are Matrix actions, limited by a device attribute. */
const MATRIX = new Set(['Cybercombat', 'Electronic Warfare', 'Hacking']);

/**
 * The limit a skill test usually has, or a note saying where the limit comes from when the sheet
 * can't know it from the skill alone.
 */
export function skillLimit(skill: { name: string; attribute: string; category: string }): {
	limit?: LimitName;
	note?: string;
} {
	const { name, attribute, category } = skill;
	if (name === 'Gunnery' || (category === 'Combat Active' && name !== 'Unarmed Combat'))
		return { note: "The limit is the weapon's Accuracy. Rolling from the weapon fills it in." };
	if (category === 'Vehicle Active')
		return { note: "The limit is usually the vehicle's Handling." };
	if (MATRIX.has(name)) return { note: "The limit is usually one of your device's attributes." };
	if (attribute === 'MAG') return { note: 'The limit is usually the Force.' };
	if (attribute === 'RES') return { note: 'The limit is usually the Level.' };
	if (category === 'Magical Active') return { limit: 'Astral' };
	return { limit: BY_ATTRIBUTE[attribute] };
}

/** The character's own limits, by name. Limits of 0 or less are left out. */
export function sheetLimits(
	d: Pick<DerivedValues, 'limitPhysical' | 'limitMental' | 'limitSocial' | 'limitAstral'>,
	astral: boolean
): { name: LimitName; value: number }[] {
	const all: { name: LimitName; value: number }[] = [
		{ name: 'Physical', value: d.limitPhysical },
		{ name: 'Mental', value: d.limitMental },
		{ name: 'Social', value: d.limitSocial }
	];
	if (astral) all.push({ name: 'Astral', value: d.limitAstral });
	return all.filter((l) => l.value > 0);
}
