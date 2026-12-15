// SPDX-License-Identifier: GPL-3.0-or-later
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { createTestDb, type TestDb } from './test-db.ts';
import { appSettings } from './schema.ts';

describe('createTestDb', () => {
	let t: TestDb;
	beforeAll(async () => {
		t = await createTestDb();
	});
	afterAll(async () => {
		await t.cleanup();
	});

	it('applies migrations into an isolated schema', async () => {
		await t.db.insert(appSettings).values({ key: 'hello', value: { a: 1 } });
		const rows = await t.db.select().from(appSettings).where(eq(appSettings.key, 'hello'));
		expect(rows[0]?.value).toEqual({ a: 1 });

		const res = await t.db.execute<{ schema: string }>(sql`select current_schema() as schema`);
		expect(res[0]?.schema).toBe(t.schemaName);
	});

	it('creates auth tables and foreign keys inside the test schema', async () => {
		const res = await t.db.execute<{ table_schema: string }>(
			sql`select table_schema from information_schema.tables where table_name = 'user' and table_schema = current_schema()`
		);
		expect(res).toHaveLength(1);
		const fks = await t.db.execute<{ schema: string }>(
			sql`select ccu.table_schema as schema from information_schema.constraint_column_usage ccu
				join information_schema.table_constraints tc on tc.constraint_name = ccu.constraint_name and tc.constraint_schema = ccu.constraint_schema
				where tc.constraint_type = 'FOREIGN KEY' and tc.table_schema = current_schema()`
		);
		expect(fks.length).toBeGreaterThan(0);
		expect(new Set(fks.map((r) => r.schema))).toEqual(new Set([t.schemaName]));
	});
});
