// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { RulesIndex } from '@chummer/data';
import { newCharacter, type Character } from './character.ts';
import { applyCommand, applyCommands, CommandError, type Command } from './commands.ts';
import { applyCareerCommand } from './career.ts';
import { checkBuild, nuyenOfItems } from './build.ts';
import { collectImprovements } from './collect.ts';
import { buildSheet } from './sheet.ts';
import { dataBundle, haveCharacters } from './test-utils/chum5.ts';

describe.skipIf(!haveCharacters)('purchase options', () => {
	const rules = new RulesIndex(dataBundle());
	let n = 0;
	const ctx = { rules, newId: () => `p-${++n}`, now: () => '2080-01-01' };
	const start = (cmds: Command[]): Character =>
		applyCommands(
			newCharacter({ buildMethod: 'Karma', metatype: { name: 'Human', category: 'Metahuman' } }),
			cmds,
			ctx
		);
	const imps = (d: Character) => collectImprovements(d, rules).improvements;
	const worth = (d: Character) => nuyenOfItems(d, rules, { improvements: imps(d) });

	it('takes 10% off with a black market discount, which needs Black Market Pipeline', () => {
		const knife = { type: 'addItem', kind: 'weapon', name: 'Combat Knife' } as const;
		expect(() => start([{ ...knife, discounted: true }])).toThrow(CommandError);
		const pipeline = (extra: string) =>
			({ type: 'addItem', kind: 'quality', name: 'Black Market Pipeline', extra }) as const;
		expect(() =>
			start([{ type: 'addItem', kind: 'quality', name: 'Black Market Pipeline' }])
		).toThrow(/black market category/);
		// Port of GenerateBlackMarketMappings: only categories whose blackmarket attribute names the
		// category picked for the quality.
		expect(
			start([pipeline('Cyberware'), { ...knife, discounted: true }]).weapons[0]!.discounted
		).toBe(undefined);
		const doc = start([pipeline('Weapons'), { ...knife, discounted: true }]);
		// A weapon accessory goes by its weapon's category.
		const pistol = start([
			pipeline('Weapons'),
			{ type: 'addItem', kind: 'weapon', name: 'Ares Predator V' }
		]);
		const scope = applyCommand(
			pistol,
			{
				type: 'addItem',
				kind: 'accessory',
				name: 'Imaging Scope',
				parentId: pistol.weapons[0]!.id,
				discounted: true
			},
			ctx
		);
		expect(scope.weapons[0]!.accessories.find((a) => a.name === 'Imaging Scope')!.discounted).toBe(
			true
		);
		expect(doc.weapons[0]!.discounted).toBe(true);
		expect(worth(doc)).toBeCloseTo(300 * 0.9);
		expect(buildSheet(doc, { rules, improvements: imps(doc) }).purchase.blackMarketDiscount).toBe(
			true
		);
		expect(() =>
			applyCommand(
				doc,
				{ type: 'addItem', kind: 'quality', name: 'Toughness', discounted: true },
				ctx
			)
		).toThrow(CommandError);
	});

	it('pays stolen gear from the Stolen Gear allowance at creation', () => {
		expect(() =>
			start([{ type: 'addItem', kind: 'weapon', name: 'Combat Knife', stolen: true }])
		).toThrow(CommandError);
		const doc = start([
			{ type: 'addItem', kind: 'quality', name: 'Stolen Gear' },
			{ type: 'addItem', kind: 'weapon', name: 'Combat Knife', stolen: true },
			{ type: 'addItem', kind: 'weapon', name: 'Ares Predator V' }
		]);
		const improvements = imps(doc);
		const check = checkBuild(doc, {
			rules,
			improvements,
			sheet: buildSheet(doc, { rules, improvements })
		});
		expect(check.pools.stolen).toEqual({ label: 'Stolen gear', used: 300, available: 10000 });
		expect(check.pools.nuyen.used).toBe(725);
	});

	it('buys for free or with a markup in career mode', () => {
		let doc = applyCareerCommand(
			{ ...start([]), created: true },
			{ type: 'addExpense', kind: 'Nuyen', amount: 5000, reason: 'Run' },
			ctx
		);
		const buy = (extra: { free?: boolean; markup?: number }) =>
			applyCareerCommand(
				doc,
				{ type: 'buy', item: { type: 'addItem', kind: 'weapon', name: 'Combat Knife' }, ...extra },
				ctx
			);
		doc = buy({ markup: 50 });
		expect(doc.expenses.at(-1)).toMatchObject({ amount: -450, type: 'Nuyen' });
		const count = doc.expenses.length;
		doc = buy({ free: true });
		expect(doc.expenses).toHaveLength(count);
		expect(doc.weapons).toHaveLength(2);
		expect(() => buy({ markup: -100 })).toThrow(CommandError);
	});
});
