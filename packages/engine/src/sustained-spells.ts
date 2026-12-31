// SPDX-License-Identifier: GPL-3.0-or-later
// What a spell the character keeps up does for the character. Chummer saves the net hits of a sustained
// spell but does nothing with them, so the numbers are from the core rulebook.
import type { Character } from './character.ts';
import { improvement, type Improvement } from './improvement.ts';

/** Marks these improvements. Two of the same spell do not add up, so the best counts. */
const UNIQUE = 'sustained';
export const isSustained = (i: Improvement): boolean => i.uniqueName === UNIQUE;

type Effect = Pick<Improvement, 'type'> & Partial<Improvement>;

/**
 * What `hits` net hits on oneself give: Armor (SR5 p. 292), Combat Sense (p. 286), Increase
 * [Attribute] (p. 288), which stops at the attribute's augmented maximum, and Increase Reflexes
 * (p. 288): 1 on the Initiative for each hit and a die for every two, up to 5 dice in all.
 */
function effects(spell: Character['spells'][number], hits: number): Effect[] {
	switch (spell.name) {
		case 'Armor':
			return [{ type: 'Armor', value: hits }];
		case 'Combat Sense':
			return [
				{ type: 'Dodge', value: hits },
				{ type: 'Surprise', value: hits }
			];
		case 'Increase [Attribute]':
			return spell.extra ? [{ type: 'Attribute', improvedName: spell.extra, augmented: hits }] : [];
		case 'Increase Reflexes':
			return [
				{ type: 'Initiative', value: hits },
				{ type: 'InitiativeDice', value: Math.floor(hits / 2) }
			];
		default:
			return [];
	}
}

/** Whether net hits on oneself change the sheet. */
export const changesSheet = (spell: { name: string }): boolean =>
	['Armor', 'Combat Sense', 'Increase [Attribute]', 'Increase Reflexes'].includes(spell.name);

/** The improvements of the sustained spells that have net hits, which means they are on oneself. */
export function sustainedImprovements(doc: Character): Improvement[] {
	return doc.sustained.flatMap((s) => {
		const spell =
			s.kind === 'Spell' && s.netHits > 0 && doc.spells.find((x) => x.id === s.objectId);
		if (!spell) return [];
		return effects(spell, s.netHits).map((e) =>
			improvement({ source: 'Spell', sourceName: spell.id, uniqueName: UNIQUE, ...e })
		);
	});
}
