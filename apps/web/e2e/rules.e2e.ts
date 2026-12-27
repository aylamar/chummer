// SPDX-License-Identifier: GPL-3.0-or-later
import { existsSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { ADMIN, DATA_DIR, login } from './helpers.ts';

test.skip(!existsSync(DATA_DIR), 'Run pnpm fixtures to get Chummer data');

test('browse rules data with evaluated costs, cached between visits', async ({
	page,
	isMobile
}) => {
	await login(page, ADMIN.username, ADMIN.password);
	let bundleRequests = 0;
	page.on('request', (r) => {
		if (r.url().includes('/bundle')) bundleRequests++;
	});
	await page.goto('/rules');
	const list = page.getByTestId('record-list');
	await expect(list).toBeVisible({ timeout: 30_000 });

	await page.getByLabel('Search').fill('Ambidextrous');
	await list.getByRole('button', { name: /Ambidextrous/ }).click();
	// Phones open a sheet; wide screens show the record beside the list.
	const sheet = isMobile ? page.getByRole('dialog') : page.getByRole('region', { name: 'Details' });
	await expect(sheet.getByRole('heading', { name: 'Ambidextrous' })).toBeVisible();
	// The data as the files have it is folded away.
	await expect(sheet.getByTestId('record-fields')).toBeHidden();
	await sheet.getByText('Raw data', { exact: true }).click();
	await expect(sheet.getByTestId('record-fields')).toBeVisible();
	await expect(sheet.getByTestId('record-fields')).toContainText('karma');
	if (isMobile) await sheet.getByRole('button', { name: 'Close' }).click();

	if (isMobile) await page.getByLabel('Data file', { exact: true }).selectOption('gear.xml');
	else
		await page
			.getByRole('navigation', { name: 'Data files' })
			.getByRole('button', { name: /^Gear/ })
			.click();
	await page.getByLabel('Search').fill('Autopicker');
	await list.getByRole('button', { name: /Autopicker/ }).click();
	await sheet.getByRole('slider').fill('3');
	await expect(sheet.getByTestId('rating')).toHaveText('3');
	await expect(sheet.getByTestId('record-fields')).toContainText('1,500');
	expect(bundleRequests).toBe(1);

	// A second visit reads the bundle from IndexedDB.
	await page.reload();
	await expect(list).toBeVisible();
	expect(bundleRequests).toBe(1);
});
