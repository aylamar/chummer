// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { RulesIndex } from '@chummer/data';
import { newCharacter, type Character } from './character.ts';
import { applyCommand, applyCommands, CommandError, type Command } from './commands.ts';
import { applyCareerCommand } from './career.ts';
import { aiProgramKarma, buildSettings, checkBuild } from './build.ts';
import { collectImprovements } from './collect.ts';
import { improvement } from './improvement.ts';
import { buildSheet } from './sheet.ts';
import { dataBundle, haveCharacters } from './test-utils/chum5.ts';

describe.skipIf(!haveCharacters)('A.I. programs, critter powers and enhancements', () => {
	const rules = new RulesIndex(dataBundle());
	let n = 0;
	const ctx = { rules, newId: () => `u-${++n}`, now: () => '2080-01-01' };
	const start = (metatype: string, cmds: Command[] = []): Character =>
		applyCommands(
			newCharacter({ buildMethod: 'Karma', metatype: { name: 'Human', category: 'Metahuman' } }),
			[{ type: 'setMetatype', name: metatype }, ...cmds],
			ctx
		);
	const karmaOf = (doc: Character, label: string) => {
		const improvements = collectImprovements(doc, rules).improvements;
		const check = checkBuild(doc, {
			rules,
			improvements,
			sheet: buildSheet(doc, { rules, improvements })
		});
		return check.karmaSpent.find((s) => s.label === label)?.karma ?? 0;
	};

	it('makes the A.I. metatype an A.I. with Depth', () => {
		expect(start('A.I.')).toMatchObject({ ai: true, depEnabled: true });
		expect(start('Human')).toMatchObject({ ai: false, depEnabled: false });
	});

	it('installs A.I. programs for karma', () => {
		expect(() => start('Human', [{ type: 'addItem', kind: 'aiProgram', name: 'Browse' }])).toThrow(
			CommandError
		);
		let doc = start('A.I.', [{ type: 'addItem', kind: 'aiProgram', name: 'Browse' }]);
		expect(doc.aiPrograms[0]).toMatchObject({ name: 'Browse', category: 'Common Programs' });
		expect(karmaOf(doc, 'A.I. programs')).toBe(5);
		expect(() =>
			applyCommand(doc, { type: 'addItem', kind: 'aiProgram', name: 'Browse' }, ctx)
		).toThrow(CommandError);
		const k = buildSettings(doc, rules).karma;
		const advanced = { ...doc.aiPrograms[0]!, category: 'Advanced Programs' };
		expect(aiProgramKarma(advanced, rules, k)).toBe(8);
		expect(aiProgramKarma({ ...advanced, free: true }, rules, k)).toBe(0);
		const cheaper = [
			improvement({
				type: 'NewAIAdvancedProgramKarmaCost',
				source: 'Quality',
				sourceName: 'q',
				value: -2
			}),
			improvement({
				type: 'NewAIAdvancedProgramKarmaCostMultiplier',
				source: 'Quality',
				sourceName: 'q',
				value: 50
			})
		];
		expect(aiProgramKarma(advanced, rules, k, cheaper)).toBe(3);

		doc = applyCareerCommand(
			{ ...doc, created: true },
			{ type: 'addExpense', kind: 'Karma', amount: 20, reason: 'Run' },
			ctx
		);
		doc = applyCareerCommand(doc, { type: 'learnAIProgram', name: 'Configurator' }, ctx);
		expect(doc.expenses.at(-1)).toMatchObject({ amount: -5, type: 'Karma' });
		expect(doc.expenses.at(-1)!.undo).toMatchObject({ kind: 'AddAIProgram' });
	});

	it('buys critter powers for their karma', () => {
		let doc = start('Human', [{ type: 'addItem', kind: 'critterPower', name: 'Darkness' }]);
		expect(doc.critterPowers[0]).toMatchObject({ name: 'Darkness', free: false, rating: 0 });
		expect(karmaOf(doc, 'Critter powers')).toBe(9);
		doc = applyCareerCommand(
			{ ...doc, created: true },
			{ type: 'addExpense', kind: 'Karma', amount: 40, reason: 'Run' },
			ctx
		);
		const transcend = rules.find('critterPower', '', 'Transcend Form')!;
		doc = applyCareerCommand(
			doc,
			{ type: 'learnCritterPower', name: transcend.name, sourceId: transcend.id },
			ctx
		);
		expect(doc.expenses.at(-1)).toMatchObject({ amount: -25 });
		expect(doc.critterPowers.map((c) => c.name)).toEqual(['Darkness', 'Transcend Form']);
	});

	it('learns adept power enhancements at an initiation grade', () => {
		let doc = start('Human', [
			{ type: 'addItem', kind: 'quality', name: 'Adept' },
			{ type: 'addItem', kind: 'quality', name: "The Artist's Way" }
		]);
		expect(() =>
			applyCommand(doc, { type: 'addItem', kind: 'enhancement', name: 'Pied Piper' }, ctx)
		).toThrow('Pick the initiation grade to add it to.');
		doc = applyCommand(doc, { type: 'addInitiationGrade' }, ctx);
		const grade = doc.initiationGrades[0]!;
		doc = applyCommand(
			doc,
			{ type: 'addItem', kind: 'enhancement', name: 'Pied Piper', parentId: grade.id },
			ctx
		);
		expect(doc.enhancements[0]).toMatchObject({ name: 'Pied Piper', grade: 1 });
		const initiation = karmaOf(doc, 'Initiation');
		const without = applyCommand(
			doc,
			{ type: 'removeItem', kind: 'enhancement', id: doc.enhancements[0]!.id },
			ctx
		);
		expect(initiation - karmaOf(without, 'Initiation')).toBe(2);
		doc = applyCareerCommand(
			{ ...without, created: true },
			{ type: 'addExpense', kind: 'Karma', amount: 10, reason: 'Run' },
			ctx
		);
		doc = applyCareerCommand(
			doc,
			{ type: 'learnMetamagic', name: 'Pied Piper', parentId: grade.id, enhancement: true },
			ctx
		);
		expect(doc.expenses.at(-1)).toMatchObject({ amount: -2, reason: 'Enhancement Pied Piper' });
		doc = applyCareerCommand(doc, { type: 'undoExpense', index: doc.expenses.length - 1 }, ctx);
		expect(doc.enhancements).toEqual([]);
	});
});
