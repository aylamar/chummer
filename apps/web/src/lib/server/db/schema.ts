// SPDX-License-Identifier: GPL-3.0-or-later
// Application tables. Better Auth tables live in auth.schema.ts.
import { index, jsonb, pgTable, serial, text, timestamp } from 'drizzle-orm/pg-core';
import { user } from './auth.schema';

/** Small key/value store for instance-wide settings, such as first-run state. */
export const appSettings = pgTable('app_settings', {
	key: text('key').primaryKey(),
	value: jsonb('value').notNull(),
	updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
});

/** Sign-up invitations, used when REGISTRATION=invite. */
export const invites = pgTable('invites', {
	token: text('token').primaryKey(),
	createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
	note: text('note'),
	createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
	expiresAt: timestamp('expires_at', { withTimezone: true }),
	usedBy: text('used_by').references(() => user.id, { onDelete: 'set null' }),
	usedAt: timestamp('used_at', { withTimezone: true })
});

/** Admin actions, imports and other events worth keeping a record of. */
export const auditLog = pgTable(
	'audit_log',
	{
		id: serial('id').primaryKey(),
		at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
		actorId: text('actor_id').references(() => user.id, { onDelete: 'set null' }),
		action: text('action').notNull(),
		targetType: text('target_type'),
		targetId: text('target_id'),
		details: jsonb('details')
	},
	(t) => [index('audit_log_at_idx').on(t.at)]
);

export * from './auth.schema';
