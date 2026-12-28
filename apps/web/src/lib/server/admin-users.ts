// SPDX-License-Identifier: GPL-3.0-or-later
// Queries for the admin users page.
import { desc, ilike, or } from 'drizzle-orm';
import * as schema from './db/schema.ts';
import type { AppDb } from './users.ts';

export interface UserRow {
	id: string;
	username: string;
	role: string;
	banned: boolean;
	twoFactor: boolean;
	createdAt: Date;
}

export async function searchUsers(db: AppDb, q: string, limit = 200): Promise<UserRow[]> {
	const term = q.trim();
	const rows = await db
		.select({
			id: schema.user.id,
			username: schema.user.username,
			displayUsername: schema.user.displayUsername,
			name: schema.user.name,
			role: schema.user.role,
			banned: schema.user.banned,
			twoFactor: schema.user.twoFactorEnabled,
			createdAt: schema.user.createdAt
		})
		.from(schema.user)
		.where(
			term
				? or(ilike(schema.user.username, `%${term}%`), ilike(schema.user.name, `%${term}%`))
				: undefined
		)
		.orderBy(desc(schema.user.createdAt))
		.limit(limit);
	return rows.map((r) => ({
		id: r.id,
		username: r.displayUsername ?? r.username ?? r.name,
		role: r.role ?? 'user',
		banned: !!r.banned,
		twoFactor: !!r.twoFactor,
		createdAt: r.createdAt
	}));
}
