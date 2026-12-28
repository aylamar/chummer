// SPDX-License-Identifier: GPL-3.0-or-later
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { ADMIN, CHARACTERS_DIR, login, importFiles } from './helpers.ts';

test.skip(!existsSync(CHARACTERS_DIR), 'Run pnpm fixtures to get the sample characters');

test('import several characters, find them, and read the import report', async ({ page }) => {
	await login(page, ADMIN.username, ADMIN.password);
	await page.goto('/characters');
	await importFiles(page, [
		join(CHARACTERS_DIR, 'Barrett.chum5'),
		join(CHARACTERS_DIR, 'Davis Jones.chum5')
	]);
	const results = page.getByTestId('import-results');
	await expect(results).toContainText('Imported Barrett from Barrett.chum5', { timeout: 60_000 });
	await expect(results).toContainText('from Davis Jones.chum5');

	await page.getByLabel('Search characters').fill('barrett');
	await page.getByRole('button', { name: 'Search' }).click();
	await expect(page).toHaveURL(/q=barrett/);
	const list = page.getByTestId('character-list');
	await expect(list.getByRole('link', { name: /Barrett/ }).first()).toBeVisible();
	await expect(list).not.toContainText('Davis');

	await list
		.getByRole('link', { name: /Barrett/ })
		.first()
		.click();
	await expect(page.getByRole('heading', { name: 'Barrett', level: 1 })).toBeVisible();

	// Export it back to a .chum5 file.
	const download = page.waitForEvent('download');
	await page.getByRole('button', { name: 'More', exact: true }).click();
	await page.getByRole('link', { name: 'Export .chum5' }).click();
	const file = await download;
	expect(file.suggestedFilename()).toBe('Barrett.chum5');
	const xml = readFileSync(await file.path(), 'utf8');
	expect(xml).toContain('<appversion>5.255.949</appversion>');
	expect(xml).toMatch(/<(name|alias)>Barrett<\//);

	await page.getByRole('link', { name: /Import report/ }).click();
	const report = page.getByTestId('import-report');
	await expect(report).toContainText('Imported from Barrett.chum5 (saved by Chummer 5.202.29)');
	await expect(report).toContainText('Rules engine check');
	// The engine's totals against the ones Chummer saved.
	const totals = page.getByTestId('totals-check');
	await expect(totals).toContainText(/\d+ of \d+ totals match\s+what\s+Chummer\s+saved/);
});

test('a result opened right after typing a search stays open', async ({ page }) => {
	await login(page, ADMIN.username, ADMIN.password);
	await page.goto('/characters');
	await importFiles(page, join(CHARACTERS_DIR, 'Barrett.chum5'));
	await expect(page.getByTestId('import-results')).toContainText('Imported Barrett', {
		timeout: 60_000
	});

	// The sheet takes longer to load than the pause before a typed search starts.
	await page.route(/\/characters\/[^/?]+\/__data\.json/, async (route) => {
		await new Promise((r) => setTimeout(r, 800));
		await route.continue();
	});
	const link = page.getByTestId('character-list').getByRole('link', { name: /Barrett/ });
	await page.getByLabel('Search characters').fill('barrett');
	await link.first().click();
	await expect(page.getByRole('heading', { name: 'Barrett', level: 1 })).toBeVisible();
});
