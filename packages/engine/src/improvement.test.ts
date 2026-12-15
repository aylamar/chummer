// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { augmentedValueOf, improvement, valueOf, type Improvement } from './improvement.ts';
import { IMPROVEMENT_SOURCES, IMPROVEMENT_TYPES } from './improvement-types.ts';

const attr = (value: number, extra: Partial<Improvement> = {}) =>
	improvement({
		type: 'Attribute',
		source: 'Cyberware',
		sourceName: 'x',
		improvedName: 'STR',
		value,
		...extra
	});

describe('improvement enums', () => {
	it('matches Chummer', () => {
		expect(IMPROVEMENT_TYPES).toHaveLength(327);
		expect(IMPROVEMENT_TYPES[1]).toBe('Attribute');
		expect(IMPROVEMENT_SOURCES).toHaveLength(41);
		expect(IMPROVEMENT_SOURCES).toContain('MentorSpirit');
	});
});

describe('valueOf', () => {
	it('sums plain improvements and filters by type, name and enabled', () => {
		const list = [
			attr(2),
			attr(1),
			attr(5, { enabled: false }),
			attr(3, { improvedName: 'AGI' }),
			improvement({ type: 'Armor', source: 'Armor', sourceName: 'a', value: 9 })
		];
		expect(valueOf(list, 'Attribute').value).toBe(6);
		expect(valueOf(list, 'Attribute', { improvedName: 'STR' }).value).toBe(3);
		expect(valueOf(list, 'Attribute', { improvedName: 'STR' }).used).toHaveLength(2);
		expect(valueOf(list, 'Armor').value).toBe(9);
		expect(valueOf([], 'Armor')).toEqual({ value: 0, used: [] });
	});

	it('includes nameless improvements when asked', () => {
		const list = [attr(1), attr(2, { improvedName: '' })];
		expect(valueOf(list, 'Attribute', { improvedName: 'STR' }).value).toBe(1);
		expect(
			valueOf(list, 'Attribute', { improvedName: 'STR', includeNonImproved: true }).value
		).toBe(3);
	});

	it('applies career and create conditions', () => {
		const list = [
			attr(1, { condition: 'career' }),
			attr(2, { condition: 'create' }),
			attr(4, { condition: '/character/created' }),
			attr(8, { condition: 'while running' })
		];
		expect(valueOf(list, 'Attribute').value).toBe(2);
		expect(valueOf(list, 'Attribute', { created: true }).value).toBe(5);
		expect(valueOf(list, 'Attribute', { unconditionalOnly: false }).value).toBe(15);
	});

	it('separates rating improvements', () => {
		const list = [attr(1), attr(2, { addToRating: true })];
		expect(valueOf(list, 'Attribute').value).toBe(1);
		expect(valueOf(list, 'Attribute', { addToRating: true }).value).toBe(2);
	});

	it('keeps the highest of each unique name', () => {
		const list = [
			attr(1),
			attr(2, { uniqueName: 'wired' }),
			attr(3, { uniqueName: 'wired' }),
			attr(1, { uniqueName: 'drug' })
		];
		const r = valueOf(list, 'Attribute');
		expect(r.value).toBe(5);
		expect(r.used.map((i) => i.value).sort()).toEqual([1, 1, 3]);
	});

	it('applies precedence0: the best one replaces everything if higher', () => {
		const list = [
			attr(1),
			attr(4, { uniqueName: 'precedence0' }),
			attr(3, { uniqueName: 'precedence0' }),
			attr(1, { uniqueName: 'precedence-1' })
		];
		expect(valueOf(list, 'Attribute').value).toBe(5);
		expect(valueOf([attr(9), attr(4, { uniqueName: 'precedence0' })], 'Attribute').value).toBe(9);
	});

	it('applies precedence1: all of them together if higher', () => {
		const list = [
			attr(2),
			attr(2, { uniqueName: 'precedence1' }),
			attr(1, { uniqueName: 'precedence1' })
		];
		expect(valueOf(list, 'Attribute').value).toBe(3);
		expect(valueOf([attr(5), attr(1, { uniqueName: 'precedence1' })], 'Attribute').value).toBe(5);
	});

	it('stacks custom improvements separately without precedence', () => {
		const list = [
			attr(1),
			attr(2, { custom: true }),
			attr(3, { custom: true, uniqueName: 'precedence0' }),
			attr(5, { custom: true, uniqueName: 'precedence0' })
		];
		expect(valueOf(list, 'Attribute').value).toBe(8);
	});

	it('honours exclude', () => {
		expect(
			valueOf([attr(1), attr(2, { source: 'Gear' })], 'Attribute', {
				exclude: (i) => i.source === 'Gear'
			}).value
		).toBe(1);
	});
});

describe('augmentedValueOf', () => {
	it('multiplies augmented by rating', () => {
		const list = [attr(0, { augmented: 2, rating: 3 }), attr(0, { augmented: 1 })];
		expect(augmentedValueOf(list, 'Attribute').value).toBe(7);
	});
});
