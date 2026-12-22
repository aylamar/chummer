// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { RulesIndex } from '@chummer/data';
import { newCharacter, type Character } from './character.ts';
import { applyCommand, applyCommands, type Command } from './commands.ts';
import { nuyenOfItems } from './build.ts';
import { collectImprovements } from './collect.ts';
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
