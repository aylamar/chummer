// SPDX-License-Identifier: GPL-3.0-or-later
// Notes: writing with autosave, folders and order, history, trash, sharing, writing together, and the
// notes of a character.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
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

test('format lines and words with the buttons, and take it off again', async ({ page }) => {
	await login(page, ADMIN.username, ADMIN.password);
	await newNote(page, unique('Formatting'));
	const press = (name: string) => page.getByRole('button', { name, exact: true }).click();
	const lines = () => text(page).locator('.cm-line').allTextContents();
	await text(page).click();
	await page.keyboard.type('ammo\nmedkit');
	await page.keyboard.press('ControlOrMeta+a');
	await press('Numbered list');
	expect(await lines()).toEqual(['1. ammo', '2. medkit']);
	// One kind of list replaces the other, and pressed again it goes away.
	await press('Bulleted list');
	expect(await lines()).toEqual(['- ammo', '- medkit']);
	await press('Bulleted list');
	expect(await lines()).toEqual(['ammo', 'medkit']);
	await page.keyboard.press('ControlOrMeta+a');
	await press('Bold');
	await press('Bold');
	expect(await lines()).toEqual(['ammo', 'medkit']);

	// A link leaves the address selected, ready to type over.
	await text(page).fill('Stuffer Shack');
	await page.keyboard.press('ControlOrMeta+a');
	await press('Link');
	await page.keyboard.type('https://example.com');
	expect(await lines()).toEqual(['[Stuffer Shack](https://example.com)']);
});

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

	// The keyboard saves by hand too, which adds an entry, as the restore did.
	await text(page).fill('Kept');
	await page.keyboard.press('ControlOrMeta+s');
	await expect(status(page)).toHaveText('Saved');
	await page.getByRole('button', { name: 'Note history' }).click();
	await expect(versions).toHaveCount(4);
	await versions.first().click();
	await expect(panel.getByTestId('note-text')).toContainText('Kept');
	await page.keyboard.press('Escape');
	await expect(panel).toHaveCount(0);

	// What was typed just before leaving is saved too.
	await text(page).fill('Last words');
	await page.goBack();
	await expect(page).toHaveURL(/\/notes$/);
	await page.getByRole('link', { name: title }).click();
	await expect(page.getByTestId('note-text')).toContainText('Last words');
});

test('keep what was typed while the server is away, and merge what another device typed', async ({
	page,
	context
}) => {
	await login(page, ADMIN.username, ADMIN.password);
	await newNote(page, unique('Offline'));
	await text(page).fill('first');
	await expect(status(page)).toHaveText('Saved');

	const other = await context.newPage();
	await other.goto(page.url());
	await other.getByRole('button', { name: 'Write' }).click();
	// The other window's cursor, with its name, may be in the text as well.
	await expect(text(other)).toHaveText(/^first/);

	await page.route('**/api/notes/*', (r) => r.abort());
	await text(page).press('End');
	await page.keyboard.type(' and last');
	await expect(page.getByRole('alert')).toContainText('Trying again');
	await text(other).press('Home');
	await other.keyboard.type('the ');
	await expect(status(other)).toHaveText('Saved');
	await page.unroute('**/api/notes/*');
	for (const p of [page, other])
		await expect(p.locator('.cm-line')).toContainText(/the .*first and last/, { timeout: 15_000 });
	await expect(status(page)).toHaveText('Saved');
});

