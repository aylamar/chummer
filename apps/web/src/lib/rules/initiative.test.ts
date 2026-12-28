// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { inOrder, isMode, nextStep, unrolled, type Fighter } from './initiative.ts';

const fighter = (id: string, score: number | null, more: Partial<Fighter> = {}): Fighter => ({
	id,
	score,
	acted: false,
	seized: false,
	down: false,
	edge: 1,
	reaction: 1,
	intuition: 1,
	toss: 0,
	...more
});
const ids = (list: Fighter[]) => inOrder(list).map((f) => f.id);
const at = (pass: number, acting: string | null = null, turn = 1) => ({ turn, pass, acting });

describe('the order', () => {
	it('goes by score, then Edge, Reaction, Intuition and a toss', () => {
		expect(
			ids([
				fighter('unrolled', null, { seized: true }),
				fighter('tossed', 9),
				fighter('lucky', 9, { toss: 5 }),
				fighter('intuitive', 9, { intuition: 2 }),
				fighter('quick', 9, { reaction: 2 }),
				fighter('edgy', 9, { edge: 2 }),
				fighter('high', 12)
			])
		).toEqual(['high', 'edgy', 'quick', 'intuitive', 'lucky', 'tossed', 'unrolled']);
		expect(ids([fighter('b', 9), fighter('a', 9)])).toEqual(['a', 'b']);
		expect(ids([fighter('a', 9), fighter('b', 9)])).toEqual(['a', 'b']);
	});

	it('puts those who seized the initiative first, by score among themselves', () => {
		const seized = { seized: true };
		expect(ids([fighter('a', 20), fighter('b', 3, seized), fighter('c', 5, seized)])).toEqual([
			'c',
			'b',
			'a'
		]);
	});
});

describe('the next step', () => {
	it('waits until everyone who is up has rolled', () => {
		const list = [fighter('a', 12), fighter('b', null), fighter('c', null, { down: true })];
		expect(unrolled(list).map((f) => f.id)).toEqual(['b']);
		expect(nextStep(at(0), list)).toEqual({ kind: 'rolls', ...at(0) });
		list[1].score = 15;
		expect(nextStep(at(0), list)).toEqual({ kind: 'fighter', ...at(1, 'b') });
	});

	it('goes down the scores, skipping those who are down, at 0 or without a roll', () => {
		const list = [
			fighter('a', 12),
			fighter('b', 11, { down: true }),
			fighter('c', 8),
			fighter('d', 0),
			fighter('e', null)
		];
		expect(nextStep(at(1, 'a'), list)).toEqual({ kind: 'fighter', ...at(1, 'c') });
		// Someone whose score rose above the one acting still gets their go.
		list[2].score = 30;
		expect(nextStep(at(1, 'a'), list)).toEqual({ kind: 'fighter', ...at(1, 'c') });
	});

	it('starts a pass while someone stays above 0, and otherwise a turn', () => {
		const list = [fighter('a', 21, { acted: true }), fighter('b', 10)];
		expect(nextStep(at(1, 'b'), list)).toEqual({ kind: 'pass', ...at(2, 'a') });
		list[0].score = 10;
		expect(nextStep(at(2, 'b'), list)).toEqual({ kind: 'turn', ...at(0, null, 2) });
	});

	it('rolls again when nobody gets above 0, and stops when nobody is up', () => {
		expect(nextStep(at(0), [fighter('a', 0)])).toEqual({ kind: 'turn', ...at(0, null, 2) });
		const down = [fighter('a', 12, { down: true })];
		expect(nextStep(at(1, 'a'), down)).toEqual({ kind: 'none', ...at(1, 'a') });
		expect(nextStep(at(0), [])).toEqual({ kind: 'none', ...at(0) });
	});
});

it('knows the modes', () => {
	expect(isMode('hot')).toBe(true);
	expect(isMode('warm')).toBe(false);
});
