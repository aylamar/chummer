// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import type { Defenses, PlayAction, ResistTest } from '@chummer/engine';
import {
	defenseRequest,
	downState,
	lifted,
	liftRequest,
	playRequest,
	resistRequest,
	SCATTER,
	scatter,
	scatterWay,
	spiritDrain,
	strengthOf,
	suppressiveRequest,
	surpriseRequest,
	takenDamage
} from './play.ts';

const sum = (total: number) => ({ total, parts: [{ label: 'Reaction', value: total }] });
const interrupt = { cost: 5, dice: 4, meleeOnly: true, suppressive: false, wholeTurn: false };
const defenses = {
	attack: sum(9),
	surprise: sum(9),
	suppressive: sum(7),
	reach: 1,
	resist: [],
	interrupts: [
		{ ...interrupt, name: 'Parry', limit: { name: 'Physical', value: 6 } },
		{ ...interrupt, name: 'Dodge', meleeOnly: false },
		{
			...interrupt,
			name: 'Full Defense',
			cost: 10,
			meleeOnly: false,
			wholeTurn: true,
			suppressive: true
		}
	]
} as unknown as Defenses;
const names = (r: { presets?: { name: string }[] }) => (r.presets ?? []).map((p) => p.name);

describe('defending', () => {
	it('offers what fits a ranged or a melee attack', () => {
		const [ranged, melee] = [defenseRequest(defenses, 'ranged'), defenseRequest(defenses, 'melee')];
		expect(ranged).toMatchObject({ dice: 9, label: 'Defense against a ranged attack' });
		expect(names(ranged)).toEqual(expect.arrayContaining(['Dodge', 'Full Defense', 'Good cover']));
		expect(names(ranged)).toEqual(
			expect.arrayContaining(['Shotgun, wide spread', 'Blast or area spell'])
		);
		expect(names(ranged)).not.toContain('Parry');
		expect(names(melee)).toEqual(expect.arrayContaining(['Parry', 'Your reach is longer']));
		expect(names(melee)).toContain('Good cover');
		expect(names(melee)).not.toContain('Partial cover');
		expect(melee.presets![0]).toMatchObject({
			cost: '5 initiative',
			group: 'one attack',
			limit: { name: 'Physical', value: 6 }
		});
	});

	it('has the tests against suppressive fire and surprise', () => {
		expect(names(suppressiveRequest(defenses))).toEqual([
			'Full Defense',
			'Earlier test this phase'
		]);
		expect(surpriseRequest(defenses)).toMatchObject({
			dice: 9,
			threshold: 3,
			presets: [{ dice: 3 }, { dice: 6 }]
		});
	});

	it('resists damage with armor, and spells with counterspelling', () => {
		const test = (more: Partial<ResistTest>) =>
			resistRequest(
				{ id: 'x', name: 'Fire', parts: [], pool: 8, note: '', ...more },
				{ limitPhysical: 5 }
			);
		expect(test({ armor: 12 })).toMatchObject({ incoming: { armor: 12, knockdown: 5 } });
		expect(test({ armor: 12, fall: { ap: -4 } }).incoming).toMatchObject({ fall: { ap: -4 } });
		const parts = [
			{ label: 'Counterspelling', value: 4 },
			{ label: 'Shielding', value: 1 }
		];
		const spell = test({ spellDefense: { total: 5, parts } });
		expect(spell.presets).toEqual([{ name: 'Spell defense', dice: 5 }]);
		expect(spell.note).toContain('Counterspelling 4, Shielding 1.');
		expect(test({ limit: { name: 'Mental', value: 4 } as never }).limit).toMatchObject({
			value: 4
		});
		expect(test({ pool: null }).dice).toBe(0);
	});
});

