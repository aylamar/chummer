// SPDX-License-Identifier: GPL-3.0-or-later
// Finding the way from a sheet to its editor, the logs and career mode, on a phone and a desktop.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { ADMIN, CHARACTERS_DIR, login, importFiles } from './helpers.ts';

test.skip(!existsSync(CHARACTERS_DIR), 'Run pnpm fixtures to get the sample characters');

async function importOne(page: Page, file: string) {
	await login(page, ADMIN.username, ADMIN.password);
	await page.goto('/characters');
	await importFiles(page, join(CHARACTERS_DIR, file));
	const results = page.getByTestId('import-results');
	await expect(results).toContainText(`from ${file}`, { timeout: 60_000 });
	await results.getByRole('link').first().click();
	await expect(page.getByTestId('character-name')).toBeVisible();
}

test('an imported career character: edit links and both logs', async ({ page, isMobile }) => {
	await importOne(page, 'Glessner.chum5');
	await page.getByRole('tab', { name: 'Gear' }).click();
	await page.getByRole('link', { name: 'Edit gear' }).click();
	await expect(page.getByRole('tab', { name: 'Gear' })).toHaveAttribute('aria-selected', 'true');
	await page.getByRole('link', { name: 'Done' }).click();

	// The logs hold what Chummer saved: 3 karma entries and 22 nuyen entries, one of them free.
	await page.getByRole('link', { name: /^Karma \d/ }).click();
	const karma = page.getByTestId('karma-log');
	const nuyen = page.getByTestId('nuyen-log');
	await expect(karma.locator('tbody tr')).toHaveCount(3);
	await expect(nuyen.locator('tbody tr')).toHaveCount(21);
	await nuyen.getByLabel('Show free entries (1)').check();
	await expect(nuyen.locator('tbody tr')).toHaveCount(22);

	// Side by side on a desktop, stacked on a phone.
	const [k, n] = [(await karma.boundingBox())!, (await nuyen.boundingBox())!];
	if (isMobile) expect(n.y).toBeGreaterThanOrEqual(k.y + k.height);
	else {
		expect(n.y).toBe(k.y);
		expect(n.x).toBeGreaterThanOrEqual(k.x + k.width);
	}

	// Spending is refused past the balance; a new entry is listed first, though the log is in 2079.
	await nuyen.getByRole('button', { name: 'Nuyen spent' }).click();
	const form = page.getByRole('dialog');
	await form.getByLabel('Amount').fill('9000');
	await form.getByLabel('Reason').fill('Bribe');
	await form.getByRole('button', { name: 'Add entry' }).click();
	await expect(form.getByRole('alert')).toContainText('Not enough nuyen');
	await form.getByLabel('Amount').fill('855');
	await form.getByRole('button', { name: 'Add entry' }).click();
	await expect(form).toHaveCount(0);
	const first = nuyen.locator('tbody tr').first();
	await expect(first).toContainText('Bribe');
	await expect(first).toContainText('-855¥');
	await expect(page.getByTestId('nuyen')).toHaveText('8,000¥');

	await nuyen.getByRole('button', { name: 'Edit Bribe' }).click();
	await form.getByLabel('Amount').fill('800');
	await form.getByLabel('Reason').fill('Smaller bribe');
	await form.getByLabel('Date').fill('2078-01-05');
	await form.getByRole('button', { name: 'Save entry' }).click();
	await expect(page.getByTestId('nuyen')).toHaveText('8,055¥');
	// Moved to its date, before everything else.
	await expect(nuyen.locator('tbody tr').last()).toContainText('Smaller bribe');
});

test('an imported character in creation moves to career mode', async ({ page }) => {
	await importOne(page, 'Harmony.chum5');
	await page.getByRole('link', { name: 'Edit attributes' }).click();
	await expect(page.getByRole('tab', { name: 'Attributes' })).toHaveAttribute(
		'aria-selected',
		'true'
	);
	await page.getByRole('link', { name: 'Done' }).click();
	await page.getByRole('link', { name: 'Move to career mode' }).click();
	await expect(page.getByTestId('build-problems')).toContainText('Negative qualities');
	const roll = page.getByRole('button', { name: 'Roll', exact: true });
	if (await roll.count()) await roll.click();
	const move = page.getByRole('button', { name: 'Move to career mode' });
	await expect(move).toBeDisabled();
	await page.getByLabel(/Ignore these/).check();
	await move.click();
	await expect(page.getByText('Career ·')).toBeVisible();
	await page.getByRole('link', { name: /^Karma \d/ }).click();
	await expect(page.getByTestId('nuyen-log')).toContainText('Starting Nuyen');
});

