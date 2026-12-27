// SPDX-License-Identifier: GPL-3.0-or-later
// What wide screens add: totals beside the sheet and the editors, tabs that stay in view, pickers
// that stay open, search as you type, the "/" shortcut and importing by dropping files.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { ADMIN, CHARACTERS_DIR, login } from './helpers.ts';

test.skip(!existsSync(CHARACTERS_DIR), 'Run pnpm fixtures to get the sample characters');
test.skip(({ isMobile }) => isMobile, 'These are for wide screens');

/** Drop a sample character on the page, as from a file manager. */
async function dropFile(page: Page, file: string, as = file) {
	const bytes = readFileSync(join(CHARACTERS_DIR, file)).toString('base64');
	const data = await page.evaluateHandle(
		([b64, name]) => {
			const t = new DataTransfer();
			t.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], name));
			return t;
		},
		[bytes, as]
	);
	const target = page.getByTestId('character-list');
	// Nothing answers a drag until the page's scripts have started.
	await expect(async () => {
		await target.dispatchEvent('dragover', { dataTransfer: data });
		await expect(page.getByText('Drop to import')).toBeVisible({ timeout: 500 });
	}).toPass();
	await target.dispatchEvent('drop', { dataTransfer: data });
}

async function importByDrop(page: Page, file: string) {
	await login(page, ADMIN.username, ADMIN.password);
	await page.goto('/characters');
	await dropFile(page, file);
	const results = page.getByTestId('import-results');
	await expect(results).toContainText(`from ${file}`, { timeout: 60_000 });
	await results.getByRole('link').first().click();
	await expect(page.getByTestId('character-name')).toBeVisible();
}

test('drop a file to import it, then search as you type', async ({ page }) => {
	await login(page, ADMIN.username, ADMIN.password);
	await page.goto('/characters');
	await dropFile(page, 'Wesson.chum5', 'notes.txt');
	await expect(page.getByText('Drop .chum5 or .chum5lz files to import them.')).toBeVisible();
	await dropFile(page, 'Wesson.chum5');
	await expect(page.getByTestId('import-results')).toContainText('from Wesson.chum5', {
		timeout: 60_000
	});

	// "/" goes to the search field, and the list follows what is typed.
	await page.locator('body').press('/');
	const search = page.getByLabel('Search characters');
	await expect(search).toBeFocused();
	await search.pressSequentially('wesson');
	await expect(page).toHaveURL(/q=wesson/);
	const names = page.getByTestId('character-list').getByRole('listitem');
	await expect(names.first()).toContainText('Wesson');
	await expect(names.filter({ hasNotText: 'Wesson' })).toHaveCount(0);
	await expect(search).toBeFocused();
	await expect(search).toHaveValue('wesson');

	// The home page links to what was changed last.
	await page.goto('/');
	await expect(page.getByTestId('recent').getByRole('link', { name: /Wesson/ })).not.toHaveCount(0);
});

test('damage stays beside every tab of the sheet', async ({ page }) => {
	await importByDrop(page, 'Gentle Earthquake.chum5');
	await page.getByRole('tab', { name: 'Gear' }).click();
	const rail = page.getByTestId('sheet-rail');
	await rail.getByRole('button', { name: 'Physical box 3' }).click();
	await expect(rail.getByTestId('wound-modifier')).toHaveText('Wound modifier -1');
	await expect(page.getByRole('tab', { name: 'Gear' })).toHaveAttribute('aria-selected', 'true');
	await page.mouse.wheel(0, 1200);
	await expect(rail.getByTestId('wound-modifier')).toBeInViewport();
	// The overview shows the same monitor itself, once.
	await page.getByRole('tab', { name: 'Overview' }).click();
	await expect(rail).toHaveCount(0);
	await expect(page.getByTestId('wound-modifier')).toHaveText('Wound modifier -1');
});

test('build with the totals in view and add several spells in one go', async ({ page }) => {
	await importByDrop(page, 'Miko.chum5');
	await page.getByRole('link', { name: 'Edit attributes' }).click();
	const totals = page.getByTestId('live-totals');
	await expect(totals).toContainText('Skill points: 29 used of 28.');

	// A pool opens where it is spent. Skills at 0 are out of the way, and one search away.
	await page.getByTestId('pool-skills').click();
	await expect(page.getByRole('tab', { name: 'Skills' })).toHaveAttribute('aria-selected', 'true');
	const skills = page.getByTestId('skill-editor');
	await expect(skills).not.toContainText('Pilot Aircraft');
	await page.getByLabel('Search skills and groups').fill('pilot aircraft');
	await expect(skills).toContainText('Pilot Aircraft');
	await page.getByLabel('Search skills and groups').fill('');

	// Lowering a skill settles the build check at once.
	await page.getByRole('button', { name: 'Lower Animal Handling points' }).click();
	await expect(totals).toContainText('The build is legal.');

	// The tabs are still there far down the page.
	await page.getByRole('button', { name: /^All skills/ }).click();
	await page.mouse.wheel(0, 3000);
	await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(1000);
	await expect(page.getByRole('tab', { name: 'Magic' })).toBeInViewport();
	await page.getByRole('tab', { name: 'Magic' }).click();

	await page.getByRole('button', { name: 'Add spell' }).click();
	const picker = page.getByRole('dialog');
	await picker.getByLabel('Keep open to add more').check();
	for (const spell of ['Acid Stream', 'Agony']) {
		await picker.getByRole('textbox').fill(spell);
		await picker
			.getByRole('button', { name: new RegExp(`^${spell}`) })
			.first()
			.click();
		await expect(picker.getByRole('status')).toHaveText(`Added ${spell}.`);
	}
	await picker.getByRole('button', { name: 'Close' }).click();
	await expect(page.getByTestId('items-spell')).toContainText('Acid Stream');
	await expect(page.getByTestId('items-spell')).toContainText('Agony');
});
