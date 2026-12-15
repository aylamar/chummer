// SPDX-License-Identifier: GPL-3.0-or-later
import { RulesIndex } from '@chummer/data';
import { describe, expect, it } from 'vitest';
import { newCharacter, type Character } from './character.ts';
import { collectImprovements } from './collect.ts';
import { applyCommands, CommandError } from './commands.ts';
import { mentorChoiceLists, mentorPrompts, resolveMentorChoices } from './mentors.ts';
import { dataBundle, haveCharacters } from './test-utils/chum5.ts';

describe.skipIf(!haveCharacters)('mentor spirits', () => {
	const rules = new RulesIndex(dataBundle());
	let n = 0;
	const ctx = { rules, newId: () => `m-${++n}` };
	const human = { name: 'Human', category: 'Metahuman' };
	const mentor = (name: string) => rules.find('mentorSpirit', '', name)?.node;
	const mysticAdept = (): Character =>
		applyCommands(
			newCharacter({ buildMethod: 'Karma', metatype: human }),
			[{ type: 'addItem', kind: 'quality', name: 'Mystic Adept' }],
			ctx
		);

	it('lists the choices a character can take', () => {
		// Bear: a magician choice and an adept choice, both in the first list.
		expect(mentorChoiceLists(mentor('Bear'), { magician: true })).toEqual({
			choice1: ['Magician: +2 dice for Health spells'],
			choice2: []
		});
		expect(mentorPrompts(mentor('Bear'), { magician: true, adept: true })).toEqual([
			{
				label: 'Choice',
				key: 'choice1',
				options: ['Magician: +2 dice for Health spells', 'Adept: 1 free level of Rapid Healing']
			}
		]);
		expect(mentorPrompts(mentor('Bear'), {})).toEqual([]);
		// A second set of choices (set="2") goes in its own list.
		const two = rules.bundle.files['mentors.xml']!.mentors!.find((r) =>
			r.node.c?.some((c) => c.n === 'choices' && c.c?.some((x) => x.a?.set === '2'))
		)!;
		expect(
			mentorChoiceLists(two.node, { magician: true, adept: true }).choice2.length
		).toBeGreaterThan(0);
	});

	it('resolves answers against the lists', () => {
		const flags = { magician: true, adept: true };
		expect(
			resolveMentorChoices(mentor('Bear'), flags, ['Adept: 1 free level of Rapid Healing'])
		).toEqual({
			choice1: 'Adept: 1 free level of Rapid Healing'
		});
		expect(resolveMentorChoices(mentor('Bear'), flags, [])).toMatch(/^Choose one of/);
		expect(resolveMentorChoices(mentor('Bear'), { magician: true }, ['x'])).toMatch(/Too many/);
		expect(resolveMentorChoices(mentor('Bear'), { magician: true }, [])).toEqual({
			choice1: 'Magician: +2 dice for Health spells'
		});
	});

	it('needs the Mentor Spirit quality, applies the choice and goes with the quality', () => {
		const add = { type: 'addItem', kind: 'mentorSpirit', name: 'Bear' } as const;
		expect(() => applyCommands(mysticAdept(), [add], ctx)).toThrow(
			'Take the Mentor Spirit quality first.'
		);
		let doc = applyCommands(
			mysticAdept(),
			[{ type: 'addItem', kind: 'quality', name: 'Mentor Spirit' }],
			ctx
		);
		expect(() => applyCommands(doc, [add], ctx)).toThrow(CommandError);
		doc = applyCommands(doc, [{ ...add, choices: ['Magician: +2 dice for Health spells'] }], ctx);
		expect(doc.mentorSpirits[0]).toMatchObject({
			name: 'Bear',
			choices: { choice1: 'Magician: +2 dice for Health spells' }
		});
		expect(doc.qualities.find((q) => q.name === 'Mentor Spirit')?.extra).toBe('Bear');
		const imps = collectImprovements(doc, rules).improvements.filter(
			(i) => i.source === 'MentorSpirit'
		);
		expect(imps.map((i) => `${i.type} ${i.improvedName} ${i.value}`)).toContain(
			'SpellCategory Health 2'
		);
		const quality = doc.qualities.find((q) => q.name === 'Mentor Spirit')!;
		doc = applyCommands(doc, [{ type: 'removeItem', kind: 'quality', id: quality.id }], ctx);
		expect(doc.mentorSpirits).toEqual([]);
	});

	it('takes paragons through the Paragon quality', () => {
		const paragon = rules.bundle.files['paragons.xml']!.mentors![0]!;
		const doc = newCharacter({ buildMethod: 'Karma', metatype: human });
		expect(() =>
			applyCommands(doc, [{ type: 'addItem', kind: 'mentorSpirit', name: paragon.name }], ctx)
		).toThrow('Take the Paragon quality first.');
	});
});