describe('actions', () => {
	const action = (more: Partial<PlayAction>) =>
		({ id: 'a', name: 'Bribe', group: 'Social', test: '', text: '', ...more }) as PlayAction;
	const roll = (name: string, dice = 6) =>
		({ name, dice, parts: [{ label: name, value: dice }], specializations: [] }) as never;

	it('have the modifiers of their skill', () => {
		const social = action({
			limit: { name: 'Social', value: 5 } as never,
			test: 'Charisma + Con [Social] v. Charisma + Intuition'
		});
		const r = playRequest(social, roll('Con'), { name: 'Fast Talking', dice: 2 });
		expect(r).toMatchObject({
			dice: 8,
			label: 'Bribe (Fast Talking)',
			limit: 'Social',
			note: 'Against Charisma + Intuition.'
		});
		expect(names(r)).toEqual(
			expect.arrayContaining(['Plausible evidence', 'Friendly', 'Suppressed'])
		);
		expect(names(playRequest(social, roll('Other')))).not.toContain('Plausible evidence');
	});

	it('for healing, buying and selling have theirs', () => {
		const of = (more: Partial<PlayAction>) => names(playRequest(action(more), roll('x')));
		expect(of({ name: 'Buy gear: legal' })).toContain('25% more paid');
		expect(of({ name: 'Fence gear' })).toEqual(['Suppressed', 'Shocked']);
		expect(of({ name: 'Stabilize a patient', group: 'Healing' })).toContain('Earlier try');
		expect(of({ name: 'First Aid', group: 'Healing' })).not.toContain('Earlier try');
		expect(of({ group: 'Magic' })).toContain('Background count');
	});

	it('of magic take the Force or Level as their limit', () => {
		const summon = action({
			name: 'Summon',
			test: 'Summoning + Magic [Force] v. Force',
			threshold: 2
		});
		expect(strengthOf(summon)).toBe('Force');
		expect(strengthOf(action({ test: 'Compiling + Resonance [Level] v. Level' }))).toBe('Level');
		expect(strengthOf(action({ name: 'Alchemy: Contact trigger' }))).toBe('Force');
		expect(strengthOf(action({ ...summon, missing: 'No Magic' }))).toBeUndefined();
		expect(playRequest(summon, roll('Summoning'), undefined, 4)).toMatchObject({
			limit: { name: 'Force', value: 4 },
			threshold: 2
		});
	});

	describe('with a vehicle', () => {
		const stunt = action({
			name: 'Stunt',
			group: 'Vehicles',
			test: 'Reaction + piloting skill [Speed or Handling]'
		});
		const ram = action({
			...stunt,
			name: 'Ramming',
			test: 'Reaction + piloting skill [Handling] v. Melee Defense'
		});
		const drone = { name: 'Fly-Spy', handling: '4', speed: '3', drone: true };
		const bike = { name: 'Mirage', handling: '5/3', speed: '6', drone: false };
		const of = (a: PlayAction, ...vehicles: (typeof bike)[]) =>
			playRequest(a, roll('Pilot Ground Craft'), undefined, undefined, vehicles);

		it('have its Handling, or its Speed where that can count, as the limit', () => {
			const r = of(ram, drone, bike, drone);
			expect(r.limit).toEqual({ name: 'Handling, on-road: Mirage', value: 5 });
			expect(r.limits).toEqual([
				r.limit,
				{ name: 'Handling, off-road: Mirage', value: 3 },
				{ name: 'Handling: Fly-Spy', value: 4 },
				{ name: 'Handling: Fly-Spy #2', value: 4 }
			]);
			expect(r.note).toBe('Against Melee Defense.');
			expect(of(stunt, drone).limits).toEqual([
				{ name: 'Handling: Fly-Spy', value: 4 },
				{ name: 'Speed: Fly-Spy', value: 3 }
			]);
			expect(of(ram)).not.toHaveProperty('limit');
			expect(of(ram).note).toContain("vehicle's Handling");
		});

		it('offer AR, VR and hot-sim, and only the die of hot-sim for sensors and guns', () => {
			expect(of(ram, bike).presets!.slice(0, 3)).toMatchObject([
				{ dice: 0, raisesLimit: 1, group: 'interface' },
				{ dice: 0, raisesLimit: 2, group: 'interface' },
				{ dice: 1, raisesLimit: 2, group: 'interface' }
			]);
			const sensors = of(action({ name: 'Use Sensors', test: 'Intuition + Perception [Sensor]' }));
			expect(sensors.presets![0]).toEqual({ name: 'Jumped in with hot-sim', dice: 1 });
			expect(names(of(action({ group: 'Combat' })))).not.toContain('In AR');
		});
	});

	it('that lift or carry gain 15, 5 and 10 kg for each hit', () => {
		const d = { liftAndCarry: 7, liftLimit: 45, overheadLimit: 15, carryLimit: 30 };
		expect(liftRequest(d)).toMatchObject({
			dice: 7,
			note: expect.stringContaining('Each hit adds 15, 5 and 10 kg') as string
		});
		expect(lifted(d, 2)).toBe('You can lift 75 kg, or 25 kg above your head, or carry 50 kg.');
	});

	it('offer the foci that fit some spirits, for the dice or the limit', () => {
		const banish = action({ test: 'x', limit: { name: 'Astral', value: 6 } });
		const foci = [
			{ name: 'Banishing Focus (Spirit of Fire)', dice: 0, limit: 3 },
			{ name: 'Other', dice: 2 }
		];
		const r = playRequest(banish, { ...(roll('Banishing') as object), foci } as never);
		expect(r.presets!.slice(0, 2)).toEqual([
			{
				name: 'Banishing Focus (Spirit of Fire)',
				dice: 0,
				group: 'focus',
				limit: { name: 'Astral + Banishing Focus (Spirit of Fire)', value: 9 }
			},
			{ name: 'Other', dice: 2, group: 'focus' }
		]);
	});

	it('that call a spirit drain twice its hits, at least 2', () => {
		expect([0, 1, 3].map(spiritDrain)).toEqual([2, 2, 6]);
	});
});