test('share a note with a campaign, and write in it together', async ({ browser }, info) => {
	test.skip(!existsSync(CHARACTERS_DIR), 'Run pnpm fixtures to get the sample characters');
	test.setTimeout(120_000);
	const suffix = `${info.project.name}${info.retry}${info.repeatEachIndex}`;
	const [campaign, name, password] = [`Notes ${suffix}`, `writer-${suffix}`, 'campaign-password'];
	const open = async () => (await browser.newContext(info.project.use)).newPage();
	const gm = await open();
	await login(gm, ADMIN.username, ADMIN.password);
	const added = await gm.request.post('/admin/users?/create', {
		headers: { origin: new URL(gm.url()).origin },
		form: { username: name, password, role: 'user' }
	});
	expect(await added.text()).toContain('admin.user.create');
	await gm.goto('/campaigns/new');
	await gm.getByLabel('Name', { exact: true }).fill(campaign);
	await gm.getByRole('button', { name: 'Start campaign' }).click();
	const invite = (await gm.getByTestId('invite-url').textContent())!.trim();

	const player = await open();
	await login(player, name, password);
	await player.goto('/characters');
	await importFiles(player, join(CHARACTERS_DIR, 'Glessner.chum5'));
	await expect(player.getByTestId('import-results')).toContainText('from Glessner.chum5', {
		timeout: 60_000
	});
	await player.goto(new URL(invite).pathname);
	await player.getByRole('button', { name: 'Continue' }).click();
	await player.getByRole('button', { name: /^Join/ }).click();
	await expect(player.getByRole('heading', { name: campaign })).toBeVisible();
	await player.goto('/notes');
	await expect(player.getByTestId('shared-with-me')).toHaveCount(0);

	const title = `Safehouse ${suffix}`;
	await newNote(gm, title);
	await text(gm).fill('Knock twice.');
	await expect(status(gm)).toHaveText('Saved');
	await gm.getByRole('button', { name: 'Share', exact: true }).click();
	const sheet = gm.getByRole('dialog', { name: `Share ${title}` });
	const everyone = sheet.getByLabel(`Everyone in ${campaign}`);
	await everyone.selectOption({ label: 'Can read' });
	await expect(everyone).toHaveValue('read');
	expect(await gm.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	const { violations } = await new AxeBuilder({ page: gm }).analyze();
	expect(violations.filter((v) => /serious|critical/.test(v.impact ?? ''))).toEqual([]);

	// The list of the player, still open, gets it by itself.
	const shared = player.getByTestId('shared-with-me');
	await shared.getByRole('link', { name: title }).click({ timeout: 20_000 });
	await expect(player.getByTestId('note-owner')).toContainText('You can read it');
	await expect(player.getByTestId('note-text')).toHaveText('Knock twice.');
	await expect(player.getByRole('button', { name: 'Write' })).toHaveCount(0);
	await expect(player.getByRole('button', { name: 'Note history' })).toHaveCount(0);

	await sheet.getByLabel(name, { exact: true }).selectOption({ label: 'Can edit' });
	await player.getByRole('button', { name: 'Write' }).click();
	await sheet.getByRole('button', { name: 'Close' }).click();
	await expect(gm.getByTestId('note-peers')).toContainText(name);

	// Both type at the same time, the one at the start and the other at the end.
	await text(gm).press('ControlOrMeta+Home');
	await text(player).press('ControlOrMeta+End');
	await expect(gm.locator('.cm-ySelectionInfo')).toHaveText(name);
	await expect(player.locator('.cm-ySelectionInfo')).toHaveText(ADMIN.username);
	await Promise.all([
		gm.keyboard.type('At the docks. ', { delay: 40 }),
		player.keyboard.type(' Ask for Mr. Wu.', { delay: 40 })
	]);
	const line = 'At the docks. Knock twice. Ask for Mr. Wu.';
	// Without the names at the carets, which are part of the text on the page.
	const typed = (page: Page) =>
		page.locator('.cm-content').evaluate((el) => {
			const copy = el.cloneNode(true) as HTMLElement;
			for (const caret of copy.querySelectorAll('.cm-ySelectionCaret')) caret.remove();
			return copy.textContent;
		});
	for (const p of [gm, player]) await expect.poll(() => typed(p)).toBe(line);
	// Undo takes back what this person typed, and nothing of the others.
	await player.keyboard.press('ControlOrMeta+z');
	await expect.poll(() => typed(gm)).toMatch(/^At the docks\. Knock twice\.(?! Ask for Mr\. Wu\.)/);

	await gm.getByRole('button', { name: 'Share', exact: true }).click();
	await sheet.getByLabel(name, { exact: true }).selectOption({ label: 'Not shared' });
	await expect(player.getByRole('button', { name: 'Write' })).toHaveCount(0);
	await everyone.selectOption({ label: 'Not shared' });
	await expect(player.getByRole('alert')).toContainText('not shared with you any more');
	await player.goto('/notes');
	await expect(shared).toHaveCount(0);
	await player.goto(gm.url());
	await expect(player.getByText('This note is not here')).toBeVisible();

	// A note the player adds to a shared folder is there for the GM too.
	const folder = `Team ${suffix}`;
	await gm.goto('/notes');
	await gm.getByRole('button', { name: 'New folder' }).click();
	await gm.getByLabel('Name of the folder').fill(folder);
	await gm.getByRole('button', { name: 'Add', exact: true }).click();
	const section = gm.getByTestId('note-folder').filter({ hasText: folder });
	await section.getByRole('button', { name: `Organize ${folder}` }).click();
	await gm.getByRole('dialog').getByRole('button', { name: 'Share' }).click();
	await gm.getByLabel(`Everyone in ${campaign}`).selectOption({ label: 'Can edit' });
	await player.goto('/notes');
	await shared.getByRole('button', { name: `New note in ${folder}` }).click({ timeout: 20_000 });
	await player.getByLabel('Title', { exact: true }).fill('Loot');
	await expect(status(player)).toHaveText('Saved');
	await gm.goto('/notes');
	const toggle = section.getByRole('button', { name: new RegExp(`^${folder}`) });
	if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
	await expect(section.getByRole('link', { name: 'Loot' })).toBeVisible();
	// A folder inside it is shared with it.
	const inner = `Maps ${suffix}`;
	await section.getByRole('button', { name: `Organize ${folder}` }).click();
	await gm.getByLabel('New folder in here').fill(inner);
	await gm.getByRole('button', { name: 'Add folder' }).click();
	await expect(section).toContainText(inner);
	await player.goto('/notes');
	await expect(shared.getByRole('button', { name: `New note in ${inner}` })).toBeVisible({
		timeout: 20_000
	});
	await expect(shared).toContainText('No notes in here.');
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
	const up = panel.getByRole('button', { name: 'Move up' });
	await expect(up).toHaveAttribute('aria-disabled', 'true');
	await up.click({ force: true });
	await expect(page.getByTestId('blocked-hint')).toHaveText('It is already first');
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
	await confirm(page, 'Delete folder');
	await expect(section).toHaveCount(0);

	await page.getByRole('link', { name: 'Trash' }).click();
	await page.getByRole('button', { name: `Restore ${one}` }).click();
	await expect(page.getByTestId('trash')).not.toContainText(one);
	await page.getByRole('button', { name: `Delete ${two} for good` }).click();
	await confirm(page, 'Delete note');
	await expect(page.getByTestId('trash')).not.toContainText(two);
	await page.goto('/notes');
	await expect(page.getByTestId('loose-notes')).toContainText(one);
});

test('put folders inside folders', async ({ page, isMobile }) => {
	await login(page, ADMIN.username, ADMIN.password);
	const [outer, inner, other] = [unique('Outer'), unique('Inner'), unique('Other')];
	await page.goto('/notes');
	for (const name of [outer, other]) {
		await page.getByRole('button', { name: 'New folder' }).click();
		await page.getByLabel('Name of the folder').fill(name);
		await page.getByRole('button', { name: 'Add', exact: true }).click();
		await expect(page.getByRole('button', { name: `Organize ${name}` })).toBeVisible();
	}
	const panel = page.getByRole('dialog');
	const organize = (name: string) => page.getByRole('button', { name: `Organize ${name}` }).click();

	await organize(outer);
	await panel.getByLabel('New folder in here').fill(inner);
	await panel.getByRole('button', { name: 'Add folder' }).click();
	await expect(panel).toHaveCount(0);
	const inside = page
		.getByTestId('note-folder')
		.filter({ hasText: outer })
		.getByTestId('note-folder');
	await expect(inside).toContainText(inner);

	// Its folder can be picked by name, where only folders that it does not hold are offered.
	await organize(outer);
	await expect(panel.getByLabel('Inside').getByRole('option', { name: inner })).toHaveCount(0);
	await panel.getByRole('button', { name: 'Close' }).click();
	await organize(inner);
	await panel.getByLabel('Inside').selectOption({ label: other });
	await panel.getByRole('button', { name: 'Close' }).click();
	await expect(inside).toHaveCount(0);

	if (!isMobile) {
		// Dropped on the lower half of a folder, it goes into it; on the upper half, before it.
		const row = (name: string) =>
			page.locator('[draggable=true]').filter({
				has: page.getByRole('button', { name: `Organize ${name}` })
			});
		const height = (await row(outer).boundingBox())!.height;
		await row(other).dragTo(row(outer), { targetPosition: { x: 80, y: height - 4 } });
		await expect(inside.first()).toContainText(other);
		await row(other).dragTo(row(outer), { targetPosition: { x: 80, y: 4 } });
		await expect(inside).toHaveCount(0);
		const names = await page.getByRole('button', { name: /^Organize (Outer|Other)/ }).all();
		const labels = await Promise.all(names.map((n) => n.getAttribute('aria-label')));
		expect(labels.indexOf(`Organize ${other}`)).toBeLessThan(labels.indexOf(`Organize ${outer}`));
	}
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	const { violations } = await new AxeBuilder({ page }).analyze();
	expect(violations.filter((v) => /serious|critical/.test(v.impact ?? ''))).toEqual([]);

	await organize(other);
	await panel.getByRole('button', { name: 'Delete folder' }).click();
	await expect(page.getByRole('alertdialog')).toContainText('The folders in it are deleted too.');
	await confirm(page, 'Delete folder');
	await expect(page.getByRole('button', { name: `Organize ${inner}` })).toHaveCount(0);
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
	// Closing while the list is being loaded again does not lose the new title.
	const title = panel.getByLabel('Title', { exact: true });
	await expect(title).toBeVisible();
	const slow = '**/characters/*/__data.json*';
	await page.route(slow, async (route) => {
		await new Promise((done) => setTimeout(done, 300));
		await route.continue().catch(() => {});
	});
	const loading = page.waitForRequest(slow);
	await title.fill('Contacts to call');
	await loading;
	await panel.getByRole('button', { name: 'Close' }).click();
	// Sooner than the sheet looks for changes by itself.
	await expect(list.getByRole('listitem')).toHaveText(['Notes', 'Game Notes', 'Contacts to call'], {
		timeout: 2_000
	});
	await page.unroute(slow);
	// Closing at once, before the title was saved, still shows it in the list.
	await list.getByRole('button', { name: 'Contacts to call' }).click();
	await title.fill('Fixers to call');
	await panel.getByRole('button', { name: 'Close' }).click();
	await expect(list.getByRole('listitem')).toHaveText(['Notes', 'Game Notes', 'Fixers to call']);

	await page.getByRole('button', { name: 'More' }).click();
	const download = page.waitForEvent('download');
	await page.getByRole('link', { name: /Export/ }).click();
	const xml = readFileSync(await (await download).path(), 'utf8');
	expect(xml).toMatch(/<gamenotes>\{\\rtf1[^]*Owes the Triad \\b a favor\\b0/);
	expect(xml).not.toContain('Fixers to call');
});
