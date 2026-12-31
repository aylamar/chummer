// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import type { SheetWeapon } from '@chummer/engine';
import {
	addAp,
	addDamage,
	attackRequest,
	attackResult,
	BLIND_FIRE,
	blastResult,
	CHOKES,
	CLEAR,
	conditionDice,
	conditionsFor,
	diceParts,
	fireModes,
	modifierTotals,
	newModifier,
	PRESETS,
	presetsFor,
	recoilDice,
	sheetAttack,
	spreadText,
	tapPreset,
	typedAttack,
	usedUp,
	type Modifier
} from './attack.ts';

const unhurt = { wounds: 0, sustaining: 0 };
const predator = {
	name: 'Ares Predator V',
	type: 'Ranged',
	damage: '8P',
	ap: '-1',
	accuracy: '7',
	mode: 'SA',
	rc: '3',
	modes: [],
	reach: 0,
	pool: 11,
	breakdown: [
		{ label: 'Pistols', value: 7 },
		{ label: 'Specialization (Semi-Automatics)', value: 2 },
		{ label: 'Smartlink', value: 2 }
	]
} as unknown as SheetWeapon;
const typed = { name: 'Bat', dice: 9, accuracy: '4', damage: '7P', ap: '', notes: 'reach 1' };
const sum = (parts: { value: number }[]) => parts.reduce((n, p) => n + p.value, 0);
const preset = (name: string) => PRESETS.find((p) => p.name === name)!;
const tap = (...names: string[]) =>
	names.reduce<Modifier[]>((list, n) => tapPreset(list, preset(n)), []);

describe('the weapon', () => {
	it('of a sheet lists wounds and sustaining apart from the skill', () => {
		const a = sheetAttack(predator, { wounds: -1, sustaining: -2 });
		expect(a.parts).toEqual([
			{ label: 'Pistols', value: 10 },
			{ label: 'Wounds', value: -1 },
			{ label: 'Sustaining', value: -2 },
			...predator.breakdown.slice(1)
		]);
		expect(sum(a.parts)).toBe(a.dice);
		expect(a.line).toBe('11 dice, accuracy 7, 8P, AP -1, SA');
		expect(attackRequest(a)).toMatchObject({
			dice: 11,
			limit: { name: 'Accuracy', value: 7 },
			attack: { damage: '8P', ap: '-1', type: 'Ranged', rc: '3' }
		});
	});

	it('of a sheet keeps its parts when no dice of the skill are left', () => {
		const breakdown = [
			{ label: 'Clubs', value: 0 },
			{ label: 'Weapon', value: 1 }
		];
		const club = { ...predator, type: 'Melee', reach: 1, pool: 1, breakdown } as SheetWeapon;
		const a = sheetAttack(club, { wounds: -4, sustaining: 0 });
		expect(a.parts).toEqual(breakdown);
		expect(a.rc).toBeUndefined();
		expect(a.line).toContain('reach 1');
	});

	it('for melee has nothing of a gun', () => {
		const odd = {
			type: 'Melee',
			modes: ['SA'],
			category: 'Shotguns',
			breakdown: predator.breakdown
		};
		const { attack } = attackRequest(
			sheetAttack({ ...predator, ...odd } as SheetWeapon, unhurt, 5)
		);
		expect(attack).toEqual({ damage: '8P', ap: '-1', type: 'Melee', rc: undefined });
		const bow = sheetAttack({ ...predator, breakdown: [] }, unhurt);
		for (const key of ['modes', 'shotgun', 'aim']) {
			expect(bow).not.toHaveProperty(key);
			expect(attackRequest(bow, () => {}).attack).not.toHaveProperty(key);
			expect(typedAttack(typed, unhurt)).not.toHaveProperty(key);
		}
		expect(attackRequest(bow, () => {}).attack).not.toHaveProperty('fire');
	});

	it('typed in by the GM loses the same dice', () => {
		const a = typedAttack(typed, { wounds: -2, sustaining: 0 });
		expect(a).toMatchObject({ dice: 7, line: '7 dice, accuracy 4, 7P, reach 1' });
		expect(sum(a.parts)).toBe(7);
		expect(typedAttack(typed, { wounds: -12, sustaining: 0 }).dice).toBe(0);
	});

	it('typed in without dice or a number for Accuracy has neither', () => {
		const a = typedAttack({ ...typed, dice: null, accuracy: 'Physical' }, unhurt);
		expect(a).toMatchObject({ dice: null, parts: [] });
		expect(attackRequest(a)).not.toHaveProperty('limit');
	});
});

