// SPDX-License-Identifier: GPL-3.0-or-later
// Better Auth configuration as a factory, so tests can build an instance on a test database.
import type { BetterAuthPlugin } from 'better-auth';
import { betterAuth } from 'better-auth/minimal';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { admin, twoFactor, username } from 'better-auth/plugins';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import * as schema from './db/schema.ts';
import { APP_NAME, newBackupCodes, spendCode } from './two-factor.ts';

export const USERNAME_MIN = 3;
export const USERNAME_MAX = 32;
export const PASSWORD_MIN = 8;
export const USERNAME_PATTERN = /^[A-Za-z0-9_.-]+$/;

export interface AuthOptions {
	baseURL: string;
	secret: string;
	/** Extra plugins appended last, such as sveltekitCookies in the app. */
	plugins?: BetterAuthPlugin[];
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function createAuth(db: PostgresJsDatabase<any>, options: AuthOptions) {
	return betterAuth({
		appName: APP_NAME,
		baseURL: options.baseURL,
		secret: options.secret,
		database: drizzleAdapter(db, { provider: 'pg', schema }),
		databaseHooks: {
			session: {
				create: {
					// The code is right by now, and nobody is logged in yet.
					before: (session, ctx) => {
						if (ctx?.path === '/two-factor/verify-totp')
							spendCode(session.userId, String((ctx.body as { code?: unknown }).code));
						return Promise.resolve();
					}
				}
			}
		},
		emailAndPassword: { enabled: true, minPasswordLength: PASSWORD_MIN },
		plugins: [
			username({
				minUsernameLength: USERNAME_MIN,
				maxUsernameLength: USERNAME_MAX,
				// Same rule as validateUsername in users.ts (Better Auth's default rejects dashes).
				usernameValidator: (name) => USERNAME_PATTERN.test(name)
			}),
			admin({ defaultRole: 'user', adminRoles: ['admin'] }),
			// Optional for each account. 5 codes per login, and 10 wrong ones in a row lock the code step
			// for 15 minutes (Better Auth's defaults).
			twoFactor({ backupCodeOptions: { customBackupCodesGenerate: newBackupCodes } }),
			...(options.plugins ?? [])
		]
	});
}

export type Auth = ReturnType<typeof createAuth>;
