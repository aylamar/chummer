// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, test } from '@playwright/test';
import { confirm, ADMIN, login, logout } from './helpers.ts';

test('the setup page is closed once an admin exists', async ({ page }) => {
	await page.goto('/setup');
	await expect(page).toHaveURL(/\/login/);
});

test('wrong passwords are refused', async ({ page }) => {
	await page.goto('/login');
	await page.getByLabel('Username').fill(ADMIN.username);
	await page.getByLabel('Password').fill('not the password');
	await page.getByRole('button', { name: 'Log in' }).click();
	await expect(page.getByRole('alert')).toHaveText('Wrong username or password.');
});

test('sign-up without an invite is refused in invite mode', async ({ page }) => {
	await page.goto('/signup');
	await expect(page.getByText('Sign-up needs an invite link from an admin.')).toBeVisible();
});

test("Better Auth's own routes are off, so sign-up rules cannot be skipped", async ({
	request
}) => {
	const res = await request.post('/api/auth/sign-up/email', {
		data: { email: 'x@example.com', password: 'password-1', name: 'x', username: 'sneaky' },
		maxRedirects: 0
	});
	expect(res.status()).toBe(303);
	expect(res.headers()['set-cookie']).toBeUndefined();
});

test('changes asked for by another site are refused, JSON included', async ({ request }) => {
	const res = await request.post('/api/characters/x/edit', {
		headers: { origin: 'https://evil.example' },
		data: { version: 1, commands: [] }
	});
	expect(res.status()).toBe(403);
});

test('pages send security headers and large anonymous bodies are refused', async ({
	request,
	baseURL
}) => {
	const headers = (await request.get('/login')).headers();
	expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
	expect(headers['x-frame-options']).toBe('DENY');
	const big = await request.post('/login', {
		headers: { origin: new URL(baseURL!).origin },
		form: { username: 'x'.repeat(100_000) }
	});
	expect(big.status()).toBe(413);
});

test('admin creates a user and an invite; invited user signs up; users are kept out of admin', async ({
	page
}, testInfo) => {
	const suffix = testInfo.project.name;
	const created = { username: `made-${suffix}`, password: 'made-password-1' };
	const invited = { username: `invited-${suffix}`, password: 'invited-password-1' };

	// Admin logs in and lands on the admin users page through the nav.
	await login(page, ADMIN.username, ADMIN.password);
	await page.goto('/admin/users');
	await expect(page.getByRole('heading', { name: 'Users' })).toBeVisible();

	// Create a user from the sheet.
	await page.getByRole('button', { name: 'New user' }).click();
	const sheet = page.getByRole('dialog', { name: 'New user' });
	await sheet.getByLabel('Username').fill(created.username);
	await sheet.getByLabel('Password').fill(created.password);
	await sheet.getByRole('button', { name: 'Create user' }).click();
	await expect(page.getByRole('status')).toHaveText('User created.');
	await expect(page.getByTestId('user-list')).toContainText(created.username);

	// Create an invite link.
	await page.getByLabel('Invite note').fill(suffix);
	await page.getByRole('button', { name: 'Create link' }).click();
	const link = page.getByLabel(`Invite link for ${suffix}`);
	await expect(link).toBeVisible();
	const inviteUrl = await link.inputValue();
	await logout(page);

	// The invited person signs up and is signed in.
	await page.goto(new URL(inviteUrl).pathname + new URL(inviteUrl).search);
	await page.getByLabel('Username').fill(invited.username);
	await page.getByLabel('Password', { exact: true }).fill(invited.password);
	await page.getByLabel('Confirm password').fill(invited.password);
	await page.getByRole('button', { name: 'Create account' }).click();
	await expect(page).toHaveURL(/\/characters$/);

	// Normal users do not see the admin tab and are refused admin pages.
	await expect(page.getByRole('link', { name: 'Admin' })).toHaveCount(0);
	const res = await page.goto('/admin/users');
	expect(res?.status()).toBe(403);
	await page.goto('/characters');
	await logout(page);

	// The invite cannot be used twice.
	await page.goto(new URL(inviteUrl).pathname + new URL(inviteUrl).search);
	await expect(page.getByText('This invite link is invalid, used or expired.')).toBeVisible();

	// The admin-created user can log in.
	await login(page, created.username, created.password);
	await expect(page).toHaveURL(/\/characters$/);

	// And change the password the admin picked.
	await page.getByRole('link', { name: /^Account of/ }).click();
	await page.getByLabel('Current password').fill('not the password');
	await page.getByLabel('New password', { exact: true }).fill('my-own-password');
	await page.getByLabel('Confirm new password').fill('my-own-password');
	await page.getByRole('button', { name: 'Change password' }).click();
	await expect(page.getByRole('alert')).toHaveText('Your current password is not right.');
	await page.getByLabel('Current password').fill(created.password);
	await page.getByLabel('New password', { exact: true }).fill('my-own-password');
	await page.getByLabel('Confirm new password').fill('my-own-password');
	await page.getByRole('button', { name: 'Change password' }).click();
	await expect(page.getByRole('status')).toContainText('Password changed.');
	await logout(page);
	await login(page, created.username, 'my-own-password');
});

