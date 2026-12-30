// SPDX-License-Identifier: GPL-3.0-or-later
// Creature of Comfort: the box that takes dice off while staying below the lifestyle it needs.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { ADMIN, CHARACTERS_DIR, expectNoZoom, importFiles, login } from './helpers.ts';

test.skip(!existsSync(CHARACTERS_DIR), 'Run pnpm fixtures to get the sample characters');

test('staying below the needed lifestyle takes dice off', async ({ page }, info) => {
	test.setTimeout(90_000);
	await login(page, ADMIN.username, ADMIN.password);
	await page.goto('/characters');
	await importFiles(page, join(CHARACTERS_DIR, 'Munin_Career.chum5'));
	await expect(page.getByTestId('import-results')).toContainText('Imported', { timeout: 60_000 });
	await page.getByTestId('import-results').getByRole('link').first().click();
	await expect(page.getByTestId('character-name')).toBeVisible();
	await expect(page.getByTestId('comfort')).toHaveCount(0);
	const id = new URL(page.url()).pathname.split('/').at(-1);
	const edited = await page.request.post(`/api/characters/${id}/edit`, {
		headers: { origin: new URL(page.url()).origin },
		data: {
			version: 1,
			commands: [
				{ type: 'addExpense', kind: 'Karma', amount: 100, reason: 'Run' },
				{ type: 'takeQuality', name: 'Creature of Comfort (High)' }
			]
		}
	});
	expect([edited.status(), edited.ok() ? '' : await edited.text()]).toEqual([200, '']);
	await page.reload();

	const comfort = page.getByTestId('comfort').first();
	const box = comfort.getByRole('checkbox', { name: /Staying below High lifestyle/ });
	const penalties = page.getByTestId('test-penalties').first();
	await expect(box).not.toBeChecked();
	await box.click();
	await expect(box).toBeChecked();
	await comfort.getByLabel('Staying at').selectOption('Squatter');
	await expect(penalties).toContainText('-3 on Social tests: Creature of Comfort in Squatter');
	await expect(penalties).toContainText('-3 on Healing tests');
	await page.reload();
	await expect(box).toBeChecked();
	await expect(comfort.getByLabel('Staying at')).toHaveValue('Squatter');
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	if (info.project.name === 'phone') await expectNoZoom(page);
	const { violations } = await new AxeBuilder({ page }).analyze();
	expect(violations.filter((v) => /serious|critical/.test(v.impact ?? ''))).toEqual([]);

	await page.getByRole('tab', { name: 'Skills' }).click();
	await page
		.getByRole('button', { name: /Etiquette/ })
		.first()
		.click();
	const roller = page.getByRole('dialog');
	await expect(roller).toContainText('Creature of Comfort in Squatter');
	await page.keyboard.press('Escape');

	await page.getByRole('tab', { name: 'Overview' }).click();
	await box.click();
	await expect(box).not.toBeChecked();
	await expect(page.getByTestId('test-penalties')).toHaveCount(0);
});
