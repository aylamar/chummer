// SPDX-License-Identifier: GPL-3.0-or-later
// A character with a long career and a lot of gear stays easy to find things on.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { ADMIN, CHARACTERS_DIR, login, importFiles } from './helpers.ts';

test.skip(!existsSync(CHARACTERS_DIR), 'Run pnpm fixtures to get the sample characters');

test('find, filter and buy on a character with 46 pieces of gear', async ({ page }) => {
	await login(page, ADMIN.username, ADMIN.password);
	await page.goto('/characters');
	await importFiles(page, join(CHARACTERS_DIR, 'Serpent.chum5'));
	const results = page.getByTestId('import-results');
	await expect(results).toContainText('from Serpent.chum5', { timeout: 60_000 });
	await results.getByRole('link').first().click();
	await expect(page.getByTestId('character-name')).toHaveText('Serpent');

	// The sheet: skills by pool, and the tab is still open after a reload.
	await page.getByRole('tab', { name: 'Skills' }).click();
	await page.getByLabel('Sort skills').selectOption('pool');
	const pools = await page
		.getByTestId('active-skills')
		.getByLabel(/^(Dice pool|Roll [^(]+:) /)
		.allInnerTexts();
	expect(pools.map(Number)).toEqual(pools.map(Number).toSorted((a, b) => b - a));
	await page.reload();
	await expect(page.getByRole('tab', { name: 'Skills' })).toHaveAttribute('aria-selected', 'true');

	// Nested gear is folded, and a search opens the way to it.
	await page.getByRole('tab', { name: 'Gear' }).click();
	const sheetGear = page.getByRole('tabpanel');
	const earbuds = sheetGear.getByText('Earbuds', { exact: true });
	await expect(earbuds.filter({ visible: true })).toHaveCount(0);
	await page.getByLabel('Search gear').fill('earbuds');
	await expect(earbuds.filter({ visible: true })).toHaveCount(3);
	await expect(sheetGear.getByText('Ares Desert Strike')).toHaveCount(0);
	expect(
		await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
		'nothing scrolls sideways'
	).toBe(true);

	// The career Gear tab folds a long section into groups by type, and searches.
	await page.getByRole('link', { name: 'Edit gear' }).click();
	const gear = page.getByTestId('inventory-gear');
	const medical = gear.getByRole('button', { name: /^Medical \(\d+\)/ });
	const medkit = gear.getByRole('button', { name: /^Medkit/ });
	await expect(medical).toContainText('Medkit');
	await expect(medkit).toHaveCount(0);
	await medical.click();
	await expect(medkit.first()).toBeVisible();

	// The Group by menu regroups every long list, and the choice is still there after a reload.
	await page.getByLabel('Group by').selectOption('legality');
	await expect(gear.getByRole('button', { name: /^Forbidden \(\d+\)/ })).toBeVisible();
	await expect(medical).toHaveCount(0);
	await page.reload();
	await expect(gear.getByRole('button', { name: /^Restricted \(\d+\)/ })).toBeVisible();
	await page.getByLabel('Group by').selectOption('location');
	await expect(gear.getByRole('button', { name: /^Commlinks \(\d+\)/ })).toBeVisible();
	await page.getByLabel('Group by').selectOption('type');
	await page.getByRole('button', { name: 'Gear 46' }).click();
	await expect(page.getByTestId('inventory-weapon')).toHaveCount(0);
	await page.getByLabel('Search gear').fill('earbuds');
	await expect(gear.getByRole('button', { name: 'Earbuds' }).first()).toBeVisible();
	await page.getByRole('button', { name: 'Armor 3' }).click();
	await expect(page.getByLabel('Search gear')).toHaveValue('');

	// Buying from a section says so.
	await page.getByRole('button', { name: 'Buy armor' }).click();
	const shop = page.getByRole('dialog');
	await shop.getByRole('textbox').fill('Ballistic Mask');
	await shop
		.getByRole('button', { name: /^Ballistic Mask/ })
		.first()
		.click();
	await shop.getByRole('button', { name: 'Buy Ballistic Mask' }).click();
	await expect(page.getByRole('status')).toHaveText(/^Bought Ballistic Mask for [\d,]+¥\.$/);
	await expect(page.getByRole('button', { name: 'Armor 4' })).toBeVisible();

	// With no karma nothing can be raised; the notice leads to the log.
	await page.getByRole('tab', { name: 'Advance' }).click();
	await expect(page.getByRole('status')).toHaveCount(0);
	await page.getByLabel('Can afford').check();
	await expect(page.getByText('Nothing here can be raised with the karma left.')).toBeVisible();
	await page.getByRole('button', { name: 'Log karma you have earned' }).click();
	await page.getByRole('button', { name: 'Karma gained' }).click();
	await page.getByLabel('Amount').fill('4');
	await page.getByRole('button', { name: 'Add entry' }).click();
	await expect(page.getByTestId('karma')).toHaveText('4');
	await page.getByRole('tab', { name: 'Advance' }).click();
	await page.getByLabel('Can afford').check();
	const skills = page.getByTestId('career-skills');
	await expect(skills.getByRole('button', { name: 'Raise Armorer: +1 for 4' })).toBeEnabled();
	await expect(skills.getByRole('button', { name: /^Raise Compiling/ })).toHaveCount(0);

	// An edit keeps the name the character was imported under.
	await page.getByRole('link', { name: 'Done' }).click();
	await expect(page.getByTestId('character-name')).toHaveText('Serpent');
});
