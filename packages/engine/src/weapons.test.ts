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
			node: over.node ?? node('weapon', name),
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
		// The gun's 2 and the vent's 2, plus 3 for STR 4; the pad's 1 only when deployed.
		expect(s.rc).toBe('7 (8)');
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
		expect(improved.capacity).toBe(23);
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
		// ({STR}+1)P with STR 4; ranges.xml Shuriken: STR, STR*2, STR*5, STR*7.
		expect(s).toMatchObject({
			damage: '5P',
			ranges: { category: 'Shuriken', min: 0, short: 4, medium: 8, long: 20, extreme: 28 }
		});
	});

	it('adds ThrowSTR to thrown damage and ThrowRangeSTR and ThrowRange to range', () => {
		const imp = (type: 'ThrowSTR' | 'ThrowRangeSTR' | 'ThrowRange', value: number) =>
			improvement({ type, source: 'Power', sourceName: type, improvedName: '', value });
		// Port of Weapon.ProcessAttributesInXPath: STR 4 + ThrowSTR 1 = 5, and 5 + ThrowRangeSTR 2 = 7
		// for range; ThrowRange adds metres to every band (Weapon.GetRange).
		const s = stats('Shuriken', 'Throwing Weapons', 'Throwing Weapons', {
			improvements: [imp('ThrowSTR', 1), imp('ThrowRangeSTR', 2), imp('ThrowRange', 1)]
		});
		expect(s).toMatchObject({
			damage: '6P',
			ranges: { min: 1, short: 8, medium: 15, long: 36, extreme: 50 }
		});
		// Other weapons ignore them.
		const knife = stats('Combat Knife', 'Blades', 'Blades', {
			improvements: [imp('ThrowSTR', 1)]
		});
		expect(knife.damage).toBe('6P');
	});

	it('swaps clips and ranges for accessories, and skips unequipped ones', () => {
		const shotgun = (over: Partial<AccessoryInput> = {}) =>
			stats('Remington 990', 'Shotguns', 'Longarms', {
				accessories: [acc('Drum Magazine, 24-round', over)]
			});
		expect(shotgun()).toMatchObject({ ammo: '24(d)', capacity: 24 });
		expect(shotgun({ equipped: false })).toMatchObject({ ammo: '8(c)', capacity: 8 });
		// Shotguns have a flechette range too (alternaterange).
		expect(shotgun().alternateRanges).toMatchObject({
			category: 'Shotguns (flechette)',
			short: 15,
			extreme: 60
		});
		// Several clips: "4x2(m)" keeps its multiplier, and a clip holds 2.
		expect(stats('Mitsubishi Yakusoku MRL', 'Missile Launchers', 'Heavy Weapons')).toMatchObject({
			ammo: '4x2(m)',
			capacity: 2,
			damage: 'Missile'
		});
	});

	it('applies the weapon’s own wireless bonus only when wireless is on', () => {
		const whip = (wirelessOn: boolean) =>
			stats('Monofilament Whip', 'Exotic Melee Weapons', 'Exotic Melee Weapon', { wirelessOn })
				.accuracy;
		expect(whip(true)).toBe('7');
		expect(whip(false)).toBe('5');
	});

	it('adds WeaponAccuracy by name and WeaponSkillAccuracy by weapon or skill', () => {
		const imp = (type: 'WeaponAccuracy' | 'WeaponSkillAccuracy', improvedName: string) =>
			improvement({ type, source: 'Quality', sourceName: improvedName, improvedName, value: 1 });
		const predator = (...improvements: ReturnType<typeof imp>[]) =>
			stats('Ares Predator V', 'Heavy Pistols', 'Pistols', { improvements }).accuracy;
		expect(predator()).toBe('5');
		expect(predator(imp('WeaponAccuracy', '[contains]predator'))).toBe('6');
		expect(predator(imp('WeaponAccuracy', '[contains]Colt'))).toBe('5');
		const off = { ...imp('WeaponAccuracy', '[contains]predator'), enabled: false };
		expect(predator(off)).toBe('5');
		expect(
			predator(imp('WeaponSkillAccuracy', 'Pistols'), imp('WeaponSkillAccuracy', 'Ares Predator V'))
		).toBe('7');
		expect(predator(imp('WeaponSkillAccuracy', 'Automatics'))).toBe('5');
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

	it('gives an underbarrel weapon its parent’s built-in smartgun accuracy', () => {
		const launcher = (parentSmartguns: AccessoryInput[]) =>
			stats('Ares Alpha Grenade Launcher', 'Underbarrel Weapons', 'Heavy Weapons', {
				parentSmartguns
			}).accuracy;
		// Weapon.GetTotalAccuracy: 4, plus the Alpha's built-in smartgun's 2.
		expect(launcher([])).toBe('4');
		expect(launcher([acc('Smartgun System, Internal')])).toBe('6');
		// The best non-stacking bonus wins; the smartgun and a sight don't add up.
		expect(
			stats('Ares Alpha Grenade Launcher', 'Underbarrel Weapons', 'Heavy Weapons', {
				accessories: [acc('Laser Sight'), acc('Personalized Grip')],
				parentSmartguns: [acc('Smartgun System, Internal')]
			}).accuracy
		).toBe('7');
	});

	it('shows how each number adds up', () => {
		const nameOf = () => 'Quality';
		const lines = (s: ReturnType<typeof stats>, key: keyof typeof s.formulas) =>
			s.formulas[key]?.parts.map((p) => `${p.label} ${p.value}`);
		const pistol = stats('Ares Predator V', 'Heavy Pistols', 'Pistols', {
			accessories: [acc('Smartgun System, Internal', { wirelessOn: true })],
			ammo: { node: node('gear', 'Ammo: APDS'), rating: 0, children: [] }
		});
		expect(lines(pistol, 'damage')).toEqual(['Weapon 8']);
		expect(lines(pistol, 'ap')).toEqual(['Weapon -1', 'Ammo: APDS -4']);
		expect(lines(pistol, 'accuracy')).toEqual(['Weapon 5', 'Smartgun System, Internal 2']);
		expect(pistol.formulas.rc).toEqual({
			parts: [
				{ label: 'Weapon', value: 0 },
				{ label: 'STR 4 ÷ 3, rounded up', value: 2 },
				{ label: 'Everyone', value: 1 }
			],
			total: '3'
		});

		const settings = {
			...{ moreLethalGameplay: true, unarmedImprovementsApplyToWeapons: false },
			restrictRecoil: true
		};
		const fist = stats('Unarmed Attack', 'Unarmed', 'Unarmed Combat', {
			improvements: [
				improvement({ type: 'UnarmedDV', source: 'Quality', sourceName: 'q', value: 1 })
			],
			...{ settings, nameOf }
		});
		expect(lines(fist, 'damage')).toEqual(['STR 4 4', 'Quality 1', 'More lethal gameplay 2']);
		expect(lines(fist, 'accuracy')).toEqual(['Physical limit 5 5']);
		expect(fist.formulas.rc).toBeUndefined();
		const knife = stats('Combat Knife', 'Blades', 'Blades');
		expect(lines(knife, 'damage')).toEqual(['STR 4 + 2 6']);
	});

	/** A made-up record, with only the fields that a test is about. A nested object is a bonus node. */
	type Fields = Record<string, string | Record<string, string>>;
	const record = (fields: Fields): XmlNodeJson => ({
		n: 'x',
		c: Object.entries(fields).map(([n, v]) =>
			typeof v === 'string'
				? { n, t: v }
				: { n, c: Object.entries(v).map(([k, t]) => ({ n: k, t })) }
		)
	});
	const made = (weapon: Fields, over: Partial<WeaponStatsInput> = {}) =>
		stats('Ares Predator V', 'Heavy Pistols', 'Pistols', { node: record(weapon), ...over });
	const part = (name: string, fields: Fields, over: Partial<AccessoryInput> = {}) => ({
		...{ name, rating: 0, equipped: true, wirelessOn: true, node: record(fields) },
		...over
	});
	const loaded = (fields: Fields) => ({ node: record(fields), rating: 0, children: [] });
	const unlimited = {
		...{ moreLethalGameplay: false, unarmedImprovementsApplyToWeapons: false },
		restrictRecoil: false
	};

	describe('recoil compensation: the weapon, its parts, and 3 for STR 4', () => {
		const rc = (weapon: string, over: Partial<WeaponStatsInput> = {}) =>
			made({ rc: weapon }, over).rc;
		const stock = part('Stock', { rc: '1', rcgroup: '1' });
		const bipod = part('Bipod', { rc: '2', rcdeployable: 'True', rcgroup: '1' });
		const strap = part('Strap', { rc: '1', rcdeployable: 'True', rcgroup: '1' });

		it('shows what must be deployed in brackets', () => {
			expect(rc('2')).toBe('5');
			expect(rc('1(3)')).toBe('4 (6)');
			expect(rc('(2)')).toBe('3 (5)');
			expect(rc('2', { accessories: [stock, bipod] })).toBe('6 (8)');
		});
		it('counts the best part of each group, or all of them by a house rule', () => {
			expect(rc('2', { accessories: [stock, strap, bipod] })).toBe('6 (8)');
			expect(rc('2', { accessories: [bipod, strap, stock] })).toBe('6 (8)');
			expect(rc('2', { accessories: [stock, strap, bipod], settings: unlimited })).toBe('6 (9)');
			expect(rc('2', { accessories: [{ ...stock, equipped: false }] })).toBe('5');
		});
		it('adds what wireless and the rounds bring', () => {
			const vent = part('Vent', { wirelessweaponbonus: { rc: '1' } });
			expect(rc('0', { accessories: [vent] })).toBe('4');
			expect(rc('0', { accessories: [vent], wirelessOn: false })).toBe('3');
			expect(rc('0', { accessories: [{ ...vent, wirelessOn: false }] })).toBe('3');
			expect(rc('0', { ammo: loaded({ weaponbonus: { rc: '2' } }) })).toBe('5');
		});
	});

	it('adds wireless accuracy to the same sight, and replaces accuracy', () => {
		const accuracy = (...accessories: AccessoryInput[]) =>
			made({ accuracy: '4' }, { accessories }).accuracy;
		const smartgun = part('Smartgun', { accuracy: '1', wirelessweaponbonus: { accuracy: '1' } });
		const sight = part('Laser Sight', { wirelessweaponbonus: { accuracy: '1' } });
		const grip = part('Grip', { wirelessweaponbonus: { accuracy: '1' } });
		expect(accuracy(smartgun)).toBe('6');
		expect(accuracy({ ...smartgun, wirelessOn: false })).toBe('5');
		// Sights do not add up; a grip does.
		expect(accuracy(sight, smartgun)).toBe('6');
		expect(accuracy(sight, smartgun, grip)).toBe('7');
		expect(accuracy(smartgun, sight)).toBe('6');
		expect(accuracy(part('Aim', { wirelessweaponbonus: { accuracyreplace: '9' } }))).toBe('9');
		const rounds = loaded({ weaponbonus: { accuracyreplace: 'Physical' } });
		expect(made({ accuracy: '4' }, { ammo: rounds }).accuracy).toBe('5');
	});

	it('reads the notations for damage', () => {
		expect(made({ damage: '(min({STR},2)+1)P' }).damage).toBe('3P');
		expect(made({ damage: '4(M)' }).damage).toBe('4M');
		expect(made({ damage: '{STR}P or S' }).damage).toBe('4P or S');
		expect(made({ damage: 'As Drug/Toxin' }).damage).toBe('As Drug/Toxin');
	});

	it('punches harder: physical damage, AP and a doubled smashing blow', () => {
		const imp = (type: 'UnarmedDVPhysical' | 'UnarmedDV' | 'UnarmedAP', value: number) =>
			improvement({ type, source: 'Power', sourceName: 'Killing Hands', value });
		const improvements = [imp('UnarmedDVPhysical', 0), imp('UnarmedDV', 1), imp('UnarmedAP', -2)];
		const node = record({ damage: '({STR})S', ap: '-' });
		const fight = (name: string, more: Partial<WeaponStatsInput> = {}) =>
			stats(name, 'Unarmed', 'Unarmed Combat', { node, improvements, ...more });
		expect(fight('Unarmed Attack')).toMatchObject({ damage: '5P', ap: '-2' });
		expect(fight('Unarmed Attack', { improvements: [] })).toMatchObject({ damage: '4S', ap: '-' });
		// Other unarmed weapons get none of it, unless a house rule says so.
		expect(fight('Shock Gloves')).toMatchObject({ damage: '4S', ap: '-' });
		const settings = { ...unlimited, unarmedImprovementsApplyToWeapons: true };
		expect(fight('Shock Gloves', { settings })).toMatchObject({ damage: '5S', ap: '-2' });
		const smash = fight('Unarmed Attack (Smashing Blow)');
		expect(smash.damage).toBe('8S');
		expect(smash.formulas.damage?.parts.map((p) => p.value)).toEqual([4, 4]);
	});

	it('takes the flechette bonus of rounds in a weapon that fires them anyway', () => {
		const ammo = loaded({
			weaponbonus: { damage: '2', damagetype: '(f)', ap: '5' },
			flechetteweaponbonus: { damage: '1' }
		});
		const shot = (damage: string) => made({ damage, ap: '0' }, { ammo });
		expect(shot('9P(f)')).toMatchObject({ damage: '10P(f)', ap: '-' });
		expect(shot('9P')).toMatchObject({ damage: '11(f)', ap: '+5' });
		expect(made({ damage: '9P', ap: '1' }).ap).toBe('+1');
	});

	it('holds more rounds by percent, and fires in other modes', () => {
		const accessories = [part('Big Clip', { ammobonus: '50', firemode: 'FA' })];
		const gun = made({ ammo: '10(c) or 2x20(d)', mode: 'SA/BF' }, { accessories });
		expect(gun).toMatchObject({ ammo: '15(c) or 2x30(d)', modes: ['SA', 'BF', 'FA'] });
		const drum = [part('Drum', { ammoreplace: '30(d)', firemodereplace: 'SS' })];
		expect(made({ ammo: '10(c)', mode: 'SA/BF' }, { accessories: drum })).toMatchObject({
			...{ ammo: '30(d)', modes: ['SS'] }
		});
	});

	it('shoots further with parts, wireless and a multiplier', () => {
		const far = (weapon: Fields, over: Partial<WeaponStatsInput> = {}) => {
			const r = made({ range: 'Heavy Pistols', ...weapon }, over).ranges!;
			return [r.category, r.short, r.extreme];
		};
		expect(far({})).toEqual(['Heavy Pistols', 5, 60]);
		expect(far({ rangemultiply: '2' })).toEqual(['Heavy Pistols', 10, 120]);
		const barrel = part('Barrel', { rangebonus: '10', wirelessweaponbonus: { rangebonus: '10' } });
		const wireless = { wirelessweaponbonus: { rangebonus: '30' } };
		expect(far(wireless, { accessories: [barrel] })).toEqual(['Heavy Pistols', 7.5, 90]);
		expect(far(wireless, { accessories: [barrel], wirelessOn: false })).toEqual([
			...['Heavy Pistols', 5.5, 66]
		]);
		expect(far({ wirelessweaponbonus: { userange: 'Tasers' } })[0]).toBe('Tasers');
		expect(far({}, { accessories: [part('Kit', { replacerange: 'Tasers' })] })[0]).toBe('Tasers');
		expect(made({ range: 'No Such Range' }).ranges).toBeUndefined();
	});
});
