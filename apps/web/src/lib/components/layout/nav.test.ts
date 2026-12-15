// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { isActive } from './nav.ts';

describe('isActive', () => {
	it('matches home only on the root path', () => {
		expect(isActive('/', '/')).toBe(true);
		expect(isActive('/characters', '/')).toBe(false);
	});

	it('matches a section and its children but not look-alike paths', () => {
		expect(isActive('/characters', '/characters')).toBe(true);
		expect(isActive('/characters/12', '/characters')).toBe(true);
		expect(isActive('/characters-old', '/characters')).toBe(false);
	});
});
