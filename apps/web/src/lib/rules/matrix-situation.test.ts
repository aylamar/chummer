// SPDX-License-Identifier: GPL-3.0-or-later
import type { MatrixAction } from '@chummer/engine';
import { expect, it } from 'vitest';
import {
	actionRequest,
	defenseRequest,
	MATRIX_MODIFIERS,
	resistRequest,
	situationParts,
	type MatrixSituation
} from './matrix-situation.ts';

const quiet: MatrixSituation = { on: [], noise: 0, fullDefense: false };
const action: MatrixAction = {
	...{ id: 'x', name: 'Hack on the Fly', type: 'Complex', pool: 10, specializations: [] },
	parts: [
		{ label: 'Logic', value: 5 },
		{ label: 'Hacking', value: 5 }
	],
	marks: [{ name: '3 marks', dice: -10 }],
	limit: { name: 'Sleaze', value: 3 },
	test: '',
	opposed: 'Intuition + Firewall',
	overwatch: true
};

it('has the modifiers of the book (SR5 p. 230 to 235)', () => {
	expect(MATRIX_MODIFIERS.map((m) => `${m.name} ${m.dice}`)).toEqual([
		...['Hot sim 2', 'Running silent -2', 'Public grid -2', 'Target on another grid -2']
	]);
});

it('adds the situation to an action', () => {
	expect(situationParts(quiet)).toEqual([]);
	expect(actionRequest(action, quiet)).toEqual({
		dice: 10,
		label: 'Hack on the Fly',
		parts: action.parts,
		limit: { name: 'Sleaze', value: 3 },
		note: 'Against Intuition + Firewall.'
	});
	const s: MatrixSituation = { on: ['Running silent', 'Hot sim'], noise: 3, fullDefense: true };
	expect(situationParts(s)).toEqual([
		{ label: 'Hot sim', value: 2 },
		{ label: 'Running silent', value: -2 },
		{ label: 'Noise', value: -3 }
	]);
	expect(actionRequest(action, s).dice).toBe(7);
	// A running Signal Scrub takes 2 off the noise, but adds no dice.
	expect(actionRequest(action, s, undefined, 2).dice).toBe(9);
	expect(situationParts({ ...quiet, noise: 1 }, 2)).toEqual([]);
	expect(situationParts({ ...quiet, on: ['Target on another grid'] })).toEqual([
		{ label: 'Target on another grid', value: -2 }
	]);
	// More marks at once cost dice, but never go below none.
	expect(actionRequest(action, s, action.marks[0])).toMatchObject({
		dice: 0,
		label: 'Hack on the Fly (3 marks)'
	});
	expect(
		actionRequest({ ...action, opposed: undefined, limit: undefined, threshold: 2 }, quiet)
	).toEqual({ dice: 10, label: 'Hack on the Fly', parts: action.parts, threshold: 2 });
});

it('adds only Full Matrix Defense to a defense', () => {
	const d = {
		id: 'd',
		name: 'Willpower + Firewall',
		pool: 4,
		against: [],
		parts: [{ label: 'Willpower', value: 4 }]
	};
	const s: MatrixSituation = { on: ['Hot sim'], noise: 2, fullDefense: true };
	expect(defenseRequest(d, s, { dice: 3 })).toMatchObject({ dice: 7 });
	expect(defenseRequest(d, { ...s, fullDefense: false }, { dice: 3 }).dice).toBe(4);
	expect(defenseRequest(d, s, undefined).dice).toBe(4);
});

it('resists damage', () => {
	const r = { id: 'r', name: 'Matrix damage', pool: 5, parts: [], note: 'Then more.' };
	expect(resistRequest(r)).toEqual({
		...{ dice: 5, label: 'Resist matrix damage', parts: [] },
		note: 'Each hit takes 1 off the damage. Then more.'
	});
});
