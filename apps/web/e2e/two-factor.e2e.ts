// SPDX-License-Identifier: GPL-3.0-or-later
// Two-factor login: a player turns it on, logs in with a code and a backup code, and an admin turns
// it off.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { totp } from '../src/lib/server/test-totp.ts';
import { ADMIN, login, logout, confirm } from './helpers.ts';

async function passesAxe(page: Page) {
	const { violations } = await new AxeBuilder({ page }).analyze();
	expect(violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);
}

test('a player sets up two-factor login, uses it, and an admin turns it off', async ({
	page
}, testInfo) => {
	const player = { username: `codes-${testInfo.project.name}`, password: 'player-password-1' };
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await login(page, ADMIN.username, ADMIN.password);
	await page.goto('/admin/users');
	await page.getByRole('button', { name: 'New user' }).click();
	const sheet = page.getByRole('dialog', { name: 'New user' });
	await sheet.getByLabel('Username').fill(player.username);
	await sheet.getByLabel('Password').fill(player.password);
	await sheet.getByRole('button', { name: 'Create user' }).click();
	await expect(page.getByRole('status')).toHaveText('User created.');
	await logout(page);

	// Set up. A wrong code keeps the QR code on the page.
	await login(page, player.username, player.password);
	await page.goto('/account');
	await page.getByRole('link', { name: 'Set up' }).click();
	await expect(page.getByRole('heading', { name: 'Two-factor login', level: 1 })).toBeVisible();
	await page.getByLabel('Password').fill(player.password);
	await page.getByRole('button', { name: 'Set up' }).click();
	const qr = page.getByRole('img', { name: 'QR code for your authenticator app' });
	await expect(qr).toBeVisible();
	await expect.poll(() => qr.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
	const secret = (await page.getByTestId('secret').innerText()).trim();
	await passesAxe(page);
	await page.getByLabel('Code', { exact: true }).fill('12');
	await page.getByRole('button', { name: 'Turn on two-factor login' }).click();
	await expect(page.getByRole('alert')).toContainText('That code is not right.');
	await expect(qr).toBeVisible();
	await page.getByLabel('Code', { exact: true }).fill(totp(secret));
	await page.getByRole('button', { name: 'Turn on two-factor login' }).click();
	const codes = page.getByTestId('backup-codes').getByRole('listitem');
	await expect(codes).toHaveCount(10);
	const backup = await codes.first().innerText();
	const download = page.waitForEvent('download');
	await page.getByRole('link', { name: 'Download' }).click();
	expect((await download).suggestedFilename()).toBe('chummer-backup-codes.txt');
	await passesAxe(page);
	await page.getByRole('link', { name: 'I saved them' }).click();
	await expect(page.getByText('On. Logging in needs a code.')).toBeVisible();
	await logout(page);

	// The password alone is not enough.
	const password = async (next: string) => {
		await page.goto(`/login?next=${next}`);
		await page.getByLabel('Username').fill(player.username);
		await page.getByLabel('Password').fill(player.password);
		await page.getByRole('button', { name: 'Log in' }).click();
		await expect(page.getByRole('heading', { name: 'Enter your code' })).toBeVisible();
	};
	await password('/rules');
	await passesAxe(page);
	await page.goto('/characters');
	await expect(page).toHaveURL(/\/login\?next=/);
	await password('/rules');
	// The code that turned it on is used up, and the next one counts already.
	await page.getByLabel('Code', { exact: true }).fill(totp(secret, Date.now() + 30_000));
	await page.getByRole('button', { name: 'Log in' }).click();
	await expect(page).toHaveURL(/\/rules/);
	await logout(page);
	await password('/account');
	await page.getByRole('button', { name: 'Use a backup code' }).click();
	await page.getByLabel('Backup code').fill(backup);
	await page.getByRole('button', { name: 'Log in' }).click();
	await expect(page).toHaveURL(/\/account$/);
	await page.getByRole('link', { name: 'Manage' }).click();
	await expect(page.getByRole('button', { name: 'Turn off two-factor login' })).toBeVisible();
	await passesAxe(page);

	// New backup codes replace the old ones, after the password.
	const newCodes = page.getByRole('button', { name: 'Make new codes' });
	await page.locator('#codes-password').fill('not the password');
	await newCodes.click();
	await expect(page.getByRole('alert')).toHaveText('Your current password is not right.');
	await page.locator('#codes-password').fill(player.password);
	await newCodes.click();
	await expect(page.getByRole('status')).toContainText('You have new backup codes.');
	await expect(codes).toHaveCount(10);
	await expect(codes.filter({ hasText: backup })).toHaveCount(0);
	const latest = await codes.first().innerText();
	await logout(page);

	// Five wrong codes end the login, and the message leads back to the start.
	await password('/account');
	await page.getByRole('button', { name: 'Use a backup code' }).click();
	await page.getByLabel('Backup code').fill(backup);
	for (let i = 0; i < 5; i++) {
		const answer = page.waitForResponse((r) => r.request().method() === 'POST');
		await page.getByRole('button', { name: 'Log in' }).click();
		await answer;
		await expect(page.getByRole('alert')).toContainText('That backup code is not right');
		await page.getByLabel('Backup code').fill(backup);
	}
	await page.getByRole('button', { name: 'Log in' }).click();
	await expect(page.getByRole('alert')).toContainText('Too many wrong codes.');
	await page.getByRole('link', { name: 'Log in again' }).click();
	await expect(page.getByRole('heading', { name: 'Log in' })).toBeVisible();
	await password('/account');
	await page.getByRole('button', { name: 'Use a backup code' }).click();
	await page.getByLabel('Backup code').fill(latest);
	await page.getByRole('button', { name: 'Log in' }).click();
	await expect(page).toHaveURL(/\/account$/);

	// Turn it off, then on again for the admin to turn off.
	await page.getByRole('link', { name: 'Manage' }).click();
	await page.locator('#off-password').fill(player.password);
	await page.getByRole('button', { name: 'Turn off two-factor login' }).click();
	await expect(page.getByRole('status')).toHaveText('Two-factor login is off.');
	await page.getByLabel('Password').fill(player.password);
	await page.getByRole('button', { name: 'Set up' }).click();
	const again = (await page.getByTestId('secret').innerText()).trim();
	expect(again).not.toBe(secret);
	await page.getByLabel('Code', { exact: true }).fill(totp(again));
	await page.getByRole('button', { name: 'Turn on two-factor login' }).click();
	await expect(codes).toHaveCount(10);
	await logout(page);

	// Lost phone: an admin turns it off, and the password is enough again.
	await login(page, ADMIN.username, ADMIN.password);
	await page.goto(`/admin/users?q=${player.username}`);
	await page.getByRole('button', { name: 'Turn off two-factor' }).click();
	await confirm(page, 'Turn off');
	await expect(page.getByRole('status')).toContainText('Two-factor login turned off.');
	await logout(page);
	await login(page, player.username, player.password);
	await expect(page).toHaveURL(/\/characters$/);
});
