// SPDX-License-Identifier: GPL-3.0-or-later
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import * as schema from './db/schema.ts';
import { createTestAuth, type TestAuth } from './test-auth.ts';
import {
	claimInvite,
	countAdmins,
	countUsers,
	createAccount,
	createInvite,
	deleteInvite,
	ensureAdmin,
	findUsableInvite,
	findUserByUsername,
	listInvites,
	logAudit,
	settleInvite,
	signUpAllowed,
	syntheticEmail,
	validatePassword,
	validateUsername
} from './users.ts';

let t: TestAuth;
beforeAll(async () => {
	t = await createTestAuth();
});
afterAll(async () => {
	await t.cleanup();
});

describe('validation', () => {
	it('checks usernames and passwords', () => {
		expect(validateUsername('ab')).toMatch(/3 to 32/);
		expect(validateUsername('a'.repeat(33))).toMatch(/3 to 32/);
		expect(validateUsername('bad name')).toMatch(/letters/);
		expect(validateUsername('Street.Sam_1-x')).toBeNull();
		expect(validatePassword('short')).toMatch(/at least 8/);
		expect(validatePassword('x'.repeat(129))).toMatch(/at most/);
		expect(validatePassword('long enough')).toBeNull();
		expect(syntheticEmail('Bob')).toBe('bob@users.invalid');
	});
});

describe('accounts and first run', () => {
	it('blocks sign-up until an admin exists', async () => {
		expect(await signUpAllowed(t.db, 'open')).toEqual({
			ok: false,
			reason: 'This server has not been set up yet.'
		});
	});

	it('skips admin bootstrap without credentials, then creates the admin', async () => {
		expect(await ensureAdmin(t.auth, t.db, {})).toBe('skipped');
		expect(await ensureAdmin(t.auth, t.db, { username: 'Root', password: 'correct horse' })).toBe(
			'created'
		);
		expect(await countAdmins(t.db)).toBe(1);
		const root = await findUserByUsername(t.db, 'root');
		expect(root?.role).toBe('admin');
		expect(root?.displayUsername).toBe('Root');
		expect(await ensureAdmin(t.auth, t.db, { username: 'x', password: 'y' })).toBe('exists');
		const audit = await t.db.select().from(schema.auditLog);
		expect(audit.map((a) => a.action)).toContain('admin.bootstrap.create');
	});

	it('creates only one admin when first-run bootstrap races', async () => {
		const fresh = await createTestAuth();
		try {
			const results = await Promise.all(
				['alpha', 'bravo', 'charlie', 'delta', 'echo'].map((username) =>
					ensureAdmin(fresh.auth, fresh.db, { username, password: 'correct horse' })
				)
			);
			expect(results.filter((r) => r === 'created' || r === 'promoted')).toHaveLength(1);
			expect(await countAdmins(fresh.db)).toBe(1);
		} finally {
			await fresh.cleanup();
		}
	});

	it('the created admin can sign in by username', async () => {
		const res = await t.auth.api.signInUsername({
			body: { username: 'root', password: 'correct horse' }
		});
		expect(res?.user.id).toBeTruthy();
		await expect(
			t.auth.api.signInUsername({ body: { username: 'root', password: 'wrong password' } })
		).rejects.toThrow();
	});

	it('promotes an existing user named in ADMIN_USERNAME when no admin exists', async () => {
		const other = await createTestAuth();
		try {
			await createAccount(other.auth, { username: 'sam', password: 'password1' });
			expect(
				await ensureAdmin(other.auth, other.db, { username: 'Sam', password: 'ignored1' })
			).toBe('promoted');
			expect((await findUserByUsername(other.db, 'sam'))?.role).toBe('admin');
		} finally {
			await other.cleanup();
		}
	});

	it('rejects invalid accounts with friendly messages', async () => {
		await expect(createAccount(t.auth, { username: 'x', password: 'password1' })).rejects.toThrow(
			/3 to 32/
		);
		await expect(createAccount(t.auth, { username: 'valid', password: 'short' })).rejects.toThrow(
			/at least 8/
		);
		await createAccount(t.auth, { username: 'du-pe', password: 'password1' });
		await expect(
			createAccount(t.auth, { username: 'DU-PE', password: 'password1' })
		).rejects.toThrow();
	});
});

describe('registration modes and invites', () => {
	it('honours open and closed modes', async () => {
		expect(await signUpAllowed(t.db, 'open')).toEqual({ ok: true });
		expect(await signUpAllowed(t.db, 'closed')).toMatchObject({ ok: false });
		expect(await signUpAllowed(t.db, 'invite')).toMatchObject({ ok: false, reason: /invite link/ });
	});

	it('accepts a fresh invite once, and rejects used, unknown or expired ones', async () => {
		const root = await findUserByUsername(t.db, 'root');
		const { token } = await createInvite(t.db, {
			createdBy: root.id,
			note: 'for Ana',
			expiresInDays: 7
		});
		expect(await signUpAllowed(t.db, 'invite', token)).toEqual({ ok: true });
		expect(await signUpAllowed(t.db, 'invite', 'nope')).toMatchObject({
			ok: false,
			reason: /invalid/
		});
		const user = await createAccount(t.auth, { username: 'ana', password: 'password1' });
		// Sign-ups sent at once: one gets the invite. A failed sign-up gives it back.
		const claims = await Promise.all([1, 2, 3, 4].map(() => claimInvite(t.db, token)));
		expect(claims.filter(Boolean)).toHaveLength(1);
		await settleInvite(t.db, token, null);
		expect(await claimInvite(t.db, token)).toBe(true);
		await settleInvite(t.db, token, user.id);
		await settleInvite(t.db, token, null);
		expect(await claimInvite(t.db, token)).toBe(false);
		expect(await findUsableInvite(t.db, token)).toBeUndefined();
		expect(await findUsableInvite(t.db, '')).toBeUndefined();

		const expired = await createInvite(t.db, { createdBy: root.id });
		await t.db
			.update(schema.invites)
			.set({ expiresAt: new Date(Date.now() - 1000) })
			.where(eq(schema.invites.token, expired.token));
		expect(await findUsableInvite(t.db, expired.token)).toBeUndefined();
		expect(await claimInvite(t.db, expired.token)).toBe(false);

		expect((await listInvites(t.db)).length).toBe(2);
		await deleteInvite(t.db, expired.token);
		expect((await listInvites(t.db)).length).toBe(1);
	});
});

describe('audit log', () => {
	it('records entries with optional fields', async () => {
		await logAudit(t.db, { action: 'test.event' });
		await logAudit(t.db, {
			action: 'test.full',
			actorId: null,
			targetType: 'user',
			targetId: 'x',
			details: { a: 1 }
		});
		const rows = await t.db.select().from(schema.auditLog);
		expect(rows.find((r) => r.action === 'test.full')?.details).toEqual({ a: 1 });
		expect(await countUsers(t.db)).toBeGreaterThan(1);
	});
});
