// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import {
	ANONYMOUS_BODY_BYTES,
	bodyLimit,
	IMPORT_BODY_BYTES,
	refuseBody,
	USER_BODY_BYTES
} from './body-limit.ts';
import type { AppUser } from './guards.ts';

const user = { id: 'u', role: 'user' } as AppUser;
const admin = { id: 'a', role: 'admin' } as AppUser;

describe('body limits', () => {
	it('gives large bodies only to the pages and people that need them', () => {
		expect(bodyLimit('/login', undefined)).toBe(ANONYMOUS_BODY_BYTES);
		expect(bodyLimit('/admin/data', undefined)).toBe(ANONYMOUS_BODY_BYTES);
		expect(bodyLimit('/admin/data', user)).toBe(USER_BODY_BYTES);
		expect(bodyLimit('/admin/data', admin)).toBe(Infinity);
		expect(bodyLimit('/characters', user)).toBe(IMPORT_BODY_BYTES);
		expect(bodyLimit('/characters/1', user)).toBe(USER_BODY_BYTES);
	});

	it('refuses bodies that are too large or do not say how large they are', () => {
		expect(refuseBody(new Headers(), 10)).toBeUndefined();
		expect(refuseBody(new Headers({ 'content-length': '10' }), 10)).toBeUndefined();
		expect(refuseBody(new Headers({ 'content-length': '11' }), 10)).toBe(413);
		expect(refuseBody(new Headers({ 'content-length': 'x' }), 10)).toBe(413);
		expect(refuseBody(new Headers({ 'transfer-encoding': 'chunked' }), 10)).toBe(411);
		expect(refuseBody(new Headers({ 'transfer-encoding': 'chunked' }), Infinity)).toBeUndefined();
	});
});
