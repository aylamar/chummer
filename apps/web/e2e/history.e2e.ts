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
	await expect(rows.nth(0)).toContainText('Logged Bribe (-855¥)');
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

test('long histories, lost connections and refused restores', async ({ page }) => {
	await login(page, ADMIN.username, ADMIN.password);
	await page.goto('/characters/new');
	await page.getByRole('button', { name: 'Start building' }).click();
	await expect(page.getByTestId('points-bar')).toBeVisible();
	const id = new URL(page.url()).pathname.split('/')[2];
	const edit = async (version: number) => {
		const res = await page.request.post(`/api/characters/${id}/edit`, {
			headers: { origin: new URL(page.url()).origin },
			data: {
				version,
				commands: [{ type: 'setIdentity', field: 'name', value: `Runner ${version}` }]
			}
		});
		expect(res.ok()).toBe(true);
	};
	for (let v = 1; v <= 51; v++) await edit(v);

	// The first load fails, and trying again gets it.
	const api = `**/api/characters/${id}/history*`;
	await page.route(api, (r) => r.abort());
	await page.goto(`/characters/${id}?tab=history`);
	const history = page.getByTestId('history');
	await expect(history.getByRole('alert')).toContainText('could not be loaded');
	await page.unroute(api);
	await history.getByRole('button', { name: 'Try again' }).click();
	const rows = history.locator('button[aria-expanded]');
	await expect(rows).toHaveCount(50);
	await history.getByRole('button', { name: 'Show older changes' }).click();
	await expect(rows).toHaveCount(52);
	await expect(history.getByRole('button', { name: 'Show older changes' })).toHaveCount(0);

	await rows.last().click();
	await expect(history).toContainText('nothing to compare it with');
	// Changed elsewhere since the list was loaded: nothing is restored over it.
	await edit(52);
	await history.getByRole('button', { name: 'Restore this version' }).click();
	const dialog = page.getByRole('dialog');
	await dialog.getByRole('button', { name: 'Restore', exact: true }).click();
	await expect(dialog.getByRole('alert')).toContainText('Someone else changed this character');
	await page.context().setOffline(true);
	await dialog.getByRole('button', { name: 'Restore', exact: true }).click();
	await expect(dialog.getByRole('alert')).toContainText('could not be reached');
	await page.context().setOffline(false);
	await page.reload();
	await expect(page.getByTestId('character-name')).toHaveText('Runner 52');
});
