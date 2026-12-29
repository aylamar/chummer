// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, it } from 'vitest';
import { firstAnswer } from './first-answer.ts';

it('picks the first option of a list, and leaves a text to be typed', () => {
	expect(firstAnswer({ kind: 'choice', label: 'Side', options: ['Left', 'Right'] })).toBe('Left');
	expect(firstAnswer({ kind: 'choice', label: 'Side', options: [] })).toBe('');
	expect(firstAnswer({ kind: 'text', label: 'Text', suggestions: ['A'] })).toBe('');
	expect(firstAnswer(undefined)).toBe('');
});
