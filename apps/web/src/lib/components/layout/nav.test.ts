// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { adminNav, isActive, mainNav, navFor } from './nav.ts';

describe('isActive', () => {
	it('matches home only on the root path', () => {
		expect(isActive('/', { href: '/' })).toBe(true);
		expect(isActive('/characters', { href: '/' })).toBe(false);
	});

	it('matches a section and its children but not look-alike paths', () => {
		expect(isActive('/characters', { href: '/characters' })).toBe(true);
		expect(isActive('/characters/12', { href: '/characters' })).toBe(true);
		expect(isActive('/characters-old', { href: '/characters' })).toBe(false);
	});
});

it('marks Rules on the rulebook PDFs page', () => {
	expect(mainNav.filter((n) => isActive('/books', n)).map((n) => n.label)).toEqual(['Rules']);
});

it('keeps Admin marked on every admin page', () => {
	for (const page of ['users', 'characters', 'data'])
		expect(isActive(`/admin/${page}`, adminNav)).toBe(true);
	expect(isActive('/characters', adminNav)).toBe(false);
});

describe('navFor', () => {
	it('adds the admin tab for admins only', () => {
		expect(navFor(null).map((n) => n.label)).toEqual([
			'Home',
			'Characters',
			'Campaigns',
			'Notes',
			'Rules'
		]);
		expect(navFor({ role: 'user' }).map((n) => n.label)).not.toContain('Admin');
		expect(navFor({ role: 'admin' }).map((n) => n.label)).toContain('Admin');
	});
});
