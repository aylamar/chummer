// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, test } from '@playwright/test';
import { ADMIN, login, logout } from './helpers.ts';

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
});
