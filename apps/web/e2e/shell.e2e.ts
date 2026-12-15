// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, test } from '@playwright/test';

test('home page renders with navigation for the viewport', async ({ page, isMobile }) => {
	await page.goto('/');
	await expect(page.getByRole('heading', { level: 1, name: 'Chummer Web' })).toBeVisible();

	const bottomNav = page.getByTestId('bottom-nav');
	if (isMobile) {
		await expect(bottomNav).toBeVisible();
		await bottomNav.getByRole('link', { name: 'Characters' }).click();
	} else {
		await expect(bottomNav).toBeHidden();
		await page
			.getByRole('navigation', { name: 'Main' })
			.getByRole('link', { name: 'Characters' })
			.click();
	}
	// Characters needs an account, so anonymous visitors land on the login page.
	await expect(page).toHaveURL(/\/login\?next=%2Fcharacters$/);
	await expect(page.getByRole('heading', { level: 1, name: 'Log in' })).toBeVisible();
});

test('health check reports the database is reachable', async ({ request }) => {
	const res = await request.get('/healthz');
	expect(res.ok()).toBe(true);
	expect(await res.json()).toEqual({ ok: true });
});
