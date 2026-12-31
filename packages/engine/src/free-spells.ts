// SPDX-License-Identifier: GPL-3.0-or-later
// Spells a quality gives for free: Dedicated Spellslinger and Barehanded Adept.
import { textOf, type RulesIndex } from '@chummer/data';
import { standardRound } from '@chummer/expr';
import type { Character } from './character.ts';
import { divAwayFromZero } from './derived.ts';
import type { Improvement } from './improvement.ts';
import type { Sheet } from './sheet.ts';

type Spell = Character['spells'][number];
export interface FreeSpells {
	/** For spells with a range of Touch only. */
	touch: number;
	/** For any spell. */
	any: number;
}

/** How many free spells the character's bonuses give, used or not. Port of Character.cs: AllowFreeSpells. */
export function freeSpells(
	doc: Character,
	improvements: readonly Improvement[],
	sheet: Pick<Sheet, 'attributes' | 'specialAttributes' | 'skills'>
): FreeSpells {
	const out: FreeSpells = { touch: 0, any: 0 };
	const add = (i: Improvement, value: number) => {
		const limits = i.uniqueName ?? '';
		out[limits.includes('touchonly') ? 'touch' : 'any'] += limits.includes('half')
			? divAwayFromZero(value, 2)
			: value;
	};
	for (const i of improvements) {
		if (!i.enabled) continue;
		if (i.type === 'FreeSpells') out.any += standardRound(i.value);
		else if (i.type === 'FreeSpellsATT')
			add(
				i,
				[...sheet.attributes, ...sheet.specialAttributes].find((a) => a.abbrev === i.improvedName)
					?.totalValue ?? 0
			);
		else if (i.type === 'FreeSpellsSkill') {
			const skill = sheet.skills.find((s) => s.name === i.improvedName);
			add(i, skill?.totalBaseRating ?? 0);
			// A specialization gives one more, if a spell of its category is paid for.
			out.any += (skill?.specializations ?? []).filter((sp) =>
				doc.spells.some((s) => s.category === sp.name && !s.freeBonus)
			).length;
		}
	}
	return out;
}

const isTouch = (s: Pick<Spell, 'sourceId' | 'name'>, rules: RulesIndex) =>
	['T', 'T (A)'].includes(textOf(rules.find('spell', s.sourceId, s.name)?.node, 'range') ?? '');

/**
 * Which of `spells` are free, in their order, after those the character already has for free.
 * CHUMMER: Chummer asks for each spell whether it is a free one; here the first ones are.
 */
export function pickFreeSpells(
	doc: Character,
	spells: readonly Pick<Spell, 'id' | 'sourceId' | 'name'>[],
	total: FreeSpells,
	rules: RulesIndex
): Set<string> {
	let { touch, any } = total;
	const take = (s: Pick<Spell, 'sourceId' | 'name'>) => {
		if (touch > 0 && isTouch(s, rules)) touch--;
		else if (any > 0) any--;
		else return false;
		return true;
	};
	doc.spells.filter((s) => s.freeBonus).forEach(take);
	return new Set(spells.filter(take).map((s) => s.id));
}
