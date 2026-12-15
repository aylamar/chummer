// SPDX-License-Identifier: GPL-3.0-or-later
import { RulesIndex } from '@chummer/data';
import { describe, expect, it } from 'vitest';
import { newCharacter } from './character.ts';
import { collectImprovements } from './collect.ts';
import { applyCommands, CommandError } from './commands.ts';
import { answerPrompt, itemPrompt, type ItemPrompt } from './prompts.ts';
import { dataBundle, haveCharacters } from './test-utils/chum5.ts';

describe.skipIf(!haveCharacters)('item prompts', () => {
	const rules = new RulesIndex(dataBundle());
	let n = 0;
	const ctx = { rules, newId: () => `p-${++n}` };
	const human = { name: 'Human', category: 'Metahuman' };
	const doc = newCharacter({ buildMethod: 'Karma', metatype: human });
	const node = (kind: 'quality' | 'power' | 'gear', name: string) =>
		rules.find(kind, '', name)?.node;

	it('asks for an attribute, a skill or a text', () => {
		const exceptional = itemPrompt(node('quality', 'Exceptional Attribute'), doc, rules);
		expect(exceptional).toMatchObject({ kind: 'choice', label: 'Attribute' });
		expect(exceptional?.kind === 'choice' && exceptional.options).toEqual(
			expect.arrayContaining(['BOD', 'AGI', 'CHA', 'WIL'])
		);
		// EDG is excluded by the data, MAG because the character is mundane.
		expect(exceptional?.kind === 'choice' && exceptional.options).not.toContain('EDG');
		expect(exceptional?.kind === 'choice' && exceptional.options).not.toContain('MAG');
		const aptitude = itemPrompt(node('quality', 'Aptitude'), doc, rules);
		expect(aptitude).toMatchObject({ kind: 'choice', label: 'Skill' });
		expect(aptitude?.kind === 'choice' && aptitude.options).toContain('Pistols');
		expect(itemPrompt(node('gear', 'Fake SIN'), doc, rules)).toEqual({
			kind: 'text',
			label: 'Text',
			suggestions: []
		});
		expect(itemPrompt(node('quality', 'Lucky'), doc, rules)).toBeUndefined();
	});

	it('checks answers', () => {
		const one: ItemPrompt = { kind: 'choice', label: 'Skill', options: ['Pistols'] };
		expect(answerPrompt(one, 'X', undefined)).toEqual({ extra: 'Pistols' });
		expect(answerPrompt({ ...one, options: [] }, 'X', 'Pistols')).toBe(
			'X has no skill to choose here.'
		);
		expect(answerPrompt({ ...one, options: ['A', 'B'] }, 'X', 'C')).toBe('Choose a skill for X.');
		expect(answerPrompt(undefined, 'X', ' ')).toEqual({ extra: undefined });
	});

	it('stores the answer as the extra, which answers the bonus', () => {
		expect(() =>
			applyCommands(doc, [{ type: 'addItem', kind: 'quality', name: 'Aptitude' }], ctx)
		).toThrow(CommandError);
		const d = applyCommands(
			doc,
			[{ type: 'addItem', kind: 'quality', name: 'Aptitude', extra: 'Pistols' }],
			ctx
		);
		expect(d.qualities[0]!.extra).toBe('Pistols');
		const imps = collectImprovements(d, rules).improvements;
		expect(imps.some((i) => i.type === 'Skill' && i.improvedName === 'Pistols')).toBe(true);
	});
});
