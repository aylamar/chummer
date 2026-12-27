// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { crossSite, guard, isPublicPath, safeNext, type AppUser } from './guards.ts';

const user = { id: 'u', role: 'user' } as AppUser;
const admin = { id: 'a', role: 'admin' } as AppUser;

describe('guards', () => {
	it('knows public paths', () => {
		for (const p of [
			'/',
			'/login',
			'/signup',
			'/setup',
			'/healthz',
			'/share/abc',
			'/about/licence'
		])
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
		expect(safeNext('/\t/evil.example')).toBe('/characters');
		expect(safeNext('/\n/evil.example')).toBe('/characters');
		expect(safeNext(null, '/')).toBe('/');
	});

	it('knows changes asked for by another site', () => {
		const site = 'https://chummer.example.com/';
		expect(crossSite('POST', 'https://chummer.example.com', site)).toBe(false);
		expect(crossSite('POST', 'https://evil.example', site)).toBe(true);
		expect(crossSite('DELETE', 'null', site)).toBe(true);
		expect(crossSite('POST', null, site)).toBe(false);
		expect(crossSite('GET', 'https://evil.example', site)).toBe(false);
		// Sec-Fetch-Site is honoured when the browser sends it, even without an Origin header.
		expect(crossSite('POST', null, site, 'cross-site')).toBe(true);
		expect(crossSite('POST', null, site, 'same-site')).toBe(true);
		expect(crossSite('POST', null, site, 'same-origin')).toBe(false);
		expect(crossSite('POST', null, site, 'none')).toBe(false);
		expect(crossSite('GET', 'https://evil.example', site, 'cross-site')).toBe(false);
	});
});
