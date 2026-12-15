// SPDX-License-Identifier: GPL-3.0-or-later
// Test helper: gives each test file its own Postgres schema with all migrations applied,
// so test files can run in parallel against one database.
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import * as schema from './schema';

export const TEST_DATABASE_URL =
	process.env.DATABASE_URL ?? 'postgres://chummer:chummer@localhost:5432/chummer';

const migrationsFolder = fileURLToPath(new URL('../../../../drizzle', import.meta.url));

export async function createTestDb() {
	const schemaName = `test_${randomUUID().replaceAll('-', '')}`;
	const admin = postgres(TEST_DATABASE_URL, { max: 1, onnotice: () => {} });
	await admin.unsafe(`create schema "${schemaName}"`);

	const client = postgres(TEST_DATABASE_URL, {
		max: 4,
		onnotice: () => {},
		connection: { search_path: schemaName }
	});
	const db = drizzle(client, { schema });
	await migrate(db, { migrationsFolder, migrationsSchema: schemaName });

	return {
		db,
		schemaName,
		async cleanup() {
			await client.end();
			await admin.unsafe(`drop schema if exists "${schemaName}" cascade`);
			await admin.end();
		}
	};
}

export type TestDb = Awaited<ReturnType<typeof createTestDb>>;
