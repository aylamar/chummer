import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

const port = 4173;
const base = process.env.DATABASE_URL ?? 'postgres://chummer:chummer@localhost:5432/chummer';
const e2eDb = new URL(base);
e2eDb.pathname = e2eDb.pathname + '_e2e';

export const E2E_ADMIN = { username: 'admin', password: 'e2e-admin-password' };

export default defineConfig({
	testDir: 'e2e',
	testMatch: '**/*.e2e.ts',
	fullyParallel: true,
	forbidOnly: !!process.env.CI,
	retries: process.env.CI ? 1 : 0,
	reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
	use: { baseURL: `http://localhost:${port}`, trace: 'off' },
	projects: [
		{
			// Uploads the fixture rules data once, before the browser projects run.
			name: 'setup',
			testMatch: '**/*.setup.ts',
			use: { ...devices['Desktop Chrome'] }
		},
		{
			name: 'phone',
			dependencies: ['setup'],
			use: {
				...devices['Desktop Chrome'],
				viewport: { width: 390, height: 844 },
				isMobile: true,
				hasTouch: true,
				deviceScaleFactor: 1
			}
		},
		{
			name: 'desktop',
			dependencies: ['setup'],
			use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } }
		}
	],
	webServer: {
		// A fresh <db>_e2e database for every run, then migrations, then the built app.
		command: 'node scripts/e2e-db.js && node scripts/migrate.js && node build',
		port,
		reuseExistingServer: false,
		env: {
			PORT: String(port),
			ORIGIN: `http://localhost:${port}`,
			DATABASE_URL: e2eDb.toString(),
			E2E_BASE_DATABASE_URL: base,
			BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET ?? 'e2e-secret-e2e-secret-e2e-secret-e2e',
			ADMIN_USERNAME: E2E_ADMIN.username,
			ADMIN_PASSWORD: E2E_ADMIN.password,
			REGISTRATION: 'invite',
			DATA_DIR: join(tmpdir(), `chummer-e2e-data-${process.pid}`),
			BODY_SIZE_LIMIT: '100M'
		}
	}
});
