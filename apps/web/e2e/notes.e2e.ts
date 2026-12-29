// SPDX-License-Identifier: GPL-3.0-or-later
// Notes: writing with autosave, folders and order, history, trash, and the notes of a character.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { ADMIN, CHARACTERS_DIR, confirm, expectNoZoom, importFiles, login } from './helpers.ts';

const text = (page: Page) => page.getByRole('textbox', { name: 'Text' });
const status = (page: Page) => page.getByTestId('note-status');
const unique = (name: string) => `${name} ${Math.random().toString(36).slice(2, 8)}`;

async function newNote(page: Page, title: string) {
	await page.goto('/notes');
	await page.getByRole('button', { name: 'New note', exact: true }).click();
	await expect(page).toHaveURL(/\/notes\/[0-9a-f-]+$/);
	await page.getByLabel('Title', { exact: true }).fill(title);
}

test('write a note that saves itself, and go back to an earlier version', async ({ page }) => {
	await login(page, ADMIN.username, ADMIN.password);
	const title = unique('Ares run');
	await newNote(page, title);
	await text(page).click();
	await page.keyboard.type('# Meet\nMr. ');
	await page.getByRole('button', { name: 'Bold' }).click();
	await page.keyboard.type('Johnson');
	await expect(status(page)).toHaveText('Saved');
	await expectNoZoom(page);

	await page.reload();
	await expect(page.getByLabel('Title', { exact: true })).toHaveValue(title);
	const read = page.getByTestId('note-text');
	await expect(read.getByRole('heading', { name: 'Meet' })).toBeVisible();
	await expect(read.locator('strong')).toHaveText('Johnson');

	// Saved by hand, that text is an entry of its own in the history.
	await page.getByRole('button', { name: 'Save', exact: true }).click();
	await page.getByRole('button', { name: 'Write' }).click();
	await text(page).fill('Gone wrong');
	await expect(status(page)).toHaveText('Saved');
	await page.getByRole('button', { name: 'Note history' }).click();
	const panel = page.getByRole('dialog', { name: 'Note history' });
	const versions = panel.getByTestId('note-versions').getByRole('button');
	await expect(versions).toHaveCount(2);
	await versions.nth(1).click();
	await expect(panel.getByTestId('note-text')).toContainText('Johnson');
	await panel.getByRole('button', { name: 'Restore this version' }).click();
	await expect(panel).toHaveCount(0);
	await expect(text(page)).toContainText('# Meet');

	// What was typed just before leaving is saved too.
	await text(page).fill('Last words');
	await page.goBack();
	await expect(page).toHaveURL(/\/notes$/);
	await page.getByRole('link', { name: title }).click();
	await expect(page.getByTestId('note-text')).toContainText('Last words');
});

test('keep what was typed while the server is away, and settle a conflict', async ({
	page,
	context
}) => {
	await login(page, ADMIN.username, ADMIN.password);
	await newNote(page, unique('Conflict'));
	await text(page).fill('first');
	await expect(status(page)).toHaveText('Saved');

	const other = await context.newPage();
	await other.goto(page.url());
	await other.getByRole('button', { name: 'Write' }).click();
	await text(other).fill('from the other device');
	await expect(status(other)).toHaveText('Saved');

	await page.route('**/api/notes/*', (r) => r.abort());
	await text(page).fill('mine');
	await expect(page.getByRole('alert')).toContainText('Trying again');
	await page.unroute('**/api/notes/*');
	await expect(page.getByRole('alert')).toContainText('changed somewhere else', {
		timeout: 15_000
	});
	await page.getByRole('button', { name: 'Keep what is here' }).click();
	await expect(status(page)).toHaveText('Saved');
	await other.reload();
	await expect(other.getByTestId('note-text')).toHaveText('mine');
});

