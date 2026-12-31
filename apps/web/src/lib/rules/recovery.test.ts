// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import {
	healPhysical,
	healStun,
	insomniaOf,
	NO_RECOVERY,
	passRecovery,
	shiftRecovery,
	recovers,
	recoveryAhead,
	recoveryDays,
	sleep,
	sleepChance,
	startRest,
	type HealingAhead,
	type HealingRoll,
	type InsomniaAhead,
	type Patient,
	type RecoveryState
} from './recovery.ts';

const DAY = '2077-05-01';
/** The runner of the book's example (SR5 207): Body 2 and Willpower 4. */
const patient = (o: Partial<Patient> = {}): Patient => ({
	...{ physical: 0, stun: 0, edge: 0, dice: { physical: 4, stun: 6 } },
	...{ sleepDice: 8, insomnia: null, less: [], ...o }
});
const insomnia = (level: 'Basic' | 'Full') => ({ id: 'q', level });
const rolled = (hits: number, glitch: HealingRoll['glitch'] = 'none', extra = 0) => ({
	...{ hits, glitch, extra }
});
const resting = startRest(NO_RECOVERY, DAY);
const healing = (p: Patient, s: RecoveryState = resting, today = DAY) =>
	recoveryAhead(p, s, today).find((a): a is HealingAhead => a.kind === 'healing')!;
const nights = (p: Patient, s: RecoveryState = resting, today = DAY) =>
	recoveryAhead(p, s, today).find((a): a is InsomniaAhead => a.kind === 'insomnia')!;
const night = (slept: boolean, date = DAY): RecoveryState => ({
	...resting,
	nights: [{ date, slept }]
});

describe('the healing estimate', () => {
	const healed = (o: Partial<Patient>, s?: RecoveryState, today?: string) =>
		healing(patient(o), s, today).healed;

	it('takes a third of the dice as hits, once a day against Physical damage', () => {
		// 4 dice a day heal 1.33 boxes: 4 boxes in 3 days.
		expect(healed({ physical: 4 })).toBe('2077-05-04');
		expect(healed({ physical: 4 }, NO_RECOVERY)).toBe('2077-05-04');
		expect(healed({ physical: 5 })).toBe('2077-05-05');
	});
	it('takes hours against Stun damage, with one die less each time', () => {
		// 6 + 5 + 4 + 3 + 2 + 1 dice are 7 hits.
		expect(healed({ stun: 7 })).toBe(DAY);
		expect(healed({ stun: 8 })).toBe('2077-05-02');
		expect(healed({ stun: 7, physical: 4 })).toBe('2077-05-04');
		expect(healed({ stun: 8, physical: 4 })).toBe('2077-05-05');
		const worn = { ...resting, rest: { ...resting.rest!, stunTests: 6 } };
		expect(healed({ stun: 1 }, worn)).toBe('2077-05-02');
	});
	it('knows when rest does not help', () => {
		expect(healed({ physical: 1, dice: { physical: 0, stun: 6 } })).toBeNull();
		expect(healed({ stun: 1, dice: { physical: 4, stun: 0 } })).toBeNull();
		expect(healed({ stun: 1, sleepDice: 3, insomnia: insomnia('Full') })).toBeNull();
	});
	it('is never in the past, and stays inside the calendar', () => {
		expect(healed({ physical: 1 }, resting, '2077-06-01')).toBe('2077-06-01');
		const last = '8999-12-30';
		expect(healed({ physical: 9 }, startRest(NO_RECOVERY, last), last)).toBe('8999-12-31');
	});
	it('counts the nights that Insomnia costs, which only matter for Stun damage', () => {
		const full = { insomnia: insomnia('Full') };
		// Four hits on 8 dice are there on 26% of the nights: about 2.9 go wrong first.
		expect(healed({ stun: 3, ...full })).toBe('2077-05-03');
		expect(healed({ stun: 3, ...full }, night(true))).toBe(DAY);
		expect(healed({ stun: 3, ...full }, night(false))).toBe('2077-05-04');
		expect(healed({ physical: 4, ...full }, night(false))).toBe('2077-05-04');
		// Twice as long is still the same day.
		expect(healed({ stun: 3, insomnia: insomnia('Basic') }, night(false))).toBe(DAY);
	});
});

it('knows the chance to sleep', () => {
	expect(sleepChance(3)).toBe(0);
	expect(sleepChance(4)).toBeCloseTo(1 / 81);
	expect(sleepChance(8)).toBeCloseTo(0.2586, 4);
	expect(sleepChance(12)).toBeCloseTo(0.6069, 4);
});

