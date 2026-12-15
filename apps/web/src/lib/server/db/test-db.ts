// SPDX-License-Identifier: GPL-3.0-or-later
// Test helper: gives each test file its own Postgres schema with all migrations applied,
// so test files can run in parallel against one database.
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema';

export const TEST_DATABASE_URL =
	process.env.DATABASE_URL ?? 'postgres://chummer:chummer@localhost:5432/chummer';

const migrationsFolder = fileURLToPath(new URL('../../../../drizzle', import.meta.url));

/**
 * Migration SQL with drizzle-kit's `"public".` qualifiers removed, so it applies to whatever
 * schema is first on the search_path.
 */
function migrationStatements(): string[] {
	return readdirSync(migrationsFolder)
		.filter((f) => f.endsWith('.sql'))
		.sort()
		.flatMap((f) =>
			readFileSync(join(migrationsFolder, f), 'utf8')
				.replaceAll('"public".', '')
				.split('--> statement-breakpoint')
		)
		.map((s) => s.trim())
		.filter(Boolean);
}

export async function createTestDb() {
	const schemaName = `test_${randomUUID().replaceAll('-', '')}`;
	const admin = postgres(TEST_DATABASE_URL, { max: 1, onnotice: () => {} });
	await admin.unsafe(`create schema "${schemaName}"`);

	const client = postgres(TEST_DATABASE_URL, {
		max: 4,
		onnotice: () => {},
		connection: { search_path: schemaName }
	});
	await client.begin(async (tx) => {
		for (const statement of migrationStatements()) await tx.unsafe(statement);
	});
	const db = drizzle(client, { schema });

	return {
		db,
		client,
		schemaName,
		async cleanup() {
			await client.end();
			await admin.unsafe(`drop schema if exists "${schemaName}" cascade`);
			await admin.end();
		}
	};
}

export type TestDb = Awaited<ReturnType<typeof createTestDb>>;
