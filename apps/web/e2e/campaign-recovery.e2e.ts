// SPDX-License-Identifier: GPL-3.0-or-later
// Healing and Insomnia on a campaign's calendar: rest, a bad and a good night, and healing tests.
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

test('a player follows healing and Insomnia on the calendar', async ({ browser }, info) => {
	test.setTimeout(120_000);
	const username = `healer-${info.project.name}${info.retry}${info.repeatEachIndex}`;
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
				{ type: 'addExpense', kind: 'Karma', amount: 100, reason: 'Run' },
				{ type: 'takeQuality', name: 'Insomnia (Full)' },
				{ type: 'takeQuality', name: 'Creature of Comfort (High)' },
				{ type: 'stayAt', lifestyle: 'Medium' }
			]
		}
	});
	for (const [track, value] of [
		['physical', 3],
		['stun', 2],
		['edge', 1]
	] as const)
		await page.request.post(`${sheet}?/damage`, {
			headers: { origin },
			form: { track, value }
		});
	expect([edited.status(), edited.ok() ? '' : await edited.text()]).toEqual([200, '']);
	await page.goto('/campaigns/new');
	await page.getByLabel('Name', { exact: true }).fill(`Hospital ${username}`);
	await page.getByRole('button', { name: 'Start campaign' }).click();
	const invite = (await page.getByTestId('invite-url').textContent())!.trim();
	const home = page.url();
	await page.goto(new URL(invite).pathname);
	await page.getByRole('button', { name: 'Continue' }).click();
	await page.getByRole('button', { name: /^Join/ }).click();
	await expect(page.getByTestId('members')).toBeVisible();

	await page.goto(`${home}/calendar`);
	const list = page.getByTestId('calendar-recovery');
	const details = page.getByTestId('recovery-details');
	const phone = info.project.name === 'phone';
	const month = page.getByTestId(phone ? 'month-list' : 'month');
	await expect(list).toContainText('Not resting. Healed about');
	await list.getByRole('button', { name: /Healing/ }).click();
	await expect(details).toContainText('2 boxes of Stun damage and 3 boxes of Physical damage');
	await details.getByRole('button', { name: 'Start resting' }).click();
	await expect(details).toContainText('Resting since May 1, 2077');
	await expect(details.getByTestId('healed')).toContainText('Healed around');
	await accessible(page);
	if (phone) await expectNoZoom(page);
	await page.keyboard.press('Escape');
	await expect(month.getByRole('button', { name: /Healed \(estimate\)/ })).toHaveCount(1);

	// The sheet leads here, and the healing to the test that comes before it.
	await page.goto(sheet);
	await page.getByRole('link', { name: "campaign's calendar" }).first().click();
	await expect(page).toHaveURL(/calendar#recovery$/);
	await list.getByRole('button', { name: /Healing/ }).click();
	await expect(page.getByRole('dialog')).toContainText('Munin');
	await details.getByRole('button', { name: 'Open Insomnia' }).click();
	await expect(details).toContainText('against a threshold of 4');
	await details.getByRole('button', { name: 'Slept badly' }).click();
	await expect(details).toContainText('No Edge comes back before May 2, 2077.');
	await accessible(page);
	if (phone) await expectNoZoom(page);
	await page.keyboard.press('Escape');
	await expect(month.getByRole('button', { name: /Slept badly/ })).toBeVisible();
	await list.getByRole('button', { name: /Healing/ }).click();
	await expect(details).toContainText('no Stun damage heals until May 2, 2077');
	await page.keyboard.press('Escape');

	await page.getByRole('button', { name: 'Next week' }).click();
	await confirm(page, 'Move on a week');
	await expect(page.getByTestId('campaign-date')).toContainText('May 8');
	await list.getByRole('button', { name: /Insomnia/ }).click();
	await details.getByRole('button', { name: /^Roll \d+ dice/ }).click();
	const sleep = page.getByTestId('dice-roller');
	await sleep.getByLabel('Dice', { exact: true }).fill('90');
	await sleep.getByRole('button', { name: 'Roll', exact: true }).click();
	await sleep.getByRole('button', { name: 'Record: slept well' }).click();
	await expect(sleep).toHaveCount(0);
	await expect(details.getByTestId('nights').getByRole('listitem')).toHaveCount(2);
	await page.keyboard.press('Escape');
	await list.getByRole('button', { name: /Healing/ }).click();
	await expect(details.getByTestId('healing-less')).toContainText('-1 on healing tests');
	const care = details.getByTestId('care');
	await care.getByLabel('Bonus dice').fill('4');
	await care.getByLabel('What for').fill('Street doc');
	const plain = Number(/now (\d+) dice/.exec((await details.textContent())!)![1]);
	await care.getByRole('button', { name: 'Save bonus' }).click();
	await details.getByRole('button', { name: `Roll ${plain + 4} dice` }).click();
	const roller = page.getByTestId('dice-roller');
	await expect(roller.getByTestId('dice-parts')).toContainText('Street doc');
	await expect(roller.getByTestId('dice-parts')).toContainText('Creature of Comfort in Medium -1');
	await roller.getByRole('button', { name: 'Add bonus or deduction' }).click();
	await roller.getByLabel('Dice for the new one').fill('80');
	await expect(roller.getByTestId('dice-parts')).toContainText(`Dice to roll${plain + 84}`);
	await roller.getByRole('button', { name: 'Roll', exact: true }).click();
	await accessible(page);
	// With this many dice, two hits are as good as certain.
	await roller.getByRole('button', { name: /^Record \d+ hits/ }).click();
	await expect(roller).toHaveCount(0);
	await expect(details).toContainText(/Recorded: \d+ hits/);
	await expect(details).toContainText('A healing test is due since Monday, May 3, 2077');
	// With real dice, the 1D3 of a critical glitch is the player's to roll as well.
	await details.getByRole('button', { name: /^Roll \d+ dice/ }).click();
	await roller.getByText('Real dice').click();
	await roller.getByLabel('Dice', { exact: true }).fill('6');
	await roller.getByLabel('Your hits').fill('0');
	await roller.getByLabel(/^Ones/).fill('5');
	await roller.getByRole('button', { name: 'Show result' }).click();
	// Numbers that cannot be are not recorded.
	await roller.getByLabel('Your hits').fill('90');
	await expect(roller.getByRole('button', { name: /^Record/ })).toBeDisabled();
	await roller.getByLabel('Your hits').fill('0');
	await roller.getByRole('button', { name: 'Record critical glitch' }).click();
	await expect(details).toContainText('A critical glitch adds 1D3 boxes');
	await details.getByLabel('Boxes added').fill('1');
	await details.getByRole('button', { name: 'Record test' }).click();
	await expect(details).toContainText('4 boxes of Physical damage');
	await accessible(page);
	await details.getByLabel('Hits').fill('4');
	await details.getByRole('button', { name: 'Record test' }).click();
	await expect(list.getByRole('button', { name: /Healing/ })).toHaveCount(0);
	// The panel that closed goes back over its history entry, which can cancel this.
	await expect(async () => void (await page.goto(sheet))).toPass();
	await expect(page.getByTestId('wound-modifier').first()).toHaveText('No wound modifier');
	await page.context().close();
});
