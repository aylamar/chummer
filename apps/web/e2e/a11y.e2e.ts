// SPDX-License-Identifier: GPL-3.0-or-later
// Accessibility pass: the main pages have no serious or critical axe violations, in the light and
// dark themes, on a phone and on a desktop.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { ADMIN, CHARACTERS_DIR, login, importFiles } from './helpers.ts';

test.skip(!existsSync(CHARACTERS_DIR), 'Run pnpm fixtures to get the sample characters');

async function check(page: Page, what: string) {
	for (const scheme of ['light', 'dark'] as const) {
		// Reduced motion turns transitions off, so colours are final when axe reads them.
		await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
		// A fresh load: axe keeps colours it read in an earlier run on the same document.
		await page.reload();
		await expect(page.locator('html')).toHaveClass(scheme === 'dark' ? /dark/ : /^(?!.*dark)/);
		const { violations } = await new AxeBuilder({ page }).analyze();
		const serious = violations
			.filter((v) => v.impact === 'serious' || v.impact === 'critical')
			.map((v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(' ')).join(', ')})`);
		expect(serious, `${what} (${scheme})`).toEqual([]);
	}
}

test('main pages pass axe', async ({ page }) => {
	test.setTimeout(120_000);
	await page.goto('/');
	await check(page, 'home');
	await page.goto('/login');
	await check(page, 'login');
	await page.goto('/about');
	await check(page, 'about');
	await login(page, ADMIN.username, ADMIN.password);
	await page.goto('/account');
	await check(page, 'account');
	await page.goto('/characters');
	await check(page, 'characters');

	await importFiles(page, join(CHARACTERS_DIR, 'Glessner.chum5'));
	const results = page.getByTestId('import-results');
	await expect(results).toContainText('from Glessner.chum5', { timeout: 60_000 });
	await results.getByRole('link').first().click();
	await expect(page.getByTestId('character-name')).toBeVisible();
	await check(page, 'sheet');
	await page.getByRole('link', { name: 'Edit attributes' }).click();
	await expect(page.getByTestId('karma')).toBeVisible();
	await check(page, 'career');
	const career = page.url().split('?')[0];
	await page.goto(`${career}?tab=gear`);
	await expect(page.getByTestId('inventory')).toBeVisible();
	await check(page, 'career gear');
	await page.goto(`${career}?tab=karma`);
	await expect(page.getByTestId('nuyen-log')).toBeVisible();
	await check(page, 'logs');

	await page.goto('/notes');
	await page.getByRole('button', { name: 'New note', exact: true }).click();
	await expect(page.getByRole('textbox', { name: 'Text' })).toBeVisible();
	await page
		.getByRole('textbox', { name: 'Text' })
		.fill('# Heading\n\n**bold** [link](https://example.com)');
	await page.getByRole('button', { name: 'Save', exact: true }).click();
	await expect(page.getByTestId('note-status')).toHaveText('Saved');
	await check(page, 'note');
	await page.getByRole('button', { name: 'Write' }).click();
	await expect(page.getByRole('textbox', { name: 'Text' })).toBeVisible();
	const { violations } = await new AxeBuilder({ page }).analyze();
	expect(violations.filter((v) => /serious|critical/.test(v.impact ?? ''))).toEqual([]);
	await page.goto('/notes');
	await check(page, 'notes');
	await page.goto('/notes/trash');
	await check(page, 'notes trash');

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
