// SPDX-License-Identifier: GPL-3.0-or-later
// Gear ordered in a campaign: how long it takes, its day on the calendar, and receiving it.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { ADMIN, CHARACTERS_DIR, expectNoZoom, importFiles, login } from './helpers.ts';

test.skip(!existsSync(CHARACTERS_DIR), 'Run pnpm fixtures to get the sample characters');

async function accessible(page: Page) {
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	const { violations } = await new AxeBuilder({ page }).analyze();
	expect(violations.filter((v) => /serious|critical/.test(v.impact ?? ''))).toEqual([]);
}

test('a player orders gear and gets it when it arrives', async ({ browser }, info) => {
	test.setTimeout(120_000);
	const username = `buyer-${info.project.name}${info.retry}${info.repeatEachIndex}`;
	const password = 'campaign-password';
	const context = () => browser.newContext(info.project.use);
	const admin = await (await context()).newPage();
	await login(admin, ADMIN.username, ADMIN.password);
	const origin = new URL(admin.url()).origin;
	const added = await admin.request.post('/admin/users?/create', {
		headers: { origin },
		form: { username, password, role: 'user' }
	});
	expect(await added.text()).toContain('admin.user.create');
	await admin.context().close();

	// The GM plays in their own campaign, so one page is enough.
	const page = await (await context()).newPage();
	page.setDefaultTimeout(20_000);
	await login(page, username, password);
	await page.goto('/characters');
	await importFiles(page, join(CHARACTERS_DIR, 'Munin_Career.chum5'));
	await expect(page.getByTestId('import-results')).toContainText('Imported', { timeout: 60_000 });
	await page.getByTestId('import-results').getByRole('link').first().click();
	await expect(page.getByTestId('character-name')).toBeVisible();
	const sheet = page.url().replace(/\?.*/, '');
	const drone = { type: 'addItem', kind: 'vehicle', name: 'MCT Fly-Spy (Minidrone)' };
	const edited = await page.request.post(`/api/characters/${sheet.split('/').at(-1)}/edit`, {
		headers: { origin },
		data: {
			version: 1,
			commands: [
				{ type: 'addExpense', kind: 'Nuyen', amount: 50_000, reason: 'Run' },
				{ type: 'addWish', item: drone }
			]
		}
	});
	expect([edited.status(), edited.ok() ? '' : await edited.text()]).toEqual([200, '']);
	const phone = info.project.name === 'phone';
	const dialog = page.getByRole('dialog');
	const shop = async () => {
		await page.goto(`${sheet}/career?tab=gear`);
		await page.getByRole('button', { name: 'Buy cyberware' }).click();
		await dialog.getByRole('textbox').fill('Wired Reflexes');
		await dialog
			.getByRole('button', { name: /^Wired Reflexes/ })
			.first()
			.click();
		await expect(dialog.getByTestId('buy-total')).toHaveText('39,000¥');
	};
	// Only a campaign has a calendar for it to arrive in.
	await shop();
	await expect(dialog.getByRole('button', { name: 'Add to the wishlist' })).toBeVisible();
	await expect(dialog.getByRole('button', { name: 'Order for delivery' })).toHaveCount(0);

	await page.goto('/campaigns/new');
	await page.getByLabel('Name', { exact: true }).fill(`Orders ${username}`);
	await page.getByRole('button', { name: 'Start campaign' }).click();
	const invite = (await page.getByTestId('invite-url').textContent())!.trim();
	const home = page.url();
	await page.goto(new URL(invite).pathname);
	await page.getByRole('button', { name: 'Continue' }).click();
	await page.getByRole('button', { name: /^Join/ }).click();
	await expect(page.getByTestId('members')).toBeVisible();

	await shop();
	const before = Number((await page.getByTestId('nuyen').textContent())!.replace(/\D/g, ''));
	await dialog.getByRole('button', { name: 'Order for delivery' }).click();
	const form = page.getByTestId('order-form');
	await expect(form).toContainText('Delivery normally takes 1 week at this price.');
	await expect(form.getByLabel('Arrives')).toHaveValue('2077-05-08');
	await form.getByLabel(/^Net hits/).fill('0');
	await expect(form.getByLabel('Arrives')).toHaveValue('2077-05-15');
	await form.getByLabel(/^Net hits/).fill('2');
	await expect(form.getByLabel('Arrives')).toHaveValue('2077-05-05');
	await accessible(page);
	if (phone) await expectNoZoom(page);
	await form.getByRole('button', { name: 'Order Wired Reflexes for May 5, 2077' }).click();
	await expect(dialog).toHaveCount(0);
	const orders = page.getByTestId('orders');
	await expect(orders).toContainText('Arrives on May 5, 2077');
	const paid = `${(before - 39_000).toLocaleString('en-US')}¥`;
	await expect(page.getByTestId('nuyen')).toHaveText(paid);

	// From the wishlist too, on a day that the GM picked.
	await page.getByRole('button', { name: 'Wishlist 1' }).click();
	const wishes = page.getByTestId('wishes');
	await wishes.getByRole('button', { name: /^MCT Fly-Spy/ }).click();
	await wishes.getByRole('button', { name: /^Order for delivery: MCT/ }).click();
	await expect(form).toContainText('against Availability 8');
	await expect(form.getByLabel('Arrives')).toHaveValue('2077-05-03');
	await form.getByLabel('Arrives').fill('2077-05-20');
	await accessible(page);
	await form.getByRole('button', { name: /^Order MCT Fly-Spy/ }).click();
	await expect(orders).toContainText('Arrives on May 20, 2077');
	await expect(wishes).toContainText('Nothing yet.');

	await page.goto(`${home}/calendar`);
	const month = page.getByTestId(phone ? 'month-list' : 'month');
	await expect(month.getByRole('button', { name: /MCT Fly-Spy/ })).toBeVisible();
	await month.getByRole('button', { name: /Wired Reflexes/ }).click();
	const details = page.getByTestId('delivery-details');
	await expect(details).toContainText('It arrives on Wednesday, May 5, 2077.');
	await accessible(page);
	await page.keyboard.press('Escape');
	await page.getByRole('button', { name: 'Next week' }).click();
	await expect(page.getByTestId('calendar-deliveries')).toContainText('Arrived on May 5, 2077');

	// The sheet says so, and leads to it.
	await page.goto(sheet);
	const notice = page.getByTestId('arrived-notice');
	await expect(notice).toContainText('Wired Reflexes has arrived.');
	await accessible(page);
	await notice.getByRole('link', { name: 'Go to the order' }).click();
	await orders.getByRole('button', { name: 'Receive Wired Reflexes' }).click();
	await expect(notice).toHaveCount(0);
	await expect(orders).not.toContainText('Wired Reflexes');
	await expect(page.getByTestId('inventory')).toContainText('Wired Reflexes');

	// Cancelling gives the nuyen back, and keeps it on the wishlist.
	await orders.getByRole('button', { name: /^MCT Fly-Spy/ }).click();
	await accessible(page);
	await orders.getByRole('button', { name: /^Cancel order: MCT/ }).click();
	await expect(orders).toHaveCount(0);
	await expect(page.getByTestId('nuyen')).toHaveText(paid);
	await expect(page.getByRole('button', { name: 'Wishlist 1' })).toBeVisible();
	await page.context().close();
});
