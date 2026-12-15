// SPDX-License-Identifier: GPL-3.0-or-later
// Accessibility pass: the main pages have no serious or critical axe violations on a phone.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { ADMIN, CHARACTERS_DIR, login } from './helpers.ts';

test.skip(!existsSync(CHARACTERS_DIR), 'Run pnpm fixtures to get the sample characters');
test.skip(({ isMobile }) => !isMobile, 'Checked on the phone');

async function check(page: Page, what: string) {
	const { violations } = await new AxeBuilder({ page }).analyze();
	const serious = violations
		.filter((v) => v.impact === 'serious' || v.impact === 'critical')
		.map((v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(' ')).join(', ')})`);
	expect(serious, what).toEqual([]);
}

test('main pages pass axe', async ({ page }) => {
	await page.goto('/login');
	await check(page, 'login');
	await login(page, ADMIN.username, ADMIN.password);
	await page.goto('/characters');
	await check(page, 'characters');

	await page
		.getByLabel('.chum5 or .chum5lz files')
		.setInputFiles(join(CHARACTERS_DIR, 'Glessner.chum5'));
	await page.getByRole('button', { name: 'Import' }).click();
	const results = page.getByTestId('import-results');
	await expect(results).toContainText('from Glessner.chum5', { timeout: 60_000 });
	await results.getByRole('link').first().click();
	await expect(page.getByTestId('character-name')).toBeVisible();
	await check(page, 'sheet');
	await page.getByRole('link', { name: 'Karma, nuyen and advancement' }).click();
	await expect(page.getByTestId('karma')).toBeVisible();
	await check(page, 'career');

	await page.goto('/characters/new');
	await check(page, 'new character');
	await page.getByRole('button', { name: 'Start building' }).click();
	await expect(page.getByTestId('points-bar')).toBeVisible();
	await check(page, 'builder');

	await page.goto('/admin/characters');
	await check(page, 'admin characters');
	await page.goto('/admin/data');
	await check(page, 'admin data');
});
