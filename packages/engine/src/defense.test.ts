// SPDX-License-Identifier: GPL-3.0-or-later
// Defense, interrupts and resistance tests, with the real records.
import { describe, expect, it } from 'vitest';
import { RulesIndex } from '@chummer/data';
import { newCharacter, type CharacterInput } from './character.ts';
import { collectImprovements } from './collect.ts';
import { buildSheet } from './sheet.ts';
import { dataBundle, haveCharacters } from './test-utils/chum5.ts';

const attrs = (v: Record<string, number>) =>
	Object.fromEntries(Object.entries(v).map(([k, total]) => [k, { base: total - 1, karma: 0 }]));
const skill = (name: string, base: number) => ({ sourceId: '', name, base });

describe.skipIf(!haveCharacters)('defenses, with the Chummer data', () => {
	const rules = new RulesIndex(dataBundle());
	const sheetOf = (doc: object = {}) => {
		const d = newCharacter({
			buildMethod: 'Priority',
			metatype: { name: 'Human', category: 'Metahuman' },
			attributes: attrs({ BOD: 4, AGI: 4, REA: 5, STR: 3, CHA: 2, INT: 4, LOG: 5, WIL: 3 }),
			...doc
		} as CharacterInput);
		return buildSheet(d, { rules, improvements: collectImprovements(d, rules).improvements });
	};
	type S = ReturnType<typeof sheetOf>;
	const resist = (s: S, id: string) => s.defenses.resist.find((r) => r.id === id)!;
	const jacket = { id: 'j', name: 'Armor Jacket', equipped: true };

	it('rolls damage resistance once, and the armor against one kind of damage with it', () => {
		const plain = sheetOf({ armor: [jacket] });
		expect(resist(plain, 'cold')).toMatchObject({
			pool: 16,
			armor: 12,
			parts: [
				{ label: 'Body', value: 4 },
				{ label: 'Armor', value: 12 }
			]
		});
		const s = sheetOf({
			armor: [
				{ ...jacket, mods: [{ id: 'm', name: 'Fire Resistance', rating: 3, equipped: true }] }
			],
			qualities: [{ id: 't', name: 'Toughness', type: 'Positive' }]
		});
		expect(resist(s, 'fire')).toMatchObject({
			pool: 4 + 12 + 3 + 1,
			armor: 15,
			parts: [
				{ label: 'Body', value: 4 },
				{ label: 'Armor', value: 12 },
				{ label: 'Armor against fire', value: 3 },
				{ value: 1 }
			]
		});
		expect(resist(s, 'cold')).toMatchObject({ pool: 17, armor: 12 });
		expect(resist(s, 'indirect').pool).toBe(17);
	});

	it('names the AP in the note of a fall only', () => {
		const s = sheetOf();
		expect(resist(s, 'falling').note).toMatch(/^Body and armor\. Take the AP off/);
		expect(resist(s, 'fire').note).toMatch(/^Body and armor\. Take the attack's AP off/);
		expect(s.defenses.resist.flatMap((r) => (r.fall ? [[r.id, r.fall.ap]] : []))).toEqual([
			['falling', -4]
		]);
	});

	it('has a limit on resisting detection spells only', () => {
		const limited = sheetOf().defenses.resist.filter((r) => r.limit);
		expect(limited.map((r) => [r.id, r.limit])).toEqual([['detection', 'Mental']]);
	});

	it('is immune to what a chemical seal keeps out, and to nothing else', () => {
		const s = sheetOf({
			armor: [
				{ ...jacket, mods: [{ id: 'm', name: 'Chemical Seal', equipped: true, wirelessOn: true }] }
			]
		});
		expect(resist(s, 'Toxin-Contact')).toEqual({
			id: 'Toxin-Contact',
			name: 'Toxin, contact',
			note: 'Immune',
			parts: [],
			pool: null
		});
		expect(resist(s, 'Pathogen-Inhalation').pool).toBeNull();
		expect(resist(s, 'Toxin-Injection')).toMatchObject({
			pool: 7,
			note: 'Each hit takes 1 off the Power.'
		});
	});

	it('has no body to resist with as an A.I.', () => {
		const s = sheetOf({ ai: true });
		expect(resist(s, 'Pathogen-Injection').pool).toBeNull();
		for (const id of ['direct-physical', 'manipulation-physical', 'decrease-BOD'])
			expect([id, resist(s, id).parts[0]]).toEqual([id, { label: 'BOD', value: 0 }]);
		expect(resist(s, 'manipulation-physical').parts[1]).toEqual({ label: 'STR', value: 0 });
		expect(resist(s, 'decrease-AGI').parts[0]!.value).toBeGreaterThan(0);
		const own = sheetOf();
		expect(resist(own, 'manipulation-physical').parts.slice(0, 2)).toEqual([
			{ label: 'BOD', value: 4 },
			{ label: 'STR', value: 3 }
		]);
	});

	it('lists the interrupts by what they cost, with their limit', () => {
		const s = sheetOf({
			skills: [skill('Gymnastics', 3), skill('Unarmed Combat', 2), skill('Blades', 4)],
			weapons: [
				{ id: 'k', name: 'Katana', equipped: true },
				{ id: 'a', name: 'Combat Axe', equipped: true }
			]
		});
		expect(
			s.defenses.interrupts.map((i) => [i.name, i.cost, i.dice, i.meleeOnly, i.limit])
		).toEqual([
			['Block', 5, 2, true, { name: 'Physical', value: s.derived.limitPhysical }],
			['Dodge', 5, 3, false, { name: 'Physical', value: s.derived.limitPhysical }],
			['Parry with Combat Axe', 5, 4, true, { name: 'Accuracy', value: 4 }],
			['Parry with Katana', 5, 4, true, { name: 'Accuracy', value: 7 }],
			['Full Defense', 10, 3, false, undefined]
		]);
		expect(s.derived.limitPhysical).not.toBe(s.derived.limitMental);
		// The longest reach at hand; bare hands have none.
		expect(s.defenses.reach).toBe(2);
		expect(sheetOf().defenses.reach).toBe(0);
	});

	it('counts what gets in the way of a defense test, and only that', () => {
		expect(sheetOf().defenses.attack.parts.map((p) => p.label)).toEqual(['REA', 'INT']);
		const hurt = sheetOf({ condition: { physical: 3, stun: 3 } }).defenses.attack;
		expect(hurt.parts).toContainEqual({ label: 'Wounds', value: -2 });
		expect(hurt.parts).toHaveLength(3);
		expect(hurt.total).toBe(7);
	});

	it('adds the interrupts of a martial artist', () => {
		const names = (...techniques: string[]) =>
			sheetOf({
				skills: [skill('Gymnastics', 3), skill('Unarmed Combat', 2), skill('Perception', 1)],
				martialArts: techniques.length
					? [
							{
								id: 'a',
								name: 'Karate',
								techniques: techniques.map((name, i) => ({ id: `t${i}`, name }))
							}
						]
					: []
			}).defenses.interrupts.map((i) => `${i.name} ${i.limit?.name ?? ''}`.trim());
		expect(names()).toEqual(['Block Physical', 'Dodge Physical', 'Full Defense']);
		// Any martial art allows these four (the data has no technique of their name).
		expect(names('Kip-Up')).toEqual([
			'Block Physical',
			'Dodge Physical',
			'Acrobatic Defender Physical',
			'Agile Defender',
			'Full Defense',
			'Perceptive Defender Mental',
			'Too Pretty to Hit'
		]);
	});
});
