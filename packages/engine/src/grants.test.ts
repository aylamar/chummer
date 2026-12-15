// SPDX-License-Identifier: GPL-3.0-or-later
import { RulesIndex } from '@chummer/data';
import { describe, expect, it } from 'vitest';
import { newCharacter } from './character.ts';
import { applyCommands, type Command } from './commands.ts';
import { itemPrompt } from './prompts.ts';
import { dataBundle, haveCharacters } from './test-utils/chum5.ts';

describe.skipIf(!haveCharacters)('qualities an item adds', () => {
	const rules = new RulesIndex(dataBundle());
	let n = 0;
	const ctx = { rules, newId: () => `g-${++n}` };
	const human = { name: 'Human', category: 'Metahuman' };
	const start = (cmds: Command[]) =>
		applyCommands(newCharacter({ buildMethod: 'Karma', metatype: human }), cmds, ctx);

	it('adds <addqualities> for free and removes them with the item', () => {
		const doc = start([{ type: 'addItem', kind: 'quality', name: 'Ex-Con' }]);
		const exCon = doc.qualities.find((q) => q.name === 'Ex-Con')!;
		expect(doc.qualities.find((q) => q.name === 'SINner (Criminal)')).toMatchObject({
			origin: 'Improvement',
			free: true,
			contributesToLimit: false,
			addedBy: exCon.id
		});
		const gone = applyCommands(doc, [{ type: 'removeItem', kind: 'quality', id: exCon.id }], ctx);
		expect(gone.qualities).toEqual([]);
	});

	it('adds the quality picked for <selectquality>', () => {
		const node = rules.find('quality', '', 'Prototype Transhuman')!.node;
		const doc = start([]);
		expect(itemPrompt(node, doc, rules)).toMatchObject({
			kind: 'choice',
			label: 'Quality',
			options: ['Wanted', 'Allergy (Common, Mild)', 'Astral Beacon', 'Insomnia (Basic)']
		});
		expect(() =>
			applyCommands(doc, [{ type: 'addItem', kind: 'quality', name: 'Prototype Transhuman' }], ctx)
		).toThrow('Choose a quality for Prototype Transhuman.');
		const out = applyCommands(
			doc,
			[{ type: 'addItem', kind: 'quality', name: 'Prototype Transhuman', extra: 'Astral Beacon' }],
			ctx
		);
		expect(out.qualities.map((q) => [q.name, q.extra, q.free])).toEqual([
			['Astral Beacon', undefined, true],
			['Prototype Transhuman', undefined, false]
		]);
	});

	it('adds qualities from ware too', () => {
		const doc = start([
			{ type: 'addItem', kind: 'bioware', name: 'Neuro Retention Amplification' }
		]);
		const ware = doc.cyberware[0]!;
		expect(doc.qualities.map((q) => [q.name, q.addedBy])).toEqual([
			['Photographic Memory', ware.id]
		]);
		const gone = applyCommands(doc, [{ type: 'removeItem', kind: 'bioware', id: ware.id }], ctx);
		expect(gone.qualities).toEqual([]);
	});
});
