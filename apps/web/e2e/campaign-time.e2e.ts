// SPDX-License-Identifier: GPL-3.0-or-later
// Time passing in a campaign: the GM looks at pay and lifestyle costs, and the player confirms them.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { ADMIN, CHARACTERS_DIR, importFiles, login } from './helpers.ts';

test.skip(!existsSync(CHARACTERS_DIR), 'Run pnpm fixtures to get the sample characters');

async function accessible(page: Page) {
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	const { violations } = await new AxeBuilder({ page }).analyze();
	expect(violations.filter((v) => /serious|critical/.test(v.impact ?? ''))).toEqual([]);
}
const amount = async (page: Page) =>
	Number((await page.getByTestId('nuyen').textContent())!.replace(/[^\d.-]/g, ''));

test('a month passes, and the player confirms pay and rent', async ({ browser }, info) => {
	test.setTimeout(180_000);
	const suffix = `${info.project.name}${info.retry}${info.repeatEachIndex}`;
	const campaign = `Downtime ${suffix}`;
	const player = `worker-${suffix}`;
	const password = 'campaign-password';
	const context = () => browser.newContext(info.project.use);
	const gm = await (await context()).newPage();
	await login(gm, ADMIN.username, ADMIN.password);
	const origin = new URL(gm.url()).origin;
	const added = await gm.request.post('/admin/users?/create', {
		headers: { origin },
		form: { username: player, password, role: 'user' }
	});
	expect(await added.text()).toContain('admin.user.create');
	await gm.goto('/campaigns/new');
	await gm.getByLabel('Name', { exact: true }).fill(campaign);
	await gm.getByRole('button', { name: 'Start campaign' }).click();
	const invite = (await gm.getByTestId('invite-url').textContent())!.trim();
	const home = gm.url();

	const page = await (await context()).newPage();
	await login(page, player, password);
	await page.goto('/characters');
	await importFiles(page, join(CHARACTERS_DIR, 'Munin_Career.chum5'));
	await expect(page.getByTestId('import-results')).toContainText('Imported', { timeout: 60_000 });
	await page.getByTestId('import-results').getByRole('link').first().click();
	await expect(page.getByTestId('character-name')).toBeVisible();
	const sheet = page.url().replace(/\?.*/, '');
	const id = sheet.split('/').at(-1)!;
	await page.goto(new URL(invite).pathname);
	await page.getByRole('button', { name: 'Continue' }).click();
	await page.getByRole('button', { name: /^Join/ }).click();
	await expect(page.getByRole('heading', { name: campaign })).toBeVisible();
	const edited = await page.request.post(`/api/characters/${id}/edit`, {
		headers: { origin },
		data: {
			version: 1,
			commands: [
				{ type: 'addExpense', kind: 'Nuyen', amount: 20_000, reason: 'Run' },
				{ type: 'addExpense', kind: 'Karma', amount: 100, reason: 'Run' },
				{ type: 'takeQuality', name: 'Day Job (20 hrs)', extra: 'Barista' }
			]
		}
	});
	expect([edited.status(), edited.ok() ? '' : await edited.text()]).toEqual([200, '']);
	await page.goto(`${sheet}/career`);
	await expect(page.getByTestId('save-state')).toBeVisible();
	const before = await amount(page);

	await test.step('the GM sees the costs before the month passes', async () => {
		await gm.goto(`${home}/calendar`);
		await gm.getByRole('button', { name: 'Next month' }).click();
		await expect(gm.getByRole('heading', { name: /^Move on to .*June 1, 2077/ })).toBeVisible();
		const table = gm.getByTestId('dues');
		await expect(table).toContainText('+2,500¥');
		await expect(table).toContainText('1 month at');
		const include = gm.getByRole('checkbox', { name: /^Include / });
		await include.uncheck();
		await expect(table).toContainText('Left out');
		await include.check();
		await accessible(gm);
		await gm.getByRole('button', { name: /^Move to/ }).click();
		await expect(gm.getByRole('heading', { name: 'Pay and lifestyles' })).toBeVisible();
		await expect(gm.getByRole('button', { name: /^Apply for/ })).toBeVisible();
		await accessible(gm);
	});

	await test.step('the open editor asks the player, who puts it off and then confirms', async () => {
		const prompt = page.getByRole('dialog', { name: 'Pay and lifestyles' });
		await expect(prompt).toContainText('+2,500¥', { timeout: 15_000 });
		await accessible(page);
		await prompt.getByRole('button', { name: 'Later' }).click();
		await expect(prompt).toHaveCount(0);
		await page.getByTestId('dues-notice').getByRole('button', { name: 'Review' }).click();
		const after = Number(
			(await prompt.locator('dd').last().textContent())!.replace(/[^\d.-]/g, '')
		);
		expect(after).not.toBe(before);
		await prompt.getByRole('button', { name: 'Confirm' }).click();
		await expect(prompt).toHaveCount(0);
		await expect(page.getByTestId('dues-notice')).toHaveCount(0);
		await expect.poll(() => amount(page)).toBe(after);
		await expect(page).toHaveURL(/\/career/);
		await page.getByRole('tab', { name: 'Gear' }).click();
		await expect(page.getByTestId('career-lifestyles')).toContainText('paid until July 1, 2077');
	});

	await test.step('the GM’s page follows, and the GM changes the pay', async () => {
		await expect(gm.getByRole('button', { name: /^Apply for/ })).toHaveCount(0, {
			timeout: 15_000
		});
		await expect(gm.getByText('Nothing is waiting.')).toBeVisible();
		await gm.getByText('Day job pay').click();
		await gm.getByLabel('Day Job (20 hrs)').fill('3000');
		await accessible(gm);
		await gm.getByRole('button', { name: 'Save pay' }).click();
		await expect(gm.getByText('Pay changed.')).toBeVisible();
		await gm.goto(`${home}/time?to=2077-07-01`);
		await expect(gm.getByTestId('dues')).toContainText('+3,000¥');
	});

	await test.step('the sheet asks too, and the GM applies it instead', async () => {
		await gm.getByRole('button', { name: /^Move to/ }).click();
		await page.goto(sheet);
		const prompt = page.getByRole('dialog', { name: 'Pay and lifestyles' });
		await expect(prompt).toContainText('+3,000¥');
		await gm.getByRole('button', { name: /^Apply for/ }).click();
		await expect(gm.getByText('Booked on the character.')).toBeVisible();
		await expect(prompt).toHaveCount(0, { timeout: 15_000 });
		await page.getByRole('tab', { name: 'History' }).click();
		await expect(page.getByTestId('history')).toContainText('3,000¥ of pay');
	});
	gm.once('dialog', (d) => void d.accept());
	await gm.goto(home);
	await gm.getByRole('button', { name: 'Settings' }).click();
	await gm.getByRole('button', { name: 'Delete campaign' }).click();
	await expect(gm).toHaveURL(/\/campaigns$/);
	await Promise.all([gm, page].map((p) => p.context().close()));
});
