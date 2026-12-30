// SPDX-License-Identifier: GPL-3.0-or-later
// Optional two-factor login: codes from an authenticator app, with backup codes for a lost phone.
// Better Auth's twoFactor plugin does the checking; this holds what the app adds around it.
import { randomInt } from 'node:crypto';
import { APIError } from 'better-auth/api';
import { and, eq, inArray } from 'drizzle-orm';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import * as schema from './db/schema.ts';
import { loginLimiter, usedCodes } from './rate-limit.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = PostgresJsDatabase<any>;

/** The name authenticator apps list the account under. */
export const APP_NAME = 'Chummer Web';

/** No i, l, o, 0 or 1, which look alike on paper. */
const CODE_LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789';
const HALF = 5;

/** Ten codes like "k7m2p-x9qhd", each good for one login. */
export function newBackupCodes(): string[] {
	const half = () =>
		Array.from({ length: HALF }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join('');
	return Array.from({ length: 10 }, () => `${half()}-${half()}`);
}

/**
 * Tell a code from the app and a backup code apart, and undo how people type them: spaces,
 * capitals, a missing dash.
 */
export function readCode(input: string): { kind: 'app' | 'backup'; code: string } {
	const plain = input.toLowerCase().replace(/[^a-z0-9]/g, '');
	if (/^\d{6}$/.test(plain)) return { kind: 'app', code: plain };
	return { kind: 'backup', code: `${plain.slice(0, HALF)}-${plain.slice(HALF)}` };
}

/** Refuse a code from the app that has logged this account in before. Better Auth takes it again. */
export function spendCode(userId: string, code: string) {
	const key = `${userId}|${code}`;
	if (usedCodes.retryAfter(key) > 0)
		throw new APIError('UNAUTHORIZED', { code: 'CODE_USED', message: 'Code used before' });
	usedCodes.fail(key);
}

/**
 * Better Auth labels the app's entry with the account's email, which is a placeholder here (see
 * syntheticEmail), so label it with the username instead.
 */
export function authenticatorEntry(totpURI: string, username: string) {
	const params = new URL(totpURI).searchParams;
	const secret = params.get('secret') ?? '';
	const query = [...params].map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
	const label = `${encodeURIComponent(APP_NAME)}:${encodeURIComponent(username)}`;
	return { secret, uri: `otpauth://totp/${label}?${query}` };
}

export async function twoFactorOn(db: Db, userId: string): Promise<boolean> {
	const [row] = await db
		.select({ on: schema.user.twoFactorEnabled })
		.from(schema.user)
		.where(eq(schema.user.id, userId));
	return !!row?.on;
}

/** The ids of an account's sessions, to end them later with endSessions. */
export async function sessionIds(db: Db, userId: string): Promise<string[]> {
	const rows = await db
		.select({ id: schema.session.id })
		.from(schema.session)
		.where(eq(schema.session.userId, userId));
	return rows.map((r) => r.id);
}

export async function endSessions(db: Db, userId: string, ids: string[]) {
	await db
		.delete(schema.session)
		.where(and(eq(schema.session.userId, userId), inArray(schema.session.id, ids)));
}

/**
 * Turn two-factor login off for someone who lost their phone and backup codes, and log them out
 * everywhere, since the lost phone may still be logged in. scripts/two-factor-off.js does the same.
 */
export async function removeTwoFactor(db: Db, userId: string) {
	await db.transaction(async (tx) => {
		await tx.update(schema.user).set({ twoFactorEnabled: false }).where(eq(schema.user.id, userId));
		await tx.delete(schema.twoFactor).where(eq(schema.twoFactor.userId, userId));
		await tx.delete(schema.session).where(eq(schema.session.userId, userId));
	});
}

/**
 * Run a Better Auth call that checks the signed-in user's password. Someone at an open session
 * should not get to guess the password without limit, so every such call shares one limit.
 */
export async function withPassword<T>(
	userId: string,
	run: () => Promise<T>
): Promise<{ status: number; message: string } | undefined> {
	const key = `password|${userId}`;
	const wait = loginLimiter.retryAfter(key);
	if (wait > 0)
		return {
			status: 429,
			message: `Too many failed attempts. Try again in ${Math.ceil(wait / 60_000)} minutes.`
		};
	loginLimiter.fail(key);
	try {
		await run();
	} catch (e) {
		if (e instanceof APIError)
			return { status: 400, message: 'Your current password is not right.' };
		throw e;
	}
	loginLimiter.reset(key);
}
