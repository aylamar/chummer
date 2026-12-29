// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, test, type Page } from '@playwright/test';
import { ADMIN, confirm, login } from './helpers.ts';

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

test('anyone can reach the credits, the source code and the licence', async ({ page }) => {
	await page.goto('/login');
	await page.getByRole('link', { name: 'About, licence and source code' }).click();
	await expect(page.getByRole('heading', { level: 1, name: 'About Chummer Web' })).toBeVisible();
	await expect(page.getByRole('link', { name: 'Chummer5a', exact: true })).toHaveAttribute(
		'href',
		'https://github.com/chummer5a/chummer5a'
	);
	await expect(page.getByRole('link', { name: 'Get the source code' })).toBeVisible();
	await page.getByRole('link', { name: 'Read the licence' }).click();
	await expect(page.locator('body')).toContainText('GNU GENERAL PUBLIC LICENSE');
});

test('health check reports the database is reachable', async ({ request }) => {
	const res = await request.get('/healthz');
	expect(res.ok()).toBe(true);
	expect(await res.json()).toEqual({ ok: true });
});

test('the theme follows the system and the toggle overrides it', async ({ page }) => {
	await page.emulateMedia({ colorScheme: 'dark' });
	await page.goto('/');
	const html = page.locator('html');
	await expect(html).toHaveClass(/dark/);
	const toggle = page.getByTestId('theme-toggle');
	await expect(toggle).toHaveAccessibleName(/Theme: System/);
	await toggle.click();
	await expect(toggle).toHaveAccessibleName(/Theme: Light/);
	await expect(html).not.toHaveClass(/dark/);
	await page.reload();
	await expect(html).not.toHaveClass(/dark/);
	await page.getByTestId('theme-toggle').click();
	await expect(html).toHaveClass(/dark/);
	await page.emulateMedia({ colorScheme: 'light' });
	await expect(html).toHaveClass(/dark/);
	await page.getByTestId('theme-toggle').click();
	await expect(page.getByTestId('theme-toggle')).toHaveAccessibleName(/Theme: System/);
	await expect(html).not.toHaveClass(/dark/);
});

/** Opens a page whose scripts wait until the returned function is called. */
async function openSlowly(page: Page, url: string) {
	let load = () => {};
	const loaded = new Promise<void>((resolve) => (load = resolve));
	await page.route(/\.js$/, async (route) => {
		await loaded;
		await route.continue();
	});
	await page.goto(url, { waitUntil: 'commit' });
	return load;
}

test('an address without a page says so and offers a way on', async ({ page }) => {
	// A share link that was revoked, for someone without an account.
	await page.goto('/share/no-such-link');
	await expect(page.getByRole('heading', { name: /not/, level: 1 })).toBeVisible();
	await expect(page.locator('#main').getByRole('link', { name: 'Log in' })).toBeVisible();
	await login(page, ADMIN.username, ADMIN.password);
	await page.goto('/no-such-page');
	await expect(page.getByRole('heading', { name: 'Page not found', level: 1 })).toBeVisible();
	await page.goto('/characters/00000000-0000-0000-0000-000000000000');
	await page.locator('#main').getByRole('link', { name: 'Characters' }).click();
	await expect(page.getByRole('heading', { name: 'Characters', level: 1 })).toBeVisible();
});

test('a button tapped while the page is still loading works once it has loaded', async ({
	page
}) => {
	await login(page, ADMIN.username, ADMIN.password);
	const load = await openSlowly(page, '/admin/users');
	await page.getByRole('button', { name: 'New user' }).click();
	await expect(page.getByRole('dialog')).toHaveCount(0);
	load();
	await expect(page.getByRole('dialog', { name: 'New user' })).toBeVisible();
});

test('a delete button tapped while the page is still loading asks before it deletes', async ({
	page
}, info) => {
	const username = `slow-${info.project.name}${info.retry}${info.repeatEachIndex}`;
	await login(page, ADMIN.username, ADMIN.password);
	await page.request.post('/admin/users?/create', {
		headers: { origin: new URL(page.url()).origin },
		form: { username, password: 'slow-password', role: 'user' }
	});
	const load = await openSlowly(page, '/admin/users');
	const row = page.getByRole('listitem').filter({ hasText: username });
	let sent = false;
	page.on('request', (r) => (sent ||= r.method() === 'POST'));
	await row.getByRole('button', { name: 'Delete' }).click();
	load();
	await expect(page.getByRole('alertdialog')).toContainText(`Delete ${username}?`);
	expect(sent).toBe(false);
	await confirm(page, 'Delete user');
	await expect(row).toHaveCount(0);
});
