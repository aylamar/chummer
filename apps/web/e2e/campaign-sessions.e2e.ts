// SPDX-License-Identifier: GPL-3.0-or-later
// Session nights: the GM plans one on their clock, and a player elsewhere sees it on theirs.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { ADMIN, CHARACTERS_DIR, confirm, importFiles, login } from './helpers.ts';

test.skip(!existsSync(CHARACTERS_DIR), 'Run pnpm fixtures to get the sample characters');

async function accessible(page: Page) {
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	const { violations } = await new AxeBuilder({ page }).analyze();
	expect(violations.filter((v) => /serious|critical/.test(v.impact ?? ''))).toEqual([]);
}

test('a session night shows in the time zone of whoever looks', async ({ browser }, info) => {
	test.setTimeout(120_000);
	const suffix = `${info.project.name}${info.retry}${info.repeatEachIndex}`;
	const player = `sessions-${suffix}`;
	const password = 'campaign-password';
	const open = async (timezoneId: string) => {
		const context = await browser.newContext({ ...info.project.use, timezoneId, locale: 'en-US' });
		const page = await context.newPage();
		page.setDefaultTimeout(20_000);
		return page;
	};
	const gm = await open('America/New_York');
	await login(gm, ADMIN.username, ADMIN.password);
	const added = await gm.request.post('/admin/users?/create', {
		headers: { origin: new URL(gm.url()).origin },
		form: { username: player, password, role: 'user' }
	});
	expect(await added.text()).toContain('admin.user.create');
	await gm.goto('/campaigns/new');
	await gm.getByLabel('Name', { exact: true }).fill(`Sessions ${suffix}`);
	await gm.getByRole('button', { name: 'Start campaign' }).click();
	const invite = (await gm.getByTestId('invite-url').textContent())!.trim();
	const home = gm.url();

	const page = await open('Europe/Berlin');
	await login(page, player, password);
	await page.goto('/characters');
	await importFiles(page, join(CHARACTERS_DIR, 'Munin_Career.chum5'));
	await expect(page.getByTestId('import-results')).toContainText('Imported', { timeout: 60_000 });
	await page.goto(new URL(invite).pathname);
	await page.getByRole('button', { name: 'Continue' }).click();
	await page.getByRole('button', { name: /^Join/ }).click();
	await expect(page.getByTestId('members')).toBeVisible();
	await page.goto(`${home}/calendar`);
	const theirs = page.getByTestId('sessions');
	await expect(theirs).toContainText('None planned.');
	await expect(theirs.getByRole('button')).toHaveCount(0);

	// January 15 of next year at 7 PM, when New York is six hours behind Berlin.
	const year = new Date().getFullYear() + 1;
	await gm.goto(`${home}/calendar`);
	const sessions = gm.getByTestId('sessions');
	await sessions.getByRole('button', { name: 'Add session' }).click();
	const form = gm.getByRole('dialog', { name: 'New session' });
	await expect(form).toContainText('America/New_York');
	await form.getByLabel('Date and time').fill(`${year}-01-15T19:00`);
	await form.getByLabel('Details').fill('At Dana’s');
	await accessible(gm);
	await form.getByRole('button', { name: 'Add session' }).click();
	await expect(form).toHaveCount(0);
	await expect(sessions).toContainText(new RegExp(`Jan 15, ${year}, 7:00\\sPM EST`));
	await accessible(gm);

	// The player's open page updates by itself.
	const berlin = new RegExp(`Jan 16, ${year}, 1:00\\sAM GMT\\+1`);
	await expect(theirs).toContainText(berlin, { timeout: 15_000 });
	await expect(theirs).toContainText('At Dana’s');
	await expect(page.getByTestId('campaign-date')).toHaveText('Saturday, May 1, 2077');
	await page.goto(home);
	await expect(page.getByTestId('next-session')).toContainText(berlin);
	await accessible(page);

	// The next one starts out a week later. Changing the details keeps the time.
	await sessions.getByRole('button', { name: 'Add session' }).click();
	await expect(form.getByLabel('Date and time')).toHaveValue(`${year}-01-22T19:00`);
	await gm.keyboard.press('Escape');
	await sessions.getByRole('button', { name: 'Change session' }).click();
	const change = gm.getByRole('dialog', { name: 'Change session' });
	await expect(change.getByLabel('Date and time')).toHaveValue(`${year}-01-15T19:00`);
	await change.getByLabel('Details').fill('Online');
	await change.getByRole('button', { name: 'Save session' }).click();
	await expect(change).toHaveCount(0);
	await expect(sessions).toContainText('Online');
	await expect(page.getByTestId('next-session')).toContainText('Online', { timeout: 15_000 });

	await sessions.getByRole('button', { name: 'Change session' }).click();
	await change.getByRole('button', { name: 'Delete session' }).click();
	await confirm(gm, 'Delete session');
	await expect(sessions).toContainText('None planned.');
	await expect(page.getByTestId('next-session')).toHaveCount(0, { timeout: 15_000 });
});
