// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { RulesIndex, type DataRecord, type XmlNodeJson } from '@chummer/data';
import { newCharacter, type Character } from './character.ts';
import { applyCommands } from './commands.ts';
import { lifeModuleChoices } from './lifemodules.ts';
import { buildStory } from './story.ts';
import { dataBundle, haveCharacters } from './test-utils/chum5.ts';

const el = (n: string, t?: string, c?: XmlNodeJson[]): XmlNodeJson => ({
	n,
	...(t !== undefined ? { t } : {}),
	...(c ? { c } : {})
});
const mod = (id: string, stage: string, story: string): DataRecord => ({
	id,
	name: id,
	node: el('module', undefined, [
		el('id', id),
		el('name', id),
		el('stage', stage),
		el('story', story)
	])
});
const stage = (order: number, name: string): DataRecord => ({
	id: '',
	name,
	node: { n: 'stage', t: name, a: { order: String(order) } }
});

const rules = new RulesIndex({
	format: 1,
	books: [],
	enabledBooks: [],
	files: {
		'lifemodules.xml': {
			stages: [stage(1, 'Nationality'), stage(2, 'Formative Years')],
			modules: [
				mod('born', 'Nationality', '$real was born in $city, aged $year_-1.'),
				mod(
					'young',
					'Formative Years',
					'As a kid, $street loved $mega and $mega_x again. $DOLLAR5'
				),
				mod('odd', 'Formative Years', '$broken $plain $nokey $nope $metatype $metavariant $bare.')
			],
			storybuilder: [
				{
					id: '',
					name: '',
					node: el('macros', undefined, [
						el('city', undefined, [
							el('random', undefined, [
								el('a', 'Boston'),
								el('b', 'Denver'),
								el('default', 'Nowhere')
							])
						]),
						el('mega', undefined, [
							el('persistent', undefined, [el('ares', 'Ares'), el('sk', 'Saeder-Krupp')])
						]),
						el('broken', undefined, [el('sometimes', undefined, [el('a', 'x')])]),
						el('plain', 'just text'),
						el('bare', undefined, [el('one', 'first'), el('two', 'second')]),
						el('nokey', undefined, [el('random', undefined, [])])
					])
				}
			]
		}
	}
});

const character = (mods: string[], identity: Partial<Character['identity']> = {}) => {
	const doc = newCharacter({
		buildMethod: 'LifeModule',
		metatype: { name: 'Elf', category: 'Metahuman' }
	});
	doc.identity = { ...doc.identity, ...identity };
	for (const m of mods)
		doc.qualities.push({ id: m, name: m, sourceId: m, type: 'LifeModule' } as never);
	return doc;
};

describe('story builder (StoryBuilder.cs)', () => {
	it('writes each life module in stage order with macros filled in', () => {
		const picks = [1, 0];
		const random = (n: number) => {
			const r = picks.shift() ?? 0;
			expect(r).toBeLessThan(n);
			return r;
		};
		const story = buildStory(
			character(['young', 'born'], { name: 'Kim', alias: 'Ghost', age: '25' }),
			rules,
			{ random, year: 2020 }
		);
		expect(story).toBe(
			'Kim was born in Denver, aged 2056.\n\n' + 'As a kid, Ghost loved Ares and Ares again. $5'
		);
	});

	it('falls back for missing names and reports bad macros', () => {
		const story = buildStory(character(['odd', 'born']), rules, {
			random: () => 0,
			year: 2020
		});
		expect(story.split('\n\n')).toEqual([
			'Unnamed John Doe was born in Boston, aged (ERROR PARSING "").',
			'(Formating error in $broken) just text (Unknown key nokey in $nokey) ' +
				'(Unknown Macro $nope) elf first.'
		]);
	});
});

describe.skipIf(!haveCharacters)('story builder with Chummer data', () => {
	const real = new RulesIndex(dataBundle());
	it('writes the General UCAS story', () => {
		const ucas = lifeModuleChoices(real).find((c) => c.name === 'General UCAS')!;
		let doc = newCharacter({
			buildMethod: 'LifeModule',
			metatype: { name: 'Human', category: 'Metahuman' }
		});
		doc.identity.alias = 'Ghost';
		doc = applyCommands(doc, [{ type: 'addLifeModule', id: ucas.id }], {
			rules: real,
			newId: () => 'q1'
		});
		doc.identity.name = 'Kim';
		const story = buildStory(doc, real, { random: () => 0, year: 2020 });
		expect(story).toMatch(/^Kim was born somewhere in the UCAS, in a city like \w[\w ]*, or one/);
		expect(story).not.toContain('$');
	});
});
