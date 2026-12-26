// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { RulesIndex } from '@chummer/data';
import { newCharacter } from './character.ts';
import { applyCommands, type Command } from './commands.ts';
import { priorityOptions } from './priority-options.ts';
import { dataBundle, haveCharacters } from './test-utils/chum5.ts';

describe.skipIf(!haveCharacters)('priorityOptions', () => {
	const rules = new RulesIndex(dataBundle());
	const options = (buildMethod: 'Priority' | 'SumtoTen' | 'Karma', cmds: Command[] = []) =>
		priorityOptions(
			applyCommands(
				newCharacter({ buildMethod, metatype: { name: 'Human', category: 'Metahuman' } }),
				cmds,
				{ rules, newId: () => 'x' }
			),
			rules
		);
	const gives = (o: ReturnType<typeof options>, c: 'metatype' | 'skills', letter: string) =>
		o!.categories[c].find((x) => x.letter === letter)?.gives;

	it('says what each letter gives', () => {
		const o = options('Priority')!;
		const at = (list: { gives: string }[]) => list.map((x) => x.gives);
		expect(at(o.categories.attributes)[0]).toBe('24 attribute points');
		expect(at(o.categories.skills)[0]).toBe('46 skill points, 10 group points');
		expect(at(o.categories.resources)).toEqual([
			'450,000¥',
			'275,000¥',
			'140,000¥',
			'50,000¥',
			'6,000¥'
		]);
		expect(at(o.categories.special)[4]).toBe('Mundane');
		expect(gives(o, 'metatype', 'A')).toBe('Any metatype (Human: 9 special points)');
		expect(o.sum).toBeUndefined();
	});

	it('follows the metatype, the metavariant and the priority table', () => {
		const troll = options('Priority', [{ type: 'setMetatype', name: 'Troll' }]);
		expect(gives(troll, 'metatype', 'E')).toBe('Human (not for Troll)');
		const nartaki = options('Priority', [
			{ type: 'setMetatype', name: 'Human', metavariant: 'Nartaki' }
		]);
		expect(gives(nartaki, 'metatype', 'A')).toBe('Any metatype (Nartaki: 8 special points)');
		const street = priorityOptions(
			newCharacter({
				buildMethod: 'Priority',
				metatype: { name: 'Human', category: 'Metahuman' },
				settings: 'Street Level'
			}),
			rules
		)!;
		expect(street.categories.resources[0]?.gives).toBe('75,000¥');
	});

	it('lists the magic users of the picked letter and adds up Sum to Ten', () => {
		const o = options('SumtoTen', [
			{ type: 'setPriority', category: 'special', value: 'A' },
			{ type: 'setPriority', category: 'skills', value: 'B' }
		])!;
		expect(o.talents).toContainEqual({ value: 'Magician', gives: '6 Magic, 10 Spells' });
		expect(o.sum).toEqual({ used: 7, available: 10 });
	});

	it('is nothing for builds without priorities', () => {
		expect(options('Karma')).toBeUndefined();
	});
});
