// SPDX-License-Identifier: GPL-3.0-or-later
// M7 acceptance: a street samurai (Priority) and a mage (Sum to Ten) are built from scratch on a
// phone and finished, and the server refuses a tampered save.
import { existsSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { ADMIN, DATA_DIR, login } from './helpers.ts';

test.skip(!existsSync(DATA_DIR), 'Run pnpm fixtures to get the rules data');
test.skip(({ isMobile }) => !isMobile, 'Character building is tested on the phone');

async function start(page: Page, name: string, method: string) {
	await login(page, ADMIN.username, ADMIN.password);
	await page.goto('/characters');
	await page.getByRole('link', { name: 'New character' }).click();
	await page.getByLabel('Name').fill(name);
	await page.getByLabel(method).check();
	await page.getByRole('button', { name: 'Start building' }).click();
	await expect(page).toHaveURL(/\/build$/);
	await expect(page.getByTestId('points-bar')).toBeVisible();
}

const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true }).click();

/** Wait for every queued save to finish. */
async function settled(page: Page) {
	await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
}

async function raise(page: Page, label: string, times: number) {
	const group = page.getByRole('group', { name: label, exact: true });
	for (let i = 0; i < times; i++) {
		const before = Number(await group.locator('[aria-live]').textContent());
		await group.getByRole('button', { name: `Raise ${label}` }).click();
		await expect(group.locator('[aria-live]')).toHaveText(String(before + 1));
	}
}

async function pick(page: Page, button: string, search: string, name = search) {
	await page.getByRole('button', { name: button }).click();
	const dialog = page.getByRole('dialog');
	await dialog.getByRole('textbox').fill(search);
	await dialog
		.getByRole('button', { name: new RegExp(`^${escape(name)}`) })
		.first()
		.click();
	await expect(dialog).toBeHidden();
	await settled(page);
}
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

async function priorities(page: Page, p: Record<string, string>) {
	for (const [key, value] of Object.entries(p)) {
		await page.locator(`#prio-${key}`).selectOption(value);
		await settled(page);
	}
}

async function finish(page: Page) {
	await tab(page, 'Finish');
	await expect(page.getByTestId('build-problems')).toHaveCount(0);
	await page.getByRole('button', { name: 'Finish creation' }).click();
	await expect(page).not.toHaveURL(/\/build$/);
	await expect(page.getByText('Career ·')).toBeVisible();
}

test('build a street samurai with priorities', async ({ page }) => {
	await start(page, 'Razor', 'Priority');
	await priorities(page, {
		metatype: 'C',
		attributes: 'A',
		special: 'E',
		skills: 'D',
		resources: 'B'
	});
	await pick(page, 'Change', 'Ork');
	await expect(page.getByTestId('metatype')).toHaveText('Ork');

	await tab(page, 'Attributes');
	await raise(page, 'BOD points', 3);
	await raise(page, 'AGI points', 4);
	await raise(page, 'REA points', 3);
	await raise(page, 'STR points', 2);

	await tab(page, 'Skills');
	await pick(page, 'Add skill', 'Automatics');
	await raise(page, 'Automatics points', 4);
	await pick(page, 'Add skill', 'Pistols');
	await raise(page, 'Pistols points', 3);

	await tab(page, 'Gear');
	await pick(page, 'Add weapon', 'Ares Alpha');
	await pick(page, 'Add armor', 'Armor Jacket');
	await pick(page, 'Add cyberware', 'Wired Reflexes');
	await expect(page.getByTestId('items-cyberware')).toContainText('Wired Reflexes');
	await expect(page.getByTestId('items-weapon')).toContainText('Ares Alpha');

	await tab(page, 'Contacts');
	await page.getByLabel('Contact name').fill('Mister Johnson');
	await page.getByLabel('Contact role').fill('Fixer');
	await page.getByRole('button', { name: 'Add contact' }).click();
	await expect(page.getByTestId('contact-editor')).toContainText('Mister Johnson');

	await finish(page);
	await expect(page.getByTestId('character-name')).toHaveText('Razor');
});

test('build a mage with Sum to Ten', async ({ page }) => {
	await start(page, 'Hex', 'Sum to Ten');
	await priorities(page, {
		metatype: 'D',
		attributes: 'B',
		special: 'A',
		skills: 'C',
		resources: 'E'
	});
	await page.locator('#talent').selectOption('Magician');
	await settled(page);
	await pick(page, 'Change', 'Elf');

	await tab(page, 'Attributes');
	await raise(page, 'WIL points', 4);
	await raise(page, 'LOG points', 3);

	await tab(page, 'Skills');
	await pick(page, 'Add skill', 'Spellcasting');
	await raise(page, 'Spellcasting points', 5);
	await pick(page, 'Add skill', 'Summoning');
	await raise(page, 'Summoning points', 3);

	await tab(page, 'Magic');
	await pick(page, 'Choose tradition', 'Hermetic');
	await expect(page.getByTestId('tradition')).toHaveText('Hermetic');
	await pick(page, 'Add spell', 'Manabolt');
	await pick(page, 'Add spell', 'Heal');
	await expect(page.getByTestId('items-spell')).toContainText('Manabolt');

	await tab(page, 'Gear');
	await pick(page, 'Add lifestyle', 'Low');

	await finish(page);
	await page.getByRole('tab', { name: 'Magic' }).click();
	await expect(page.getByRole('tabpanel')).toContainText('Manabolt');
});

test('the server refuses a tampered save', async ({ page }) => {
	await start(page, 'Cheater', 'Priority');
	const id = /characters\/([^/]+)\/build/.exec(page.url())![1];
	const edit = (body: unknown) => page.request.post(`/api/characters/${id}/edit`, { data: body });

	const tampered = await edit({
		version: 1,
		commands: [{ type: 'setAttribute', abbrev: 'AGI', karma: 12 }]
	});
	expect(tampered.status()).toBe(422);
	expect(((await tampered.json()) as { problems: string[] }).problems.join()).toMatch(/AGI/);

	const stale = await edit({ version: 0, commands: [] });
	expect(stale.status()).toBe(409);

	// A legal-looking save that overspends cannot be finished.
	const over = await edit({
		version: 1,
		commands: [
			{ type: 'setNuyenKarma', karma: 10 },
			{ type: 'setAttribute', abbrev: 'BOD', base: 5 }
		],
		finish: true
	});
	expect(over.status()).toBe(422);
});
