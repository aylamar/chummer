// SPDX-License-Identifier: GPL-3.0-or-later
// M8 admin overview: every character with its owner, filterable, and openable by the admin.
import { expect, test } from '@playwright/test';
import { ADMIN, login } from './helpers.ts';

test('the admin sees and opens every character', async ({ page }) => {
	await login(page, ADMIN.username, ADMIN.password);
	await page.goto('/characters/new');
	await page.getByLabel('Name').fill('Overview Runner');
	await page.getByRole('button', { name: 'Start building' }).click();
	await expect(page).toHaveURL(/\/build$/);

	await page.goto('/admin/characters');
	await expect(page.getByRole('heading', { name: 'Characters', level: 1 })).toBeVisible();
	// Admin stays marked in the main navigation on each of its pages.
	await expect(page.getByRole('link', { name: 'Admin', exact: true })).toHaveAttribute(
		'aria-current',
		'page'
	);
	await expect(page.getByRole('link', { name: 'Characters', exact: true }).first()).toBeVisible();
	await expect(page.getByTestId('admin-stats')).toContainText('Characters');
	await page.getByLabel('Search characters').fill('Overview Runner');
	await page.getByLabel('Owner').selectOption({ label: ADMIN.username });
	await expect(page).toHaveURL(/q=Overview.*owner=/);
	const list = page.getByTestId('admin-characters');
	await expect(list).toContainText(`Overview Runner`);
	await expect(list).toContainText(`${ADMIN.username} ·`);
	await list.getByRole('link').first().click();
	await expect(page.getByTestId('character-name')).toHaveText('Overview Runner');
});
