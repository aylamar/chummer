// SPDX-License-Identifier: GPL-3.0-or-later
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { searchUsers } from './admin-users.ts';
import { createTestAuth, type TestAuth } from './test-auth.ts';
import { createAccount } from './users.ts';

let t: TestAuth;
beforeAll(async () => {
	t = await createTestAuth();
	await createAccount(t.auth, { username: 'Alice', password: 'password1', role: 'admin' });
	await createAccount(t.auth, { username: 'bob', password: 'password1' });
});
afterAll(async () => {
	await t.cleanup();
});

describe('searchUsers', () => {
	it('lists everyone newest first and filters by username', async () => {
		const all = await searchUsers(t.db, '');
		expect(all.map((u) => u.username)).toEqual(['bob', 'Alice']);
		expect(all.find((u) => u.username === 'Alice')?.role).toBe('admin');
		const found = await searchUsers(t.db, 'ALI');
		expect(found.map((u) => u.username)).toEqual(['Alice']);
		expect(found[0]?.banned).toBe(false);
	});
});
