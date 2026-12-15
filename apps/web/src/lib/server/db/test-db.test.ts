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
});
