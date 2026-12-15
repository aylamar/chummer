// SPDX-License-Identifier: GPL-3.0-or-later
// Test helper: a Better Auth instance bound to a per-file test schema.
import { createAuth } from './auth-config.ts';
import { createTestDb } from './db/test-db.ts';

export async function createTestAuth() {
	const t = await createTestDb();
	const auth = createAuth(t.db, {
		baseURL: 'http://localhost:4173',
		secret: 'test-secret-test-secret-test-secret-xyz'
	});
	return { ...t, auth };
}

export type TestAuth = Awaited<ReturnType<typeof createTestAuth>>;
