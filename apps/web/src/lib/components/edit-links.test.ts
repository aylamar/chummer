// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { editLink, tabFrom } from './edit-links.ts';

describe('edit links', () => {
	it('open the builder in creation and the career page in play', () => {
		expect(editLink('/characters/a', false, 'gear').href).toBe('/characters/a/build?tab=gear');
		expect(editLink('/characters/a', true, 'skills').href).toBe(
			'/characters/a/career?tab=advance#skills'
		);
	});

	it('name only tabs the character has', () => {
		expect(tabFrom('gear', ['Basics', 'Gear'])).toBe('Gear');
		expect(tabFrom('magic', ['Basics', 'Resonance'])).toBe('Resonance');
		expect(tabFrom('magic', ['Basics'])).toBeUndefined();
		expect(tabFrom(null, ['Basics'])).toBeUndefined();
	});
});
