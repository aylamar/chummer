// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { doneLink, editLink, tabFrom } from './edit-links.ts';

describe('edit links', () => {
	it('open the builder in creation and the career page in play', () => {
		expect(editLink('/characters/a', false, 'gear').href).toBe(
			'/characters/a/build?tab=gear&from=gear'
		);
		expect(editLink('/characters/a', true, 'skills').href).toBe(
			'/characters/a/career?tab=advance&from=skills#skills'
		);
	});

	it('return from the editor to the tab it was opened from', () => {
		expect(doneLink('/characters/a', 'skills', 'Advance')).toBe('/characters/a?tab=skills');
		expect(doneLink('/characters/a', 'overview', 'Advance')).toBe('/characters/a');
	});

	it('return to what was edited after changing tab in the editor', () => {
		expect(doneLink('/characters/a', null, 'Gear')).toBe('/characters/a?tab=gear');
		expect(doneLink('/characters/a', null, 'Resonance')).toBe('/characters/a?tab=magic');
		expect(doneLink('/characters/a', null, 'Log')).toBe('/characters/a');
	});

	it('name only tabs the character has', () => {
		expect(tabFrom('gear', ['Basics', 'Gear'])).toBe('Gear');
		expect(tabFrom('magic', ['Basics', 'Resonance'])).toBe('Resonance');
		expect(tabFrom('magic', ['Basics'])).toBeUndefined();
		expect(tabFrom(null, ['Basics'])).toBeUndefined();
	});
});
