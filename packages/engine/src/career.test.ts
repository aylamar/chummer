// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { RulesIndex } from '@chummer/data';
import { buildSettings, checkBuild } from './build.ts';
import { newCharacter, type Character } from './character.ts';
import {
	applyCareerCommand,
	applyCareerCommands,
	balances,
	initiationCost,
	startCareer,
	upgradeCosts,
	type AnyCommand
} from './career.ts';
import { collectImprovements } from './collect.ts';
import { applyCommands, CommandError, type Command } from './commands.ts';
import { buildSheet } from './sheet.ts';
import { dataBundle, haveCharacters } from './test-utils/chum5.ts';

describe.skipIf(!haveCharacters)('career mode', () => {
	const rules = new RulesIndex(dataBundle());
	let n = 0;
	const ctx = { rules, newId: () => `k-${++n}`, now: () => '2077-01-01T00:00:00.000Z' };
	const sheetOf = (doc: Character) =>
		buildSheet(doc, { rules, improvements: collectImprovements(doc, rules).improvements });

	/** A finished priority mage with leftover karma and nuyen. */
	function mage(): Character {
		const human = { name: 'Human', category: 'Metahuman' };
		const cmds: Command[] = [
			{ type: 'setPriority', category: 'metatype', value: 'D' },
			{ type: 'setPriority', category: 'attributes', value: 'B' },
			{ type: 'setPriority', category: 'special', value: 'A' },
			{ type: 'setPriority', category: 'skills', value: 'C' },
			{ type: 'setPriority', category: 'resources', value: 'E' },
			{ type: 'setTalent', talent: 'Magician' },
			{ type: 'setAttribute', abbrev: 'WIL', base: 3 },
			{ type: 'setSkill', name: 'Spellcasting', base: 5 },
			{ type: 'addKnowledgeSkill', name: 'Magic Theory', kind: 'Academic' }
		];
		const doc = applyCommands(
			newCharacter({ buildMethod: 'Priority', metatype: human }),
			cmds,
			ctx
		);
		const improvements = collectImprovements(doc, rules).improvements;
		const sheet = buildSheet(doc, { rules, improvements });
		return startCareer(doc, checkBuild(doc, { rules, improvements, sheet }), ctx);
	}

	it('starts with leftover karma (up to 7) and nuyen (up to 5,000)', () => {
		const doc = mage();
		expect(doc.created).toBe(true);
		expect(doc.expenses.map((e) => e.reason)).toEqual(['Starting Karma', 'Starting Nuyen']);
		expect(balances(doc)).toEqual({ karma: 7, nuyen: 5000, karmaEarned: 7 });
	});

	it('spends karma on attributes and skills at Chummer costs, and undoes it', () => {
		let doc = applyCareerCommand(
			mage(),
			{ type: 'addExpense', kind: 'Karma', amount: 100, reason: 'Run' },
			ctx
		);
		const before = sheetOf(doc);
		const wil = before.attributes.find((a) => a.abbrev === 'WIL')!.value;
		const costs = upgradeCosts(doc, before, rules);
		expect(costs.attributes.WIL).toBe((wil + 1) * 5);
		expect(costs.skills.Spellcasting).toBe(6 * 2);

		doc = applyCareerCommands(
			doc,
			[
				{ type: 'improveAttribute', abbrev: 'WIL' },
				{ type: 'improveSkill', name: 'Spellcasting' },
				{ type: 'improveSkill', name: 'Sneaking' },
				{ type: 'improveKnowledgeSkill', id: doc.knowledgeSkills[0]!.id },
				{ type: 'improveSkillGroup', name: 'Conjuring' }
			],
			ctx
		);
		const after = sheetOf(doc);
		expect(after.attributes.find((a) => a.abbrev === 'WIL')!.value).toBe(wil + 1);
		expect(after.skills.find((s) => s.name === 'Spellcasting')!.rating).toBe(6);
		expect(after.skills.find((s) => s.name === 'Sneaking')!.rating).toBe(1);
		expect(after.skills.find((s) => s.name === 'Summoning')!.rating).toBe(1);
		// 107 - WIL - Spellcasting 12 - new Sneaking 2 - new knowledge 1 - new group 5.
		expect(balances(doc).karma).toBe(107 - costs.attributes.WIL! - 12 - 2 - 1 - 5);

		// Undo every purchase, newest first.
		for (let i = doc.expenses.length - 1; i >= 3; i--)
			doc = applyCareerCommand(doc, { type: 'undoExpense', index: i }, ctx);
		const undone = sheetOf(doc);
		expect(undone.attributes.find((a) => a.abbrev === 'WIL')!.value).toBe(wil);
		expect(undone.skills.find((s) => s.name === 'Spellcasting')!.rating).toBe(5);
		expect(balances(doc).karma).toBe(107);
	});

	it('learns spells and buys gear, refusing what it cannot afford', () => {
		let doc = mage();
		expect(() =>
			applyCareerCommand(doc, { type: 'learnSpell', name: 'Manabolt' }, ctx)
		).not.toThrow();
		doc = applyCareerCommands(
			doc,
			[
				{ type: 'learnSpell', name: 'Manabolt' },
				{ type: 'buy', item: { type: 'addItem', kind: 'armor', name: 'Armor Jacket' } }
			],
			ctx
		);
		expect(doc.spells.map((s) => s.name)).toEqual(['Manabolt']);
		expect(balances(doc)).toMatchObject({ karma: 2, nuyen: 4000 });
		expect(doc.expenses.at(-1)).toMatchObject({ reason: 'Purchased Armor Jacket', amount: -1000 });

		expect(() => applyCareerCommand(doc, { type: 'learnSpell', name: 'Stunbolt' }, ctx)).toThrow(
			/Not enough karma/
		);
		expect(() =>
			applyCareerCommand(
				doc,
				{
					type: 'buy',
					item: { type: 'addItem', kind: 'cyberware', name: 'Wired Reflexes', rating: 3 }
				},
				ctx
			)
		).toThrow(/Not enough nuyen/);
		expect(() =>
			applyCareerCommand(doc, { type: 'learnComplexForm', name: 'Cleaner' }, ctx)
		).toThrow(/technomancers/);

		// Undo the purchase and the spell.
		doc = applyCareerCommand(doc, { type: 'undoExpense', index: doc.expenses.length - 1 }, ctx);
		doc = applyCareerCommand(doc, { type: 'undoExpense', index: doc.expenses.length - 1 }, ctx);
		expect(doc.armor).toEqual([]);
		expect(doc.spells).toEqual([]);
		expect(balances(doc)).toMatchObject({ karma: 7, nuyen: 5000 });
	});

	it('initiates for karma, raising the Magic maximum', () => {
		let doc = applyCareerCommand(
			mage(),
			{ type: 'addExpense', kind: 'Karma', amount: 30, reason: 'Run' },
			ctx
		);
		const max = sheetOf(doc).specialAttributes.find((a) => a.abbrev === 'MAG')!.totalMaximum;
		expect(upgradeCosts(doc, sheetOf(doc), rules).initiation).toBe(13);
		doc = applyCareerCommand(doc, { type: 'initiate', ordeal: true }, ctx);
		expect(doc.initiationGrades).toMatchObject([{ grade: 1, ordeal: true }]);
		expect(balances(doc).karma).toBe(37 - 12);
		expect(sheetOf(doc).specialAttributes.find((a) => a.abbrev === 'MAG')!.totalMaximum).toBe(
			max + 1
		);
		doc = applyCareerCommand(doc, { type: 'undoExpense', index: doc.expenses.length - 1 }, ctx);
		expect(doc.initiationGrades).toEqual([]);
	});

	it('computes initiation discounts like InitiationGrade.KarmaCost', () => {
		const settings = buildSettings(mage(), rules);
		expect(initiationCost(1, { technomancer: false }, settings)).toBe(13);
		expect(initiationCost(2, { technomancer: false, group: true, schooling: true }, settings)).toBe(
			13
		);
		expect(initiationCost(3, { technomancer: true, ordeal: true }, settings)).toBe(15);
	});

	it('allows free edits, manual expenses and refuses creation-only or bad commands', () => {
		const doc = mage();
		const named = applyCareerCommand(
			doc,
			{ type: 'setIdentity', field: 'alias', value: 'Hex' },
			ctx
		);
		expect(named.identity.alias).toBe('Hex');
		const spent = applyCareerCommand(
			doc,
			{ type: 'addExpense', kind: 'Nuyen', amount: -250.5, reason: 'Bribe' },
			ctx
		);
		expect(balances(spent).nuyen).toBe(4749.5);
		expect(spent.expenses.at(-1)!.undo?.kind).toBe('ManualSubtract');
		const back = applyCareerCommand(spent, { type: 'undoExpense', index: 2 }, ctx);
		expect(balances(back).nuyen).toBe(5000);

		const bad: AnyCommand[] = [
			{ type: 'setPriority', category: 'skills', value: 'A' },
			{ type: 'addExpense', kind: 'Karma', amount: 0, reason: '' },
			{ type: 'addExpense', kind: 'Nuyen', amount: 1e12, reason: '' },
			{ type: 'addExpense', kind: 'Essence' as 'Karma', amount: 1, reason: '' },
			{ type: 'improveAttribute', abbrev: 'XYZ' as 'BOD' },
			{ type: 'improveSkill', name: 'Underwater Basket Weaving' },
			{ type: 'improveKnowledgeSkill', id: 'missing' },
			{ type: 'improveSkillGroup', name: 'Nope' },
			{ type: 'buy', item: { type: 'addItem', kind: 'quality', name: 'Lucky' } },
			{ type: 'undoExpense', index: 0 },
			{ type: 'undoExpense', index: 99 }
		];
		for (const cmd of bad) expect(() => applyCareerCommand(doc, cmd, ctx)).toThrow(CommandError);

		// Entries Chummer wrote point at its own object ids: undoing them would refund without
		// taking anything back, so it is refused.
		const undo = (kind: string, objectId: string) => ({
			...doc,
			expenses: [
				...doc.expenses,
				{
					date: '',
					amount: -10,
					reason: 'x',
					type: 'Karma' as const,
					refund: false,
					undo: { kind, objectId }
				}
			]
		});
		for (const [kind, id] of [
			['ImproveAttribute', '0b4a8a1e-0000-4000-8000-000000000000'],
			['ImproveSkill', 'Pistols'],
			['ImproveSkillGroup', 'Firearms'],
			['ImproveInitiateGrade', 'missing'],
			['AddGear', 'missing'],
			['AddQuality', 'missing']
		])
			expect(() =>
				applyCareerCommand(undo(kind!, id!), { type: 'undoExpense', index: 2 }, ctx)
			).toThrow(/cannot be undone here/);
		const building = { ...doc, created: false };
		expect(() =>
			applyCareerCommand(building, { type: 'setIdentity', field: 'alias', value: 'x' }, ctx)
		).toThrow(/still being built/);
	});

	it('refuses initiation for mundanes and raising a maxed attribute', () => {
		const human = { name: 'Human', category: 'Metahuman' };
		const mundane = startCareer(
			newCharacter({ buildMethod: 'Karma', metatype: human }),
			{
				pools: { karma: { used: 0, available: 100 }, nuyen: { used: 0, available: 0 } },
				settings: buildSettings(newCharacter({ buildMethod: 'Karma', metatype: human }), rules)
			} as unknown as Parameters<typeof startCareer>[1],
			ctx
		);
		expect(() => applyCareerCommand(mundane, { type: 'initiate' }, ctx)).toThrow(/awakened/);
		const maxed = { ...mundane, attributes: { BOD: { base: 0, karma: 5 } } };
		expect(() =>
			applyCareerCommand(maxed, { type: 'improveAttribute', abbrev: 'BOD' }, ctx)
		).toThrow(/maximum/);
	});
});
