// SPDX-License-Identifier: GPL-3.0-or-later
import { render } from 'svelte/server';
import { beforeEach, describe, expect, it } from 'vitest';
import ExplainedValue from './explained-value.svelte';
import { explained, explains, formulaHint, poolFormula, signed, spoken } from './formula.svelte.ts';

const formulas = poolFormula(
	[
		{ label: 'Lined Coat', value: 9 },
		{ label: 'Orthoskin', value: 2 }
	],
	11
);
const anchor = (keyboard = true) => ({ matches: () => keyboard }) as unknown as HTMLElement;
const event = (el: HTMLElement, pointerType = 'mouse') =>
	({ currentTarget: el, pointerType }) as never;

describe('explained', () => {
	beforeEach(() => formulaHint.hide());
	const props = explained('Armor', formulas) as Required<ReturnType<typeof explained>>;

	it('shows on hover with a mouse, and leaves a finger to the press', () => {
		const el = anchor();
		props.onpointerenter(event(el, 'touch'));
		expect(formulaHint.shown).toBeNull();
		props.onpointerenter(event(el));
		expect(formulaHint.shown).toEqual({ title: 'Armor', formulas, anchor: el });
		props.onpointerleave(event(el, 'touch'));
		expect(formulaHint.shown).not.toBeNull();
		props.onpointerleave(event(el));
		expect(formulaHint.shown).toBeNull();
	});

	it('shows on keyboard focus, and goes with its own number only', () => {
		props.onfocus(event(anchor(false)));
		expect(formulaHint.shown).toBeNull();
		const el = anchor();
		props.onfocus(event(el));
		formulaHint.hide(anchor());
		expect(formulaHint.shown).not.toBeNull();
		props.onblur(event(el));
		expect(formulaHint.shown).toBeNull();
	});

	it('does nothing for a number without a formula', () => {
		expect(explained('Armor', undefined)).toEqual({});
		expect(explained('Armor', [{ parts: [], total: 0 }])).toEqual({});
	});

	it('shows on a press where the number has nothing else to do', () => {
		explains('Armor', formulas).onclick(event(anchor(), 'touch'));
		expect(formulaHint.shown?.title).toBe('Armor');
	});
});

it('writes a sum', () => {
	expect([5, 2, -1].map(signed)).toEqual(['5', '+2', '-1']);
	expect(spoken(formulas)).toBe('Lined Coat 9, Orthoskin 2. Total 11.');
	expect(spoken([{ label: 'Dice', parts: [], total: 0 }])).toBe('Dice: nothing. Total 0.');
	expect(poolFormula([], 4)).toEqual([]);
});

it('is a button only when there is something to explain', () => {
	const html = (f?: typeof formulas) =>
		render(ExplainedValue, { props: { title: 'Armor', value: 11, formulas: f } }).body;
	expect(html(formulas)).toContain('aria-label="Explain Armor: 11"');
	expect(html()).not.toContain('<button');
});
