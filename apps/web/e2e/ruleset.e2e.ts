// SPDX-License-Identifier: GPL-3.0-or-later
// Moving an edited character to a ruleset with fewer books, after seeing what changes.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { ADMIN, CHARACTERS_DIR, confirm, importFiles, login } from './helpers.ts';

test.skip(!existsSync(CHARACTERS_DIR), 'Run pnpm fixtures to get the sample characters');

test('change the ruleset of a character and keep its edits', async ({ page }, info) => {
	test.setTimeout(120_000);
	const name = `Core only ${info.project.name}`;
	await login(page, ADMIN.username, ADMIN.password);
	await page.goto('/admin/data');
	await page.getByRole('button', { name: 'New ruleset' }).click();
	const editor = page.getByRole('dialog');
	await editor.getByLabel('Name', { exact: true }).fill(name);
	await editor.getByRole('checkbox', { name: /\(SR5\)/ }).check();
	await editor.getByRole('button', { name: 'Save and compile' }).click();
	await expect(page.getByText(`Saved and compiled "${name}"`)).toBeVisible({ timeout: 60_000 });

	// The panel that just closed goes back over its history entry, which can cancel this.
	await expect(async () => void (await page.goto('/characters'))).toPass();
	await importFiles(page, join(CHARACTERS_DIR, 'Gentle Earthquake.chum5'));
	const results = page.getByTestId('import-results');
	await expect(results).toContainText('from Gentle Earthquake.chum5', { timeout: 60_000 });
	await results.getByRole('link').first().click();
	await page.getByRole('button', { name: 'Physical box 3' }).click();
	await expect(page.getByTestId('physical-filled')).toHaveText(/^3 \//);

	await page.getByRole('button', { name: 'More', exact: true }).click();
	await expect(page.getByTestId('ruleset')).toContainText('Shadowrun 5');
	await page.getByRole('link', { name: 'Change ruleset' }).click();
	await expect(page.getByRole('heading', { name: 'Change ruleset' })).toBeVisible();
	await page.getByLabel('New ruleset').selectOption({ label: name });
	await page.getByRole('button', { name: 'See what changes' }).click();

	const preview = page.getByTestId('ruleset-preview');
	await expect(preview).toContainText(`From books ${name} does not allow`);
	await expect(page.getByLabel('New ruleset').locator('option:checked')).toHaveText(name);
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	const { violations } = await new AxeBuilder({ page }).analyze();
	expect(violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);

	await preview.getByRole('button', { name: `Change to ${name}` }).click();
	await expect(page.getByTestId('character-name')).toBeVisible();
	await expect(page.getByTestId('physical-filled')).toHaveText(/^3 \//);
	await page.getByRole('button', { name: 'More', exact: true }).click();
	await expect(page.getByTestId('ruleset')).toContainText(name);

	// Deleting asks first. Cancel and the Back button both mean no, and leave the sheet under it open.
	const more = page.getByRole('dialog');
	const question = page.getByRole('alertdialog');
	await more.getByRole('button', { name: 'Delete character' }).click();
	await expect(question).toContainText('This cannot be undone.');
	await expect(question.getByRole('button', { name: 'Cancel' })).toBeFocused();
	const asked = await new AxeBuilder({ page }).include('[role=alertdialog]').analyze();
	expect(asked.violations).toEqual([]);
	await question.getByRole('button', { name: 'Cancel' }).click();
	await expect(question).toHaveCount(0);
	await more.getByRole('button', { name: 'Delete character' }).click();
	await expect(question).toBeVisible();
	await page.goBack();
	await expect(question).toHaveCount(0);
	await expect(more).toBeVisible();
	await more.getByRole('button', { name: 'Delete character' }).click();
	await confirm(page, 'Delete character');
	await expect(page).toHaveURL(/\/characters$/);

	await page.goto('/admin/data');
	const drop = page.getByRole('button', { name: `Delete the ruleset ${name}` });
	await drop.click();
	await expect(question).toContainText('lose most of their numbers');
	await page.keyboard.press('Escape');
	await expect(question).toHaveCount(0);
	await expect(drop).toBeFocused();
	await drop.click();
	await confirm(page, 'Delete ruleset');
	await expect(page.getByText('Ruleset deleted.')).toBeVisible();
	await expect(drop).toHaveCount(0);
	// A pack in use is refused after the question.
	await page.getByRole('button', { name: 'Delete the data pack' }).first().click();
	await confirm(page, 'Delete data pack');
	await expect(page.getByText(/uses this pack/)).toBeVisible();
});
