// SPDX-License-Identifier: GPL-3.0-or-later
// The wishlist: plan a drone with a mod and some ware, see the totals, and buy part of it.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { ADMIN, CHARACTERS_DIR, expectNoZoom, importFiles, login } from './helpers.ts';

test.skip(!existsSync(CHARACTERS_DIR), 'Run pnpm fixtures to get the sample characters');

const picker = (page: Page) => page.getByRole('dialog');
async function wishFor(page: Page, name: string, exact: RegExp) {
	await picker(page).getByRole('textbox').fill(name);
	await picker(page).getByRole('button', { name: exact }).first().click();
	await picker(page)
		.getByRole('button', { name: `Add ${name} to the wishlist` })
		.click();
	await expect(picker(page)).toHaveCount(0);
}

test('plan purchases on the wishlist in play, then buy them', async ({ page, isMobile }) => {
	await login(page, ADMIN.username, ADMIN.password);
	await page.goto('/characters');
	await importFiles(page, join(CHARACTERS_DIR, 'Glessner.chum5'));
	const results = page.getByTestId('import-results');
	await expect(results).toContainText('from Glessner.chum5', { timeout: 60_000 });
	await results.getByRole('link').first().click();
	await page.getByRole('link', { name: 'Edit attributes' }).click();
	const nuyen = page.getByTestId('nuyen');
	await expect(nuyen).toHaveText('8,855¥');
	await page.getByRole('tab', { name: 'Gear' }).click();

	// From the shop: too dear to buy, but not to wish for.
	await page.getByRole('button', { name: 'Buy cyberware' }).click();
	await picker(page).getByRole('textbox').fill('Wired Reflexes');
	await picker(page)
		.getByRole('button', { name: /^Wired Reflexes/ })
		.first()
		.click();
	await picker(page).getByRole('button', { name: 'Add to the wishlist' }).click();
	await expect(page.getByRole('status')).toHaveText('Added Wired Reflexes to the wishlist.');
	await expect(nuyen).toHaveText('8,855¥');

	await page.getByRole('button', { name: 'Wishlist 1' }).click();
	const total = page.getByTestId('plan-total');
	const plan = page.getByTestId('plan');
	await expect(total).toHaveText('39,000¥');
	await expect(page.getByTestId('plan-essence')).toContainText('→');
	await expect(plan).toContainText('Reaction');
	await expect(plan).toContainText('You need 30,145¥ more.');
	await expect(plan.getByRole('button', { name: 'Buy Wired Reflexes' })).toBeDisabled();

	// Another grade is priced at once.
	const wishes = page.getByTestId('wishes');
	await wishes.getByRole('button', { name: /^Wired Reflexes/ }).click();
	await wishes.getByLabel('Wired Reflexes grade').selectOption('Used');
	await expect(total).toHaveText('29,250¥');

	// Left for later, a drone and its mod can be bought alone.
	await wishes.getByRole('checkbox', { name: 'Tick Wired Reflexes' }).uncheck();
	await expect(total).toHaveText('0¥');
	await page.getByRole('button', { name: 'Add vehicle or drone to the wishlist' }).click();
	await wishFor(page, 'MCT Fly-Spy (Minidrone)', /^MCT Fly-Spy/);
	await wishes.getByRole('button', { name: /^MCT Fly-Spy/ }).click();
	await expect(wishes).toContainText('mod slots used');
	const price = Number((await total.textContent())!.replace(/\D/g, ''));
	expect(price).toBe(2000);
	await wishes.getByRole('button', { name: 'Add mod to MCT Fly-Spy (Minidrone)' }).click();
	await wishFor(page, 'Gecko Tips', /^Gecko Tips/);
	await expect(wishes.getByRole('list', { name: 'For MCT Fly-Spy' })).toContainText('Gecko Tips');
	await expect(total).not.toHaveText('2,000¥');
	if (isMobile) await expectNoZoom(page);
	await expect(wishes.getByRole('button', { name: /^MCT Fly-Spy/ })).toContainText('Avail 8');
	// The mod cannot go without the drone, and what costs too much has a greyed-out button.
	for (const name of ['Gecko Tips', 'Wired Reflexes'])
		await expect(wishes.getByRole('button', { name: `Buy only ${name}` })).toBeDisabled();
	const both = Number((await total.textContent())!.replace(/\D/g, ''));
	await plan.getByRole('button', { name: 'Buy the 2 ticked things' }).click();
	await expect(nuyen).toHaveText(`${(8855 - both).toLocaleString('en-US')}¥`);
	await expect(wishes).not.toContainText('Fly-Spy');
	await expect(wishes).toContainText('Wired Reflexes');
	await page.getByRole('button', { name: /^Vehicles and drones/ }).click();
	await expect(page.getByTestId('inventory')).toContainText('MCT Fly-Spy');

	// The latest change can be taken back, which puts them on the wishlist again.
	await page.getByRole('button', { name: 'Undo', exact: true }).click();
	await expect(nuyen).toHaveText('8,855¥');
	await page.getByRole('button', { name: 'Wishlist 3' }).click();
	await expect(wishes).toContainText('Gecko Tips');

	// One thing alone, whatever else is ticked. Its mod stays on the list, and can follow.
	await wishes.getByRole('button', { name: 'Buy only MCT Fly-Spy (Minidrone)' }).click();
	await expect(nuyen).toHaveText('6,855¥');
	await expect(page.getByRole('button', { name: 'Wishlist 2' })).toBeVisible();
	await expect(wishes).toContainText('for MCT Fly-Spy');
	await wishes.getByRole('button', { name: 'Buy only Gecko Tips' }).click();
	await expect(nuyen).toHaveText(`${(8855 - both).toLocaleString('en-US')}¥`);
});

