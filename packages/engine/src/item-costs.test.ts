// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { RulesIndex, numberOf, textOf } from '@chummer/data';
import { armor, cyberware, gear, newCharacter, vehicle, weapon } from './character.ts';
import { improvement } from './improvement.ts';
import {
	armorTotalCost,
	costText,
	evaluateCost,
	gearTotalCost,
	itemPrices,
	vehicleModOwnCost,
	vehicleTotalCost,
	wareTotalCost,
	weaponTotalCost
} from './item-costs.ts';
import { dataBundle, haveCharacters } from './test-utils/chum5.ts';

describe('evaluateCost', () => {
	it('evaluates ratings, fixed values, tokens and attributes, and 0 when it cannot', () => {
		expect(evaluateCost('Rating * 250', 4)).toBe(1000);
		expect(evaluateCost('FixedValues(100,200,300)', 2)).toBe(200);
		expect(evaluateCost('+150', 0)).toBe(150);
		expect(evaluateCost('Weapon Cost * 0.5', 0, { 'Weapon Cost': () => 800 })).toBe(400);
		expect(evaluateCost('number(Body = 0) * 500 + Body * 1000', 0, { Body: 0.5 })).toBe(500);
		expect(evaluateCost('{STR} * 100', 0, {}, { attributeTotal: () => 4 })).toBe(400);
		expect(evaluateCost('Unknown Thing * 2', 0)).toBe(0);
		expect(evaluateCost(undefined, 0)).toBe(0);
		expect(evaluateCost('', 0)).toBe(0);
	});
});