test('sort notes into folders, and delete and restore them', async ({ page, isMobile }) => {
	await login(page, ADMIN.username, ADMIN.password);
	const folder = unique('Seattle');
	await page.goto('/notes');
	await page.getByRole('button', { name: 'New folder' }).click();
	await page.getByLabel('Name of the folder').fill(folder);
	await page.getByRole('button', { name: 'Add', exact: true }).click();
	const section = page.getByTestId('note-folder').filter({ hasText: folder });
	const names = section.getByRole('listitem').getByRole('link');
	const [one, two] = [unique('One'), unique('Two')];
	for (const title of [one, two]) {
		await section.getByRole('button', { name: `New note in ${folder}` }).click();
		await expect(page).toHaveURL(/\/notes\/.+/);
		await page.getByLabel('Title', { exact: true }).fill(title);
		await expect(status(page)).toHaveText('Saved');
		await page.goto('/notes');
		const toggle = section.getByRole('button', { name: new RegExp(`^${folder}`) });
		if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
	}
	await expect(names).toHaveText([one, two]);

	const panel = page.getByRole('dialog');
	await section.getByRole('button', { name: `Organize ${two}` }).click();
	await panel.getByRole('button', { name: 'Move up' }).click();
	await expect(panel.getByRole('button', { name: 'Move up' })).toBeDisabled();
	await panel.getByRole('button', { name: 'Close' }).click();
	await expect(names).toHaveText([two, one]);
	if (!isMobile) {
		await names.nth(1).dragTo(names.nth(0));
		await expect(names).toHaveText([one, two]);
	}

	await section.getByRole('button', { name: `Organize ${two}` }).click();
	await panel.getByLabel('Folder').selectOption({ label: 'No folder' });
	await expect(names).toHaveText([one]);
	await panel.getByRole('button', { name: 'Move to trash' }).click();
	await expect(panel).toHaveCount(0);
	await section.getByRole('button', { name: `Organize ${folder}` }).click();
	await panel.getByRole('button', { name: 'Delete folder' }).click();
	await confirm(page, 'Delete');
	await expect(section).toHaveCount(0);

	await page.getByRole('link', { name: 'Trash' }).click();
	await page.getByRole('button', { name: `Restore ${one}` }).click();
	await expect(page.getByTestId('trash')).not.toContainText(one);
	await page.getByRole('button', { name: `Delete ${two} for good` }).click();
	await confirm(page, 'Delete');
	await expect(page.getByTestId('trash')).not.toContainText(two);
	await page.goto('/notes');
	await expect(page.getByTestId('loose-notes')).toContainText(one);
});

test('a character keeps its notes on its sheet and in its file', async ({ page }) => {
	test.skip(!existsSync(CHARACTERS_DIR), 'Run pnpm fixtures to get the sample characters');
	await login(page, ADMIN.username, ADMIN.password);
	await page.goto('/characters');
	await importFiles(page, join(CHARACTERS_DIR, 'Glessner.chum5'));
	const results = page.getByTestId('import-results');
	await expect(results).toContainText('from Glessner.chum5', { timeout: 60_000 });
	await results.getByRole('link').first().click();
	await page.getByRole('tab', { name: 'Notes' }).click();
	const list = page.getByTestId('character-notes');
	await list.getByRole('button', { name: 'Game Notes' }).click();
	const panel = page.getByRole('dialog', { name: 'Note' });
	await panel.getByRole('button', { name: 'Write' }).click();
	await text(page).fill('Owes the Triad **a favor**.');
	await panel.getByRole('button', { name: 'Close' }).click();
	await list.getByRole('button', { name: 'New note' }).click();
	await panel.getByLabel('Title', { exact: true }).fill('Contacts to call');
	await expect(status(page)).toHaveText('Saved');
	await panel.getByRole('button', { name: 'Close' }).click();
	await expect(list.getByRole('listitem')).toHaveText(['Notes', 'Game Notes', 'Contacts to call']);

	await page.getByRole('button', { name: 'More' }).click();
	const download = page.waitForEvent('download');
	await page.getByRole('link', { name: /Export/ }).click();
	const xml = readFileSync(await (await download).path(), 'utf8');
	expect(xml).toMatch(/<gamenotes>\{\\rtf1[^]*Owes the Triad \\b a favor\\b0/);
	expect(xml).not.toContain('Contacts to call');
});
