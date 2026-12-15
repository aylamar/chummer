// SPDX-License-Identifier: GPL-3.0-or-later
// Uploads Chummer's data folder from .fixtures and builds the default ruleset.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { zipSync } from 'fflate';
import { ADMIN, DATA_DIR, login } from './helpers.ts';

test('upload rules data and create a ruleset', async ({ page }) => {
	test.skip(!existsSync(DATA_DIR), 'Run pnpm fixtures to get Chummer data');
	test.setTimeout(120_000);
	const files: Record<string, Uint8Array> = {};
	for (const f of readdirSync(DATA_DIR))
		if (f.endsWith('.xml')) files[`data/${f}`] = readFileSync(join(DATA_DIR, f));

	await login(page, ADMIN.username, ADMIN.password);
	await page.goto('/admin/data');
	await expect(page.getByText('No data uploaded yet.')).toBeVisible();
	await page.getByLabel('Zip file').setInputFiles({
		name: 'data.zip',
		mimeType: 'application/zip',
		buffer: Buffer.from(zipSync(files, { level: 6 }))
	});
	await page.getByRole('button', { name: 'Upload' }).click();
	await expect(page.getByText(/Added base data/)).toBeVisible({ timeout: 60_000 });

	await page.getByRole('button', { name: 'New ruleset' }).click();
	const sheet = page.getByRole('dialog');
	await sheet.getByLabel('Name').fill('Shadowrun 5');
	await sheet.getByRole('button', { name: 'Save and compile' }).click();
	await expect(page.getByText(/Saved and compiled "Shadowrun 5"/)).toBeVisible({ timeout: 60_000 });
	const list = page.getByTestId('ruleset-list');
	await expect(list).toContainText('default');
	await expect(list).toContainText('records');
});
