// SPDX-License-Identifier: GPL-3.0-or-later
// User accounts: validation, creation, first-run admin and registration rules.
import { randomBytes } from 'node:crypto';
import { and, count, eq, gt, isNull, or } from 'drizzle-orm';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import type { Auth } from './auth-config.ts';
import { PASSWORD_MIN, USERNAME_MAX, USERNAME_MIN, USERNAME_PATTERN } from './auth-config.ts';
import * as schema from './db/schema.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AppDb = PostgresJsDatabase<any>;
export type Role = 'user' | 'admin';
export type RegistrationMode = 'open' | 'invite' | 'closed';

/**
 * Better Auth requires an email, but this app signs in by username only. Every account gets a
 * placeholder address on a reserved domain (RFC 2606) that is never shown or used.
 */
export const syntheticEmail = (username: string) => `${username.toLowerCase()}@users.invalid`;

export function validateUsername(username: string): string | null {
	if (username.length < USERNAME_MIN || username.length > USERNAME_MAX)
		return `Username must be ${USERNAME_MIN} to ${USERNAME_MAX} characters.`;
	if (!USERNAME_PATTERN.test(username))
		return 'Username can only use letters, numbers, dots, dashes and underscores.';
	return null;
}

export function validatePassword(password: string): string | null {
	if (password.length < PASSWORD_MIN)
		return `Password must be at least ${PASSWORD_MIN} characters.`;
	if (password.length > 128) return 'Password must be at most 128 characters.';
	return null;
}

export async function countAdmins(db: AppDb): Promise<number> {
	const [row] = await db
		.select({ n: count() })
		.from(schema.user)
		.where(eq(schema.user.role, 'admin'));
	return row?.n ?? 0;
}

export async function countUsers(db: AppDb): Promise<number> {
	const [row] = await db.select({ n: count() }).from(schema.user);
	return row?.n ?? 0;
}

export async function findUserByUsername(db: AppDb, username: string) {
	const [row] = await db
		.select()
		.from(schema.user)
		.where(eq(schema.user.username, username.toLowerCase()));
	return row;
}

/**
 * Create an account without signing anyone in. Used by the first-run setup, the admin users page
 * and ADMIN_USERNAME bootstrapping. Throws an Error with a user-facing message on failure.
 */
export async function createAccount(
	auth: Auth,
	input: { username: string; password: string; role?: Role; headers?: Headers }
) {
	const usernameError = validateUsername(input.username);
	if (usernameError) throw new Error(usernameError);
	const passwordError = validatePassword(input.password);
	if (passwordError) throw new Error(passwordError);
	const { user } = await auth.api.createUser({
		body: {
			email: syntheticEmail(input.username),
			password: input.password,
			name: input.username,
			role: input.role ?? 'user',
			data: { username: input.username.toLowerCase(), displayUsername: input.username }
		},
		...(input.headers ? { headers: input.headers } : {})
	});
	return user;
}

/**
 * Serialize the creation of the first admin. The "is there an admin yet?" check and the insert
 * that follows are not one atomic step, so without this two sign-ups to /setup sent at once could
 * both pass the check and each create an admin. One process serves a self-hosted instance (as the
 * login limiter and undo store already assume), so an in-process queue is enough; across replicas,
 * setting ADMIN_PASSWORD before the first start remains the real guard.
 */
let firstAdminGate: Promise<unknown> = Promise.resolve();
export function serializeFirstAdmin<T>(fn: () => Promise<T>): Promise<T> {
	const run = firstAdminGate.then(fn, fn);
	firstAdminGate = run.then(
		() => undefined,
		() => undefined
	);
	return run;
}

/**
 * First run: create the admin from ADMIN_USERNAME and ADMIN_PASSWORD when no admin exists.
 * Returns what happened, for logging.
 */
