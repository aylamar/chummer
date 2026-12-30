// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { RulesIndex } from '@chummer/data';
import { newCharacter, type Character } from './character.ts';
import { applyCommand, applyCommands, CommandError, type Command } from './commands.ts';
import { nuyenOfItems } from './build.ts';
import { collectImprovements } from './collect.ts';
import { buildSheet } from './sheet.ts';
import { allWeapons, clipCapacity } from './ammo.ts';
import { dataBundle, haveCharacters } from './test-utils/chum5.ts';

describe.skipIf(!haveCharacters)('weapon clips (Weapon.Reload)', () => {
	const rules = new RulesIndex(dataBundle());
	let n = 0;
	const ctx = { rules, newId: () => `a-${++n}` };
	function armed(): Character {
		const doc = newCharacter({
			buildMethod: 'Karma',
			metatype: { name: 'Human', category: 'Metahuman' }
		});
		const cmds: Command[] = [
			{ type: 'addItem', kind: 'weapon', name: 'Ares Predator V' },
			{ type: 'addItem', kind: 'gear', name: 'Ammo: APDS', qty: 20 },
			{ type: 'addItem', kind: 'gear', name: 'Ammo: Regular Ammo', qty: 40 }
		];
		return applyCommands(doc, cmds, ctx);
	}
	const worth = (d: Character) =>
		nuyenOfItems(d, rules, { improvements: collectImprovements(d, rules).improvements });

	it('loads, fires, tops up and unloads, keeping the ammunition', () => {
		let doc = armed();
		const w = doc.weapons[0]!;
		const apds = doc.gear.find((g) => g.name === 'Ammo: APDS')!;
		expect(clipCapacity(doc, rules, w)).toBe(15);
		const before = worth(doc);
		doc = applyCommand(doc, { type: 'reloadWeapon', id: w.id, gearId: apds.id }, ctx);
		expect(doc.weapons[0]!.clips[0]).toMatchObject({
			rounds: 15,
			ammo: { name: 'Ammo: APDS', qty: 15 }
		});
		expect(doc.gear.find((g) => g.name === 'Ammo: APDS')!.qty).toBe(5);
		expect(worth(doc)).toBeCloseTo(before);
		// The loaded rounds change the sheet's AP.
		const sheet = buildSheet(doc, {
			rules,
			improvements: collectImprovements(doc, rules).improvements
		});
		expect(sheet.weapons[0]).toMatchObject({
			ap: '-5',
			clips: [{ rounds: 15, ammo: 'Ammo: APDS' }]
		});

		doc = applyCommand(doc, { type: 'fireWeapon', id: w.id, rounds: 3 }, ctx);
		expect(doc.weapons[0]!.clips[0]!.rounds).toBe(12);
		expect(() => applyCommand(doc, { type: 'fireWeapon', id: w.id, rounds: 13 }, ctx)).toThrow(
			/Only 12 rounds/
		);
		// Reloading with the same rounds tops up from the 5 left.
		doc = applyCommand(doc, { type: 'reloadWeapon', id: w.id }, ctx);
		expect(doc.weapons[0]!.clips[0]!.rounds).toBe(15);
		expect(doc.gear.find((g) => g.name === 'Ammo: APDS')!.qty).toBe(2);

		// Switching ammunition puts the APDS rounds back.
		const regular = doc.gear.find((g) => g.name === 'Ammo: Regular Ammo')!;
		doc = applyCommand(doc, { type: 'reloadWeapon', id: w.id, gearId: regular.id }, ctx);
		expect(doc.gear.find((g) => g.name === 'Ammo: APDS')!.qty).toBe(17);
		expect(doc.gear.find((g) => g.name === 'Ammo: Regular Ammo')!.qty).toBe(25);
		doc = applyCommand(doc, { type: 'unloadWeapon', id: w.id }, ctx);
		expect(doc.weapons[0]!.clips[0]).toEqual({ rounds: 0 });
		expect(doc.gear.find((g) => g.name === 'Ammo: Regular Ammo')!.qty).toBe(40);
		// Three APDS rounds (12 nuyen each) were fired.
		expect(worth(doc)).toBeCloseTo(before - 36);
	});

	it('empties a stock completely and refuses bad requests', () => {
		let doc = armed();
		const w = doc.weapons[0]!;
		doc = applyCommand(
			doc,
			{ type: 'updateItem', kind: 'gear', id: doc.gear[0]!.id, qty: 10 },
			ctx
		);
		doc = applyCommand(doc, { type: 'reloadWeapon', id: w.id, gearId: doc.gear[0]!.id }, ctx);
		expect(doc.weapons[0]!.clips[0]!.rounds).toBe(10);
		expect(doc.gear.some((g) => g.name === 'Ammo: APDS')).toBe(false);
		expect(allWeapons(doc)).toHaveLength(1);
		for (const bad of [
			{ type: 'reloadWeapon', id: 'nope' },
			{ type: 'reloadWeapon', id: w.id, gearId: 'nope' },
			{ type: 'fireWeapon', id: w.id, rounds: 0 },
			{ type: 'setActiveClip', id: w.id, clip: 3 },
			{ type: 'unloadWeapon', id: w.id, clip: -1 }
		] as Command[])
			expect(() => applyCommand(doc, bad, ctx)).toThrow(CommandError);
		doc = applyCommand(doc, { type: 'setActiveClip', id: w.id, clip: 0 }, ctx);
		doc = applyCommand(doc, { type: 'unloadWeapon', id: w.id }, ctx);
		// With nothing loaded and no stock of the same rounds, a plain reload asks for ammunition.
		const empty = applyCommand(
			doc,
			{ type: 'removeItem', kind: 'gear', id: doc.gear.find((g) => g.name === 'Ammo: APDS')!.id },
			ctx
		);
		expect(() => applyCommand(empty, { type: 'reloadWeapon', id: w.id }, ctx)).toThrow(
			/Choose ammunition/
		);
	});

	it('refills charges, keeps several clips and empties a clip without a stock', () => {
		let doc = newCharacter({
			buildMethod: 'Karma',
			metatype: { name: 'Human', category: 'Metahuman' }
		});
		doc = applyCommands(
			doc,
			[
				{ type: 'addItem', kind: 'weapon', name: 'Stun Baton' },
				{ type: 'addItem', kind: 'weapon', name: 'Shiawase Arms Monsoon' }
			],
			ctx
		);
		const [baton, monsoon] = doc.weapons;
		// requireammo False: charges refill to the full 10 without any ammunition.
		doc = applyCommand(doc, { type: 'reloadWeapon', id: baton!.id }, ctx);
		expect(doc.weapons[0]!.clips).toEqual([{ rounds: 10 }]);
		doc = applyCommand(doc, { type: 'fireWeapon', id: baton!.id, rounds: 10 }, ctx);
		expect(() => applyCommand(doc, { type: 'fireWeapon', id: baton!.id, rounds: 1 }, ctx)).toThrow(
			/The clip is empty/
		);
		// Weapon.AmmoSlots: the Monsoon holds two clips at once.
		doc = applyCommand(doc, { type: 'setActiveClip', id: monsoon!.id, clip: 1 }, ctx);
		expect(doc.weapons[1]!.activeClip).toBe(1);
		expect(doc.weapons[1]!.clips).toHaveLength(6);
		// Unloading an empty clip puts nothing back.
		doc = applyCommand(doc, { type: 'unloadWeapon', id: monsoon!.id }, ctx);
		expect(doc.gear).toEqual([]);
	});

	it('gives a weapon the clips of its accessories, until they are gone', () => {
		let doc = armed();
		const { id } = doc.weapons[0]!;
		const fit = { type: 'addItem', kind: 'accessory', name: 'Spare Clip', parentId: id } as const;
		const clips = () =>
			buildSheet(doc, { rules, improvements: collectImprovements(doc, rules).improvements })
				.weapons[0]!.clips;
		expect(clips()).toHaveLength(1);
		doc = applyCommands(doc, [fit, fit], ctx);
		expect(clips()).toEqual([{ rounds: 0 }, { rounds: 0 }, { rounds: 0 }]);
		const apds = doc.gear.find((g) => g.name === 'Ammo: APDS')!;
		doc = applyCommands(
			doc,
			[
				{ type: 'setActiveClip', id, clip: 2 },
				{ type: 'reloadWeapon', id, gearId: apds.id },
				{ type: 'setActiveClip', id, clip: 0 },
				...doc.weapons[0]!.accessories.filter((a) => a.name === 'Spare Clip').map(
					(a) => ({ type: 'removeItem', kind: 'accessory', id: a.id }) as const
				)
			],
			ctx
		);
		// What is still loaded stays in reach, and an empty clip goes.
		expect(clips().map((c) => c.rounds)).toEqual([0, 0, 15]);
		doc = applyCommand(doc, { type: 'unloadWeapon', id, clip: 2 }, ctx);
		expect(clips()).toEqual([{ rounds: 0 }]);
		expect(doc.gear.find((g) => g.name === 'Ammo: APDS')!.qty).toBe(20);
	});

	it('loads vehicle weapons from the vehicle’s own gear, even inside a container', () => {
		const doc = armed();
		const rounds = doc.gear.find((g) => g.name === 'Ammo: Regular Ammo')!;
		const mounted = structuredClone(doc.weapons[0]!);
		mounted.id = 'vw';
		doc.vehicles.push({
			id: 'v1',
			sourceId: '',
			name: 'Ford Americar',
			mods: [],
			weapons: [],
			weaponMounts: [
				{
					id: 'm1',
					sourceId: '',
					name: 'Weapon Mount',
					includedInParent: false,
					options: [],
					weapons: [mounted],
					mods: []
				}
			],
			gear: [
				{
					...structuredClone(rounds),
					id: 'box',
					name: 'Ammo: Regular Ammo',
					qty: 0,
					children: [{ ...structuredClone(rounds), id: 'inner', qty: 30 }]
				}
			],
			physicalCMFilled: 0,
			matrixCMFilled: 0
		} as Character['vehicles'][number]);
		expect(allWeapons(doc).map((x) => x.weapon.id)).toEqual([doc.weapons[0]!.id, 'vw']);
		// The character's own stock can't feed the mounted gun.
		expect(() =>
			applyCommand(doc, { type: 'reloadWeapon', id: 'vw', gearId: rounds.id }, ctx)
		).toThrow(/not in the inventory/);
		// An empty box can't be loaded.
		expect(() => applyCommand(doc, { type: 'reloadWeapon', id: 'vw', gearId: 'box' }, ctx)).toThrow(
			/No Ammo: Regular Ammo is left/
		);
		let next = applyCommand(doc, { type: 'reloadWeapon', id: 'vw', gearId: 'inner' }, ctx);
		expect(next.vehicles[0]!.weaponMounts[0]!.weapons[0]!.clips[0]!.rounds).toBe(15);
		expect(next.vehicles[0]!.gear[0]!.children[0]!.qty).toBe(15);
		expect(next.gear.find((g) => g.id === rounds.id)!.qty).toBe(40);
		next = applyCommand(next, { type: 'unloadWeapon', id: 'vw' }, ctx);
		// Unloaded rounds go back onto the first matching stock: the box.
		expect(next.vehicles[0]!.gear[0]!.qty).toBe(15);
	});
});