describe('bonuses and deductions', () => {
	it('have the dice of the book (SR5 p. 166, 176, 186 and 195)', () => {
		const dice = (type?: SheetWeapon['type']) =>
			Object.fromEntries(PRESETS.filter((p) => p.type === type).map((p) => [p.name, p.dice]));
		expect(dice()).toEqual({ 'Called shot': -4, 'Called shot, vitals': -4, 'Off-hand weapon': -2 });
		expect(dice('Ranged')).toEqual({
			'Take Aim': 1,
			'Take Aim for Accuracy': 0,
			Recoil: -1,
			Running: -2,
			'In melee': -3,
			'Moving vehicle': -2,
			'From cover, by camera': -3
		});
		expect(dice('Melee')).toEqual({
			Charging: 2,
			'Superior position': 2,
			'Target is prone': 1,
			'Attacker is prone': -1,
			'Touch only': 2,
			'Friends in the melee': 1
		});
		expect(preset('Called shot, vitals').damage).toBe(2);
		expect(PRESETS.filter((p) => p.adds).map((p) => p.name)).toEqual([
			...['Take Aim', 'Take Aim for Accuracy', 'Recoil']
		]);
	});

	it('offers those that fit the weapon, and all if its type is not known', () => {
		const names = (type?: SheetWeapon['type']) => presetsFor(type).map((p) => p.name);
		expect(names('Ranged')).toContain('Recoil');
		expect(names('Ranged')).not.toContain('Charging');
		expect(names('Melee')).not.toContain('Recoil');
		expect(names()).toHaveLength(PRESETS.length);
		expect(presetsFor('Ranged', { modes: ['SA'] }).map((p) => p.name)).not.toContain('Recoil');
		expect(presetsFor('Spell')).toEqual([]);
		expect(conditionsFor('Spell').map((c) => c.key)).toEqual(['light', 'visibility']);
		expect(conditionsFor('Melee').map((c) => c.key)).toEqual(['light', 'visibility']);
		expect(conditionsFor('Ranged')).toHaveLength(4);
		expect(conditionsFor()).toHaveLength(4);
	});

	it('hides only what the mode and the spread work out', () => {
		const names = (o: Parameters<typeof presetsFor>[1]) =>
			presetsFor('Ranged', o).map((p) => p.name);
		const all = names({});
		expect(names({ modes: ['SA'] })).toEqual(all.filter((n) => n !== 'Recoil'));
		expect(names({ choke: CHOKES[2] })).toEqual(all.filter((n) => !n.startsWith('Called shot')));
		expect(names({ aim: { both: true } })).toEqual(
			all.filter((n) => n !== 'Take Aim for Accuracy')
		);
		// The aim changes nothing about the others.
		const others = presetsFor('Ranged', { aim: { max: 3, both: true } }).filter((p) => !p.action);
		expect(others).toEqual(PRESETS.filter((p) => p.type !== 'Melee' && !p.action));
	});

	it('puts one on and takes it off again', () => {
		expect(tap('Running')).toMatchObject([{ name: 'Running', dice: -2 }]);
		expect(tap('Running', 'Running')).toEqual([]);
	});

	it('adds up aiming and recoil tap by tap', () => {
		expect(tap('Recoil', 'Take Aim', 'Recoil', 'Recoil')).toMatchObject([
			{ name: 'Recoil', dice: -3 },
			{ name: 'Take Aim', dice: 1 }
		]);
		const emptied = tap('Recoil').map((m) => ({ ...m, dice: null }));
		expect(tapPreset(emptied, preset('Recoil'))[0].dice).toBe(-1);
	});

	it('aims for a die or for Accuracy, up to half of Willpower rounded up', () => {
		const { attack } = attackRequest(sheetAttack({ ...predator, breakdown: [] }, unhurt, 5));
		expect(attack!.aim).toEqual({ max: 3 });
		// Only a smartlink lets one aim for both.
		const breakdown = [{ label: 'Specialization', value: 2 }];
		const special = attackRequest(sheetAttack({ ...predator, breakdown }, unhurt, 5));
		expect(special.attack!.aim).toEqual({ max: 3 });
		const presets = presetsFor('Ranged', { aim: attack!.aim });
		const [die, accuracy] = ['Take Aim', 'Take Aim for Accuracy'].map((n) =>
			presets.find((p) => p.name === n)!
		);
		const list = [die, accuracy, accuracy].reduce<Modifier[]>(
			(l, p) => tapPreset(l, p, presets),
			[]
		);
		expect(modifierTotals(list)).toMatchObject({ dice: 1, limit: 2 });
		expect(usedUp(list, die, presets)).toBe(true);
		expect(tapPreset(list, die, presets)).toBe(list);
		expect(usedUp(tap('Take Aim', 'Take Aim', 'Take Aim'), preset('Take Aim'))).toBe(false);
		// What else is on the list is no aiming, and one short of the most still counts.
		const running = tapPreset(tapPreset([], preset('Running'), presets), preset('Recoil'), presets);
		const aimed = tapPreset(tapPreset(running, die, presets), accuracy, presets);
		expect(usedUp(aimed, die, presets)).toBe(false);
		expect(usedUp(tapPreset(aimed, die, presets), accuracy, presets)).toBe(true);
	});

	it('leaves the limit alone unless a preset raises it', () => {
		expect(tap('Recoil')[0]).not.toHaveProperty('raisesLimit');
		expect(tap('Recoil', 'Recoil')[0]).not.toHaveProperty('raisesLimit');
	});

	it('aims for both with a smartgun', () => {
		const { attack } = attackRequest(sheetAttack(predator, unhurt, 3));
		expect(attack!.aim).toEqual({ max: 2, both: true });
		const presets = presetsFor('Ranged', { aim: attack!.aim });
		const aims = presets.filter((p) => p.action === 'aim');
		expect(aims).toMatchObject([{ name: 'Take Aim', dice: 1, raisesLimit: 1, max: 2 }]);
		const twice = tapPreset(tapPreset([], aims[0], presets), aims[0], presets);
		expect(modifierTotals(twice)).toMatchObject({ dice: 2, limit: 2 });
		expect(usedUp(twice, aims[0], presets)).toBe(true);
	});

	it('has one kind of called shot at a time, and the vitals add damage', () => {
		const list = tap('Called shot', 'Running', 'Called shot, vitals');
		expect(list.map((m) => m.name)).toEqual(['Running', 'Called shot, vitals']);
		expect(modifierTotals(list)).toEqual({ dice: -6, damage: 2, ap: 0, limit: 0 });
		expect(new Set(list.map((m) => m.id)).size).toBe(2);
	});

	it('can raise the limit, once more for each tap', () => {
		const aim = { name: 'Aim', dice: 0, adds: true, raisesLimit: 1 };
		const list = tapPreset(tapPreset([], aim, [aim]), aim, [aim]);
		expect(modifierTotals(list)).toEqual({ dice: 0, damage: 0, ap: 0, limit: 2 });
	});

	it('counts whole numbers, and an emptied field as nothing', () => {
		const list = [newModifier([], { dice: 1.5, damage: null, ap: -2 })];
		expect(modifierTotals(list)).toEqual({ dice: 1, damage: 0, ap: -2, limit: 0 });
	});

	it.each([
		[{}, 0],
		[{ range: 1 }, -1],
		[{ range: 1, light: 2 }, -3],
		[{ range: 1, light: 1 }, -3],
		[{ range: 2, wind: 2, light: 1 }, -6],
		[{ range: 3, visibility: 3 }, -10],
		[{ range: 3, light: 3, visibility: 3, wind: 3 }, -10],
		// Blind fire is total darkness, not more than it. Strong wind or extreme range add 4.
		[{ blind: true }, -6],
		[{ blind: true, light: 3 }, -6],
		[{ blind: true, visibility: 3 }, -6],
		[{ blind: true, range: 2, wind: 2 }, -6],
		[{ blind: true, wind: 3 }, -10],
		[{ blind: true, range: 3, light: 3 }, -10],
		[{ blind: true, light: 3, visibility: 3 }, -10]
	])('takes only the worst of range and conditions %j: %i', (some, dice) => {
		expect(conditionDice({ ...CLEAR, ...some })).toBe(dice);
	});

	it('lists everything that adds up to the dice', () => {
		const request = attackRequest(sheetAttack(predator, unhurt));
		const list = [...tap('Called shot'), newModifier([], { dice: 1 }), newModifier([])];
		const parts = diceParts(request, 12, list, { ...CLEAR, range: 1 });
		expect(parts.slice(3)).toEqual([
			{ label: 'Changed by hand', value: 1 },
			{ label: 'Range and conditions', value: -1 },
			{ label: 'Called shot', value: -4 },
			{ label: 'Other', value: 1 }
		]);
		expect(sum(parts)).toBe(8);
		expect(modifierTotals(list, { ...CLEAR, range: 1 }).dice).toBe(-4);
		expect(diceParts({ dice: 5 }, 5, [])).toEqual([{ label: 'Pool', value: 5 }]);
		expect(diceParts({ dice: 9 }, 9, [], { ...CLEAR, blind: true })).toEqual([
			{ label: 'Pool', value: 9 },
			{ label: 'Blind fire and conditions', value: BLIND_FIRE.dice }
		]);
	});
});

