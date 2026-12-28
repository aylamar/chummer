// SPDX-License-Identifier: GPL-3.0-or-later
// The History tab: what changed, and going back to an earlier version.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { ADMIN, CHARACTERS_DIR, importFiles, login } from './helpers.ts';

test.skip(!existsSync(CHARACTERS_DIR), 'Run pnpm fixtures to get the sample characters');

test('see what changed and restore an earlier version', async ({ page }) => {
	await login(page, ADMIN.username, ADMIN.password);
	await page.goto('/characters');
	await importFiles(page, join(CHARACTERS_DIR, 'Glessner.chum5'));
	const results = page.getByTestId('import-results');
	await expect(results).toContainText('from Glessner.chum5', { timeout: 60_000 });
	await results.getByRole('link').first().click();

	// Damage from the sheet and an entry in the nuyen log.
	const filled = page.getByTestId('physical-filled');
	// The box fills before it is saved; the editor must open on the saved character.
	const saved = page.waitForResponse((r) => r.url().includes('damage'));
	await page.getByRole('button', { name: 'Physical box 2' }).click();
	await saved;
	await expect(filled).toHaveText(/^2 /);
	await page.getByRole('link', { name: /^Karma \d/ }).click();
	await page.getByTestId('nuyen-log').getByRole('button', { name: 'Nuyen spent' }).click();
	const dialog = page.getByRole('dialog');
	await dialog.getByLabel('Amount').fill('855');
	await dialog.getByLabel('Reason').fill('Bribe');
	await dialog.getByRole('button', { name: 'Add entry' }).click();
	await expect(dialog).toHaveCount(0);
	await page.getByRole('link', { name: 'Done' }).click();

	await page.getByRole('tab', { name: 'History' }).click();
	const history = page.getByTestId('history');
	const rows = history.getByRole('listitem').filter({ has: page.locator('[aria-expanded]') });
	await expect(rows).toHaveCount(3);
	await expect(rows.nth(0)).toContainText('Spent 855¥.');
	await expect(rows.nth(0)).toContainText('current version');
	await expect(rows.nth(1)).toContainText('Physical damage 0 to 2.');
	await expect(rows.nth(2)).toContainText('Imported from Glessner.chum5.');

	await rows.nth(0).getByRole('button').first().click();
	await expect(rows.nth(0)).toContainText('Nuyen left: 8,855¥ → 8,000¥');
	await expect(rows.nth(0)).toContainText('Logged Bribe (−855¥)');
	await rows.nth(2).getByRole('button').first().click();
	const { violations } = await new AxeBuilder({ page }).analyze();
	expect(violations.filter((v) => /serious|critical/.test(v.impact ?? ''))).toEqual([]);

	await rows.nth(2).getByRole('button', { name: 'Restore this version' }).click();
	await expect(dialog).toContainText('Physical damage: 2 → 0');
	await expect(dialog).toContainText('Nuyen left: 8,000¥ → 8,855¥');
	await dialog.getByRole('button', { name: 'Restore', exact: true }).click();
	await expect(dialog).toHaveCount(0);
	await expect(rows).toHaveCount(4);
	await expect(rows.nth(0)).toContainText('Restored the version from');
	await expect(rows.nth(0)).toContainText('current version');
	await page.getByRole('tab', { name: 'Overview' }).click();
	await expect(filled).toHaveText(/^0 /);
});
