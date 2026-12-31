// SPDX-License-Identifier: GPL-3.0-or-later
// Casting a spell at a Force: its limit, damage, reach and what the target rolls. Chummer has no
// spellcasting rolls, so the numbers are from the core rulebook (SR5 p. 281 to 294 and 316).
import type { SheetSpell } from '@chummer/engine';
import type { RollRequest } from '#lib/components/sheet/dice-context.ts';
import { addDamage, isDirect, netHitDamage, type Preset } from './attack.ts';
import { focusPresets, MAGIC, TROUBLE } from './play.ts';

type Spell = Pick<
	SheetSpell,
	'name' | 'category' | 'descriptors' | 'damage' | 'range' | 'type' | 'pool' | 'breakdown' | 'foci'
>;

const words = (s: Spell) => s.descriptors.split(',').map((x) => x.trim());
const has = (s: Spell, word: string) => words(s).includes(word);

/** The damage code: Physical or Stun, with what a bonus adds in front. None without damage. */
const damageCode = (s: Spell) =>
	s.category === 'Combat' ? /^(\d*)([PS])/.exec(s.damage) : undefined;

/** How far the spell reaches: the radius of an area, or the range of a detection spell. */
export function reachOf(s: Spell, force: number, magic: number): string | undefined {
	const extended = has(s, 'Extended Area');
	if (s.category === 'Detection' && (extended || has(s, 'Area') || has(s, 'Directional')))
		return `It senses up to ${force * magic * (extended ? 10 : 1)} m away`;
	return has(s, 'Area') || /\(A\)/.test(s.range)
		? `It fills a sphere with a radius of ${force} m`
		: undefined;
}

/** What the target rolls against it, where the category says. */
export function resistedBy(s: Spell): string | undefined {
	const physical = s.type === 'P';
	if (s.category === 'Combat') {
		if (has(s, 'Indirect') && has(s, 'Area'))
			return 'Three hits put it where you aim. Everyone there resists the damage with Body + armor.';
		if (has(s, 'Indirect'))
			return 'The target avoids it with Reaction + Intuition, then resists the damage with Body + armor.';
		if (has(s, 'Direct'))
			return `The target resists with ${physical ? 'Body' : 'Willpower'} alone, once: no armor and no other test.`;
	}
	if (s.category === 'Detection' && has(s, 'Active'))
		return 'Whoever it would sense resists with Logic + Willpower.';
	if (s.name.startsWith('Decrease [')) return 'The target resists with that attribute + Willpower.';
	if (s.category === 'Illusion')
		return `The target resists with ${physical ? 'Intuition + Logic' : 'Logic + Willpower'}.`;
	if (s.category === 'Manipulation' && has(s, 'Mental'))
		return 'The target resists with Logic + Willpower.';
	return undefined;
}

/** What else to know about it, for the spells that act on a body. */
export const healingNote = (s: Spell): string | undefined =>
	s.name === 'Heal'
		? 'Each hit heals a box of Physical damage. Magic can heal the same injuries only once.'
		: s.name === 'Increase [Attribute]'
			? 'The Force must be at least the attribute as it is now, with its bonuses (SR5 p. 288).'
			: undefined;

/** The damage of a combat spell at a Force, such as "net hits, Stun" or "5P, AP -5". */
export function spellDamage(s: Spell, force: number): string | undefined {
	const { attack } = castRequest(s, force);
	if (!attack) return s.damage && s.damage !== '0' ? s.damage : undefined;
	return isDirect(attack) ? netHitDamage(attack.damage) : `${attack.damage}, AP ${attack.ap}`;
}

const PATIENT: Preset = { name: "A point of the patient's lost Essence", dice: -1, adds: true };

/** What opens the dice roller to cast it. Reagents, if any, set the limit in place of the Force. */
export function castRequest(s: Spell, force: number, drams = 0): RollRequest {
	const code = damageCode(s);
	const bonus = Number(code?.[1]) || 0;
	const indirect = has(s, 'Indirect');
	const note = [resistedBy(s), healingNote(s)].filter(Boolean).join(' ');
	return {
		dice: s.pool,
		label: s.name,
		...(s.breakdown.length ? { parts: s.breakdown } : {}),
		...(note ? { note } : {}),
		limit: drams ? { name: 'Reagents', value: drams } : { name: 'Force', value: force },
		...(code && (indirect || has(s, 'Direct'))
			? {
					attack: {
						// A direct spell does its net hits, an indirect one its Force with them.
						damage: addDamage(`${indirect ? force : 0}${code[2]}`, bonus),
						ap: indirect ? `-${force}` : '',
						type: 'Spell' as const,
						...(indirect && has(s, 'Area') ? { blast: 'spell' as const } : {})
					}
				}
			: {}),
		presets: [
			...focusPresets(s.foci),
			...(s.category === 'Health' && has(s, 'Essence') ? [PATIENT] : []),
			...MAGIC,
			...TROUBLE
		]
	};
}