describe.skipIf(!haveCharacters)('item costs', () => {
	const rules = new RulesIndex(dataBundle());
	const ctx = { rules };
	const cost = (file: 'weapon' | 'gear' | 'armor' | 'vehicle', name: string) =>
		Number(textOf(rules.find(file, '', name)?.node, 'cost'));

	it('multiplies gear children by the parent quantity and divides by <costfor>', () => {
		const ammo = gear.parse({ id: 'a', sourceId: '', name: 'Ammo: Depleted Uranium', qty: 25 });
		const per = numberOf(rules.find('gear', '', ammo.name)?.node, 'costfor', 1);
		expect(per).toBe(10);
		expect(gearTotalCost(ammo, ctx)).toBeCloseTo((cost('gear', ammo.name) * 25) / per);
		const kit = gear.parse({
			id: 'k',
			sourceId: '',
			name: 'Medkit',
			rating: 3,
			qty: 2,
			children: [{ id: 'c', sourceId: '', name: 'Medkit Supplies', rating: 3 }]
		});
		const medkit = evaluateCost(costText(rules, 'gear', kit), 3);
		const supplies = evaluateCost(costText(rules, 'gear', kit.children[0]!), 3);
		expect(gearTotalCost(kit, ctx)).toBe(2 * medkit + 2 * supplies);
		// Gear that came with its parent costs nothing, a black market discount takes 10% off and
		// stolen gear is counted on its own.
		const free = { ...kit, children: [{ ...kit.children[0]!, includedInParent: true }] };
		expect(gearTotalCost(free, ctx)).toBe(2 * medkit);
		const cheap = { ...kit, discounted: true, stolen: true, children: [] };
		expect(gearTotalCost(cheap, ctx)).toBeCloseTo(2 * medkit * 0.9);
		expect(gearTotalCost(cheap, ctx, undefined, 'exclude')).toBe(0);
		expect(gearTotalCost(cheap, ctx, undefined, 'only')).toBeCloseTo(2 * medkit * 0.9);
	});

	it('lists what each item and each fitted item costs', () => {
		const item = (id: string, name: string) => ({ id, sourceId: '', name });
		const doc = newCharacter({ buildMethod: 'Priority', metatype: { name: 'Human' } });
		doc.gear = [
			gear.parse({
				...item('g', 'Medkit'),
				rating: 3,
				qty: 2,
				children: [
					{ ...item('gc', 'Medkit Supplies'), rating: 3 },
					{ ...item('free', 'Medkit Supplies'), rating: 3, includedInParent: true }
				]
			})
		];
		doc.weapons = [
			weapon.parse({ ...item('w', 'Ares Alpha'), accessories: [item('wa', 'Bipod')] })
		];
		doc.armor = [
			armor.parse({
				...item('a', 'Armor Jacket'),
				mods: [{ ...item('am', 'Fire Resistance'), rating: 2 }]
			})
		];
		doc.cyberware = [
			cyberware.parse({
				...item('c', 'Cybereyes Basic System'),
				kind: 'Cyberware',
				grade: 'Alphaware',
				rating: 2,
				children: [{ ...item('cc', 'Low-Light Vision'), kind: 'Cyberware', grade: 'Alphaware' }]
			})
		];
		doc.vehicles = [
			vehicle.parse({
				...item('v', 'Dodge Scoot (Scooter)'),
				mods: [{ ...item('vm', 'GridLink') }]
			})
		];
		const p = itemPrices(doc, ctx);
		expect(p.free).toBeUndefined();
		expect(p.g).toBe(gearTotalCost(doc.gear[0]!, ctx));
		expect(p.gc).toBe(gearTotalCost({ ...doc.gear[0]!.children[0]!, qty: 2 }, ctx));
		expect(p.w).toBe(weaponTotalCost(doc.weapons[0]!, ctx));
		expect(p.w! - p.wa!).toBe(cost('weapon', 'Ares Alpha'));
		expect(p.a! - p.am!).toBe(cost('armor', 'Armor Jacket'));
		expect(p.v! - p.vm!).toBe(cost('vehicle', 'Dodge Scoot (Scooter)'));
		for (const id of ['wa', 'am', 'cc', 'vm']) expect(p[id], id).toBeGreaterThan(0);
	});

	it('uses the saved price of a Variable cost', () => {
		const rec = rules.find('gear', '', 'Uniforms')!;
		expect(textOf(rec.node, 'cost')).toMatch(/^Variable\(/);
		const g = gear.parse({ id: 'u', sourceId: rec.id, name: 'Uniforms' });
		const low = Number(/Variable\((\d+)/.exec(textOf(rec.node, 'cost')!)![1]);
		expect(gearTotalCost(g, ctx)).toBe(low);
		const picked = { ...g, snapshot: { n: 'gear', c: [{ n: 'cost', t: '750' }] } };
		expect(gearTotalCost(picked as typeof g, ctx)).toBe(750);
	});

	it('prices weapon accessories from the weapon (Weapon Cost) and skips gear weapons', () => {
		const w = weapon.parse({
			id: 'w',
			sourceId: '',
			name: 'Ares Predator V',
			accessories: [{ id: 'a', sourceId: '', name: 'Smartgun System, Internal' }]
		});
		const base = cost('weapon', 'Ares Predator V');
		expect(weaponTotalCost(w, ctx)).toBe(base * 2);
		const included = {
			...w,
			accessories: [{ ...w.accessories[0]!, includedInParent: true }]
		};
		expect(weaponTotalCost(included, ctx)).toBe(base);
		const grenade = weapon.parse({
			id: 'g',
			sourceId: '',
			name: 'Grenade: Flash-Bang',
			category: 'Gear'
		});
		expect(weaponTotalCost(grenade, ctx)).toBe(0);
		const under = { ...w, accessories: [], underbarrel: [{ ...w, id: 'u', accessories: [] }] };
		expect(weaponTotalCost(under, ctx)).toBe(base * 2);
	});

	it('doubles accessory costs on a weapon with a cost multiplier accessory', () => {
		const w = weapon.parse({
			id: 'w',
			sourceId: '',
			name: 'Ares Predator V',
			accessories: [
				{ id: 'v', sourceId: '', name: 'Vintage' },
				{ id: 's', sourceId: '', name: 'Laser Sight' }
			]
		});
		const sight = Number(textOf(rules.find('accessory', '', 'Laser Sight')?.node, 'cost'));
		const vintage = evaluateCost(costText(rules, 'accessory', w.accessories[0]!), 0, {
			'Weapon Cost': cost('weapon', 'Ares Predator V'),
			'Weapon Total Cost': cost('weapon', 'Ares Predator V') + sight
		});
		expect(weaponTotalCost(w, ctx)).toBeCloseTo(
			cost('weapon', 'Ares Predator V') + 2 * (sight + vintage)
		);
	});

	it('prices armor mods from the armor (Armor Cost)', () => {
		const a = armor.parse({
			id: 'a',
			sourceId: '',
			name: 'Armor Jacket',
			mods: [{ id: 'm', sourceId: '', name: 'YNT Softweave Armor' }]
		});
		expect(armorTotalCost(a, ctx)).toBe(cost('armor', 'Armor Jacket') * 2);
		expect(armorTotalCost({ ...a, stolen: true }, ctx, 'exclude')).toBe(
			cost('armor', 'Armor Jacket')
		);
	});

	it('prices ware with its grade, children at the parent grade and limb minimums', () => {
		const arm = cyberware.parse({
			id: 'arm',
			sourceId: '',
			name: 'Synthetic Full Arm',
			grade: 'Used',
			children: [{ id: 'c', sourceId: '', name: 'Customized Agility', rating: 5 }]
		});
		const used = numberOf(rules.find('cyberwareGrade', '', 'Used')?.node, 'cost', 1);
		const armCost = Number(textOf(rules.find('cyberware', '', 'Synthetic Full Arm')?.node, 'cost'));
		// Customized Agility starts at the limb's minimum AGI (3) + 1: ratings 4 and 5 are bought.
		expect(wareTotalCost(arm, ctx)).toBeCloseTo((armCost + 2 * 5000) * used);
		// Rated up to {AGIMaximum}: with a maximum of 4 only rating 4 is paid (Cyberware.GetRating).
		const capped = wareTotalCost(arm, { rules, attributeMaximum: () => 4 });
		expect(capped).toBeCloseTo((armCost + 5000) * used);
		const genetech = cyberware.parse({
			id: 'g',
			sourceId: '',
			kind: 'Bioware',
			name: 'Myostatin Inhibitor'
		});
		const plain = wareTotalCost(genetech, ctx);
		const cheaper = wareTotalCost(genetech, {
			rules,
			improvements: [
				improvement({
					type: 'GenetechCostMultiplier',
					source: 'Quality',
					sourceName: 'q',
					value: 90
				})
			]
		});
		expect(cheaper).toBeCloseTo(plain * 0.9);
	});

	it('prices vehicle mods from the vehicle and gives Dealer Connection discounts', () => {
		const rec = rules.find('vehicle', '', 'Dodge Scoot (Scooter)')!;
		const v = vehicle.parse({
			id: 'v',
			sourceId: '',
			name: 'Dodge Scoot (Scooter)',
			category: textOf(rec.node, 'category'),
			mods: [{ id: 'm', sourceId: '', name: 'Multifuel Engine' }]
		});
		const body = numberOf(rec.node, 'body', 0);
		const engine = (body === 0 ? 500 : 0) + (body || 0.5) * 1000;
		expect(vehicleModOwnCost(v.mods[0]!, v, ctx)).toBe(engine);
		expect(vehicleTotalCost(v, ctx)).toBe(cost('vehicle', 'Dodge Scoot (Scooter)') + engine);
		// Off-Road Suspension costs Vehicle Cost * 0.25 (Vehicle.ProcessAttributesInXPath).
		const offRoad = vehicle.parse({
			...v,
			mods: [{ id: 'o', sourceId: '', name: 'Off-Road Suspension' }]
		});
		expect(vehicleModOwnCost(offRoad.mods[0]!, offRoad, ctx)).toBe(
			cost('vehicle', 'Dodge Scoot (Scooter)') * 0.25
		);
		const dealer = improvement({
			type: 'DealerConnection',
			source: 'Quality',
			sourceName: 'q',
			uniqueName: 'Groundcraft'
		});
		expect(vehicleTotalCost({ ...v, mods: [] }, { rules, improvements: [dealer] })).toBeCloseTo(
			cost('vehicle', 'Dodge Scoot (Scooter)') * 0.9
		);
		expect(vehicleTotalCost({ ...v, mods: [], stolen: true }, ctx, 'exclude')).toBe(0);
	});

	it('prices weapon mounts with their options, weapons and mods', () => {
		const v = vehicle.parse({
			id: 'v',
			sourceId: '',
			name: 'Dodge Scoot (Scooter)',
			weaponMounts: [
				{
					id: 'wm',
					sourceId: '',
					name: 'Standard',
					options: [{ name: 'Internal' }, { name: 'Turret' }, { name: 'Manual' }],
					weapons: [{ id: 'w', sourceId: '', name: 'Ares Predator V' }]
				}
			]
		});
		const scoot = cost('vehicle', 'Dodge Scoot (Scooter)');
		const pistol = cost('weapon', 'Ares Predator V');
		expect(vehicleTotalCost(v, ctx)).toBe(scoot + 1500 + 1500 + 5000 + 500 + pistol);
		const builtIn = { ...v, weaponMounts: [{ ...v.weaponMounts[0]!, includedInParent: true }] };
		expect(vehicleTotalCost(builtIn, ctx)).toBe(scoot + pistol);
	});

	it('fills Parent Cost, Gear Cost and "*" child costs', () => {
		const parent = gear.parse({
			id: 'p',
			sourceId: '',
			name: 'Medkit',
			rating: 2,
			snapshot: undefined,
			children: [
				{
					id: 'c',
					sourceId: 'none',
					name: 'Custom Child',
					snapshot: { n: 'gear', c: [{ n: 'cost', t: 'Parent Cost * 2 + Gear Cost' }] }
				}
			]
		});
		const medkit = evaluateCost(costText(rules, 'gear', parent), 2);
		expect(gearTotalCost(parent, ctx)).toBe(medkit + medkit * 2 + medkit);
		const ware = cyberware.parse({
			id: 'w',
			sourceId: '',
			name: 'Datajack',
			children: [
				{
					id: 'x',
					sourceId: 'none',
					name: 'Doubler',
					snapshot: { n: 'cyberware', c: [{ n: 'cost', t: '*2' }] }
				},
				{
					id: 'y',
					sourceId: 'none',
					name: 'Plugin',
					snapshot: { n: 'cyberware', c: [{ n: 'cost', t: 'Parent Cost + Parent Gear Cost' }] }
				}
			],
			gear: [{ id: 'g', sourceId: '', name: 'Medkit', rating: 1 }]
		});
		const jack = Number(textOf(rules.find('cyberware', '', 'Datajack')?.node, 'cost'));
		const kit = evaluateCost(costText(rules, 'gear', ware.gear[0]!), 1);
		// Datajack, its cost again for the "*2" child, the plugin (jack + kit) and the kit.
		expect(wareTotalCost(ware, ctx)).toBe(jack + jack + (jack + kit) + kit);
	});
});
