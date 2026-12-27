// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { RulesIndex, toNodeJson } from '@chummer/data';
import { parseXml, rootOf } from '@chummer/xml';
import { newCharacter, type Character } from './character.ts';
import { applyCommand, applyCommands, type Command } from './commands.ts';
import { nuyenOfItems } from './build.ts';
import { collectImprovements } from './collect.ts';
import { vehicleWeapons } from './included-items.ts';
import { buildSheet } from './sheet.ts';
import { dataBundle, haveCharacters } from './test-utils/chum5.ts';

describe.skipIf(!haveCharacters)('items that come with a weapon or vehicle', () => {
	const rules = new RulesIndex(dataBundle());
	let n = 0;
	const ctx = { rules, newId: () => `i-${++n}`, now: () => '2080-01-01' };
	const start = (cmds: Command[]): Character =>
		applyCommands(
			newCharacter({ buildMethod: 'Karma', metatype: { name: 'Human', category: 'Metahuman' } }),
			cmds,
			ctx
		);
	const worth = (d: Character) =>
		nuyenOfItems(d, rules, { improvements: collectImprovements(d, rules).improvements });
	const cost = (kind: 'weapon' | 'vehicle', name: string) =>
		Number(rules.find(kind, '', name)!.node.c!.find((c) => c.n === 'cost')!.t);

	it('adds the accessories a weapon comes with, on the Internal mount and free', () => {
		// Serpent.chum5 shows the same: Ares Desert Strike's Shock Pad and Imaging Scope are
		// included, on the Internal mount.
		const doc = start([{ type: 'addItem', kind: 'weapon', name: 'Ares Predator V' }]);
		const [smartgun] = doc.weapons[0]!.accessories;
		expect(smartgun).toMatchObject({
			name: 'Smartgun System, Internal',
			mount: 'Internal',
			includedInParent: true
		});
		expect(worth(doc)).toBe(cost('weapon', 'Ares Predator V'));
		// Internal does not use up a mount, so the top mount is still free.
		const scoped = applyCommand(
			doc,
			{
				type: 'addItem',
				kind: 'accessory',
				name: 'Imaging Scope',
				parentId: doc.weapons[0]!.id,
				mount: 'Top'
			},
			ctx
		);
		expect(scoped.weapons[0]!.accessories.map((a) => a.mount)).toEqual(['Internal', 'Top']);
	});

	it('adds underbarrel weapons, free and with their own parts', () => {
		const doc = start([{ type: 'addItem', kind: 'weapon', name: 'AK-98' }]);
		const [ub] = doc.weapons[0]!.underbarrel;
		expect(ub).toMatchObject({ includedInParent: true });
		expect(ub!.name).toMatch(/Grenade Launcher/);
		expect(worth(doc)).toBe(cost('weapon', 'AK-98'));
	});

	it("adds an accessory's gear from <usegear>", () => {
		const doc = start([
			{ type: 'addItem', kind: 'weapon', name: 'Ogre Hammer SWS Assault Cannon' }
		]);
		const gear = doc.weapons[0]!.accessories.flatMap((a) => a.gear);
		expect(gear.length).toBeGreaterThan(0);
		expect(gear.every((g) => g.includedInParent)).toBe(true);
	});

	it('fits the weapon mounts and weapons a vehicle comes with', () => {
		const doc = start([{ type: 'addItem', kind: 'vehicle', name: 'Ares Matilda (Large)' }]);
		const v = doc.vehicles[0]!;
		expect(v.weaponMounts.map((m) => m.name)).toEqual([
			'Standard (Drone)',
			'Standard (Drone)',
			'Standard (Drone)'
		]);
		expect(v.weaponMounts[0]!.options.map((o) => o.name)).toEqual(['Fixed', 'Remote', 'External']);
		// One weapon per mount, in order, each mount taking the weapon it allows.
		expect(v.weaponMounts.map((m) => m.weapons.map((w) => w.name))).toEqual([
			['Underbarrel Grenade Launcher'],
			['Riot Shield'],
			['Riot Shield']
		]);
		expect(v.weaponMounts.every((m) => m.includedInParent)).toBe(true);
		expect(worth(doc)).toBe(cost('vehicle', 'Ares Matilda (Large)'));
	});

	it("follows Chummer's size and allowed-weapon tests", () => {
		const doc = start([{ type: 'addItem', kind: 'vehicle', name: 'F-B Bumblebee' }]);
		const [mount] = doc.vehicles[0]!.weaponMounts;
		expect(mount!.name).toBe('Heavy [SR5]');
		expect(mount!.weapons.map((w) => w.name)).toEqual(['Stoner-Ares M202']);
	});

	it('adds the mods a built-in mount comes with, free', () => {
		const name = 'Messerschmitt-Kawasaki Harbor Sentry';
		const doc = start([{ type: 'addItem', kind: 'vehicle', name }]);
		const mounts = doc.vehicles[0]!.weaponMounts;
		expect(mounts.map((m) => m.mods.map((x) => x.name))).toEqual([['Ammo Bin'], ['Ammo Bin']]);
		expect(mounts[0]!.mods[0]).toMatchObject({ includedInParent: true, equipped: true });
		expect(worth(doc)).toBe(cost('vehicle', name));
	});

	describe('weapons without a built-in mount', () => {
		// Chummer's own vehicles have a mount for each weapon, but custom data need not.
		type Mods = Parameters<typeof vehicleWeapons>[1];
		const vehicle = (s: string) => toNodeJson(rootOf(parseXml(`<vehicle>${s}</vehicle>`)));
		const weapons = (...names: string[]) =>
			`<weapons>${names.map((w) => `<weapon><name>${w}</name></weapon>`).join('')}</weapons>`;
		const mod = (name: string) =>
			({
				name,
				sourceId: rules.find('vehicleMod', '', name)?.id,
				weapons: []
			}) as unknown as Mods[0];
		const inMods = (xml: string, mods: Mods) => {
			expect(vehicleWeapons(vehicle(xml), mods, ctx)).toEqual([]);
			return mods.map((m) => m.weapons.map((w) => w.name));
		};

		it('go in a mod that takes their category', () => {
			const taking = rules.bundle.files['vehicles.xml']!.mods!.find(
				(r) =>
					!r.name.includes('Weapon Mount') &&
					r.node.c!.some((c) => c.n === 'weaponmountcategories' && c.t?.includes('Heavy Pistols'))
			)!.name;
			const mods = [mod('Searchlight'), mod(taking), mod(taking)];
			// An empty one first; the third pistol shares.
			expect(inMods(weapons(...Array<string>(3).fill('Ares Predator V')), mods)).toEqual([
				[],
				['Ares Predator V', 'Ares Predator V'],
				['Ares Predator V']
			]);
		});

		it('go in a mod named "Weapon Mount" whatever they are, or are dropped', () => {
			const mods = [mod('Searchlight'), mod('Weapon Mount (Custom)')];
			expect(inMods(weapons('Ares Predator V', 'Not A Weapon'), mods)).toEqual([
				[],
				['Ares Predator V']
			]);
			expect(inMods(weapons('Ares Predator V'), [mod('Searchlight')])).toEqual([[]]);
		});

		it("get the entry's accessories on the mounts it names", () => {
			const mods = [mod('Weapon Mount (Custom)')];
			const xml = `<weapons><weapon><name>Ares Predator V</name><accessories>
				<accessory><name>Imaging Scope</name><mount>Top</mount><rating>2</rating></accessory>
				<accessory><name>Shock Pad</name></accessory>
				<accessory><name>Not An Accessory</name></accessory>
			</accessories></weapon></weapons>`;
			inMods(xml, mods);
			expect(mods[0]!.weapons[0]!.accessories).toMatchObject([
				{ name: 'Smartgun System, Internal', mount: 'Internal' },
				{ name: 'Imaging Scope', mount: 'Top', rating: 2, includedInParent: true },
				{ name: 'Shock Pad', mount: 'Internal', rating: 0 }
			]);
		});

		it('leaves out a mount of unknown size', () => {
			const xml = '<weaponmounts><weaponmount><size>Gigantic</size></weaponmount></weaponmounts>';
			expect(vehicleWeapons(vehicle(xml), [], ctx)).toEqual([]);
		});
	});
});

