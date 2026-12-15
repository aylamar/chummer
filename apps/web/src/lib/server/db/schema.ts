// SPDX-License-Identifier: GPL-3.0-or-later
// Application tables. Better Auth tables live in auth.schema.ts.
import {
	boolean,
	customType,
	index,
	integer,
	jsonb,
	pgTable,
	serial,
	text,
	timestamp
} from 'drizzle-orm/pg-core';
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

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => 'bytea' });

/** Uploaded rules data: Chummer's base data/ folder or a custom data folder. */
export const dataPacks = pgTable('data_packs', {
	id: text('id').primaryKey(),
	/** 'base' or 'custom'. */
	kind: text('kind').notNull(),
	name: text('name').notNull(),
	manifestGuid: text('manifest_guid'),
	version: text('version'),
	description: text('description'),
	authors: jsonb('authors').$type<string[]>().notNull().default([]),
	/** SHA-256 of the pack's files, to spot duplicate uploads. */
	hash: text('hash').notNull(),
	fileCount: integer('file_count').notNull(),
	/** Folder under DATA_DIR holding the raw files. */
	path: text('path').notNull(),
	uploadedBy: text('uploaded_by').references(() => user.id, { onDelete: 'set null' }),
	uploadedAt: timestamp('uploaded_at', { withTimezone: true }).notNull().defaultNow()
});

/** A base pack plus ordered custom packs, books and options that characters are built with. */
export const rulesets = pgTable('rulesets', {
	id: text('id').primaryKey(),
	name: text('name').notNull(),
	description: text('description'),
	basePackId: text('base_pack_id')
		.notNull()
		.references(() => dataPacks.id, { onDelete: 'restrict' }),
	customPackIds: jsonb('custom_pack_ids').$type<string[]>().notNull().default([]),
	/** Book codes; empty means every book. */
	enabledBooks: jsonb('enabled_books').$type<string[]>().notNull().default([]),
	options: jsonb('options').$type<Record<string, unknown>>().notNull().default({}),
	defaultBuildMethod: text('default_build_method').notNull().default('Priority'),
	isDefault: boolean('is_default').notNull().default(false),
	/** Hash of the last successful compile, pointing at compiled_rulesets. */
	compiledHash: text('compiled_hash'),
	createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
	updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
});

/** Compiled bundles, keyed by a hash of everything that went into them. */
export const compiledRulesets = pgTable('compiled_rulesets', {
	hash: text('hash').primaryKey(),
	/** Gzipped JSON RulesBundle, served as-is. */
	bundleGz: bytea('bundle_gz').notNull(),
	bundleBytes: integer('bundle_bytes').notNull(),
	report: jsonb('report').notNull(),
	createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
});

export * from './auth.schema';
