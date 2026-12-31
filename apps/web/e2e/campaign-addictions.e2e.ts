// SPDX-License-Identifier: GPL-3.0-or-later
// Addictions on a campaign's calendar: a dose taken in the career editor, a craving, and withdrawal.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { ADMIN, CHARACTERS_DIR, confirm, expectNoZoom, importFiles, login } from './helpers.ts';

test.skip(!existsSync(CHARACTERS_DIR), 'Run pnpm fixtures to get the sample characters');

async function accessible(page: Page) {
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	const { violations } = await new AxeBuilder({ page }).analyze();
	expect(violations.filter((v) => /serious|critical/.test(v.impact ?? ''))).toEqual([]);
}

test('a player follows an addiction on the calendar', async ({ browser }, info) => {
	test.setTimeout(120_000);
	const username = `addict-${info.project.name}${info.retry}${info.repeatEachIndex}`;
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
	const edited = await page.request.post(`/api/characters/${sheet.split('/').at(-1)}/edit`, {
		headers: { origin },
		data: {
			version: 1,
			commands: [
				{ type: 'addExpense', kind: 'Nuyen', amount: 20_000, reason: 'Run' },
				{ type: 'takeQuality', name: 'Addiction (Severe)', extra: 'Cram' },
				{ type: 'buy', item: { type: 'addItem', kind: 'drug', name: 'Cram', grade: 'Standard' } }
			]
		}
	});
	expect([edited.status(), edited.ok() ? '' : await edited.text()]).toEqual([200, '']);
	await page.goto('/campaigns/new');
	await page.getByLabel('Name', { exact: true }).fill(`Habits ${username}`);
	await page.getByRole('button', { name: 'Start campaign' }).click();
	const invite = (await page.getByTestId('invite-url').textContent())!.trim();
	await page.goto(new URL(invite).pathname);
	await page.getByRole('button', { name: 'Continue' }).click();
	await page.getByRole('button', { name: /^Join/ }).click();
	await expect(page.getByTestId('members')).toBeVisible();

	await page.goto(`${sheet}/career`);
	await page.getByRole('tab', { name: 'Gear' }).click();
	const drugs = page.getByTestId('drugs');
	await drugs.getByRole('button', { name: 'Take a dose' }).click();
	await expect(drugs.getByRole('button', { name: 'Take a dose' })).toHaveAttribute(
		'aria-disabled',
		'true'
	);

	await drugs.getByRole('link', { name: "campaign's calendar" }).click();
	await expect(page).toHaveURL(/calendar#addictions$/);
	const list = page.getByTestId('calendar-addictions');
	const details = page.getByTestId('addiction-details');
	await expect(list).toContainText('Cram Addiction test');
	await list.getByRole('button', { name: /Cram Addiction test/ }).click();
	await expect(details).toContainText('Logic + Willpower against a threshold of 3');
	await accessible(page);
	await page.keyboard.press('Escape');
	const phone = info.project.name === 'phone';
	const month = page.getByTestId(phone ? 'month-list' : 'month');
	await expect(month.getByRole('button', { name: /Cram craving/ })).toHaveCount(
		4 + (phone ? 0 : 1)
	);

	await page.getByRole('button', { name: 'Next week' }).click();
	await confirm(page, 'Move on a week');
	const craving = list.getByRole('button', { name: /Cram craving/ });
	await expect(craving).toContainText('Due since May 8, 2077');
	await craving.click();
	await accessible(page);
	if (phone) await expectNoZoom(page);
	await details.getByRole('button', { name: 'Failed, in withdrawal' }).click();
	await expect(details).toContainText('In withdrawal since May 8, 2077: -4 dice on Mental tests');
	// The sheet has it taken off, and says why.
	const calendar = page.url();
	await page.goto(sheet);
	await expect(page.getByTestId('test-penalties').first()).toContainText(
		'-4 on Mental tests: Cram withdrawal'
	);
	await page.getByRole('tab', { name: 'Skills' }).click();
	await page
		.getByRole('button', { name: /Etiquette/ })
		.first()
		.click();
	const roller = page.getByRole('dialog');
	await expect(roller).toContainText('Cram withdrawal');
	await expect(roller).toContainText('Severe Cram addiction');
	await accessible(page);
	await page.goto(calendar);
	await list.getByRole('button', { name: /Cram craving/ }).click();
	await details.getByRole('button', { name: 'Got a fix' }).click();
	await expect(details).toContainText('The next craving is on Saturday, May 15, 2077.');
	await page.context().close();
});