describe.skipIf(!haveCharacters)('cyberware weapons', () => {
	const rules = new RulesIndex(dataBundle());
	let n = 0;
	const ctx = { rules, newId: () => `w-${++n}`, now: () => '2080-01-01' };

	it("adds a ware's weapon, uses its cyberlimb's STR and AGI, and removes it with the ware", () => {
		// BLUE.chum5 and SCSi.chum5 check the same against Chummer (oracle): their climbing claws use
		// the cyberlimb's STR for damage and AGI for the Unarmed Combat pool.
		const doc = applyCommands(
			newCharacter({ buildMethod: 'Karma', metatype: { name: 'Human', category: 'Metahuman' } }),
			[
				{ type: 'setSkill', name: 'Unarmed Combat', base: 0, karma: 2 },
				{ type: 'addItem', kind: 'cyberware', name: 'Obvious Full Arm', extra: 'Left' }
			],
			ctx
		);
		const arm = doc.cyberware[0]!;
		// Customized Strength is rated {STRMinimum}+1 to {STRMaximum}: 4 to 6 on a human's arm.
		const custom = (rating: number): Command => ({
			type: 'addItem',
			kind: 'cyberware',
			name: 'Customized Strength',
			rating,
			parentId: arm.id
		});
		expect(() => applyCommand(doc, custom(3), ctx)).toThrow('from 4 to 6');
		expect(() => applyCommand(doc, custom(7), ctx)).toThrow('from 4 to 6');
		const armed = applyCommands(
			doc,
			[
				{
					type: 'addItem',
					kind: 'cyberware',
					name: 'Customized Strength',
					rating: 6,
					parentId: arm.id
				},
				{
					type: 'addItem',
					kind: 'cyberware',
					name: 'Customized Agility',
					rating: 5,
					parentId: arm.id
				},
				{
					type: 'addItem',
					kind: 'cyberware',
					name: 'Retractable Climbing Claws (Hands)',
					parentId: arm.id
				}
			],
			ctx
		);
		const claws = armed.weapons[0]!;
		expect(claws).toMatchObject({
			name: 'Retractable Climbing Claws',
			includedInParent: true,
			cyberwareId: arm.children.at(-1)?.id ?? armed.cyberware[0]!.children.at(-1)!.id
		});
		const sheet = buildSheet(armed, {
			rules,
			improvements: collectImprovements(armed, rules).improvements
		});
		const weapon = sheet.weapons.find((w) => w.name === claws.name)!;
		// (STR+1)P with the arm's STR 6; Unarmed Combat 2 with the arm's AGI 5.
		expect(weapon.damage).toBe('7P');
		expect(weapon.pool).toBe(7);
		expect(sheet.attributes.find((a) => a.abbrev === 'STR')!.totalValue).toBeLessThan(6);
		const removed = applyCommand(armed, { type: 'removeItem', kind: 'cyberware', id: arm.id }, ctx);
		expect(removed.weapons).toEqual([]);
	});
});
