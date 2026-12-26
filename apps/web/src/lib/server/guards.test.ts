// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { guard, isPublicPath, safeNext, type AppUser } from './guards.ts';

const user = { id: 'u', role: 'user' } as AppUser;
const admin = { id: 'a', role: 'admin' } as AppUser;

describe('guards', () => {
	it('knows public paths', () => {
		for (const p of ['/', '/login', '/signup', '/setup', '/healthz', '/share/abc'])
			expect(isPublicPath(p)).toBe(true);
		for (const p of ['/characters', '/admin', '/loginx', '/rules', '/api/auth/sign-up/email'])
			expect(isPublicPath(p)).toBe(false);
	});

	it('sends anonymous users to login with a return path', () => {
		expect(guard('/characters/1', undefined)).toEqual({
			redirect: '/login?next=%2Fcharacters%2F1'
		});
		expect(guard('/', undefined)).toBeUndefined();
	});

	it('keeps normal users out of admin pages', () => {
		expect(guard('/admin/users', user)).toEqual({ status: 403 });
		expect(guard('/admin', user)).toEqual({ status: 403 });
		expect(guard('/administrator', user)).toBeUndefined();
		expect(guard('/admin/users', admin)).toBeUndefined();
		expect(guard('/characters', user)).toBeUndefined();
	});

	it('only follows local next= targets', () => {
		expect(safeNext('/rules')).toBe('/rules');
		expect(safeNext('https://evil.example')).toBe('/characters');
		expect(safeNext('//evil.example')).toBe('/characters');
		expect(safeNext('/\\evil')).toBe('/characters');
		expect(safeNext(null, '/')).toBe('/');
	});
});
