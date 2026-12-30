// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { RulesIndex } from '@chummer/data';
import { balances, type AnyCommand } from './career.ts';
import { newCharacter, parseCharacter, type Character } from './character.ts';
import { CommandError } from './commands.ts';
import { dataBundle, haveCharacters } from './test-utils/chum5.ts';
import { applyAnyCommand, MAX_WISHES, planWishes, withWish } from './wishlist.ts';

describe.skipIf(!haveCharacters)('wishlist', () => {
	const rules = new RulesIndex(dataBundle());
	let n = 0;
	const ctx = { rules, newId: () => `w-${++n}`, now: () => '2080-01-01' };
	const run = (doc: Character, ...cmds: AnyCommand[]) => {
		const next = cmds.reduce((d, c) => applyAnyCommand(d, c, ctx), doc);
		// What is saved must open again.
		expect(parseCharacter(JSON.parse(JSON.stringify(next)))).toEqual(next);
		return next;
	};
	const start = (created = true, nuyen = 100_000) =>
		run(
			parseCharacter(
				JSON.parse(
					JSON.stringify(
						newCharacter({
							buildMethod: 'Karma',
							metatype: { name: 'Human', category: 'Metahuman' },
							created
						})
					)
				)
			),
			...(created
				? [{ type: 'addExpense', kind: 'Nuyen', amount: nuyen, reason: 'Pay' } as const]
				: [])
		);
	const wish = (
		kind: string,
		name: string,
		more: Record<string, unknown> = {},
		buy: Record<string, unknown> = {}
	) => ({ type: 'addWish', item: { type: 'addItem', kind, name, ...more }, ...buy }) as AnyCommand;
	const named = (doc: Character, name: string) => doc.wishlist.find((w) => w.name === name)!;
	const plan = (doc: Character) => {
		const p = planWishes(doc, ctx);
		return { ...p, of: (name: string) => p.wishes.find((w) => w.id === named(doc, name).id)! };
	};

	it('tries out ware: its cost, Essence and what it changes', () => {
		const doc = run(
			start(),
			wish('cyberware', 'Wired Reflexes', { rating: 1 }),
			wish('bioware', 'Muscle Toner', { rating: 2 }, { planned: false })
		);
		const p = plan(doc);
		expect(p.of('Wired Reflexes')).toMatchObject({
			cost: 39_000,
			essence: 2,
			rating: { min: 1, max: 3 }
		});
		expect(p.of('Muscle Toner')).toMatchObject({ cost: 64_000, essence: 0.4 });
		expect(p.cost).toBe(39_000);
		expect(p.essence).toEqual({ before: 6, after: 4 });
		expect(p.changes).toContainEqual({ name: 'REA', before: '1', after: '2' });
		expect(p.changes).toContainEqual({ name: 'Initiative', before: '2 + 1d6', after: '3 + 2d6' });
		expect(p.warnings).toEqual([]);
		// Nothing is on the character yet.
		expect(doc.cyberware).toEqual([]);
		expect(balances(doc).nuyen).toBe(100_000);

		// Another rating and grade change the price and the Essence.
		const id = named(doc, 'Wired Reflexes').id;
		const better = plan(run(doc, { type: 'updateWish', id, rating: 2, grade: 'Alphaware' }));
		expect(better.of('Wired Reflexes')).toMatchObject({ cost: 178_800, essence: 2.4 });
		expect(() => run(doc, { type: 'updateWish', id, rating: 9 })).toThrow(CommandError);
		expect(() => run(doc, { type: 'updateWish', id, grade: 'Shiny' })).toThrow(/Unknown grade/);
	});

	it('builds a drone with mods, and buys it with them', () => {
		let doc = run(start(), wish('vehicle', 'MCT Tunneler (Medium)'));
		const drone = doc.wishlist[0]!;
		const mod = { parentId: drone.id, rating: 1 };
		doc = run(doc, wish('vehicleMod', 'Handling Enhancement', mod));
		expect(withWish(doc, drone.id, ctx).vehicles[0]!.id).toBe(drone.id);
		expect(withWish(doc, 'other', ctx)).toBe(doc);
		const p = plan(doc);
		expect(p.of(drone.name).stats).toBe(
			'Handling 4 · Speed 0 · Accel 0 · Body 3 · Armor 6 · Pilot 2 · Sensor 2 · 4 of 4 mod slots used'
		);
		expect(p.cost).toBe(p.of(drone.name).cost! + p.of('Handling Enhancement').cost!);

		const fitted = named(doc, 'Handling Enhancement').id;
		expect(() => run(doc, { type: 'buyWishes', ids: [fitted] })).toThrow(/first, or together/);
		const both = run(doc, { type: 'buyWishes', ids: [fitted, drone.id] });
		expect(both.wishlist).toEqual([]);
		expect(both.vehicles[0]!.mods.map((m) => m.id)).toContain(fitted);
		expect(balances(both).nuyen).toBe(100_000 - p.cost);
		// Each is an expense of its own, which can be undone.
		expect(both.expenses.map((e) => e.undo?.kind).slice(1)).toEqual([
			'AddVehicle',
			'AddVehicleMod'
		]);
		const undone = run(both, { type: 'undoExpense', index: 2 });
		expect(undone.vehicles[0]!.mods.map((m) => m.id)).not.toContain(fitted);

		// Bought alone, the drone keeps its id, so the mod can follow later.
		const one = run(doc, { type: 'buyWishes', ids: [drone.id] });
		expect(plan(one).of('Handling Enhancement').problem).toBeUndefined();
		const later = run(one, { type: 'buyWishes', ids: [fitted] });
		expect(later.wishlist).toEqual([]);
		expect(later.vehicles[0]!.mods.at(-1)).toEqual(both.vehicles[0]!.mods.at(-1));
		// If the drone goes first, the mod says so instead.
		const sold = run(one, { type: 'removeItem', kind: 'vehicle', id: drone.id });
		expect(plan(sold)).toMatchObject({ cost: 0, wishes: [{ problem: expect.any(String) }] });
	});

	it('says how rare things are, with their grade and what is ticked for them', () => {
		let doc = run(
			start(),
			wish('cyberware', 'Wired Reflexes', { rating: 1, grade: 'Alphaware' }),
			wish('weapon', 'Ares Predator V'),
			wish('gear', 'Medkit', { rating: 3 }, { planned: false }),
			wish('lifestyle', 'Low')
		);
		const gun = named(doc, 'Ares Predator V').id;
		doc = run(doc, wish('accessory', 'Silencer/Suppressor', { parentId: gun }));
		const p = plan(doc);
		expect(p.of('Wired Reflexes').avail).toBe('10R');
		expect(p.of('Medkit').avail).toBe('3');
		expect(p.of('Low').avail).toBeUndefined();
		// A forbidden accessory makes the gun forbidden, but no rarer.
		expect(p.of('Silencer/Suppressor').avail).toBe('9F');
		expect(p.of('Ares Predator V').avail).toBe('5F');
		const fitted = named(doc, 'Silencer/Suppressor').id;
		const off = run(doc, { type: 'updateWish', id: fitted, planned: false });
		expect(plan(off).of('Ares Predator V').avail).toBe('5R');
	});

	it('ticks and removes what is fitted along with its parent', () => {
		let doc = run(start(), wish('weapon', 'Ares Predator V'), wish('armor', 'Armor Jacket'));
		const gun = doc.wishlist[0]!.id;
		doc = run(doc, wish('accessory', 'Imaging Scope', { parentId: gun }));
		const scope = named(doc, 'Imaging Scope').id;
		const ticked = (d: Character) => d.wishlist.filter((w) => w.planned).map((w) => w.name);
		const off = run(doc, { type: 'updateWish', id: gun, planned: false });
		expect(ticked(off)).toEqual(['Armor Jacket']);
		// Those left out are still priced, on what they are fitted to.
		expect(plan(off).of('Imaging Scope').cost).toBe(300);
		expect(plan(off).of('Ares Predator V').stats).toContain('DV 8P');
		expect(plan(off).of('Armor Jacket').stats).toContain('Armor 12');
		expect(plan(off).changes).toContainEqual({ name: 'Armor', before: '0', after: '12' });
		expect(ticked(run(off, { type: 'updateWish', id: scope, planned: true }))).toHaveLength(3);
		expect(run(doc, { type: 'removeWish', id: gun }).wishlist.map((w) => w.name)).toEqual([
			'Armor Jacket'
		]);
	});

	it('warns about full items and no Essence', () => {
		let doc = run(start(), wish('armor', 'Armor Jacket'));
		const parentId = doc.wishlist[0]!.id;
		for (const name of ['Fire Resistance', 'Nonconductivity', 'Chemical Protection'])
			doc = run(doc, wish('armorMod', name, { parentId, rating: 6 }));
		expect(plan(doc).warnings).toEqual(['Armor Jacket would hold more than it has room for.']);
		const chrome = run(
			start(),
			wish('cyberware', 'Wired Reflexes', { rating: 3 }),
			wish('cyberware', 'Bone Lacing (Titanium)'),
			wish('cyberware', 'Wired Reflexes', { rating: 3, grade: 'Used' }, { planned: false })
		);
		expect(plan(chrome).warnings).toHaveLength(1);
		expect(plan(chrome).warnings[0]).toContain('no Essence');
	});

	it('keeps the quantity, markup and free of a purchase, and refuses what cannot be bought', () => {
		const doc = run(
			start(true, 1000),
			wish('gear', 'Medkit', { rating: 2, qty: 2 }, { markup: 10 }),
			wish('weapon', 'Combat Knife', { qty: 3, grade: 'x' }, { free: true })
		);
		expect(plan(doc).of('Medkit')).toMatchObject({ cost: 1100, box: 1 });
		expect(plan(doc).of('Combat Knife').cost).toBe(0);
		const medkit = named(doc, 'Medkit').id;
		expect(plan(run(doc, { type: 'updateWish', id: medkit, qty: 1 })).cost).toBe(550);
		expect(() => run(doc, { type: 'buyWishes', ids: [medkit] })).toThrow(/Not enough nuyen/);
		expect(() => run(doc, { type: 'buyWishes', ids: [] })).toThrow(/Tick/);
		for (const bad of [
			{ type: 'removeWish', id: 'nope' },
			wish('quality', 'Toughness'),
			wish('gear', 'No Such Thing'),
			wish('accessory', 'Imaging Scope', { parentId: 'nope' }),
			// A field the item does not use must not spoil the document either.
			wish('weapon', 'Combat Knife', { rating: 'x' }),
			wish('weapon', 'Combat Knife', { parentId: 'x'.repeat(101) }),
			{ type: 'addWish' }
		])
			expect(() => run(doc, bad as AnyCommand)).toThrow(CommandError);
		const full = { ...doc, wishlist: Array.from({ length: MAX_WISHES }, () => doc.wishlist[0]!) };
		expect(() => run(full, wish('gear', 'Medkit'))).toThrow(/up to 50/);
	});

	it('buys from the build in creation', () => {
		const doc = run(start(false), wish('weapon', 'Combat Knife'));
		expect(plan(doc).cost).toBe(300);
		const bought = run(doc, { type: 'buyWishes', ids: [doc.wishlist[0]!.id] });
		expect(bought.weapons.map((w) => w.name)).toEqual(['Combat Knife']);
		expect(bought).toMatchObject({ wishlist: [], expenses: [] });
		expect(run(doc, { type: 'setIdentity', field: 'alias', value: 'Zip' }).identity.alias).toBe(
			'Zip'
		);
	});
});
