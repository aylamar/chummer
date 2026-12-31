// SPDX-License-Identifier: GPL-3.0-or-later
import { RulesIndex } from '@chummer/data';
import { describe, expect, it } from 'vitest';
import { knowledgeSkill, newCharacter } from './character.ts';
import { collectImprovements } from './collect.ts';
import { applyCommands, CommandError } from './commands.ts';
import { answerPrompt, itemPrompt, type ItemPrompt } from './prompts.ts';
import { requirementView } from './requirement-view.ts';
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

	const options = (p: ItemPrompt | undefined) => (p?.kind === 'choice' ? p.options : undefined);

	it('offers only the skills a rating-limited bonus can take (SelectSkill.BuildSkillList)', () => {
		const skilled = (skills: { name: string; base: number }[]) => {
			const d = newCharacter({ buildMethod: 'Karma', metatype: human });
			d.skills = skills.map((x) => ({ sourceId: '', karma: 0, specializations: [], ...x }));
			return { d, skills: requirementView(d, rules).skills };
		};
		const { d, skills } = skilled([
			{ name: 'Pistols', base: 3 },
			{ name: 'Sneaking', base: 5 },
			{ name: 'Con', base: 2 },
			{ name: 'Exotic Ranged Weapon (Gyrojet Pistol)', base: 4 }
		]);
		// Improved Ability: minimumrating 1, active skills (skillcategories), so not the ones at 0.
		const improved = itemPrompt(node('power', 'Improved Ability (skill)'), d, rules, { skills });
		expect(options(improved)).toEqual([
			'Con',
			'Exotic Ranged Weapon (Gyrojet Pistol)',
			'Pistols',
			'Sneaking'
		]);
		// Loss of Confidence: minimumrating 4.
		expect(
			options(itemPrompt(node('quality', 'Loss of Confidence'), d, rules, { skills }))
		).toEqual(['Exotic Ranged Weapon (Gyrojet Pistol)', 'Sneaking']);
		// With no rating limit, the skills the character lacks are offered too, exotic ones by base name.
		const aptitude = options(itemPrompt(node('quality', 'Aptitude'), d, rules, { skills }));
		expect(aptitude).toEqual(expect.arrayContaining(['Archery', 'Exotic Ranged Weapon']));
		expect(aptitude).not.toContain('Exotic Ranged Weapon (Gyrojet Pistol)');
	});

	it('filters skills by category, attribute and name', () => {
		const ware = (name: string) => rules.find('bioware', '', name)?.node;
		// Reflex Recorder: limittoattribute BOD, AGI, REA, STR.
		const recorder = options(itemPrompt(ware('Reflex Recorder'), doc, rules))!;
		expect(recorder).toContain('Pistols');
		expect(recorder).toContain('Running');
		expect(recorder).not.toContain('Con');
		expect(recorder).not.toContain('Perception');
		// Hand of Glory: skillcategory Physical Active.
		const glory = options(itemPrompt(node('gear', 'Hand of Glory'), doc, rules))!;
		expect(glory).toContain('Sneaking');
		expect(glory).not.toContain('Pistols');
		// excludeskill and excludeskillgroup.
		const custom = {
			n: 'bonus',
			c: [
				{
					n: 'selectskill',
					a: {
						skillgroup: 'Firearms,Stealth',
						excludeskill: 'Pistols',
						excludeskillgroup: 'Stealth'
					}
				}
			]
		};
		expect(options(itemPrompt({ n: 'quality', c: [custom] }, doc, rules))).toEqual([
			'Automatics',
			'Longarms'
		]);
	});

	it('asks for an attribute from the listed ones, with MAG only for the awakened', () => {
		const boost = node('power', 'Improved Physical Attribute');
		expect(options(itemPrompt(boost, doc, rules))).toEqual(['BOD', 'AGI', 'REA', 'STR']);
		const listed = {
			n: 'quality',
			c: [
				{
					n: 'bonus',
					c: [
						{
							n: 'selectattribute',
							c: ['MAG', 'MAGAdept', 'RES', 'BOD'].map((t) => ({ n: 'attribute', t }))
						}
					]
				}
			]
		};
		expect(options(itemPrompt(listed, doc, rules))).toEqual(['BOD']);
		// CHUMMER: MAGAdept needs a mystic adept with MysAdeptSecondMAGAttribute.
		expect(options(itemPrompt(listed, { ...doc, magEnabled: true }, rules))).toEqual([
			'MAG',
			'BOD'
		]);
		expect(options(itemPrompt(listed, { ...doc, resEnabled: true }, rules))).toEqual([
			'RES',
			'BOD'
		]);
	});

	it('asks which of a character’s melee weapons a weapon focus binds to', () => {
		const d = applyCommands(
			doc,
			[
				{ type: 'addItem', kind: 'weapon', name: 'Combat Knife' },
				{ type: 'addItem', kind: 'weapon', name: 'Ares Predator V' },
				{ type: 'addItem', kind: 'weapon', name: 'Katana' },
				{ type: 'addItem', kind: 'weapon', name: 'Combat Knife' }
			],
			ctx
		);
		expect(itemPrompt(node('gear', 'Weapon Focus'), d, rules)).toEqual({
			kind: 'choice',
			label: 'Weapon',
			options: ['Combat Knife', 'Katana', 'Combat Knife (2)']
		});
	});

	it('asks for a knowledge skill as text, suggesting the character’s own', () => {
		const d = {
			...doc,
			knowledgeSkills: [
				knowledgeSkill.parse({ id: 'k', name: 'Seattle Gangs', type: 'Street', base: 2 })
			]
		};
		expect(itemPrompt(rules.find('bioware', '', 'Knowledge Infusion')?.node, d, rules)).toEqual({
			kind: 'text',
			label: 'Knowledge skill',
			suggestions: ['Seattle Gangs']
		});
	});
});