export function ensureAdmin(
	auth: Auth,
	db: AppDb,
	creds: { username?: string; password?: string }
): Promise<'exists' | 'created' | 'promoted' | 'skipped'> {
	return serializeFirstAdmin(async () => {
		if ((await countAdmins(db)) > 0) return 'exists';
		if (!creds.username || !creds.password) return 'skipped';
		const existing = await findUserByUsername(db, creds.username);
		if (existing) {
			await db.update(schema.user).set({ role: 'admin' }).where(eq(schema.user.id, existing.id));
			await logAudit(db, {
				action: 'admin.bootstrap.promote',
				targetType: 'user',
				targetId: existing.id
			});
			return 'promoted';
		}
		const user = await createAccount(auth, {
			username: creds.username,
			password: creds.password,
			role: 'admin'
		});
		await logAudit(db, { action: 'admin.bootstrap.create', targetType: 'user', targetId: user.id });
		return 'created';
	});
}

// ---------------------------------------------------------------- invites

export const newInviteToken = () => randomBytes(18).toString('base64url');

export async function createInvite(
	db: AppDb,
	opts: { createdBy: string; note?: string; expiresInDays?: number }
) {
	const token = newInviteToken();
	const expiresAt = opts.expiresInDays
		? new Date(Date.now() + opts.expiresInDays * 86_400_000)
		: null;
	await db.insert(schema.invites).values({
		token,
		createdBy: opts.createdBy,
		note: opts.note ?? null,
		expiresAt
	});
	return { token, expiresAt };
}

/** An unused, unexpired invite, or undefined. */
export async function findUsableInvite(db: AppDb, token: string) {
	if (!token) return undefined;
	const [row] = await db
		.select()
		.from(schema.invites)
		.where(
			and(
				eq(schema.invites.token, token),
				isNull(schema.invites.usedAt),
				or(isNull(schema.invites.expiresAt), gt(schema.invites.expiresAt, new Date()))
			)
		);
	return row;
}

/**
 * Take an invite before creating its account, so that sign-ups sent at once cannot share it.
 * Returns false if it is used, expired or does not exist. Follow with settleInvite.
 */
export async function claimInvite(db: AppDb, token: string): Promise<boolean> {
	const rows = await db
		.update(schema.invites)
		.set({ usedAt: new Date() })
		.where(
			and(
				eq(schema.invites.token, token),
				isNull(schema.invites.usedAt),
				or(isNull(schema.invites.expiresAt), gt(schema.invites.expiresAt, new Date()))
			)
		)
		.returning({ token: schema.invites.token });
	return rows.length > 0;
}

/** Record who used a claimed invite, or free it again (null) when the sign-up failed. */
export async function settleInvite(db: AppDb, token: string, userId: string | null) {
	await db
		.update(schema.invites)
		.set(userId ? { usedBy: userId } : { usedAt: null })
		.where(and(eq(schema.invites.token, token), isNull(schema.invites.usedBy)));
}

export async function listInvites(db: AppDb) {
	return db.select().from(schema.invites).orderBy(schema.invites.createdAt);
}

export async function deleteInvite(db: AppDb, token: string) {
	await db.delete(schema.invites).where(eq(schema.invites.token, token));
}

/**
 * Whether someone may sign up. In invite mode a valid invite token is required.
 * When no admin exists yet, sign-up is closed and the setup page is used instead.
 */
export async function signUpAllowed(
	db: AppDb,
	mode: RegistrationMode,
	inviteToken?: string
): Promise<{ ok: true } | { ok: false; reason: string }> {
	if ((await countAdmins(db)) === 0)
		return { ok: false, reason: 'This server has not been set up yet.' };
	if (mode === 'closed') return { ok: false, reason: 'Sign-up is closed on this server.' };
	if (mode === 'invite') {
		if (!inviteToken) return { ok: false, reason: 'Sign-up needs an invite link from an admin.' };
		if (!(await findUsableInvite(db, inviteToken)))
			return { ok: false, reason: 'This invite link is invalid, used or expired.' };
	}
	return { ok: true };
}

// ---------------------------------------------------------------- audit log

export async function logAudit(
	db: AppDb,
	entry: {
		actorId?: string | null;
		action: string;
		targetType?: string;
		targetId?: string;
		details?: unknown;
	}
) {
	await db.insert(schema.auditLog).values({
		actorId: entry.actorId ?? null,
		action: entry.action,
		targetType: entry.targetType ?? null,
		targetId: entry.targetId ?? null,
		details: entry.details ?? null
	});
}