test('the builder has the wishlist too', async ({ page, isMobile }) => {
	test.skip(!isMobile, 'The same component as in play');
	await login(page, ADMIN.username, ADMIN.password);
	await page.goto('/characters/new');
	await page.getByLabel('Name').fill('Window shopper');
	await page.getByRole('button', { name: 'Start building' }).click();
	await expect(page).toHaveURL(/\/build/);
	await page.getByRole('tab', { name: 'Gear' }).click();
	await page.getByRole('button', { name: 'Wishlist', exact: true }).click();
	await expect(page.getByTestId('wishes')).toContainText('Nothing yet.');
	await page.getByRole('button', { name: 'Add weapon to the wishlist' }).click();
	await wishFor(page, 'Combat Knife', /^Combat Knife/);
	await expect(page.getByTestId('plan-total')).toHaveText('300¥');
	await page.getByTestId('plan').getByRole('button', { name: 'Add Combat Knife' }).click();
	await expect(page.getByTestId('wishes')).toContainText('Nothing yet.');
	await page.getByRole('button', { name: 'All', exact: true }).click();
	await expect(page.getByTestId('items-weapon')).toContainText('Combat Knife');
});

test('ammo by the box, and prices that fail to load', async ({ page, isMobile }) => {
	test.skip(!isMobile, 'The same component as on a desktop');
	await login(page, ADMIN.username, ADMIN.password);
	await page.goto('/characters/new');
	await page.getByLabel('Name').fill('Bulk buyer');
	await page.getByRole('button', { name: 'Start building' }).click();
	await expect(page).toHaveURL(/\/build/);
	await page.getByRole('tab', { name: 'Gear' }).click();
	await page.getByRole('button', { name: 'Wishlist', exact: true }).click();
	await page.getByRole('button', { name: 'Add gear to the wishlist' }).click();
	await wishFor(page, 'Ammo: Regular Ammo', /^Ammo: Regular Ammo/);
	const wishes = page.getByTestId('wishes');
	await wishes.getByRole('button', { name: /^Ammo: Regular Ammo/ }).click();
	const total = page.getByTestId('plan-total');
	await expect(total).toHaveText('20¥');
	const quantity = wishes.getByRole('spinbutton', { name: 'Ammo: Regular Ammo quantity' });
	await quantity.fill('30');
	await quantity.blur();
	await expect(total).toHaveText('60¥');
	// What makes no sense goes back to what it was.
	await quantity.fill('0');
	await quantity.blur();
	await expect(quantity).toHaveValue('30');
	await expect(total).toHaveText('60¥');

	const prices = '**/api/characters/*/wishlist';
	await page.route(prices, (route) => route.abort());
	await quantity.fill('40');
	await quantity.blur();
	const alert = page.getByTestId('plan').getByRole('alert');
	await expect(alert).toBeVisible();
	await page.unroute(prices);
	await alert.getByRole('button').click();
	await expect(total).toHaveText('80¥');
});
