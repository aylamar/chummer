// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { isActive, navFor } from './nav.ts';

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

describe('navFor', () => {
	it('adds the admin tab for admins only', () => {
		expect(navFor(null).map((n) => n.label)).toEqual(['Home', 'Characters', 'Campaigns', 'Rules']);
		expect(navFor({ role: 'user' }).map((n) => n.label)).not.toContain('Admin');
		expect(navFor({ role: 'admin' }).map((n) => n.label)).toContain('Admin');
	});
});
