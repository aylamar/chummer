// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { RulesIndex, type ItemKind } from '@chummer/data';
import { tooRareItems } from './availability.ts';
import { newCharacter, parseCharacter } from './character.ts';
import { improvement, type Improvement } from './improvement.ts';
import { dataBundle, haveCharacters } from './test-utils/chum5.ts';

describe.skipIf(!haveCharacters)('tooRareItems', () => {
	const rules = new RulesIndex(dataBundle());
	let n = 0;
	/** An owned copy of a rules item. The test fails if the rules do not have it. */
	const item = (kind: ItemKind, name: string, more: object = {}) => {
		const r = rules.find(kind, '', name);
		if (!r) throw new Error(`No ${kind} called ${name}`);
		return { id: `a-${++n}`, sourceId: r.id, name, ...more };
	};
	const tooRare = (owned: object, limit = 12, improvements: Improvement[] = []) =>
		tooRareItems(
			parseCharacter({
				...newCharacter({ buildMethod: 'Karma', metatype: { name: 'Human' } }),
				...owned
			}),
			limit,
			{
				rules,
				improvements,
				attributeTotal: () => 3,
				attributeMaximum: () => 6
			}
		);
	/** The lowest limit at which the first item passes: its total availability. */
	const total = (owned: object, improvements: Improvement[] = []) => {
		for (let limit = 0; limit < 60; limit++)
			if (!tooRare(owned, limit, improvements).length) return limit;
		return Infinity;
	};
	const from = { source: 'Quality', sourceName: 'test' } as const;
	const restricted = (upTo: number, count = 1) =>
		improvement({ ...from, type: 'RestrictedGear', value: upTo, rating: count });

	it('adds the grade of cyberware and bioware', () => {
		const laces = (grade: string) => ({
			cyberware: [item('cyberware', 'Bone Lacing (Aluminum)', { grade })]
		});
		expect(total(laces('Standard'))).toBe(12);
		expect(total(laces('Alphaware'))).toBe(14);
		expect(total(laces('Used'))).toBe(8);
		expect(tooRare(laces('Standard'))).toEqual([]);
		expect(tooRare(laces('Alphaware'))).toEqual(['Bone Lacing (Aluminum) (Alphaware)']);
		expect(
			total({
				cyberware: [item('bioware', 'Platelet Factories', { kind: 'Bioware', grade: 'Betaware' })]
			})
		).toBe(16);
	});

	it('adds the parts that raise the availability of what they are in', () => {
		const smartgun = (more: object = {}) => item('accessory', 'Smartgun System, Internal', more);
		const alpha = (...accessories: object[]) => ({
			weapons: [item('weapon', 'Ares Alpha', { accessories })]
		});
		expect(total(alpha())).toBe(11);
		expect(total(alpha(smartgun()))).toBe(13);
		// Only what was added to the item, and is fitted.
		expect(total(alpha(smartgun({ includedInParent: true })))).toBe(11);
		expect(total(alpha(smartgun({ equipped: false })))).toBe(11);
		// The part itself is never the one that is too rare.
		expect(tooRare(alpha(smartgun()))).toEqual(['Ares Alpha']);

		const underbarrel = item('weapon', 'Ares Alpha', { accessories: [smartgun()] });
		expect(
			tooRare({ weapons: [{ ...item('weapon', 'AK-98'), underbarrel: [underbarrel] }] })
		).toEqual(['Ares Alpha']);
	});

	it('works out the lowest rating of a customized limb', () => {
		const custom = (rating: number) => ({
			cyberware: [
				item('cyberware', 'Obvious Full Arm', {
					children: [item('cyberware', 'Customized Strength', { rating, grade: 'Alphaware' })]
				})
			]
		});
		const plain = total({ cyberware: [item('cyberware', 'Obvious Full Arm')] });
		// The limb has STR 3, so 4 is the lowest and adds 1. The part's own grade adds nothing.
		expect(total(custom(4))).toBe(plain + 1);
		expect(total(custom(6))).toBe(plain + 3);
	});

	it('adds every option of a weapon mount, and not its weapons', () => {
		const mount = (options: object[], weapons: object[] = []) => ({
			vehicles: [
				{
					id: 'v',
					name: 'Not in the rules',
					weaponMounts: [item('weaponMount', 'Standard', { options, weapons })]
				}
			]
		});
		const options = rules.bundle.files['vehicles.xml']!.weaponmounts!.filter(
			(r) => parseInt(r.node.c?.find((c) => c.n === 'avail')?.t ?? '') > 0 && r.name !== 'Standard'
		);
		const option = item('weaponMount', options[0]!.name);
		const own = parseInt(options[0]!.node.c?.find((c) => c.n === 'avail')?.t ?? '');
		expect(total(mount([option]))).toBe(total(mount([])) + own);
		expect(tooRare(mount([], [item('weapon', 'Ares Alpha')]), 10)).toEqual(['Ares Alpha']);
	});

	it('reads the vehicle an availability asks for', () => {
		const gliding = (vehicle: string) => ({
			vehicles: [item('vehicle', vehicle, { mods: [item('vehicleMod', 'Gliding System')] })]
		});
		expect(tooRare(gliding('Dodge Scoot (Scooter)'))).toEqual([]);
		expect(tooRare(gliding('Thundercloud Morgan'))).toEqual(['Gliding System']);
	});

	it('takes the rarest gear in a chemical gland instead of the gland', () => {
		const gland = (gear: object[]) => ({
			cyberware: [
				item('bioware', 'Chemical Gland (Spitter)', { kind: 'Bioware', grade: 'Alphaware', gear })
			]
		});
		const [common, rare] = [item('gear', 'Pepper Punch'), item('gear', 'Ammo: AV Rounds')];
		expect(tooRare(gland([]))).toEqual(['Chemical Gland (Spitter) (Alphaware)']);
		expect(tooRare(gland([common]))).toEqual([]);
		// The gear is named by the gland, not on its own as well.
		expect(tooRare(gland([common, rare]))).toEqual(['Chemical Gland (Spitter) (Alphaware)']);
	});

	it('counts improvements to the availability of an item', () => {
		const alpha = item('weapon', 'Ares Alpha');
		const more = improvement({
			...from,
			type: 'Availability',
			improvedName: alpha.sourceId,
			value: 4
		});
		expect(total({ weapons: [alpha] }, [more])).toBe(15);
		expect(total({ weapons: [item('weapon', 'AK-98')] }, [more])).toBe(8);
	});

	it('lets Restricted Gear cover as many items as it allows, up to its availability', () => {
		const lace = (name: string, grade: string) => item('cyberware', name, { grade });
		const fourteen = lace('Bone Lacing (Aluminum)', 'Alphaware');
		const twenty = lace('Bone Lacing (Aluminum)', 'Deltaware');
		const simrig = lace('Simrig', 'Alphaware');
		const check = (cyberware: object[], ...limits: Improvement[]) =>
			tooRare({ cyberware }, 12, limits);

		expect(check([fourteen], restricted(24))).toEqual([]);
		expect(check([fourteen, simrig], restricted(24))).toEqual(['Simrig (Alphaware)']);
		expect(check([fourteen, simrig], restricted(24), restricted(24))).toEqual([]);
		expect(check([fourteen, simrig], restricted(24, 2))).toEqual([]);
		// It uses the smallest one that will do, so the larger one is left for the rarer item.
		expect(check([fourteen, twenty], restricted(24), restricted(14))).toEqual([]);
		expect(check([twenty], restricted(14))).toEqual(['Bone Lacing (Aluminum) (Deltaware)']);
		expect(check([fourteen], { ...restricted(24), enabled: false })).toHaveLength(1);
	});

	it('counts each unit of gear, and loaded rounds as gear', () => {
		const rounds = (qty: number) => item('gear', 'Ammo: AV Rounds', { qty });
		expect(tooRare({ gear: [rounds(2)] }, 12, [restricted(24, 2)])).toEqual([]);
		expect(tooRare({ gear: [rounds(3)] }, 12, [restricted(24, 2)])).toEqual(['Ammo: AV Rounds']);
		const loaded = (left: number) => ({
			weapons: [item('weapon', 'AK-98', { clips: [{ ammo: rounds(1), rounds: left }] })]
		});
		expect(tooRare(loaded(2), 12, [restricted(24, 2)])).toEqual([]);
		expect(tooRare(loaded(3), 12, [restricted(24, 2)])).toEqual(['Ammo: AV Rounds']);
	});

	it('leaves out a weapon that is part of an implant', () => {
		const gun = item('weapon', 'Ares Alpha');
		expect(tooRare({ weapons: [gun] }, 10)).toEqual(['Ares Alpha']);
		expect(tooRare({ weapons: [{ ...gun, cyberwareId: 'arm' }] }, 10)).toEqual([]);
	});
});
