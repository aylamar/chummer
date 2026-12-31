// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { RulesIndex } from '@chummer/data';
import { newCharacter, type Character } from './character.ts';
import { applyCommand, applyCommands, CommandError, type Command } from './commands.ts';
import { applyCareerCommand } from './career.ts';
import { nuyenOfItems } from './build.ts';
import { collectImprovements } from './collect.ts';
import { buildSheet } from './sheet.ts';
import { componentEffects, drugGrades, drugOptions } from './drugs.ts';
import { dataBundle, haveCharacters } from './test-utils/chum5.ts';

describe.skipIf(!haveCharacters)('drugs (Drugs.cs)', () => {
	const rules = new RulesIndex(dataBundle());
	let n = 0;
	const ctx = { rules, newId: () => `d-${++n}`, now: () => '2080-01-01' };
	const start = (cmds: Command[]): Character =>
		applyCommands(
			newCharacter({ buildMethod: 'Karma', metatype: { name: 'Human', category: 'Metahuman' } }),
			[{ type: 'setAttribute', abbrev: 'BOD', base: 3 }, ...cmds],
			ctx
		);
	const imps = (d: Character) => collectImprovements(d, rules).improvements;
	const sheet = (d: Character) => buildSheet(d, { rules, improvements: imps(d) });

	it('reads grades and component effects', () => {
		expect(drugGrades(rules)).toEqual(['Standard', 'Street Cooked', 'Pharmaceutical', 'Designer']);
		const crush = componentEffects(rules.find('drugComponent', '', 'Crush')!.node);
		expect(crush.map((e) => e.level)).toEqual([0, 1, 2]);
		expect(crush[0]!.attributes).toMatchObject({ STR: 1, INT: -1 });
		const options = drugOptions(rules);
		expect(options.components.find((c) => c.name === 'Crush')).toMatchObject({
			category: 'Block',
			levels: [0, 1, 2],
			cost: '20'
		});
		expect(options.components.find((c) => c.name === 'Speed Enhancer')?.limit).toBe(3);
	});

	it('buys catalog drugs, which apply only once a dose is taken', () => {
		let doc = start([{ type: 'addItem', kind: 'drug', name: 'Jazz', qty: 3 }]);
		const jazz = doc.drugs[0]!;
		expect(nuyenOfItems(doc, rules)).toBe(225);
		const s = sheet(doc).drugs[0]!;
		expect(s).toMatchObject({
			name: 'Jazz',
			cost: 75,
			avail: '2R',
			addictionRating: 8,
			addictionThreshold: 3,
			attributes: { REA: 1 },
			limits: { Physical: 1 },
			initiativeDice: 2,
			durationDice: '{D6}*600',
			active: false
		});
		const before = sheet(doc);
		doc = applyCommand(doc, { type: 'useDose', id: jazz.id }, ctx);
		expect(doc.drugs[0]).toMatchObject({ qty: 2, active: true });
		const after = sheet(doc);
		expect(after.derived.initiativeDice).toBe(before.derived.initiativeDice + 2);
		expect(after.derived.limitPhysical).toBe(before.derived.limitPhysical + 1);
		doc = applyCommand(doc, { type: 'setDrugActive', id: jazz.id, active: false }, ctx);
		expect(sheet(doc).derived.initiativeDice).toBe(before.derived.initiativeDice);
	});

	it('works out Bliss duration from Body, and its quality', () => {
		let doc = start([{ type: 'addItem', kind: 'drug', name: 'Bliss' }]);
		const body = sheet(doc).attributes.find((a) => a.abbrev === 'BOD')!.totalValue;
		expect(sheet(doc).drugs[0]!.duration).toBe((6 - body) * 3600);
		doc = applyCommand(doc, { type: 'useDose', id: doc.drugs[0]!.id }, ctx);
		expect(imps(doc).filter((i) => i.type === 'SpecificQuality')).toEqual([
			expect.objectContaining({ improvedName: 'High Pain Tolerance', rating: 3, source: 'Drug' })
		]);
		expect(() => applyCommand(doc, { type: 'useDose', id: doc.drugs[0]!.id }, ctx)).toThrow(
			CommandError
		);
	});

	it('builds custom drugs from one foundation and its enhancers', () => {
		const custom = (components: { name: string; level?: number }[]) =>
			start([{ type: 'addItem', kind: 'drug', name: 'Red Line', grade: 'Designer', components }]);
		let doc = custom([{ name: 'Tank' }, { name: 'Crush', level: 1 }]);
		const s = sheet(doc).drugs[0]!;
		expect(s).toMatchObject({
			name: 'Red Line',
			custom: true,
			category: 'Custom Drugs',
			grade: 'Designer',
			cost: 95,
			addictionRating: 6,
			addictionThreshold: 2
		});
		expect(s.avail).toBe('5R');
		expect(s.qualities).toEqual([{ name: 'High Pain Tolerance', rating: 3 }]);
		expect(s.attributes.BOD).toBe(2);
		const bod = () => sheet(doc).attributes.find((a) => a.abbrev === 'BOD')!.totalValue;
		const before = bod();
		doc = applyCommand(doc, { type: 'setDrugActive', id: doc.drugs[0]!.id, active: true }, ctx);
		expect(bod()).toBe(before + 2);

		expect(() => custom([{ name: 'Crush' }])).toThrow(CommandError);
		expect(() => custom([{ name: 'Tank' }, { name: 'Genius' }])).toThrow(CommandError);
		expect(() => custom([{ name: 'Tank' }, { name: 'Crush', level: 7 }])).toThrow(CommandError);
		expect(() => custom([{ name: 'Tank' }, { name: 'Nope' }])).toThrow(CommandError);
		expect(() =>
			custom([
				{ name: 'Tank' },
				{ name: 'Speed Enhancer' },
				{ name: 'Speed Enhancer' },
				{ name: 'Speed Enhancer' },
				{ name: 'Speed Enhancer' }
			])
		).toThrow(CommandError);
		expect(() =>
			start([{ type: 'addItem', kind: 'drug', name: 'Jazz', grade: 'Homebrew' }])
		).toThrow(CommandError);
		expect(() => start([{ type: 'addItem', kind: 'drug', name: 'Nope' }])).toThrow(CommandError);
		expect(() => start([{ type: 'addItem', kind: 'drug', name: 'Jazz', qty: 0 }])).toThrow(
			CommandError
		);
		expect(() =>
			start([{ type: 'addItem', kind: 'drug', name: ' ', components: [{ name: 'Tank' }] }])
		).toThrow(CommandError);
	});

	it('buys drugs with nuyen in career mode, and removes them', () => {
		let doc = applyCareerCommand(
			{ ...start([]), created: true },
			{ type: 'addExpense', kind: 'Nuyen', amount: 1000, reason: 'Run' },
			ctx
		);
		doc = applyCareerCommand(
			doc,
			{ type: 'buy', item: { type: 'addItem', kind: 'drug', name: 'Jazz', qty: 2 } },
			ctx
		);
		expect(doc.expenses.at(-1)).toMatchObject({ amount: -150, type: 'Nuyen' });
		doc = applyCareerCommand(doc, { type: 'useDose', id: doc.drugs[0]!.id }, ctx);
		expect(doc.drugs[0]!.qty).toBe(1);
		doc = applyCommand(doc, { type: 'removeItem', kind: 'drug', id: doc.drugs[0]!.id }, ctx);
		expect(doc.drugs).toEqual([]);
		expect(() =>
			applyCommand(doc, { type: 'setDrugActive', id: 'nope', active: true }, ctx)
		).toThrow(CommandError);
	});

	it('sums limits, initiative, speed and duration, with duration improvements', () => {
		let doc = start([
			{ type: 'addItem', kind: 'quality', name: 'Black Market Pipeline', extra: 'Drugs' },
			{
				type: 'addItem',
				kind: 'drug',
				name: 'Edge',
				discounted: true,
				components: [
					{ name: 'Charmer' },
					{ name: 'Shock and Awe', level: 0 },
					{ name: 'Ingestion Enhancer' },
					{ name: 'Speed Enhancer' },
					{ name: 'Duration Enhancer' }
				]
			}
		]);
		const s = sheet(doc).drugs[0]!;
		expect(s.limits.Social).toBe(1);
		expect(s.initiativeDice).toBe(1);
		expect(s.speed).toBe(-3);
		expect(s.duration).toBe(1);
		expect(s.infos).toEqual(['Ingestion']);
		expect(s.cost).toBeCloseTo((75 + 40 + 50 + 50 + 50) * 0.9);
		doc = applyCommands(
			doc,
			[
				{
					type: 'addCustomImprovement',
					improvement: { name: 'Slow metabolism', type: 'DrugDuration', value: 9 }
				},
				{
					type: 'addCustomImprovement',
					improvement: { name: 'Half', type: 'DrugDurationMultiplier', value: 50 }
				},
				{ type: 'setDrugActive', id: doc.drugs[0]!.id, active: true }
			],
			ctx
		);
		expect(sheet(doc).drugs[0]!.duration).toBe(5);
		expect(imps(doc).some((i) => i.source === 'Drug' && i.type === 'SocialLimit')).toBe(true);
	});

	it('raises only what a drug raises with Narco, in the numbers shown and once taken', () => {
		const taken = (name: string, narco: boolean) =>
			start([
				...(narco ? [{ type: 'addItem', kind: 'bioware', name: 'Narco' } as const] : []),
				name === 'Custom'
					? {
							type: 'addItem',
							kind: 'drug',
							name,
							components: [{ name: 'Tank' }, { name: 'Crush' }]
						}
					: { type: 'addItem', kind: 'drug', name },
				...(['AGI', 'REA', 'STR', 'WIL', 'INT', 'CHA'] as const).map(
					(abbrev) => ({ type: 'setAttribute', abbrev, base: 2 }) as const
				)
			]);
		const shown = (name: string) =>
			[false, true].map((narco) => sheet(taken(name, narco)).drugs[0]!.attributes);
		const gained = (name: string) => {
			const doc = taken(name, true);
			const active = { ...doc, drugs: [{ ...doc.drugs[0]!, active: true }] };
			const [before, after] = [doc, active].map((d) => sheet(d).attributes);
			return Object.fromEntries(
				after!.flatMap((a, i) => {
					const change = a.totalValue - before![i]!.totalValue;
					return change ? [[a.abbrev, change]] : [];
				})
			);
		};
		const kamikaze = { AGI: 1, BOD: 1, STR: 2, WIL: 1 };
		const raised = { AGI: 2, BOD: 2, STR: 3, WIL: 2 };
		expect(shown('Kamikaze')).toEqual([kamikaze, raised]);
		expect(gained('Kamikaze')).toEqual(raised);
		// What a drug lowers it lowers as before.
		expect(shown('Bliss')).toEqual([{ REA: -1 }, { REA: -1 }]);
		expect(gained('Bliss')).toEqual({ REA: -1 });
		// A custom drug counts too.
		const [plain, more] = shown('Custom');
		expect(plain!.INT).toBeLessThan(0);
		expect(more).toEqual(
			Object.fromEntries(Object.entries(plain!).map(([k, v]) => [k, v > 0 ? v + 1 : v]))
		);
		expect(gained('Custom')).toEqual(more);
	});
});
