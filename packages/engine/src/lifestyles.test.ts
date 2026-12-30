// SPDX-License-Identifier: GPL-3.0-or-later
import { RulesIndex } from '@chummer/data';
import { describe, expect, it } from 'vitest';
import { newCharacter, type Character } from './character.ts';
import { applyCommand, applyCommands, CommandError, type Command } from './commands.ts';
import { improvement, type Improvement } from './improvement.ts';
import {
	lifestyleCost,
	lifestyleIncrement,
	lifestyleMonthlyCost,
	lifestylePoints,
	lifestylePurchased
} from './lifestyles.ts';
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

	it('charges hospitals by the day, and nothing more for what is owned', () => {
		const [l] = low().lifestyles;
		const [bed] = start([
			{ type: 'addItem', kind: 'lifestyle', name: 'Hospitalized, Basic' }
		]).lifestyles;
		expect(lifestyleIncrement(l!, rules)).toBe('month');
		expect(lifestyleIncrement(bed!, rules)).toBe('day');
		const owned = (x: typeof l, months: number) => lifestylePurchased({ ...x!, months }, rules);
		expect([owned(l, 99), owned(l, 100)]).toEqual([false, true]);
		expect([owned(bed, 3043), owned(bed, 3044)]).toEqual([false, true]);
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

	it('shows how the cost adds up', () => {
		const lines = (doc: Character, change = {}, imps: Improvement[] = []) => {
			const l = { ...doc.lifestyles[0]!, ...change };
			const { cost, formula: f } = lifestyleCost(doc, l, rules, imps, (i) => i.sourceName);
			expect(cost).toBeCloseTo(lifestyleMonthlyCost(doc, l, rules, imps), 1);
			return f && `${f.parts.map((p) => `${p.label} ${p.value}`).join(' | ')} = ${f.total}`;
		};
		expect(lines(low())).toBeUndefined();
		expect(lines(withQualities(low(), ['Extra Secure', 'Cramped', 'Special Work Area']))).toBe(
			'Low 2000 | Extra Secure, +20% 400 | Cramped, -10% -240 | Special Work Area 1000 = 3160'
		);
		expect(lines(low(), { roommates: 2, splitCost: true, percentage: 50 })).toBe(
			'Low 2000 | Roommates, +20% 400 | Split between 3 -1600 | Your share, 50% -400 = 400'
		);
		expect(lines(low(), { trustFund: true })).toBe('Low 2000 | Trust fund -2000 = 0');
		expect(lines(low(), { comforts: 1 })).toBe(
			'Low 2000 | Comforts, area and security, +10% 200 = 2200'
		);
		const cost = (value: number, source: 'Metatype' | 'Quality', sourceName: string) =>
			improvement({ type: 'LifestyleCost', value, source, sourceName });
		expect(lines(low(), {}, [cost(100, 'Metatype', 'Troll'), cost(-10, 'Quality', 'Lining')])).toBe(
			'Low 2000 | Troll, +100% 2000 | Lining, -10% -400 = 3600'
		);
		expect(lines(withQualities(low(), ['DocWagon Contract, Basic']))).toBe(
			'Low 2000 | DocWagon Contract, Basic 416.67 = 2416.67'
		);
	});

	it('adds entertainment assets before the split and outings after', () => {
		const doc = low();
		const l = doc.lifestyles[0]!;
		const q = (name: string) => ({ id: name, sourceId: '', name, builtIn: false, free: false });
		const fancy = { ...l, qualities: [q('Armory'), q('Local Bar Patron')] };
		expect(lifestyleMonthlyCost(doc, fancy, rules)).toBe(2000 + 1000 + 25);
	});

	it('prices advanced points by the lifestyle, and services by its base cost', () => {
		const made = (name: string, fields: Record<string, string>) => ({
			...{ id: name, name, source: 'SR5', page: '1' },
			node: { n: 'x', c: Object.entries({ name, ...fields }).map(([n, t]) => ({ n, t })) }
		});
		const files = { ...rules.bundle.files };
		files['lifestyles.xml'] = {
			lifestyles: [
				made('Den', {
					cost: '1000',
					costforarea: '10',
					costforcomforts: '30',
					costforsecurity: '50'
				})
			],
			qualities: [
				made('Cleaner', { category: 'Entertainment - Service', multiplierbaseonly: '10' }),
				made('Shows', { category: 'Entertainment - Outing', multiplier: '20', cost: '5' })
			]
		} as never;
		const own = new RulesIndex({ ...rules.bundle, files });
		const doc = low();
		const den = { ...doc.lifestyles[0]!, sourceId: 'Den', name: 'Den', baseLifestyle: 'Den' };
		const cost = (more: object) =>
			lifestyleMonthlyCost(doc, { ...den, ...more } as typeof den, own);
		expect(cost({})).toBe(1000);
		// 10% a point, and what each point costs there: 1300 + 1 × 10 + 2 × 30.
		expect(cost({ area: 1, comforts: 2 })).toBe(1370);
		expect(cost({ security: 1 })).toBe(1150);
		const q = (name: string) => ({ id: name, sourceId: name, name, builtIn: false, free: false });
		expect(cost({ qualities: [q('Shows')] })).toBe(1205);
		// CHUMMER: a service that raises the base cost does so before the split, and adds it again after.
		expect(cost({ qualities: [q('Cleaner')] })).toBe(1100 + 1100);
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

	it('buys advanced lifestyle points within the maxima and the LP budget', () => {
		let doc = low();
		const id = doc.lifestyles[0]!.id;
		const set = (d: Character, c: Partial<Extract<Command, { type: 'setLifestyle' }>>) =>
			applyCommand(d, { type: 'setLifestyle', id, ...c }, ctx);
		expect(() => set(doc, { comforts: 1 })).not.toThrow();
		// Standard lifestyles keep no points.
		expect(set(doc, { comforts: 1 }).lifestyles[0]!.comforts).toBe(0);
		doc = set(doc, { styleType: 'Advanced', comforts: 1 });
		const p = lifestylePoints(doc.lifestyles[0]!, rules);
		// Low: 3 LP; comforts 2 to 3, area 2 to 3, security 2 to 3.
		expect(p).toMatchObject({ lp: 3, totalLP: 2, allowBonusLP: false });
		expect(p.categories.comforts).toEqual({
			base: 2,
			points: 1,
			qualities: 0,
			total: 3,
			maximum: 3
		});
		// One point: 10% more.
		expect(monthly(doc)).toBeCloseTo(2200);
		expect(() => set(doc, { comforts: 2 })).toThrow('Comforts can be at most 3.');
		doc = set(doc, { area: 1, security: 1 });
		expect(lifestylePoints(doc.lifestyles[0]!, rules).totalLP).toBe(0);
		expect(monthly(doc)).toBeCloseTo(2600);
		// Armory needs an advanced lifestyle, and LP to pay for it.
		expect(() => withQualities(doc, ['Armory'])).toThrow(CommandError);
		doc = set(doc, { area: 0, security: 0 });
		doc = withQualities(doc, ['Armory']);
		expect(doc.lifestyles[0]!.qualities[0]!.name).toBe('Armory');
		expect(() => set(doc, { bonusLP: 1 })).toThrow('Low does not allow bonus LP.');
		expect(() => set(doc, { area: -1 })).toThrow(CommandError);
		expect(() => set(doc, { styleType: 'Mansion' as never })).toThrow(CommandError);
		expect(() => applyCommand(doc, { type: 'setLifestyle', id: 'nope', comforts: 1 }, ctx)).toThrow(
			CommandError
		);
		doc = set(doc, { styleType: 'Standard' });
		expect(doc.lifestyles[0]).toMatchObject({ comforts: 0, area: 0, security: 0 });
	});

	it('lets Traveler take bonus LP, capped at twice its LP', () => {
		let doc = start([{ type: 'addItem', kind: 'lifestyle', name: 'Traveler' }]);
		doc = applyCommand(
			doc,
			{ type: 'setLifestyle', id: doc.lifestyles[0]!.id, styleType: 'Advanced', bonusLP: 9 },
			ctx
		);
		const p = lifestylePoints(doc.lifestyles[0]!, rules);
		// Its 2 LP and a bonus of 4.
		expect(p).toMatchObject({ lp: 2, totalLP: 6 });
	});

	it('uses the copied records of a lifestyle its ruleset does not have', () => {
		const doc = withQualities(low(), ['Cramped', 'Special Work Area']);
		const lifestyle = doc.lifestyles[0]!;
		const points = lifestylePoints(lifestyle, rules);
		const files = { ...rules.bundle.files };
		files['lifestyles.xml'] = { ...files['lifestyles.xml'], lifestyles: [], qualities: [] };
		const bare = new RulesIndex({ ...rules.bundle, files });
		expect(lifestyleMonthlyCost(doc, lifestyle, bare, [])).toBe(0);
		lifestyle.snapshot = rules.find('lifestyle', '', 'Low')!.node;
		for (const q of lifestyle.qualities)
			q.snapshot = rules.find('lifestyleQuality', q.sourceId, q.name)!.node;
		expect(lifestyleMonthlyCost(doc, lifestyle, bare, [])).toBe(2800);
		expect(lifestylePoints(lifestyle, bare)).toEqual(points);
	});
});
