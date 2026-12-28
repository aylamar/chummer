// SPDX-License-Identifier: GPL-3.0-or-later
// Two-factor login: a player turns it on, logs in with a code and a backup code, and an admin turns
// it off.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { totp } from '../src/lib/server/test-totp.ts';
import { ADMIN, login, logout } from './helpers.ts';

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
	await page.getByLabel('Code', { exact: true }).fill(totp(secret));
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
	await logout(page);

	// Lost phone: an admin turns it off, and the password is enough again.
	await login(page, ADMIN.username, ADMIN.password);
	await page.goto(`/admin/users?q=${player.username}`);
	page.once('dialog', (d) => void d.accept());
	await page.getByRole('button', { name: 'Turn off two-factor' }).click();
	await expect(page.getByRole('status')).toContainText('Two-factor login turned off.');
	await logout(page);
	await login(page, player.username, player.password);
	await expect(page).toHaveURL(/\/characters$/);
});