describe('healing tests', () => {
	it('follows the example in the book', () => {
		let p = patient({ physical: 4 });
		let state = resting;
		const test = (roll: HealingRoll, today: string) => {
			const after = healPhysical(p, state, roll, today)!;
			state = after.state;
			p = { ...p, physical: after.physical };
			return p.physical;
		};
		expect(healPhysical(p, state, rolled(1), DAY)).toBeUndefined();
		expect(test(rolled(1), '2077-05-02')).toBe(3);
		expect(state.rest!.next).toBe('2077-05-03');
		// "One day's worth of healing took two days", so the next test is on the 5th.
		expect(test(rolled(0, 'glitch'), '2077-05-03')).toBe(3);
		expect(state.rest!.next).toBe('2077-05-05');
		expect(test(rolled(2), '2077-05-05')).toBe(1);
		expect(test(rolled(0, 'critical', 2), '2077-05-06')).toBe(3);
		expect(state.rest!.next).toBe('2077-05-08');
		expect(test(rolled(3), '2077-05-08')).toBe(0);
		expect(state.rest).toBeNull();
	});
	it('says how many days have no test yet', () => {
		const p = patient({ physical: 4 });
		expect(healing(p, resting, '2077-05-04')).toMatchObject({ tests: 3, waiting: true });
		expect(healing(p)).toMatchObject({ tests: 0, waiting: false, next: '2077-05-02' });
		expect(healing(p, NO_RECOVERY)).toMatchObject({ since: null, next: null, waiting: false });
	});
	it('heals Stun damage first, until the dice run out', () => {
		const p = patient({ physical: 4, stun: 7 });
		expect(healing(p)).toMatchObject({ next: null, waiting: true });
		expect(healPhysical(p, resting, rolled(1), '2077-05-04')).toBeUndefined();
		const first = healStun(p, resting, rolled(2), DAY)!;
		expect(first.stun).toBe(5);
		expect(healing({ ...p, stun: 5 }, first.state).dice.stun).toBe(5);
		expect(healing({ ...p, stun: 5 }, first.state, '2077-05-02').dice.stun).toBe(6);
		const worn = { ...resting, rest: { ...resting.rest!, stunTests: 6 } };
		expect(healing(p, worn)).toMatchObject({ dice: { stun: 0 }, waiting: false });
		expect(healStun(p, worn, rolled(1), DAY)).toBeUndefined();
		expect(healStun(p, worn, rolled(1), '2077-05-02')!.state.rest).toMatchObject({
			...{ stunDay: '2077-05-02', stunTests: 1 }
		});
		expect(healStun(patient({ stun: 1 }), resting, rolled(1), DAY)!.state.rest).toBeNull();
		expect(healStun(p, resting, rolled(0, 'critical', 3), DAY)!.stun).toBe(10);
	});
});

describe('bonus dice', () => {
	const p = patient({ physical: 4 });
	const care = (dice: number, reason = 'Street doc') => ({ ...resting, care: { dice, reason } });

	it('count in the test and the estimate', () => {
		expect(healing(p, care(2))).toMatchObject({
			...{ dice: { physical: 6, stun: 8 }, healed: '2077-05-03' },
			parts: [
				{ label: 'From the sheet', value: 4 },
				{ label: 'Street doc', value: 2 }
			]
		});
		expect(healing(p, care(-2, ''))).toMatchObject({
			...{ dice: { physical: 2 }, healed: '2077-05-07' },
			parts: [{}, { label: 'Bonus', value: -2 }]
		});
		expect(healing(p, care(-9))).toMatchObject({ dice: { physical: 0 }, healed: null });
	});
	it('add up with what the character loses by itself', () => {
		const label = 'Creature of Comfort in Low';
		const less = [{ label, value: -5 }];
		// Together, so that the bonus is not worth more when the penalty alone leaves no dice.
		expect(healing({ ...p, less }, care(3))).toMatchObject({
			dice: { physical: 2, stun: 4 },
			parts: [{ value: 4 }, { label, value: -5 }, { label: 'Street doc', value: 3 }]
		});
		expect(healing({ ...p, less })).toMatchObject({ dice: { physical: 0 }, healed: null });
		const stun = patient({ stun: 2, less: [{ label, value: -6 }] });
		expect(healStun(stun, resting, rolled(1), DAY)).toBeUndefined();
	});
	it('do not heal what rest never does', () => {
		const ai = patient({ stun: 2, dice: { physical: 4, stun: 0 } });
		expect(healing(ai, care(5))).toMatchObject({ dice: { stun: 0 }, healed: null });
	});
	it('last longer against Stun damage, and until all of it is healed', () => {
		const stun = patient({ stun: 2, physical: 1 });
		const worn = { ...care(1), rest: { ...resting.rest!, stunTests: 6 } };
		expect(healing(stun, worn).parts).toEqual([
			{ label: 'From the sheet', value: 6 },
			{ label: 'Street doc', value: 1 },
			{ label: 'Tests made today', value: -6 }
		]);
		const { state } = healStun(stun, worn, rolled(2), DAY)!;
		expect(state.care).toEqual({ dice: 1, reason: 'Street doc' });
		const last = healPhysical({ ...stun, stun: 0 }, state, rolled(1), '2077-05-02')!;
		expect(last.state).toMatchObject({ rest: null, care: null });
	});
});