describe('firing modes', () => {
	const names = (...modes: string[]) => fireModes(modes).map((m) => m.name);
	it('are those of the weapon', () => {
		expect(names('SS')).toEqual(['Single']);
		expect(names('SA')).toEqual(['Single', 'Burst']);
		expect(names('SA', 'BF', 'FA')).toEqual([
			'Single',
			'Burst',
			'Long burst',
			'Full auto',
			'Suppressive'
		]);
		expect(names()).toEqual([]);
	});

	it('take the rounds and the defense dice of the book (SR5 p. 178 to 180)', () => {
		const suppressive = { name: 'Suppressive', rounds: 20, defense: 0 };
		expect(fireModes(['SA', 'BF', 'FA'])).toEqual([
			{ name: 'Single', rounds: 1, defense: 0 },
			{ name: 'Burst', rounds: 3, defense: -2 },
			{ name: 'Long burst', rounds: 6, defense: -5 },
			{ name: 'Full auto', rounds: 10, defense: -9 },
			{ ...suppressive, steady: true, suppressive: true }
		]);
		expect(fireModes(['SS'])).toEqual([{ name: 'Single', rounds: 1, defense: 0, steady: true }]);
		expect(names('BF')).toEqual(['Burst', 'Long burst']);
		expect(names('FA')).toEqual(['Long burst', 'Full auto', 'Suppressive']);
	});

	it('lose a die for each round above the recoil compensation', () => {
		const [single, burst, , auto, suppressive] = fireModes(['SA', 'BF', 'FA']);
		expect(recoilDice('2', 0, burst)).toBe(-1);
		expect(recoilDice('2 (5)', 0, burst)).toBe(0);
		expect(recoilDice('2 (5)', 3, burst)).toBe(-1);
		expect(recoilDice('3', 0, auto)).toBe(-7);
		expect(recoilDice(undefined, 0, single)).toBe(-1);
		expect(recoilDice('0', 9, suppressive)).toBe(0);
		expect(recoilDice('0', 9, fireModes(['SS'])[0])).toBe(0);
		expect(recoilDice('0', 9)).toBe(0);
	});

	it('come with an attack, and take the rounds only where the sheet can be changed', () => {
		const rifle = { ...predator, modes: ['SA', 'BF'] };
		const fire = () => {};
		expect(attackRequest(sheetAttack(rifle, unhurt), fire).attack).toMatchObject({
			modes: ['SA', 'BF'],
			fire
		});
		expect(attackRequest(sheetAttack(rifle, unhurt)).attack).not.toHaveProperty('fire');
	});
});

