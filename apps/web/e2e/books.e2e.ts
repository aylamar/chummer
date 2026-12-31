// SPDX-License-Identifier: GPL-3.0-or-later
// Page references open the reader's own rulebook PDFs, which stay in the browser.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { ADMIN, CHARACTERS_DIR, DATA_DIR, importFiles, login } from './helpers.ts';
import { makePdf } from './pdf.ts';

// The whole browser: the small one Playwright runs otherwise (headless shell) crashes when it reads a
// remembered file from IndexedDB.
test.use({ channel: 'chromium' });

test.skip(!existsSync(CHARACTERS_DIR), 'Run pnpm fixtures to get the sample characters');

/** The core book with two pages before page 1, and on page 8 the sentence that Chummer knows it by. */
function corePdf() {
	const data = readFileSync(join(DATA_DIR, 'books.xml'), 'utf8');
	const [, sentence] = /<code>SR5<\/code>[^]*?en-us[^]*?<text>(.*?)<\/text>/.exec(data)!;
	const pages = Array.from({ length: 480 }, (_, i) => `Printed page ${i + 1}`);
	pages[7] = sentence!;
	return makePdf(['Cover', 'Credits', ...pages]);
}

async function openQuality(page: Page) {
	await page.goto('/characters');
	await importFiles(page, join(CHARACTERS_DIR, 'Gentle Earthquake.chum5'));
	const results = page.getByTestId('import-results');
	await expect(results).toContainText('from Gentle Earthquake.chum5', { timeout: 60_000 });
	await results.getByRole('link').first().click();
	await page.getByRole('tab', { name: 'Skills' }).click();
}
const text = (page: Page) => page.getByTestId('book-page').locator('.pdf-text');

test('a folder the browser remembers', async ({ page }) => {
	const sent: string[] = [];
	page.on('request', (r) => {
		if (r.method() !== 'GET') sent.push(`${r.url()} ${r.postDataBuffer()?.length ?? 0}`);
	});
	await login(page, ADMIN.username, ADMIN.password);
	await openQuality(page);
	const reference = page.getByTestId('qualities').getByRole('button', { name: /^SR5 \d+$/ });
	await expect(
		page
			.getByTestId('qualities')
			.getByText(/^SR5 \d+$/)
			.first()
	).toBeVisible();
	await expect(reference).toHaveCount(0);
	const sheet = page.url();

	// The browser's own private folder stands in for one that is picked, which a test cannot do.
	await page.goto('/books');
	await page.evaluate(
		async ({ bytes }) => {
			const root = await navigator.storage.getDirectory();
			const inner = await root.getDirectoryHandle('Shadowrun', { create: true });
			for (const [name, data] of [
				['scan.pdf', Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0))],
				['Diary.pdf', new TextEncoder().encode('not a PDF')]
			] as const) {
				const out = await (await inner.getFileHandle(name, { create: true })).createWritable();
				await out.write(data);
				await out.close();
			}
			Object.assign(window, { showDirectoryPicker: () => Promise.resolve(root) });
		},
		{ bytes: corePdf().toString('base64') }
	);
	sent.length = 0;
	await page.getByRole('button', { name: 'Choose a folder' }).click();
	await expect(page.getByText('Found 1 rulebook.')).toBeVisible();
	await expect(page.getByTestId('linked-books')).toContainText('Shadowrun 5th Edition');
	await expect(page.getByTestId('unknown-files')).toContainText('Diary.pdf');
	const { violations } = await new AxeBuilder({ page }).analyze();
	expect(violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);

	await page.goto(sheet);
	await page.getByRole('tab', { name: 'Skills' }).click();
	const label = (await reference.first().innerText()).trim();
	const printed = Number(label.split(' ')[1]);
	await reference.first().click();
	const viewer = page.getByTestId('book-viewer');
	await expect(viewer.getByRole('heading')).toHaveText('Shadowrun 5th Edition');
	await expect(text(page)).toHaveText(`Printed page ${printed}`);
	await expect(viewer.getByRole('textbox', { name: 'Page' })).toHaveValue(String(printed));
	await viewer.getByRole('button', { name: 'Next page' }).click();
	await expect(text(page)).toHaveText(`Printed page ${printed + 1}`);
	const width = async () => (await page.getByTestId('book-page').boundingBox())!.width;
	const before = await width();
	await viewer.getByRole('button', { name: 'Zoom in' }).click();
	await expect.poll(width).toBeGreaterThan(before * 1.2);

	// A PDF that counts otherwise is put right once, for every later reference.
	await viewer.getByRole('button', { name: 'Wrong page?' }).click();
	await viewer.getByLabel('Which page number is printed').fill(String(printed + 6));
	await viewer.getByRole('button', { name: 'Save' }).click();
	await expect(text(page)).toHaveText(`Printed page ${printed - 5}`);
	await expect(viewer.getByRole('textbox', { name: 'Page' })).toHaveValue(String(printed));

	// Back closes the book, not the sheet.
	await page.goBack();
	await expect(viewer).toHaveCount(0);
	expect(page.url()).toContain(new URL(sheet).pathname);

	// From an item's details, over the open sheet.
	const item = page
		.getByTestId('qualities')
		.getByRole('listitem')
		.filter({ hasText: /SR5 \d/ });
	await item.first().getByRole('button').first().click();
	const details = page.getByRole('dialog');
	await details.getByRole('button', { name: /page \d+/ }).click();
	await expect(text(page)).toContainText('Printed page');
	await viewer.getByRole('button', { name: 'Close' }).click();
	await expect(viewer).toHaveCount(0);
	await expect(page.getByTestId('item-info')).toBeVisible();
	expect(sent.filter((s) => Number(s.split(' ')[1]) > 10_000)).toEqual([]);
});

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
	await expect(text(page)).toHaveText('Eins');
	await page.getByTestId('book-viewer').getByRole('button', { name: 'Close' }).click();
	await page.getByRole('button', { name: 'Remove Chrome Flesh' }).click();
	await expect(linked).not.toContainText('Chrome Flesh');
	await expect(linked).toContainText('Run Faster');
});
