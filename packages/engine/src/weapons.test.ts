// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { RulesIndex, type XmlNodeJson } from '@chummer/data';
import { improvement } from './improvement.ts';
import { dataBundle, haveCharacters } from './test-utils/chum5.ts';
import { weaponStats, type AccessoryInput, type WeaponStatsInput } from './weapons.ts';

describe.skipIf(!haveCharacters)('weapon statistics (Weapon.cs)', () => {
	const rules = new RulesIndex(dataBundle());
	const node = (kind: 'weapon' | 'accessory' | 'gear', name: string) => {
		const r = rules.find(kind, '', name);
		if (!r) throw new Error(`No ${kind} ${name}`);
		return r.node;
	};
	const ranges = (rules.bundle.files['ranges.xml']?.ranges ?? []).map((r) => ({
		name: r.name,
		node: r.node
	}));
	const acc = (name: string, over: Partial<AccessoryInput> = {}): AccessoryInput => ({
		name,
		rating: 0,
		equipped: true,
		wirelessOn: false,
		node: node('accessory', name),
		...over
	});
	const stats = (
		name: string,
		category: string,
		skill: string,
		over: Partial<WeaponStatsInput> = {}
	) =>
		weaponStats({
			name,
			category,
			skill,
			rating: 0,
			wirelessOn: true,
			node: node('weapon', name),
			accessories: [],
			attr: (a) => (a === 'STR' ? 4 : 3),
			physicalLimit: 5,
			improvements: [],
			created: true,
			settings: {
				moreLethalGameplay: false,
				unarmedImprovementsApplyToWeapons: false,
				restrictRecoil: true
			},
			ranges,
			...over
		});

	it('applies the internal smartgun and APDS rounds to an Ares Predator V', () => {
		const s = stats('Ares Predator V', 'Heavy Pistols', 'Pistols', {
			accessories: [acc('Smartgun System, Internal', { wirelessOn: true })],
			ammo: { node: node('gear', 'Ammo: APDS'), rating: 0, children: [] }
		});
		expect(s).toMatchObject({
			damage: '8P',
			ap: '-5',
			// RC 0, plus STR 4 / 3 rounded up, plus 1.
			rc: '3',
			accuracy: '7',
			modes: ['SA'],
			ammo: '15(c)',
			capacity: 15,
			ranges: { category: 'Heavy Pistols', short: 5, medium: 20, long: 40, extreme: 60 }
		});
	});

	it('adds strength to melee damage and has no recoil or range', () => {
		const s = stats('Combat Knife', 'Blades', 'Blades');
		expect(s).toMatchObject({ damage: '6P', ap: '-3', rc: '', accuracy: '6' });
		expect(s.ranges).toBeUndefined();
	});

	it('counts deployable recoil only in the full figure, and sights do not stack', () => {
		const s = stats('Ares Alpha', 'Assault Rifles', 'Automatics', {
			accessories: [
				acc('Gas-Vent 2 System'),
				acc('Shock Pad'),
				acc('Laser Sight', { wirelessOn: true }),
				acc('Smartgun System, External', { wirelessOn: true })
			]
		});
		expect(s.rc).toMatch(/^\d+( \(\d+\))?$/);
		// Accuracy 5: the better of the smartgun (+2) and the laser sight (+1).
		expect(s.accuracy).toBe('7');
		expect(s.modes).toEqual(['SA', 'BF', 'FA']);
	});

	it('keeps the best accessory in each recoil group', () => {
		const one = stats('Ares Alpha', 'Assault Rifles', 'Automatics', {
			accessories: [acc('Folding Stock')]
		});
		const two = stats('Ares Alpha', 'Assault Rifles', 'Automatics', {
			accessories: [acc('Folding Stock'), acc('Folding Stock')]
		});
		expect(two.rc).toBe(one.rc);
		const unrestricted = stats('Ares Alpha', 'Assault Rifles', 'Automatics', {
			accessories: [acc('Folding Stock'), acc('Folding Stock')],
			settings: {
				moreLethalGameplay: false,
				unarmedImprovementsApplyToWeapons: false,
				restrictRecoil: false
			}
		});
		expect(unrestricted.rc).not.toBe(one.rc);
	});

	it('scales clip size with capacity accessories', () => {
		const clip = stats('Ares Predator V', 'Heavy Pistols', 'Pistols', {
			accessories: [acc('Extended Clip', { rating: 1 })]
		});
		expect(clip.capacity).toBe(23);
		const improved = stats('Ares Predator V', 'Heavy Pistols', 'Pistols', {
			accessories: [acc('Special Modification: Improved Ammunition Capacity')]
		});
		expect(improved.capacity).toBeGreaterThan(15);
	});

	it('adds category damage and AP improvements and more lethal gameplay', () => {
		const list = [
			improvement({
				type: 'WeaponCategoryDV',
				source: 'Quality',
				sourceName: 'q',
				improvedName: 'Blades',
				value: 1
			}),
			improvement({
				type: 'WeaponCategoryAP',
				source: 'Quality',
				sourceName: 'q',
				improvedName: 'Blades',
				value: -1
			})
		];
		const s = stats('Combat Knife', 'Blades', 'Blades', {
			improvements: list,
			settings: {
				moreLethalGameplay: true,
				unarmedImprovementsApplyToWeapons: false,
				restrictRecoil: true
			}
		});
		expect(s).toMatchObject({ damage: '9P', ap: '-4' });
	});

	it('works out thrown weapon ranges from strength', () => {
		const s = stats('Shuriken', 'Throwing Weapons', 'Throwing Weapons');
		expect(s.damage).toBe('5P');
		expect(s.ranges?.category).toBe('Shuriken');
		expect(s.ranges!.extreme).toBeGreaterThan(s.ranges!.short);
	});

	it('replaces damage, adds modes and changes range from bonus nodes', () => {
		const bonus = (xml: Record<string, string>): XmlNodeJson => ({
			n: 'gear',
			c: [
				{
					n: 'weaponbonus',
					c: Object.entries(xml).map(([n, t]) => ({ n, t }))
				}
			]
		});
		const s = stats('Ares Predator V', 'Heavy Pistols', 'Pistols', {
			ammo: {
				node: bonus({
					damagereplace: '10S(e)',
					firemode: 'BF',
					userange: 'Tasers',
					accuracy: '-1'
				}),
				rating: 0,
				children: []
			}
		});
		expect(s).toMatchObject({
			damage: '10S(e)',
			modes: ['SA', 'BF'],
			accuracy: '4',
			ranges: { category: 'Tasers', short: 5 }
		});
		const replaced = stats('Ares Predator V', 'Heavy Pistols', 'Pistols', {
			ammo: {
				node: bonus({ modereplace: 'SS', apreplace: '-half', rangebonus: '50' }),
				rating: 0,
				children: []
			}
		});
		expect(replaced.modes).toEqual(['SS']);
		expect(replaced.ap).toBe('-half');
		expect(replaced.ranges!.short).toBe(7.5);
	});

	it('rounds fractional bonuses up like StandardRound', () => {
		const dv = (value: number) =>
			improvement({
				type: 'WeaponCategoryDV',
				source: 'Quality',
				sourceName: 'q',
				improvedName: 'Heavy Pistols',
				value
			});
		// 8 + 0.2 is 9 and 8 - 0.2 is 8 in Chummer: StandardRound is a ceiling for positive numbers.
		expect(
			stats('Ares Predator V', 'Heavy Pistols', 'Pistols', { improvements: [dv(0.2)] }).damage
		).toBe('9P');
		expect(
			stats('Ares Predator V', 'Heavy Pistols', 'Pistols', { improvements: [dv(-0.2)] }).damage
		).toBe('8P');
	});

	it('loads real special ammunition', () => {
		const ammo = (name: string) => ({
			node: node('gear', `Ammo: ${name}`),
			rating: 0,
			children: []
		});
		// Stick-n-Shock: -2 DV, stun electricity, AP replaced by -5.
		expect(
			stats('Ares Predator V', 'Heavy Pistols', 'Pistols', { ammo: ammo('Stick-n-Shock') })
		).toMatchObject({ damage: '6S(e)', ap: '-5' });
		// Explosive rounds add 1 DV and -1 AP.
		expect(
			stats('Ares Predator V', 'Heavy Pistols', 'Pistols', { ammo: ammo('Explosive Rounds') })
		).toMatchObject({ damage: '9P', ap: '-2' });
		// Flechette rounds in an ordinary gun: +2 DV, flechette damage, +5 AP.
		expect(
			stats('Ares Predator V', 'Heavy Pistols', 'Pistols', { ammo: ammo('Flechette Rounds') })
		).toMatchObject({ damage: '10P(f)', ap: '+4' });
		// Grey Goo Penetrator replaces damage and AP, and category DV still counts on top.
		const goo = stats('Ares Predator V', 'Heavy Pistols', 'Pistols', {
			ammo: ammo('Grey Goo Penetrator'),
			improvements: [
				improvement({
					type: 'WeaponCategoryDV',
					source: 'Quality',
					sourceName: 'q',
					improvedName: 'Heavy Pistols',
					value: 1
				})
			]
		});
		expect(goo).toMatchObject({ damage: '10P', ap: '-8' });
	});

	it('keeps splash and flechette text on grenades and shotguns', () => {
		expect(stats('Grenade: Fragmentation', 'Gear', 'Throwing Weapons').damage).toBe(
			'18P(f) (-1/m)'
		);
		expect(stats('Grenade: High Explosive', 'Gear', 'Throwing Weapons').damage).toBe('16P (-2/m)');
	});
});