describe('a shotgun', () => {
	it('is known by its category or name', () => {
		const shotgun = (w: Partial<SheetWeapon>) =>
			attackRequest(sheetAttack({ ...predator, ...w }, unhurt)).attack!.shotgun;
		expect(shotgun({ category: 'Shotguns' })).toBe(true);
		expect(shotgun({ name: 'Underbarrel Shotgun' })).toBe(true);
		expect(shotgun({})).toBeUndefined();
		expect(typedAttack({ ...typed, name: 'Sawed-off shotgun' }, unhurt, 4)).toMatchObject({
			shotgun: true,
			aim: { max: 2 }
		});
	});

	it('loses damage and Accuracy with the range and the spread', () => {
		const [narrow, medium, wide] = CHOKES;
		expect([narrow, medium, wide].map((c) => c.damage)).toEqual([
			[0, 0, 0, 0],
			[-1, -3, -5, -7],
			[-3, -5, -7, -9]
		]);
		expect(spreadText(narrow, 3)).toBe("The target's defense has 1 die less.");
		expect(spreadText(medium, 0)).toBe(
			"The target's defense has 3 dice less. Damage -1 at this range. One roll can hit up to 2 targets within 2 m. No called shots."
		);
		expect(spreadText(wide, 3)).toContain('Damage -9 and Accuracy -1 at this range');
		expect(spreadText(wide, 3)).toContain('6 targets within 12 m');
		const targets = (choke: (typeof CHOKES)[number]) =>
			[0, 1, 2, 3].map((r) =>
				/up to (\d) targets within (\d+) m/.exec(spreadText(choke, r))!.slice(1)
			);
		expect(targets(medium)).toEqual([
			...[
				['2', '2'],
				['3', '4']
			],
			...[
				['4', '6'],
				['6', '8']
			]
		]);
		expect(targets(wide)).toEqual([
			...[
				['2', '3'],
				['3', '6']
			],
			...[
				['4', '9'],
				['6', '12']
			]
		]);
		expect([medium, wide].map((c) => c.accuracy)).toEqual([
			[0, 0, -1, -1],
			[0, 0, -1, -1]
		]);
		expect(narrow.accuracy).toEqual([0, 0, 0, 0]);
		expect([narrow, medium, wide].map((c) => c.defense)).toEqual([-1, -3, -5]);
		const called = (choke: (typeof CHOKES)[number]) =>
			presetsFor('Ranged', { choke }).some((p) => p.group === 'called');
		expect([narrow, medium, wide].map(called)).toEqual([true, false, false]);
	});
});

