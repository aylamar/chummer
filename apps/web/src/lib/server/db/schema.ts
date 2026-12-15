// SPDX-License-Identifier: GPL-3.0-or-later
// Application tables. Better Auth tables live in auth.schema.ts.
import { jsonb, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

/** Small key/value store for instance-wide settings, such as first-run state. */
export const appSettings = pgTable('app_settings', {
	key: text('key').primaryKey(),
	value: jsonb('value').notNull(),
	updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
});

export * from './auth.schema';