test('a character with two lifestyles picks one for the starting nuyen', async ({ page }) => {
	await importOne(page, 'BLUE.chum5');
	await page.getByRole('link', { name: 'Move to career mode' }).click();
	const start = page.getByTestId('starting-nuyen');
	const lifestyle = start.getByRole('combobox', { name: 'Lifestyle' });
	await lifestyle.selectOption({ label: "Grannies House 'Hollywood'" });
	await expect(start).toContainText("Roll 1D6 for Grannies House 'Hollywood'");
	await lifestyle.selectOption({ label: 'Redmond' });
	await expect(start).toContainText('Roll 4D6 for Redmond');
});

test('a lost connection keeps the sheet and offers to save the tap again', async ({ page }) => {
	await importOne(page, 'Munin_Career.chum5');
	const filled = page.getByTestId('physical-filled');
	await expect(filled).toHaveText(/^0 /);
	await page.context().setOffline(true);
	await page.getByRole('button', { name: 'Physical box 2' }).click();
	const alert = page.getByRole('alert').filter({ hasText: 'Not saved.' });
	await expect(alert).toBeVisible();
	await expect(filled).toHaveText(/^0 /);
	await expect(page.getByTestId('character-name')).toBeVisible();
	await page.context().setOffline(false);
	const saved = page.waitForResponse((r) => r.url().includes('damage'));
	await alert.getByRole('button', { name: 'Try again' }).click();
	expect((await saved).ok()).toBe(true);
	await expect(filled).toHaveText(/^2 /);
	await expect(alert).toHaveCount(0);
	await page.reload();
	await expect(filled).toHaveText(/^2 /);

	// Behind "More" as well.
	await page.context().setOffline(true);
	await page.getByRole('button', { name: 'More' }).click();
	const more = page.getByRole('dialog');
	await more.getByRole('button', { name: 'Create share link' }).click();
	await expect(more.getByRole('alert')).toContainText('Not saved.');
	await page.context().setOffline(false);
});

test('Back closes an open panel, and Done returns to the tab Edit was tapped on', async ({
	page
}) => {
	await importOne(page, 'Munin_Career.chum5');
	const sheetUrl = new RegExp(`${new URL(page.url()).pathname}(\\?|$)`);
	const dialog = page.getByRole('dialog');
	const selected = (name: string) =>
		expect(page.getByRole('tab', { name, exact: true })).toHaveAttribute('aria-selected', 'true');

	/** The editor has tabs of the same names, so wait until the sheet is back. */
	const done = async () => {
		await page.getByRole('link', { name: 'Done' }).click();
		await expect(page).toHaveURL(sheetUrl);
	};

	await page.getByRole('tab', { name: 'Skills' }).click();
	await page.getByRole('button', { name: 'Roll dice' }).click();
	await expect(dialog).toBeVisible();
	await page.goBack();
	await expect(dialog).toHaveCount(0);
	await expect(page).toHaveURL(sheetUrl);
	await selected('Skills');
	// Closed with its button, the panel leaves nothing behind for Back to undo.
	await page.getByRole('button', { name: 'Roll dice' }).click();
	await dialog.getByRole('button', { name: 'Close' }).click();
	await expect(dialog).toHaveCount(0);
	await expect
		.poll(() => page.evaluate(() => JSON.stringify(history.state)))
		.not.toContain('panel');

	await page.getByRole('link', { name: 'Edit skills' }).click();
	await selected('Advance');
	await done();
	await selected('Skills');

	// After changing tab in the editor, Done shows what was edited there.
	await page.getByRole('link', { name: 'Edit skills' }).click();
	await selected('Advance');
	await page.getByRole('tab', { name: 'Gear' }).click();
	await page.getByRole('button', { name: 'Buy gear' }).click();
	await expect(dialog).toBeVisible();
	await page.goBack();
	await expect(dialog).toHaveCount(0);
	await selected('Gear');
	await done();
	await selected('Gear');

	await page.getByRole('tab', { name: 'Contacts' }).click();
	// The address keeps the tab a moment after the tap; Back returns to that address.
	await expect(page).toHaveURL(/[?&]tab=contacts/);
	await page.getByRole('link', { name: /^Karma \d/ }).click();
	await expect(page.getByTestId('karma-log')).toBeVisible();
	await done();
	await selected('Contacts');
	// Back opens each page on the tab it was left on, also when it was first opened on another.
	await page.goBack();
	await expect(page.getByTestId('karma-log')).toBeVisible();
	await page.goBack();
	await selected('Contacts');
	await page.goBack();
	await expect(page).toHaveURL(/\/career\?/);
	await selected('Gear');
});
