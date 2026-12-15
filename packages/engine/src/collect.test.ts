// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { RulesIndex } from '@chummer/data';
import { newCharacter } from './character.ts';
import { collectImprovements } from './collect.ts';
import { dataBundle, haveCharacters } from './test-utils/chum5.ts';

describe.skipIf(!haveCharacters)('collectImprovements', () => {
	const rules = new RulesIndex(dataBundle());
	it('walks every kind of item, skipping what is off or missing', () => {
		const doc = newCharacter({
			buildMethod: 'Karma',
			metatype: { name: 'Human' },
			critterPowers: [{ id: 'cp', sourceId: '', name: 'Natural Weapon', rating: 0 }],
			metamagics: [
				{ id: 'mm', sourceId: '', name: 'Masking' },
				{ id: 'ec', sourceId: '', name: 'Overclocking', kind: 'Echo' }
			],
			arts: [{ id: 'ar', sourceId: '', name: 'Nope' }],
			enhancements: [{ id: 'en', sourceId: '', name: 'Nope' }],
			mentorSpirits: [{ id: 'me', sourceId: '', name: 'Bear' }],
			spells: [{ id: 'sp', sourceId: '', name: 'Heal' }],
			complexForms: [{ id: 'cf', sourceId: '', name: 'Puppeteer' }],
			aiPrograms: [{ id: 'ai', sourceId: '', name: 'Nope' }],
			martialArts: [
				{
					id: 'ma',
					sourceId: '',
					name: 'Krav Maga',
					techniques: [{ id: 't', sourceId: '', name: 'Nope' }]
				}
			],
			cyberware: [
				{
					id: 'cy',
					sourceId: '',
					name: 'Cybereyes Basic System',
					rating: 1,
					wirelessOn: true,
					children: [{ id: 'cc', sourceId: '', name: 'Smartlink' }],
					gear: [{ id: 'cg', sourceId: '', name: 'Medkit', rating: 1 }]
				}
			],
			armor: [
				{
					id: 'am',
					sourceId: '',
					name: 'Armor Jacket',
					mods: [
						{ id: 'm1', sourceId: '', name: 'Fire Resistance', rating: 2 },
						{ id: 'm2', sourceId: '', name: 'Nonconductivity', rating: 2, equipped: false }
					],
					gear: [{ id: 'ag', sourceId: '', name: 'Medkit', rating: 1, equipped: false }]
				}
			],
			weapons: [
				{
					id: 'we',
					sourceId: '',
					name: 'Ares Predator V',
					accessories: [{ id: 'ac', sourceId: '', name: 'Laser Sight', equipped: false }]
				}
			]
		});
		const { improvements } = collectImprovements(doc, rules);
		const ids = new Set(improvements.map((i) => i.sourceName));
		expect(ids.has('m1')).toBe(true);
		expect(ids.has('m2')).toBe(false);
		expect(ids.has('ac')).toBe(false);
	});

	it('runs the bonuses of qualities, ware, armor, gear and powers', () => {
		const doc = newCharacter({
			buildMethod: 'Priority',
			metatype: { name: 'Human' },
			adept: true,
			magEnabled: true,
			qualities: [
				{ id: 'q1', sourceId: '', name: 'Gremlins' },
				{ id: 'q2', sourceId: '', name: 'Gremlins' }
			],
			cyberware: [
				{ id: 'c1', sourceId: '', name: 'Wired Reflexes', rating: 2 },
				{ id: 'c2', sourceId: '', name: 'Muscle Toner', rating: 3, kind: 'Bioware' }
			],
			armor: [
				{ id: 'a1', sourceId: '', name: 'Lined Coat' },
				{ id: 'a2', sourceId: '', name: 'Armor Jacket', equipped: false }
			],
			gear: [
				{
					id: 'g1',
					sourceId: '',
					name: 'Contacts',
					children: [{ id: 'g2', sourceId: '', name: 'Smartlink' }]
				}
			],
			powers: [
				{ id: 'p1', sourceId: '', name: 'Improved Reflexes', rating: 1 },
				{ id: 'p2', sourceId: '', name: 'Combat Sense', rating: 0 }
			],
			weapons: [
				{
					id: 'w1',
					sourceId: '',
					name: 'Ares Predator V',
					accessories: [{ id: 'x1', sourceId: '', name: 'Smartgun System, Internal' }]
				}
			],
			martialArts: [{ id: 'm1', sourceId: '', name: 'Krav Maga', techniques: [] }]
		});
		const { improvements } = collectImprovements(doc, rules);
		const by = (id: string) => improvements.filter((i) => i.sourceName === id).map((i) => i.type);
		// The first Gremlins also gets the first level bonus.
		expect(by('q1')).toEqual(['Notoriety']);
		expect(by('q2')).toEqual([]);
		expect(by('c1')).toContain('InitiativeDice');
		expect(by('c2')).toContain('Attribute');
		expect(by('a2')).toEqual([]);
		expect(by('p1')).toContain('InitiativeDice');
		expect(by('p2')).toEqual([]);
		expect(improvements.every((i) => i.sourceName)).toBe(true);
	});
});
