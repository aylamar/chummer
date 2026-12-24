// SPDX-License-Identifier: GPL-3.0-or-later
// Finding the way from a sheet to its editor, the logs and career mode, on a phone and a desktop.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { ADMIN, CHARACTERS_DIR, login } from './helpers.ts';

test.skip(!existsSync(CHARACTERS_DIR), 'Run pnpm fixtures to get the sample characters');

async function importOne(page: Page, file: string) {
	await login(page, ADMIN.username, ADMIN.password);
	await page.goto('/characters');
	await page.getByLabel('.chum5 or .chum5lz files').setInputFiles(join(CHARACTERS_DIR, file));
	await page.getByRole('button', { name: 'Import' }).click();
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
	await page.getByRole('link', { name: 'View sheet' }).click();

	// The logs hold what Chummer saved: 3 karma entries and 22 nuyen entries, one of them free.
	await page.getByRole('link', { name: 'Karma and nuyen logs' }).click();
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
	await page.getByRole('link', { name: 'View sheet' }).click();
	await page.getByRole('link', { name: 'Move to career mode' }).click();
	await expect(page.getByTestId('build-problems')).toContainText('Negative qualities');
	const roll = page.getByRole('button', { name: 'Roll', exact: true });
	if (await roll.count()) await roll.click();
	const move = page.getByRole('button', { name: 'Move to career mode' });
	await expect(move).toBeDisabled();
	await page.getByLabel(/^Ignore these/).check();
	await move.click();
	await expect(page.getByText('Career ·')).toBeVisible();
	await page.getByRole('link', { name: 'Karma and nuyen logs' }).click();
	await expect(page.getByTestId('nuyen-log')).toContainText('Starting Nuyen');
});
