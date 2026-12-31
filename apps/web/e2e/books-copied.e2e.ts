// SPDX-License-Identifier: GPL-3.0-or-later
// Rulebook PDFs in Safari, Firefox and other browsers that cannot remember where a file is.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { ADMIN, DATA_DIR, login } from './helpers.ts';
import { makePdf } from './pdf.ts';

test.skip(!existsSync(DATA_DIR), 'Run pnpm fixtures to get Chummer data');

test('a browser that has to copy the files', async ({ page }, info) => {
	const folder = info.outputPath('books');
	mkdirSync(folder, { recursive: true });
	writeFileSync(join(folder, 'Shadowrun 5E - Run Faster.pdf'), makePdf(['One', 'Two', 'Three']));
	writeFileSync(join(folder, 'scan0001.pdf'), makePdf(['Eins', 'Zwei']));
	writeFileSync(join(folder, 'readme.txt'), 'no');
	await page.addInitScript(() => {
		Reflect.deleteProperty(window, 'showDirectoryPicker');
		Reflect.deleteProperty(window, 'showOpenFilePicker');
	});
	await login(page, ADMIN.username, ADMIN.password);
	await page.goto('/account');
	await page.getByRole('main').locator('a[href="/books"]').click();
	await expect(page.getByText('it keeps a copy of each rulebook')).toBeVisible();
	const choosing = page.waitForEvent('filechooser');
	await page.getByRole('button', { name: 'Choose a folder' }).click();
	await (await choosing).setFiles(folder);
	const linked = page.getByTestId('linked-books');
	await expect(linked).toContainText('Run Faster');
	await page.getByLabel('Book for scan0001.pdf').selectOption('Chrome Flesh');
	await expect(linked).toContainText('Chrome Flesh');
	await expect(page.getByTestId('unknown-files')).toHaveCount(0);

	// The copies outlast the page.
	await page.reload();
	await page.getByRole('button', { name: 'Open Chrome Flesh' }).click();
	await expect(page.getByTestId('book-page').locator('.pdf-text')).toHaveText('Eins');
	await page.getByTestId('book-viewer').getByRole('button', { name: 'Close' }).click();
	await page.getByRole('button', { name: 'Remove Chrome Flesh' }).click();
	await expect(linked).not.toContainText('Chrome Flesh');
	await expect(linked).toContainText('Run Faster');
});
