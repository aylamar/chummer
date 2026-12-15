// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { RulesIndex } from '@chummer/data';
import { newCharacter } from './character.ts';
import { collectImprovements } from './collect.ts';
import { dataBundle, haveCharacters } from './test-utils/chum5.ts';

describe.skipIf(!haveCharacters)('collectImprovements', () => {
	const rules = new RulesIndex(dataBundle());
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
