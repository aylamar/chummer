// SPDX-License-Identifier: GPL-3.0-or-later
// What items do: effects in plain English on the sheet, in the pickers and in the rules browser,
// and descriptions people write once for everyone.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { ADMIN, CHARACTERS_DIR, login } from './helpers.ts';

test.skip(!existsSync(CHARACTERS_DIR), 'Run pnpm fixtures to get the sample characters');

test('see what an item does and describe it for everyone', async ({ page, browser }, info) => {
	await login(page, ADMIN.username, ADMIN.password);
	await page.goto('/characters');
	await page
		.getByLabel('.chum5 or .chum5lz files')
		.setInputFiles(join(CHARACTERS_DIR, 'Gentle Earthquake.chum5'));
	await page.getByRole('button', { name: 'Import' }).click();
	const results = page.getByTestId('import-results');
	await expect(results).toContainText('from Gentle Earthquake.chum5', { timeout: 60_000 });
	await results.getByRole('link').first().click();
	await page.getByRole('tab', { name: 'Skills' }).click();

	// The phone and desktop projects share a database, so each describes its own quality.
	const quality = page
		.getByTestId('qualities')
		.getByRole('button')
		.nth(info.project.name === 'phone' ? 0 : 1);
	const name = (await quality.innerText()).replace(/ \(.*/, '');
	await quality.click();
	const dialog = page.getByRole('dialog');
	await expect(dialog.getByRole('heading', { name })).toBeVisible();
	await dialog.getByRole('button', { name: 'Write a description' }).click();
	const text = `Written on ${info.project.name} <b>as text</b>`;
	await dialog.getByLabel(`Description of ${name}`).fill(text);
	await dialog.getByRole('button', { name: 'Save' }).click();
	await expect(dialog.getByTestId('description')).toHaveText(text);
	await dialog.getByRole('button', { name: 'Close' }).click();

	// It is there after a reload, and for a visitor with a share link, who cannot change it.
	await page.getByRole('button', { name: 'More', exact: true }).click();
	await page.getByRole('button', { name: 'Create share link' }).click();
	const link = page.getByTestId('share-links').getByRole('link').first();
	await expect(link).toBeVisible();
	const guest = await browser.newContext();
	const view = await guest.newPage();
	await view.goto((await link.getAttribute('href'))!);
	await view.getByRole('tab', { name: 'Skills' }).click();
	await view.getByTestId('qualities').getByRole('button', { name }).first().click();
	await expect(view.getByTestId('description')).toHaveText(text);
	await expect(view.getByText('Last edited by')).toHaveCount(0);
	await expect(view.getByRole('dialog').getByRole('button', { name: 'Edit' })).toHaveCount(0);
	await guest.close();
});

test('the rules browser says what a record does at each rating', async ({ page }) => {
	await login(page, ADMIN.username, ADMIN.password);
	await page.goto('/rules');
	await expect(page.getByTestId('record-list')).toBeVisible({ timeout: 60_000 });
	const phone = page.getByRole('combobox', { name: 'Data file' });
	if (await phone.isVisible()) await phone.selectOption('bioware.xml');
	else
		await page
			.getByRole('navigation', { name: 'Data files' })
			.getByRole('button', { name: 'Bioware' })
			.click();
	await page.getByRole('searchbox', { name: 'Search' }).fill('Bone Density');
	await page.getByTestId('record-list').getByRole('button').first().click();
	const effects = page.getByTestId('effects');
	await expect(effects).toContainText('+1 die to resist damage');
	await page.getByRole('slider').fill('3');
	await expect(effects).toContainText('+3 dice to resist damage');
	await expect(page.getByRole('button', { name: 'Write a description' })).toBeVisible();
});