test('admin can disable a user, who then cannot log in', async ({ page }, testInfo) => {
	const victim = { username: `disabled-${testInfo.project.name}`, password: 'disabled-password' };
	await login(page, ADMIN.username, ADMIN.password);
	await page.goto('/admin/users');
	await page.getByRole('button', { name: 'New user' }).click();
	const sheet = page.getByRole('dialog', { name: 'New user' });
	await sheet.getByLabel('Username').fill(victim.username);
	await sheet.getByLabel('Password').fill(victim.password);
	await sheet.getByRole('button', { name: 'Create user' }).click();
	await expect(page.getByRole('status')).toHaveText('User created.');

	const row = page
		.getByTestId('user-list')
		.getByRole('listitem')
		.filter({ hasText: victim.username });
	await row.getByRole('button', { name: 'Disable' }).click();
	await expect(page.getByRole('status')).toHaveText('User disabled.');
	await expect(row).toContainText('disabled');
	await logout(page);

	await page.goto('/login');
	await page.getByLabel('Username').fill(victim.username);
	await page.getByLabel('Password').fill(victim.password);
	await page.getByRole('button', { name: 'Log in' }).click();
	await expect(page.getByRole('alert')).toHaveText('This account has been disabled.');

	await login(page, ADMIN.username, ADMIN.password);
	await page.goto('/admin/users');
	await row.getByRole('button', { name: 'Delete' }).click();
	await expect(page.getByRole('alertdialog')).toContainText('Everything they own is deleted too.');
	await confirm(page, 'Delete user');
	await expect(page.getByRole('status')).toHaveText('User deleted.');
	await expect(row).toHaveCount(0);
});

test('a theme chosen on the account page follows the account to other devices', async ({
	page,
	browser
}, info) => {
	const username = `theme-${info.project.name}${info.retry}${info.repeatEachIndex}`;
	await login(page, ADMIN.username, ADMIN.password);
	await page.request.post('/admin/users?/create', {
		headers: { origin: new URL(page.url()).origin },
		form: { username, password: 'theme-password', role: 'user' }
	});
	await logout(page);
	await login(page, username, 'theme-password');
	await page.goto('/account');
	await expect(page.getByRole('radio', { name: 'Same as device' })).toBeChecked();
	await expect(page.getByText('Campaign spoilers')).toHaveCount(0);
	const saved = page.waitForResponse((r) => r.url().includes('?/settings'));
	await page.getByText('Dark', { exact: true }).click();
	await expect(page.getByText('Saved', { exact: true })).toBeVisible();
	await expect(page.locator('html')).toHaveClass(/dark/);
	await saved;

	const context = await browser.newContext({ colorScheme: 'light' });
	const other = await context.newPage();
	await other.goto('/login');
	await expect(other.locator('html')).not.toHaveClass(/dark/);
	await login(other, username, 'theme-password');
	await expect(other.locator('html')).toHaveClass(/dark/);
	// A full page load has it in the page itself, so nothing flashes.
	expect(await (await context.request.get('/')).text()).toContain('data-theme="dark"');
	await other.goto('/account');
	await expect(other.getByRole('radio', { name: 'Dark' })).toBeChecked();
	const reset = other.waitForResponse((r) => r.url().includes('?/settings'));
	await other.getByText('Same as device').click();
	await expect(other.locator('html')).not.toHaveClass(/dark/);
	await reset;
	// This browser still remembers dark, but the account's choice counts.
	await page.reload();
	await expect(page.locator('html')).not.toHaveClass(/dark/);
	await context.close();
});

test('the start page, dice and calendar settings are kept with the account', async ({
	page
}, info) => {
	const username = `start-${info.project.name}${info.retry}${info.repeatEachIndex}`;
	await login(page, ADMIN.username, ADMIN.password);
	await page.request.post('/admin/users?/create', {
		headers: { origin: new URL(page.url()).origin },
		form: { username, password: 'start-password', role: 'user' }
	});
	await logout(page);
	await login(page, username, 'start-password');
	await expect(page).toHaveURL(/\/characters$/);
	await page.goto('/account');
	const start = page.getByLabel('After logging in, open');
	await expect(start.getByRole('option', { name: 'GM screen' })).toHaveCount(0);
	for (const [label, choice] of [
		['After logging in, open', 'Where I left off'],
		['Dice', 'Roll real dice and type in the result'],
		['Weeks start on', 'Monday']
	]) {
		const saved = page.waitForResponse((r) => r.url().includes('?/settings'));
		await page.getByLabel(label, { exact: true }).selectOption(choice);
		await saved;
	}
	await page.reload();
	await expect(page.getByLabel('Weeks start on')).toHaveValue('monday');
	await expect(page.getByLabel('Dice', { exact: true })).toHaveValue('own');
	await page.goto('/campaigns/new');
	await page.getByLabel('Name', { exact: true }).fill(`Weeks ${username}`);
	await page.getByRole('button', { name: 'Start campaign' }).click();
	await expect(page.getByTestId('invite-url')).toBeVisible();
	await page.goto(`${new URL(page.url()).pathname}/calendar`);
	await expect(page.getByTestId('sessions')).toBeVisible();
	// The month is a list on phones. May 1, 2077 is a Saturday.
	const month = page.getByTestId('month');
	if (!info.project.use.isMobile) {
		await expect(month.getByRole('columnheader').first()).toHaveText('Mon');
		await expect(month.locator('time').first()).toHaveAttribute('datetime', '2077-04-26');
	}
	const seen = page.waitForResponse((r) => (r.request().postData() ?? '').includes('"/rules"'));
	await page.goto('/rules');
	await seen;
	await logout(page);
	await login(page, username, 'start-password');
	await expect(page).toHaveURL(/\/rules$/);
});
