// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import type { SheetSpell } from '@chummer/engine';
import { castRequest, healingNote, reachOf, resistedBy, spellDamage } from './cast.ts';

const spell = (more: Partial<SheetSpell>) =>
	({
		name: 'Spell',
		category: 'Combat',
		descriptors: '',
		damage: '0',
		range: 'LOS',
		type: 'P',
		pool: 10,
		breakdown: [],
		...more
	}) as SheetSpell;
const fireball = spell({
	name: 'Fireball',
	descriptors: 'Indirect, Area, Elemental',
	damage: 'P',
	range: 'LOS(A)'
});
const manabolt = spell({ name: 'Manabolt', descriptors: 'Direct', damage: 'P', type: 'M' });

describe('casting', () => {
	it('an indirect spell attacks with its Force', () => {
		expect(castRequest(fireball, 6)).toMatchObject({
			dice: 10,
			limit: { name: 'Force', value: 6 },
			attack: { damage: '6P', ap: '-6', type: 'Spell' }
		});
		expect(castRequest({ ...fireball, damage: '2P' }, 6).attack!.damage).toBe('8P');
		expect(resistedBy({ ...fireball, descriptors: 'Indirect' })).toContain('Reaction + Intuition');
	});

	it('an indirect area spell is aimed at a spot', () => {
		expect(castRequest(fireball, 6).attack).toMatchObject({ blast: 'spell' });
		expect(castRequest(manabolt, 6).attack).not.toHaveProperty('blast');
		expect(resistedBy(fireball)).toContain('Three hits');
	});

	it('a direct spell does its net hits against one attribute', () => {
		expect(castRequest(manabolt, 6).attack).toMatchObject({ damage: '0P', ap: '' });
		expect(resistedBy(manabolt)).toContain('Willpower');
		expect(resistedBy({ ...manabolt, type: 'P' })).toContain('Body');
	});

	it('other than in combat, or that does no damage, makes no attack', () => {
		const lookalike = { damage: 'P', descriptors: 'Direct' };
		expect(castRequest(spell({ ...lookalike, category: 'Health' }), 6)).not.toHaveProperty(
			'attack'
		);
		expect(castRequest(spell({ descriptors: 'Direct' }), 6)).not.toHaveProperty('attack');
		expect(castRequest(spell({ damage: 'P' }), 6)).not.toHaveProperty('attack');
		expect(resistedBy(spell({ damage: 'P' }))).toBeUndefined();
		expect(resistedBy(spell({ category: 'Health', descriptors: 'Direct' }))).toBeUndefined();
	});

	it('that is aimed at one target, or needs no aim, is no blast', () => {
		const bolt = { ...fireball, descriptors: 'Indirect, Elemental', range: 'LOS' };
		expect(castRequest(bolt, 6).attack).not.toHaveProperty('blast');
		const manaball = { ...manabolt, name: 'Manaball', descriptors: 'Direct, Area' };
		expect(castRequest(manaball, 6).attack).toEqual({ damage: '0P', ap: '', type: 'Spell' });
		expect(resistedBy(manaball)).toContain('Willpower alone');
	});

	it('lists what makes up the dice, and what the target rolls', () => {
		const breakdown = [{ label: 'Spellcasting', value: 10 }];
		expect(castRequest({ ...manabolt, breakdown }, 6).parts).toEqual(breakdown);
		expect(castRequest(manabolt, 6)).not.toHaveProperty('parts');
		expect(castRequest(manabolt, 6).note).toBe(resistedBy(manabolt));
	});

	it('uses reagents as the limit', () => {
		expect(castRequest(manabolt, 2, 8).limit).toEqual({ name: 'Reagents', value: 8 });
	});

	it('names what resists illusions and mental manipulations', () => {
		expect(resistedBy(spell({ category: 'Illusion', type: 'M' }))).toContain('Logic + Willpower');
		expect(resistedBy(spell({ category: 'Illusion' }))).toContain('Intuition + Logic');
		expect(resistedBy(spell({ category: 'Detection', descriptors: 'Active' }))).toContain('Logic');
		expect(resistedBy(spell({ category: 'Detection', descriptors: 'Passive' }))).toBeUndefined();
		expect(resistedBy(spell({ category: 'Health', name: 'Decrease [Attribute]' }))).toContain(
			'Willpower'
		);
		expect(resistedBy(spell({ category: 'Manipulation', descriptors: 'Mental' }))).toContain(
			'Logic'
		);
		expect(
			resistedBy(spell({ category: 'Manipulation', descriptors: 'Physical' }))
		).toBeUndefined();
		// Only the word of its own category counts.
		expect(
			resistedBy(spell({ category: 'Health', descriptors: 'Active, Mental' }))
		).toBeUndefined();
		expect(castRequest(spell({ category: 'Manipulation' }), 3)).not.toHaveProperty('note');
	});

	it('tells how far it reaches', () => {
		expect(reachOf(fireball, 5, 6)).toContain('radius of 5 m');
		expect(reachOf(manabolt, 5, 6)).toBeUndefined();
		// Either the descriptor or the range says that it is an area.
		expect(reachOf({ ...fireball, range: 'LOS' }, 5, 6)).toContain('radius of 5 m');
		expect(reachOf({ ...fireball, descriptors: 'Indirect' }, 5, 6)).toContain('radius of 5 m');
		const detect = spell({ category: 'Detection', descriptors: 'Active, Area' });
		expect(reachOf(detect, 5, 6)).toContain('30 m');
		expect(reachOf({ ...detect, descriptors: 'Active, Extended Area' }, 5, 6)).toContain('300 m');
		expect(reachOf({ ...detect, descriptors: 'Active, Directional' }, 5, 6)).toContain('30 m');
		expect(reachOf({ ...detect, descriptors: 'Active' }, 5, 6)).toBeUndefined();
	});

	it('heals with the patient in mind', () => {
		const heal = spell({ name: 'Heal', category: 'Health', descriptors: 'Essence' });
		expect(healingNote(heal)).toContain('only once');
		const lost = (s: SheetSpell) =>
			castRequest(s, 3).presets!.find((p) => p.name.includes('lost Essence'));
		expect(lost(heal)).toMatchObject({ dice: -1, adds: true });
		expect(lost({ ...heal, descriptors: '' })).toBeUndefined();
		expect(lost({ ...heal, category: 'Manipulation' })).toBeUndefined();
		expect(castRequest(heal, 3).presets![0].name).toContain('lost Essence');
		expect(healingNote({ ...heal, name: 'Increase [Attribute]' })).toContain('at least');
		expect(healingNote(manabolt)).toBeUndefined();
	});
});

it('says what damage a spell does at a Force', () => {
	const combat = (descriptors: string, damage: string) =>
		spell({ category: 'Combat', descriptors, damage });
	expect(spellDamage(combat('Direct, Area', 'S'), 4)).toBe('net hits, Stun');
	expect(spellDamage(combat('Direct', '2P'), 4)).toBe('net hits + 2, Physical');
	expect(spellDamage(combat('Indirect', 'P'), 4)).toBe('4P, AP -4');
	expect(spellDamage(spell({ category: 'Health', damage: '0' }), 4)).toBeUndefined();
	expect(spellDamage(spell({ category: 'Manipulation', damage: 'P' }), 4)).toBe('P');
});