describe('damage', () => {
	it('below the armor is Stun, and a hard blow knocks down', () => {
		const hit = { damage: 11, ap: -2, physical: true };
		expect(takenDamage(hit, 12, 5, 4)).toEqual({ boxes: 7, physical: true, down: true });
		expect(takenDamage(hit, 14, 7, 4)).toEqual({ boxes: 7, physical: false, down: false });
		expect(takenDamage(hit, 14, 20, 0)).toMatchObject({ boxes: 11, down: true });
		expect(takenDamage(hit, 14, 5, 12)).toEqual({ boxes: 0, physical: false, down: false });
	});

	it('that fills a monitor knocks out, kills slowly, or at once', () => {
		const d = { physicalCM: 10, stunCM: 10, cmOverflow: 5 };
		const at = (physical: number, stun = 0, body = 4) =>
			downState(d, { physical, stun }, [{ abbrev: 'BOD', totalValue: body }]);
		expect(at(9, 9)).toBeUndefined();
		expect(at(0, 10)?.state).toBe('Unconscious');
		expect(at(10)).toMatchObject({
			state: 'Dying',
			text: expect.stringContaining('every 4 minutes') as string
		});
		expect(at(10, 0, 1)?.text).toContain('every minute');
		expect(at(15)?.state).toBe('Dead');
		expect(downState({ ...d, cmOverflow: 0 }, { physical: 10, stun: 0 }, [])).toBeUndefined();
	});

	it('scatters, a metre less for each hit', () => {
		const d6 =
			(...rolls: number[]) =>
			() =>
				rolls.shift()!;
		expect(scatter(2, 3, d6(5, 4, 1, 2))).toEqual({ metres: 6, direction: 3 });
		expect(scatter(1, 9, d6(5, 6, 1))).toEqual({ metres: 0, direction: 7 });
		expect(SCATTER.find((s) => s.name === 'Rocket')?.dice).toBe(5);
		expect(SCATTER.find((s) => s.name === 'Missile')?.dice).toBe(4);
		expect(scatterWay(7)).toContain('straight on');
		expect([2, 12].map(scatterWay)).toEqual(Array(2).fill('back toward you'));
		expect(scatterWay(9)).toContain('toward 9');
	});
});
