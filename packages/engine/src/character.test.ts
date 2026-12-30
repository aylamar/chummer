// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { CHARACTER_SCHEMA_VERSION, newCharacter, parseCharacter } from './character.ts';

describe('character document', () => {
	it('fills in defaults for a new character', () => {
		const c = newCharacter({ buildMethod: 'Priority', metatype: { name: 'Human' } });
		expect(c.schemaVersion).toBe(CHARACTER_SCHEMA_VERSION);
		expect(c.identity.primaryArm).toBe('Right');
		expect(c.skills).toEqual([]);
		expect(c.metatype).toEqual({ sourceId: '', name: 'Human', category: 'Metahuman' });
		expect(c.condition).toEqual({ physical: 0, stun: 0, edge: 0, overwatch: 0 });
	});

	it('parses nested items with defaults', () => {
		const c = parseCharacter({
			schemaVersion: 1,
			buildMethod: 'Karma',
			metatype: { name: 'Ork' },
			attributes: { BOD: { base: 3 } },
			cyberware: [
				{
					id: 'c1',
					name: 'Cyberarm',
					children: [{ id: 'c2', name: 'Smuggling Compartment' }],
					gear: [
						{
							id: 'g1',
							name: 'Fake SIN',
							rating: 4,
							children: [{ id: 'g2', name: 'Fake License' }]
						}
					]
				}
			],
			weapons: [
				{ id: 'w1', name: 'Ares Alpha', underbarrel: [{ id: 'w2', name: 'Grenade Launcher' }] }
			]
		});
		expect(c.attributes.BOD).toEqual({ base: 3, karma: 0 });
		const arm = c.cyberware[0]!;
		expect(arm.grade).toBe('Standard');
		expect(arm.children[0]!.kind).toBe('Cyberware');
		expect(arm.gear[0]!.children[0]!.qty).toBe(1);
		expect(c.weapons[0]!.underbarrel[0]!.accessories).toEqual([]);
	});

	it('rejects documents of another version or with bad values', () => {
		expect(() =>
			parseCharacter({ schemaVersion: 2, buildMethod: 'Priority', metatype: { name: 'Human' } })
		).toThrow();
		expect(() =>
			parseCharacter({ schemaVersion: 1, buildMethod: 'Points', metatype: { name: 'Human' } })
		).toThrow();
		expect(() =>
			parseCharacter({
				schemaVersion: 1,
				buildMethod: 'Karma',
				metatype: { name: 'Human' },
				attributes: { BOD: { base: 1.5 } }
			})
		).toThrow();
	});
});
