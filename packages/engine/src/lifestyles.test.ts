// SPDX-License-Identifier: GPL-3.0-or-later
import { RulesIndex } from '@chummer/data';
import { describe, expect, it } from 'vitest';
import { newCharacter, type Character } from './character.ts';
import { applyCommands, CommandError, type Command } from './commands.ts';
import { improvement } from './improvement.ts';
import { lifestyleMonthlyCost } from './lifestyles.ts';
import { dataBundle, haveCharacters } from './test-utils/chum5.ts';

describe.skipIf(!haveCharacters)('lifestyle costs', () => {
	const rules = new RulesIndex(dataBundle());
	let n = 0;
	const ctx = { rules, newId: () => `l-${++n}` };
	const human = { name: 'Human', category: 'Metahuman' };
	const start = (cmds: Command[]) =>
		applyCommands(newCharacter({ buildMethod: 'Karma', metatype: human }), cmds, ctx);
	const low = () => start([{ type: 'addItem', kind: 'lifestyle', name: 'Low' }]);
	const withQualities = (doc: Character, names: string[]) =>
		applyCommands(
			doc,
			names.map((name) => ({
				type: 'addItem',
				kind: 'lifestyleQuality',
				name,
				parentId: doc.lifestyles[0]!.id,
				...(name === 'Special Work Area' ? { extra: 'Workshop' } : {})
			})),
			ctx
		);
	const monthly = (doc: Character, imps = []) =>
		lifestyleMonthlyCost(doc, doc.lifestyles[0]!, rules, imps);

	it('applies quality multipliers, flat costs and contracts in Chummer order', () => {
		expect(monthly(low())).toBe(2000);
		const doc = withQualities(low(), ['Cramped', 'Special Work Area']);
		// (2000 x 0.9) + 1000.
		expect(monthly(doc)).toBe(2800);
		const contract = withQualities(low(), ['DocWagon Contract, Basic']);
		expect(monthly(contract)).toBeCloseTo(2000 + 5000 / 12, 6);
		// Extra Secure multiplies the base cost only.
		expect(monthly(withQualities(low(), ['Extra Secure']))).toBe(2400);
	});

	it('shares the cost with roommates, and pays nothing on a trust fund', () => {
		const doc = low();
		const l = doc.lifestyles[0]!;
		expect(lifestyleMonthlyCost(doc, { ...l, roommates: 2 }, rules)).toBeCloseTo(2400, 6);
		expect(lifestyleMonthlyCost(doc, { ...l, roommates: 2, splitCost: true }, rules)).toBeCloseTo(
			800,
			6
		);
		expect(lifestyleMonthlyCost(doc, { ...l, trustFund: true }, rules)).toBe(0);
		expect(lifestyleMonthlyCost(doc, { ...l, percentage: 50 }, rules)).toBe(1000);
		const builtIn = withQualities(low(), ['Cramped']);
		const q = builtIn.lifestyles[0]!;
		expect(
			lifestyleMonthlyCost(
				builtIn,
				{ ...q, qualities: [{ ...q.qualities[0]!, builtIn: true }] },
				rules
			)
		).toBe(2000);
		const swa = withQualities(low(), ['Special Work Area']).lifestyles[0]!;
		expect(
			lifestyleMonthlyCost(
				doc,
				{ ...swa, qualities: [{ ...swa.qualities[0]!, free: true }] },
				rules
			)
		).toBe(2000);
	});

	it('adds entertainment assets before the split and outings after', () => {
		const doc = low();
		const l = doc.lifestyles[0]!;
		const q = (name: string) => ({ id: name, sourceId: '', name, builtIn: false, free: false });
		const fancy = { ...l, qualities: [q('Armory'), q('Local Bar Patron')] };
		expect(lifestyleMonthlyCost(doc, fancy, rules)).toBe(2000 + 1000 + 25);
	});

	it('applies LifestyleCost improvements: dependents, then metatype, then the rest', () => {
		const doc = start([
			{ type: 'addItem', kind: 'lifestyle', name: 'Low' },
			{ type: 'addItem', kind: 'quality', name: 'Dependent (Nuisance)' }
		]);
		const dependents = doc.qualities.find((q) => q.name.includes('Dependent'));
		const imp = (source: string, sourceName: string, value: number, more = {}) =>
			improvement({ type: 'LifestyleCost', source, sourceName, value, ...more } as never);
		const list = [
			imp('Metatype', 'Troll', 100),
			imp('Quality', dependents?.id ?? 'x', 10),
			imp('Gear', 'g', 10),
			imp('Gear', 'once', 50, { condition: 'once' }),
			imp('Gear', 'other', 50, { improvedName: 'High' }),
			imp('Gear', 'off', 50, { enabled: false })
		];
		expect(dependents).toBeDefined();
		expect(monthly(doc, list as never)).toBeCloseTo(2000 * 1.1 * 2 * 1.1, 6);
	});

	it('adds lifestyle qualities only to standard-lifestyle choices and only once', () => {
		const doc = low();
		expect(() => withQualities(doc, ['Armory'])).toThrow('Armory needs an advanced lifestyle.');
		const one = withQualities(doc, ['Cramped']);
		expect(() => withQualities(one, ['Cramped'])).toThrow(CommandError);
		expect(() =>
			applyCommands(doc, [{ type: 'addItem', kind: 'lifestyleQuality', name: 'Cramped' }], ctx)
		).toThrow('Pick the lifestyle to add it to.');
		const id = one.lifestyles[0]!.qualities[0]!.id;
		const removed = applyCommands(one, [{ type: 'removeItem', kind: 'lifestyleQuality', id }], ctx);
		expect(removed.lifestyles[0]!.qualities).toEqual([]);
	});
});
