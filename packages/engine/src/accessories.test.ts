// SPDX-License-Identifier: GPL-3.0-or-later
import { RulesIndex, textOf } from '@chummer/data';
import { describe, expect, it } from 'vitest';
import { newCharacter } from './character.ts';
import {
	accessoryFits,
	accessoryMountOptions,
	applyCommands,
	CommandError,
	weaponAccessoryMounts,
	type Command
} from './commands.ts';
import { dataBundle, haveCharacters } from './test-utils/chum5.ts';

describe.skipIf(!haveCharacters)('accessories and mods', () => {
	const rules = new RulesIndex(dataBundle());
	let n = 0;
	const ctx = { rules, newId: () => `a-${++n}` };
	const human = { name: 'Human', category: 'Metahuman' };
	const start = (more: Command[]) =>
		applyCommands(newCharacter({ buildMethod: 'Karma', metatype: human }), more, ctx);

	it('fits accessories to free mounts', () => {
		let doc = start([{ type: 'addItem', kind: 'weapon', name: 'Ares Predator V' }]);
		const w = doc.weapons[0]!;
		const scope = rules.find('accessory', '', 'Imaging Scope')!.node;
		expect(textOf(scope, 'mount')).toBe('Top');
		const options = accessoryMountOptions(w, scope, rules);
		expect(options.at(-1)).toBe('None');
		doc = applyCommands(
			doc,
			[{ type: 'addItem', kind: 'accessory', name: 'Imaging Scope', parentId: w.id, mount: 'Top' }],
			ctx
		);
		expect(doc.weapons[0]!.accessories.at(-1)).toMatchObject({
			name: 'Imaging Scope',
			mount: 'Top'
		});
		// Top is taken now; only None is left for a second scope.
		expect(accessoryMountOptions(doc.weapons[0]!, scope, rules)).toEqual(['None']);
		expect(() =>
			applyCommands(
				doc,
				[
					{
						type: 'addItem',
						kind: 'accessory',
						name: 'Imaging Scope',
						parentId: w.id,
						mount: 'Top'
					}
				],
				ctx
			)
		).toThrow('Imaging Scope does not fit Ares Predator V.');
		expect(() =>
			applyCommands(doc, [{ type: 'addItem', kind: 'accessory', name: 'Imaging Scope' }], ctx)
		).toThrow('Pick the weapon to fit it to.');
		const id = doc.weapons[0]!.accessories.at(-1)!.id;
		doc = applyCommands(doc, [{ type: 'removeItem', kind: 'accessory', id }], ctx);
		expect(doc.weapons[0]!.accessories.some((a) => a.id === id)).toBe(false);
	});

	it('fits accessories only to weapons whose details they allow', () => {
		const doc = start([
			{ type: 'addItem', kind: 'weapon', name: 'Ares Predator V' },
			{ type: 'addItem', kind: 'weapon', name: 'Remington 990' }
		]);
		const [pistol, shotgun] = doc.weapons;
		const node = (name: string) => rules.find('accessory', '', name)!.node;
		expect(accessoryFits(pistol!, node('Quick-Draw Holster'), rules)).toBe(true);
		expect(accessoryFits(shotgun!, node('Quick-Draw Holster'), rules)).toBe(false);
		expect(accessoryFits(pistol!, node('Silencer/Suppressor'), rules)).toBe(true);
		expect(accessoryFits(shotgun!, node('Silencer/Suppressor'), rules)).toBe(false);
		expect(accessoryFits(pistol!, node('Spare Clip'), rules)).toBe(true);
		expect(accessoryFits(pistol!, node('Drum Magazine, 32-round'), rules)).toBe(false);
		expect(accessoryFits(pistol!, undefined, rules)).toBe(false);
		expect(() =>
			applyCommands(
				doc,
				[{ type: 'addItem', kind: 'accessory', name: 'Quick-Draw Holster', parentId: shotgun!.id }],
				ctx
			)
		).toThrow('Quick-Draw Holster does not fit Remington 990.');
		expect(weaponAccessoryMounts(pistol!, rules)).toEqual(
			new Set(['Barrel', 'Top', 'Stock', 'Side', 'Internal', 'None'])
		);
	});

	it('checks extra mounts and weapons with no mounts', () => {
		const accessory = (mount: string, extra = '') =>
			({
				n: 'accessory',
				c: [{ n: 'mount', t: mount }, ...(extra ? [{ n: 'extramount', t: extra }] : [])]
			}) as never;
		const doc = start([{ type: 'addItem', kind: 'weapon', name: 'Ares Predator V' }]);
		const pistol = doc.weapons[0]!;
		expect(accessoryFits(pistol, accessory('Top', 'Barrel'), rules)).toBe(true);
		expect(accessoryFits(pistol, accessory('Top/Barrel', 'Top/Barrel'), rules)).toBe(true);
		expect(accessoryFits(pistol, accessory('Under', 'Barrel'), rules)).toBe(false);
		expect(accessoryFits(pistol, accessory('Top', 'Under'), rules)).toBe(false);
		expect(
			accessoryFits(pistol, { n: 'accessory', c: [{ n: 'extramount', t: 'Top' }] }, rules)
		).toBe(true);
		expect(
			accessoryFits(pistol, { n: 'accessory', c: [{ n: 'extramount', t: 'Under' }] }, rules)
		).toBe(false);
		const bare = { ...pistol, sourceId: '', name: 'Nothing Like It' };
		expect(weaponAccessoryMounts(bare, rules)).toEqual(new Set(['None']));
	});

	it('adds armor and vehicle mods to their parent', () => {
		let doc = start([
			{ type: 'addItem', kind: 'armor', name: 'Armor Jacket' },
			{ type: 'addItem', kind: 'vehicle', name: 'Dodge Scoot (Scooter)' }
		]);
		doc = applyCommands(
			doc,
			[
				{
					type: 'addItem',
					kind: 'armorMod',
					name: 'Fire Resistance',
					rating: 2,
					parentId: doc.armor[0]!.id
				},
				{
					type: 'addItem',
					kind: 'vehicleMod',
					name: 'Signature Dampening',
					parentId: doc.vehicles[0]!.id
				}
			],
			ctx
		);
		expect(doc.armor[0]!.mods[0]).toMatchObject({ name: 'Fire Resistance', rating: 2 });
		expect(doc.vehicles[0]!.mods.at(-1)).toMatchObject({ name: 'Signature Dampening' });
		for (const kind of ['armorMod', 'vehicleMod'] as const)
			expect(() =>
				applyCommands(
					doc,
					[
						{
							type: 'addItem',
							kind,
							name: kind === 'armorMod' ? 'Fire Resistance' : 'Signature Dampening'
						}
					],
					ctx
				)
			).toThrow(CommandError);
	});
});
