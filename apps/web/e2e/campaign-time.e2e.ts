// SPDX-License-Identifier: GPL-3.0-or-later
// Time passing in a campaign: the GM looks at pay and lifestyle costs, and the player confirms them.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { ADMIN, CHARACTERS_DIR, importFiles, login, confirm } from './helpers.ts';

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
	for (const p of [gm, page]) p.setDefaultTimeout(20_000);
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
	const { doc } = (await edited.json()) as { doc: { expenses: { amount: number }[] } };
	const earned = doc.expenses.findLastIndex((e) => e.amount === 100);
	await page.goto(`${sheet}/career`);
	await expect(page.getByTestId('save-state')).toBeVisible();
	const before = await amount(page);

	await test.step('the GM sees the costs before the month passes', async () => {
		await gm.goto(`${home}/calendar`);
		const dues = gm.getByTestId('calendar-dues');
		await dues.getByRole('button', { name: /: Pay/ }).click();
		await expect(gm.getByTestId('due-details')).toContainText('2,500¥ a month');
		await accessible(gm);
		await gm.keyboard.press('Escape');
		// They are on their days too, and come round again each month.
		const phone = test.info().project.name === 'phone';
		const month = gm.getByTestId(phone ? 'month-list' : 'month');
		await gm.getByRole('link', { name: 'Next month' }).click();
		await expect(gm.getByRole('heading', { name: 'June 2077' })).toBeVisible();
		await gm.getByRole('link', { name: 'Next month' }).click();
		await expect(gm.getByRole('heading', { name: 'July 2077' })).toBeVisible();
		await month
			.getByRole('button', { name: /Lifestyle due/ })
			.first()
			.click();
		await expect(gm.getByTestId('due-details')).toContainText('Next on Tuesday, June 1, 2077.');
		await gm.keyboard.press('Escape');
		await gm.getByRole('button', { name: 'Next month' }).click();
		await confirm(gm, 'Move on a month');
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
		await expect(gm.getByRole('heading', { name: 'Downtime' })).toBeVisible();
		await expect(gm.getByRole('button', { name: /^Apply for/ })).toBeVisible();
		await accessible(gm);
		await gm.goto(`${home}/calendar`);
		await expect(dues.getByRole('button', { name: /: Pay/ })).toContainText(
			'+2,500¥, 1 month to be confirmed'
		);
		await gm.goBack();
		await expect(gm.getByRole('heading', { name: 'Downtime' })).toBeVisible();
	});

	await test.step('the open editor asks the player, who puts it off and then confirms', async () => {
		const prompt = page.getByRole('dialog', { name: 'Time has passed' });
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
		const prompt = page.getByRole('dialog', { name: 'Time has passed' });
		await expect(prompt).toContainText('+3,000¥');
		await gm.getByRole('button', { name: /^Apply for/ }).click();
		await expect(gm.getByText('Booked on the character.')).toBeVisible();
		await expect(prompt).toHaveCount(0, { timeout: 15_000 });
		await page.getByRole('tab', { name: 'History' }).click();
		await expect(page.getByTestId('history')).toContainText('3,000¥ of pay');
	});
	await test.step('training starts in the career editor, with karma set aside', async () => {
		await page.goto(`${sheet}/career`);
		await page.getByRole('button', { name: /^Raise BOD:/ }).click();
		const offer = page.getByRole('dialog');
		await expect(offer.getByRole('heading', { name: /^Train for Body/ })).toBeVisible();
		await accessible(page);
		await offer.getByRole('button', { name: 'Start training' }).click();
		await expect(offer).toHaveCount(0);
		const training = page.getByTestId('training');
		await expect(training).toContainText(/Body \d/);
		await expect(training).toContainText(/0 of \d+ days/);
		await expect(page.getByTestId('balances')).toContainText('set aside');
		await page.getByRole('button', { name: /^Pause: Body/ }).click();
		await expect(training).toContainText('paused');
		await page.getByRole('button', { name: /^Resume: Body/ }).click();
		await expect(training).not.toContainText('paused');
		await accessible(page);
		// Everyone in the campaign sees on the calendar when it will be done.
		await gm.goto(`${home}/calendar`);
		const row = gm.getByTestId('calendar-training').getByRole('button', { name: /Body \d/ });
		await expect(row).toContainText(/Done on \w+ \d+, 2077/);
		await row.click();
		await expect(gm.getByTestId('training-details')).toContainText(/0 of \d+ days so far/);
		await accessible(gm);
		// Buying at once still works.
		const karma = page.getByTestId('karma');
		const before = Number(await karma.textContent());
		await page.getByRole('button', { name: /^Raise STR:/ }).click();
		await offer.getByRole('button', { name: 'Buy now without training' }).click();
		await expect(offer).toHaveCount(0);
		await expect.poll(async () => Number(await karma.textContent())).toBeLessThan(before);
	});

	await test.step('a skill can have an instructor, and Edge takes no training', async () => {
		const offer = page.getByRole('dialog');
		const edge = page.getByRole('button', { name: /^Raise EDG:/ });
		await expect(edge).toBeVisible();
		await page
			.getByRole('button', { name: /^Raise [A-Z][a-z].*: \+1/ })
			.last()
			.click();
		await expect(offer).toContainText('Start training');
		const days = offer.locator('dd').first();
		const alone = parseInt((await days.textContent())!);
		await offer.getByRole('checkbox', { name: /^An instructor/ }).check();
		await expect.poll(async () => parseInt((await days.textContent())!)).toBeLessThan(alone);
		await accessible(page);
		await page.keyboard.press('Escape');
		await expect(offer).toHaveCount(0);
	});

	await test.step('the GM sets the time and a busy day, and the training ends short of karma', async () => {
		await gm.goto(`${home}/time`);
		await gm.getByRole('spinbutton', { name: /^Training time in days: Body/ }).fill('3');
		await gm.getByRole('button', { name: /^Save training time: Body/ }).click();
		await expect(gm.getByTestId('training')).toContainText('0 of 3 days');
		await gm.getByText('Days without training', { exact: true }).click();
		await gm.getByRole('button', { name: 'No training then' }).click();
		await expect(gm.getByText('No training on July 2, 2077.')).toBeVisible();
		await accessible(gm);
		// Someone corrects the karma log, so there is too little left for it.
		const now = await page.request.get(`/api/characters/${id}/version`);
		const { stamp } = (await now.json()) as { stamp: string };
		const spent = await page.request.post(`/api/characters/${id}/edit`, {
			headers: { origin },
			data: {
				version: Number(stamp.split(' ')[0]),
				commands: [{ type: 'editExpense', index: earned, amount: 1 }]
			}
		});
		expect(spent.status()).toBe(200);
		await gm.goto(`${home}/time?to=2077-07-05`);
		await expect(gm.getByTestId('finished')).toContainText('Not enough karma');
		await accessible(gm);
		await gm.getByRole('button', { name: /^Move to/ }).click();
	});

	await test.step('the player is warned, puts it off, and then goes into debt', async () => {
		await page.goto(`${sheet}/career`);
		const prompt = page.getByRole('dialog', { name: 'Time has passed' });
		await expect(prompt).toContainText('Not enough karma');
		await accessible(page);
		await prompt.getByRole('button', { name: 'Confirm' }).click();
		await expect(prompt).toHaveCount(0);
		await expect(page.getByTestId('training')).toContainText('karma short');
		await page.getByTestId('dues-notice').getByRole('button', { name: 'Review' }).click();
		await prompt.getByRole('checkbox', { name: /^Take it anyway/ }).check();
		await prompt.getByRole('button', { name: 'Confirm' }).click();
		await expect(page.getByText('Nothing in training.')).toBeVisible();
		await expect(page.getByTestId('karma')).toHaveText(/^-\d+$/);
	});

	await test.step('the GM clears what waits, and nothing is booked', async () => {
		await gm.goto(`${home}/time?to=2077-08-05`);
		await gm.getByRole('button', { name: /^Move to/ }).click();
		await gm.getByRole('button', { name: /^Clear for/ }).click();
		await expect(gm.getByRole('alertdialog')).toContainText('Nothing is paid or charged');
		await confirm(gm, 'Clear');
		await expect(gm.getByText('Nothing is waiting.')).toBeVisible();
	});
	await test.step('the GM gives karma and nuyen after a run, and the player sees it at once', async () => {
		const owed = Number(await page.getByTestId('karma').textContent());
		const nuyen = await amount(page);
		await gm.goto(`${home}/gm`);
		await gm.getByRole('button', { name: 'Give karma and nuyen' }).click();
		const dialog = gm.getByRole('dialog');
		await dialog.getByLabel('What for').fill('Extraction at the docks');
		await dialog.getByLabel('Karma', { exact: true }).fill('5');
		await dialog.getByLabel('Nuyen', { exact: true }).fill('8000');
		const karma = dialog.getByLabel(/^Karma for/);
		await expect(karma).toHaveValue('5');
		await expect(dialog.getByLabel(/^Nuyen for/)).toHaveValue('8000');
		await karma.fill('60');
		// What was set for one character stays when the amount for everyone changes.
		await dialog.getByLabel('Karma', { exact: true }).fill('6');
		await expect(karma).toHaveValue('60');
		await accessible(gm);
		await dialog.getByRole('button', { name: 'Give', exact: true }).click();
		await expect(dialog).toHaveCount(0);
		await expect(gm.getByText('Given to 1 character.')).toBeVisible();
		await expect(page.getByTestId('karma')).toHaveText(String(owed + 60), { timeout: 15_000 });
		expect(await amount(page)).toBe(nuyen + 8000);
	});
	await test.step('going back takes that away, and the player catches up', async () => {
		const karma = Number(await page.getByTestId('karma').textContent());
		await page.goto(sheet);
		await page.getByRole('tab', { name: 'History' }).click();
		const entry = page.getByTestId('history').getByRole('listitem').filter({ hasText: 'trained' });
		// The history is newest first, so the entry below it is from before the training was booked.
		await entry.locator('xpath=following-sibling::li').first().getByRole('button').first().click();
		await page.getByRole('button', { name: 'Restore this version' }).click();
		const dialog = page.getByRole('dialog');
		await expect(dialog).toContainText('can be caught up on');
		await dialog.getByRole('button', { name: 'Restore', exact: true }).click();
		const prompt = page.getByRole('dialog', { name: 'Time has passed' });
		await expect(prompt.getByTestId('awards')).toContainText('Extraction at the docks');
		await expect(prompt.getByTestId('finished')).toContainText('Trained Body');
		await accessible(page);
		await prompt.getByRole('button', { name: 'Confirm' }).click();
		await expect(prompt).toHaveCount(0);
		await page.goto(`${sheet}/career`);
		await expect(page.getByTestId('karma')).toHaveText(String(karma));
		await expect(page.getByText('Nothing in training.')).toBeVisible();
	});
	await gm.goto(home);
	await gm.getByRole('button', { name: 'Settings' }).click();
	await gm.getByRole('button', { name: 'Delete campaign' }).click();
	await confirm(gm, 'Delete campaign');
	await expect(gm).toHaveURL(/\/campaigns$/);
	await Promise.all([gm, page].map((p) => p.context().close()));
});
