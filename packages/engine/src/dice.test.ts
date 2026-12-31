// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { newCharacter } from './character.ts';
import {
	countDice,
	DiceError,
	gremlinsRating,
	pushRoll,
	rerollMisses,
	rollDice,
	rollInitiative,
	sumDice
} from './dice.ts';

/** A d6 that rolls the given results in order. */
const fixed = (...results: number[]) => {
	let i = 0;
	return () => {
		if (i >= results.length) throw new Error('out of dice');
		return results[i++]!;
	};
};

describe('dice roller (DiceRoller.cs)', () => {
	it('counts hits, glitches and critical glitches', () => {
		const r = rollDice({ dice: 4 }, fixed(5, 6, 1, 3));
		expect(r).toMatchObject({ hits: 2, glitch: false, criticalGlitch: false, sum: 15 });
		expect(r.success).toBeUndefined();
		const glitch = rollDice({ dice: 4, threshold: 2 }, fixed(1, 1, 5, 6));
		expect(glitch).toMatchObject({ hits: 2, glitch: true, criticalGlitch: false, success: true });
		const crit = rollDice({ dice: 3, threshold: 1 }, fixed(1, 1, 4));
		expect(crit).toMatchObject({ hits: 0, glitch: true, criticalGlitch: true, success: false });
	});

	it('counts hits up to the limit', () => {
		const roll = (o: object) => rollDice({ dice: 6, ...o }, fixed(5, 5, 5, 5, 5, 1));
		expect(roll({ limit: 3, threshold: 4 })).toMatchObject({ hits: 5, counted: 3, success: false });
		expect(roll({ limit: 8, threshold: 4 })).toMatchObject({ hits: 5, counted: 5, success: true });
		expect(roll({})).toMatchObject({ hits: 5, counted: 5 });
		// A limit does not turn a glitch into a critical one.
		const glitch = rollDice({ dice: 2, limit: 0 }, fixed(1, 5));
		expect(glitch).toMatchObject({ counted: 0, glitch: true, criticalGlitch: false });
		// Rerolling misses keeps the limit.
		const first = rollDice({ dice: 3, limit: 2 }, fixed(5, 5, 2));
		expect(rerollMisses(first, { dice: 3, limit: 2 }, fixed(6))).toMatchObject({
			hits: 3,
			counted: 2
		});
	});

	it('explodes sixes on the rule of six, but not in large pools', () => {
		const r = rollDice({ dice: 2, ruleOf6: true }, fixed(6, 6, 2, 3));
		expect(r.dice.map((d) => d.result)).toEqual([6, 6, 2, 3]);
		expect(r.hits).toBe(2);
		const large = rollDice({ dice: 2, ruleOf6: true, method: 'Large' }, fixed(6, 3));
		expect(large.dice).toHaveLength(2);
		expect(large.hits).toBe(2);
		const huge = rollDice({ dice: 2, method: 'ReallyLarge' }, fixed(6, 1));
		expect(huge).toMatchObject({ hits: 7, glitch: false });
	});

	it('applies cinematic gameplay, rush jobs, gremlins and variable glitches', () => {
		expect(rollDice({ dice: 2, cinematic: true }, fixed(4, 3)).hits).toBe(1);
		expect(rollDice({ dice: 4, rushJob: true }, fixed(2, 2, 5, 5)).glitch).toBe(true);
		expect(rollDice({ dice: 6 }, fixed(1, 1, 5, 5, 5, 5)).glitch).toBe(false);
		expect(rollDice({ dice: 6, gremlins: 1 }, fixed(1, 1, 5, 5, 5, 5)).glitch).toBe(true);
		expect(rollDice({ dice: 4, variableGlitch: true }, fixed(1, 1, 5, 3, 4)).glitch).toBe(true);
		expect(rollDice({ dice: 4, gremlins: 9 }, fixed(1, 5, 5, 5)).glitch).toBe(true);
	});

	it('rolls a bubble die one short of a glitch on an even pool', () => {
		const r = rollDice({ dice: 4, bubbleDie: true }, fixed(1, 5, 5, 3, 1));
		expect(r.dice.at(-1)).toMatchObject({ result: 1, bubble: true, hit: false });
		expect(r.glitch).toBe(true);
		expect(rollDice({ dice: 3, bubbleDie: true }, fixed(1, 5, 5)).dice).toHaveLength(3);
	});

	it('rerolls the misses and keeps an earlier glitch', () => {
		const first = rollDice({ dice: 4 }, fixed(5, 2, 3, 4));
		const again = rerollMisses(first, { dice: 4 }, fixed(5, 6, 1));
		expect(again.dice.map((d) => d.result)).toEqual([5, 5, 6, 1]);
		expect(again).toMatchObject({ hits: 3, glitch: false });
		const glitched = rollDice({ dice: 4 }, fixed(1, 1, 3, 4));
		expect(rerollMisses(glitched, { dice: 4 }, fixed(5, 5, 5, 5))).toMatchObject({
			hits: 4,
			glitch: true,
			criticalGlitch: false
		});
		const bubbled = rollDice({ dice: 4, bubbleDie: true }, fixed(1, 5, 2, 3, 4));
		const re = rerollMisses(bubbled, { dice: 4, bubbleDie: true }, fixed(5, 5, 1, 1));
		expect(re.dice.filter((d) => d.bubble)).toHaveLength(1);
		expect(re).toMatchObject({ hits: 3, glitch: true });
		const allHits = rollDice({ dice: 2 }, fixed(5, 6));
		expect(() => rerollMisses(allHits, { dice: 2 }, fixed())).toThrow(DiceError);
	});

	it('adds Edge dice after the roll, whose sixes alone roll again, and ignores the limit', () => {
		const o = { dice: 4, limit: 1, threshold: 3 };
		const first = rollDice(o, fixed(6, 5, 1, 1));
		expect(first).toMatchObject({ hits: 2, counted: 1, glitch: true, success: false });
		// The first six is not rolled again. Two ones among six dice are no glitch.
		const pushed = pushRoll(first, o, 2, fixed(6, 6, 2, 5));
		expect(pushed.dice.map((d) => d.result)).toEqual([6, 5, 1, 1, 6, 6, 2, 5]);
		expect(pushed).toMatchObject({ hits: 5, counted: 5, glitch: false, success: true });
		const none = rollDice({ dice: 2 }, fixed(1, 1));
		expect(pushRoll(none, { dice: 2 }, 2, fixed(1, 3))).toMatchObject({ criticalGlitch: true });
		const bubbled = { dice: 2, bubbleDie: true };
		const re = pushRoll(rollDice(bubbled, fixed(2, 3, 1)), bubbled, 2, fixed(1, 4, 1));
		expect(re.dice.map((d) => d.bubble)).toEqual([false, false, false, false, true]);
		expect(re.glitch).toBe(true);
	});

	it('refuses bad pools and dice', () => {
		expect(() => rollDice({ dice: 0 }, fixed())).toThrow('between 1 and 200');
		expect(() => rollDice({ dice: 2, gremlins: -1 }, fixed())).toThrow('Gremlins');
		expect(() => rollDice({ dice: 1 }, fixed(7))).toThrow('1 to 6');
	});

	it('reads real dice from their hits and ones', () => {
		expect(countDice({ dice: 6, limit: 2, threshold: 3 }, 4, 1)).toMatchObject({
			hits: 4,
			counted: 2,
			glitch: false,
			success: false,
			dice: []
		});
		// Half the pool or more glitches, as when the app rolls.
		expect(countDice({ dice: 5 }, 0, 3)).toMatchObject({ glitch: true, criticalGlitch: true });
		expect(countDice({ dice: 5 }, 1, 2).glitch).toBe(false);
		expect(countDice({ dice: 5, gremlins: 1 }, 1, 2).glitch).toBe(true);
		// A glitch stands when the misses are rolled again.
		expect(countDice({ dice: 5 }, 3, 0, true)).toMatchObject({ glitch: true, hits: 3 });
	});

	it('refuses more hits and ones than there are dice, unless sixes rolled again', () => {
		expect(() => countDice({ dice: 4 }, 4, 1)).toThrow('There are only 4 dice');
		expect(() => countDice({ dice: 1 }, 2, 0)).toThrow('There is only 1 die:');
		expect(countDice({ dice: 4, ruleOf6: true }, 5, 1).hits).toBe(5);
		expect(() => countDice({ dice: 4 }, 1.5, 0)).toThrow('whole numbers');
		expect(() => countDice({ dice: 0 }, 0, 0)).toThrow('between 1 and 200');
	});

	it('adds up dice', () => {
		expect(sumDice(3, fixed(4, 6, 1))).toEqual({ total: 11, dice: [4, 6, 1] });
		expect(() => sumDice(0, fixed())).toThrow(DiceError);
	});

	it('adds initiative dice to the initiative value', () => {
		expect(rollInitiative(9, 2, fixed(4, 6))).toEqual({ total: 19, dice: [4, 6] });
		expect(() => rollInitiative(9, 0, fixed())).toThrow(DiceError);
	});

	it('reads the Gremlins rating from the qualities', () => {
		const doc = newCharacter({
			buildMethod: 'Karma',
			metatype: { name: 'Human', category: 'Metahuman' }
		});
		expect(gremlinsRating(doc)).toBe(0);
		const q = { id: 'g', name: 'Gremlins', type: 'Negative' } as never;
		doc.qualities.push(q, { ...(q as object), id: 'g2' } as never);
		expect(gremlinsRating(doc)).toBe(2);
	});
});