describe('damage', () => {
	it.each([
		['8P', 2, '10P'],
		['10S(e)', 1, '11S(e)'],
		['16P (-2/m)', 1, '17P (-2/m)'],
		['8P or S', 1, '9P or S'],
		['6', 1, '7'],
		['2P', -5, '0P'],
		['Grenade', 3, 'Grenade +3'],
		['Grenade', 0, 'Grenade'],
		['2d6', 1, '2d6 +1'],
		['', 2, '']
	])('%s with %i more is %s', (damage, add, sum) => {
		expect(addDamage(damage, add)).toBe(sum);
	});

	it.each([
		['-1', -4, '-5'],
		['−2', 0, '-2'],
		['-', 0, '-'],
		['-', -2, '-2'],
		['+1', 1, '+2'],
		['-1', 1, '-'],
		['', 0, ''],
		['', -1, '-1'],
		['-1/-4', -1, '-1/-4 -1'],
		['-1/-4', 0, '-1/-4']
	])('AP %s with %i more is %s', (ap, add, sum) => {
		expect(addAp(ap, add)).toBe(sum);
	});

	it('follows the net hits', () => {
		const a = { damage: '8P', ap: '-1' };
		expect(attackResult(a, 4, null)).toBe('Damage 8P plus net hits, AP -1');
		expect(attackResult(a, 4, 1)).toBe('3 net hits: damage 11P, AP -1');
		expect(attackResult(a, 4, 3)).toBe('1 net hit: damage 9P, AP -1');
		expect(attackResult(a, 4, 4)).toMatch(/^Tie/);
		expect(attackResult(a, 4, 5)).toBe('Miss');
		expect(attackResult({ damage: '0S', ap: '', direct: true }, 4, null)).toBe(
			'Damage: net hits, Stun'
		);
		expect(attackResult({ damage: '0S', ap: '', direct: true }, 4, 1)).toBe(
			'3 net hits: damage 3S'
		);
		expect(attackResult({ damage: '', ap: '' }, 2, null)).toBe('Damage plus net hits');
		expect(attackResult({ damage: '', ap: '' }, 2, 0)).toBe('2 net hits');
	});

	it('of a blast needs 3 hits, and only a spell adds the rest', () => {
		const grenade = { damage: '16P (-2/m)', ap: '-2' };
		expect(blastResult(grenade, 5, 'weapon')).toBe('On the spot: damage 16P (-2/m), AP -2');
		expect(blastResult(grenade, 1, 'weapon')).toMatch(/^Off the spot.* with 1 hit$/);
		expect(blastResult({ damage: '6P', ap: '-6' }, 5, 'spell')).toBe(
			'On the spot: damage 8P, AP -6'
		);
		expect(blastResult({ damage: '6P', ap: '-6' }, 2, 'spell')).toContain('damage 6P');
		expect(blastResult({ damage: '6P', ap: '' }, 3, 'spell')).toBe('On the spot: damage 6P');
		expect(blastResult(grenade, 2, 'weapon')).toMatch(/^Off the spot.* with 2 hits$/);
		expect(blastResult({ damage: '', ap: '' }, 3, 'weapon')).toContain('is loaded');
		expect(blastResult({ damage: 'Missile', ap: 'Missile' }, 3, 'weapon')).toContain('is loaded');
		const throws = (damage: string) =>
			attackRequest({ name: 'x', damage, ap: '', accuracy: '4', dice: 5, parts: [], line: '' })
				.attack!.blast;
		expect(['16P (-2/m)', '10S (10m Radius)', 'Grenade', '8P'].map(throws)).toEqual([
			...['weapon', 'weapon', 'weapon'],
			undefined
		]);
	});

	it('of suppressive fire has no net hits', () => {
		const shot = (defense: number | null) =>
			attackResult({ damage: '8P', ap: '-1' }, 3, defense, { defense: 0, suppressive: true });
		expect(shot(null)).toContain('needs 3 hits on Reaction + Edge or takes 8P, AP -1');
		expect(shot(3)).toBe('Avoided');
		const bare = (defense: number | null) =>
			attackResult({ damage: '', ap: '' }, 3, defense, { defense: 0, suppressive: true });
		expect(bare(null)).toMatch(/or takes the damage$/);
		expect(bare(0)).toBe('Hit: damage of the weapon, without net hits');
		expect(shot(2)).toBe('Hit: damage 8P, AP -1, without net hits');
	});
});