describe('Insomnia', () => {
	const full = patient({ stun: 3, physical: 2, edge: 2, insomnia: insomnia('Full') });

	it('is found on the character', () => {
		const of = (name: string) => insomniaOf({ qualities: [{ id: 'q', name }] });
		expect(of('Insomnia (Basic)')).toEqual(insomnia('Basic'));
		expect(of('Insomnia (Full)')).toEqual(insomnia('Full'));
		expect(of('Lucky')).toBeNull();
	});
	it('gives a point of Edge back for a good night', () => {
		const { state, edge } = sleep(full, resting, { date: DAY, slept: true })!;
		expect(edge).toBe(1);
		expect(state.rest).toEqual(resting.rest);
		expect(sleep(full, state, { date: DAY, slept: true })).toBeUndefined();
		expect(sleep({ ...full, edge: 0 }, resting, { date: DAY, slept: true })!.edge).toBe(0);
	});
	it('keeps Stun and then Physical damage from healing when it is full', () => {
		const { state, edge } = sleep(full, resting, { date: DAY, slept: false })!;
		expect(edge).toBe(2);
		expect(state.rest!.next).toBe('2077-05-03');
		expect(healing(full, state)).toMatchObject({ sleepless: true, waiting: false });
		expect(healStun(full, state, rolled(1), DAY)).toBeUndefined();
		expect(healStun(full, state, rolled(1), '2077-05-02')!.stun).toBe(2);
	});
	it('makes tests against Stun damage take twice as long when it is basic', () => {
		const p = { ...full, insomnia: insomnia('Basic') };
		const { state } = sleep(p, resting, { date: DAY, slept: false })!;
		expect(state.rest).toEqual(resting.rest);
		expect(healing(p, state)).toMatchObject({ hours: 2, sleepless: false, waiting: true });
	});
	it('asks for a test only when something depends on it', () => {
		expect(nights(full)).toMatchObject({ next: DAY, waiting: true });
		expect([healing(full), healing(full, night(true))].map((h) => h.sleepFirst)).toEqual([
			...[true, false]
		]);
		expect(nights(full, night(false))).toMatchObject({ next: '2077-05-02', waiting: false });
		const well = { ...full, stun: 0, edge: 0 };
		expect(nights(well)).toMatchObject({ next: null, waiting: false });
	});
	it('keeps the latest nights, in order', () => {
		let state = night(true, '2077-07-31');
		for (let d = 1; d <= 31; d++)
			for (const month of ['05', '07'])
				state =
					sleep(full, state, {
						date: `2077-${month}-${String(d).padStart(2, '0')}`,
						slept: false
					})?.state ?? state;
		expect(state.nights).toHaveLength(60);
		expect(state.nights[0].date).toBe('2077-05-03');
		expect(state.nights.at(-1)).toEqual({ date: '2077-07-31', slept: true });
	});
});

it('shows on the calendar only what has a day', () => {
	const p = patient({ physical: 4, edge: 1, insomnia: insomnia('Basic') });
	expect(recoveryDays(healing(p, NO_RECOVERY))).toEqual([]);
	expect(recoveryDays(healing(p))).toEqual([
		{ date: '2077-05-02', text: 'Healing test' },
		{ date: '2077-05-04', text: 'Healed (estimate)' }
	]);
	expect(recoveryDays(healing({ ...p, dice: { physical: 0, stun: 0 } }))).toHaveLength(1);
	const slept = {
		...resting,
		nights: [...night(false, '2077-04-30').nights, ...night(true).nights]
	};
	expect(recoveryDays(nights(p, slept)).map((d) => d.text)).toEqual([
		...['Slept badly', 'Slept well', 'Insomnia test']
	]);
	expect(recoveryDays(nights({ ...p, edge: 0 }))).toEqual([]);
});

it('moves along with the date, and stays inside the calendar', () => {
	const state = { ...resting, nights: night(false, '2077-05-01').nights };
	const moved = shiftRecovery(state, -3);
	expect(moved.nights).toMatchObject([{ date: '2077-04-28', slept: false }]);
	const back = shiftRecovery(moved, 3);
	expect(back).toEqual(state);
	expect(moved.rest).not.toEqual(state.rest);
	expect(shiftRecovery(NO_RECOVERY, 5)).toEqual(NO_RECOVERY);
	expect(shiftRecovery(state, 9_999_999 / 2).rest!.since).toBe('8999-12-31');
});

it('counts time as rest, unless the character is left out or has healed', () => {
	const hurt = { condition: { physical: 2, stun: 0, edge: 0 } };
	const well = { condition: { physical: 0, stun: 0, edge: 2 } };
	expect(passRecovery(hurt, resting, DAY, '2077-05-08')).toEqual(resting);
	expect(passRecovery(hurt, resting, DAY, '2077-05-08', true).rest).toMatchObject({
		...{ since: '2077-05-08', next: '2077-05-09', stunDay: '2077-05-08' }
	});
	expect(passRecovery(well, resting, DAY, '2077-05-08').rest).toBeNull();
	expect(passRecovery(hurt, NO_RECOVERY, DAY, '2077-05-08')).toEqual(NO_RECOVERY);
	expect(recovers({ ...hurt, qualities: [] })).toBe(true);
	expect(recovers({ ...well, qualities: [] })).toBe(false);
});
