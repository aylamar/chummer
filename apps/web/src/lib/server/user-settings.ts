// SPDX-License-Identifier: GPL-3.0-or-later
// What a user has set for their whole account. See settings.ts to add a setting.
import { eq, getTableColumns } from 'drizzle-orm';
import { remembersPages } from '#lib/settings.ts';
import * as schema from './db/schema.ts';
import type { AppDb } from './users.ts';

const { userSettings: settings } = schema;

export type UserSettings = Omit<typeof settings.$inferSelect, 'userId'>;

const DEFAULTS: UserSettings = {
	spoilers: false,
	theme: null,
	dice: 'app',
	weekStart: 'sunday',
	start: 'characters',
	visited: {}
};

export async function getSettings(db: AppDb, userId: string): Promise<UserSettings> {
	const { userId: id, ...columns } = getTableColumns(settings);
	const [row] = await db.select(columns).from(settings).where(eq(id, userId));
	return row ?? DEFAULTS;
}

/** Change some settings and leave the others as they are. */
export async function saveSettings(db: AppDb, userId: string, change: Partial<UserSettings>) {
	const set = { ...change };
	// What was open is forgotten once nothing needs it.
	if (set.start && !remembersPages(set.start)) set.visited = {};
	if (!Object.keys(set).length) return;
	await db
		.insert(settings)
		.values({ userId, ...set })
		.onConflictDoUpdate({ target: settings.userId, set });
}
