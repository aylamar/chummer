// SPDX-License-Identifier: GPL-3.0-or-later
// A campaign from the GM's and a player's side: asking to join, the GM editing the character, a
// locked ruleset, and leaving.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { ADMIN, CHARACTERS_DIR, importFiles, login, confirm } from './helpers.ts';

test.skip(!existsSync(CHARACTERS_DIR), 'Run pnpm fixtures to get the sample characters');

const PASSWORD = 'campaign-password';

async function accessible(page: Page) {
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	const { violations } = await new AxeBuilder({ page }).analyze();
	expect(violations.filter((v) => /serious|critical/.test(v.impact ?? ''))).toEqual([]);
}

test('a player joins a campaign and the GM edits the character', async ({ browser }, info) => {
	test.setTimeout(180_000);
	const suffix = `${info.project.name}${info.retry}${info.repeatEachIndex}`;
	const campaign = `Seattle ${suffix}`;
	const ruleset = `Table ${suffix}`;
	const context = () => browser.newContext(info.project.use);
	const admin = await (await context()).newPage();
	await login(admin, ADMIN.username, ADMIN.password);

	await test.step('the admin adds two accounts and a ruleset', async () => {
		for (const name of [`gm-${suffix}`, `player-${suffix}`]) {
			const res = await admin.request.post('/admin/users?/create', {
				headers: { origin: new URL(admin.url()).origin },
				form: { username: name, password: PASSWORD, role: 'user' }
			});
			expect(await res.text()).toContain('admin.user.create');
		}
		await admin.goto('/admin/data');
		await admin.getByRole('button', { name: 'New ruleset' }).click();
		const editor = admin.getByRole('dialog');
		await editor.getByLabel('Name', { exact: true }).fill(ruleset);
		await editor.getByRole('checkbox', { name: /\(SR5\)/ }).check();
		await editor.getByRole('button', { name: 'Save and compile' }).click();
		await expect(admin.getByText(`Saved and compiled "${ruleset}"`)).toBeVisible({
			timeout: 60_000
		});
	});

	const gm = await (await context()).newPage();
	await login(gm, `gm-${suffix}`, PASSWORD);
	await test.step('the GM starts a public campaign with a locked ruleset', async () => {
		await gm.getByRole('link', { name: 'Campaigns' }).filter({ visible: true }).click();
		await gm.getByRole('link', { name: 'New campaign' }).click();
		await gm.getByLabel('Name', { exact: true }).fill(campaign);
		await gm.getByLabel('Description').fill('Friday runs.\nBring a commlink.');
		await gm.getByRole('radio', { name: /^Public/ }).check();
		await gm.getByLabel('Ruleset').selectOption({ label: `Locked to ${ruleset}` });
		await accessible(gm);
		await gm.getByRole('button', { name: 'Start campaign' }).click();
		await expect(gm.getByRole('heading', { name: campaign })).toBeVisible();
		await expect(gm.getByTestId('invite-url')).toContainText('/campaigns/invite/');
	});

	const player = await (await context()).newPage();
	await login(player, `player-${suffix}`, PASSWORD);
	await test.step('the player sees what joining changes, and asks', async () => {
		await player.goto('/characters');
		await importFiles(player, join(CHARACTERS_DIR, 'Gentle Earthquake.chum5'));
		await expect(player.getByTestId('import-results')).toContainText('Imported', {
			timeout: 60_000
		});
		await player.goto('/campaigns');
		await player.getByTestId('open').getByRole('link', { name: campaign }).click();
		await expect(player.getByTestId('members')).toHaveCount(0);
		await player.getByRole('link', { name: 'Ask to join' }).click();
		await player.getByRole('button', { name: 'Continue' }).click();
		const confirm = player.getByTestId('join-confirm');
		await expect(confirm).toContainText('except your notes, which stay private');
		await expect(confirm).toContainText('The ruleset will change.');
		await expect(confirm).toContainText(`From books ${ruleset} does not allow`);
		await accessible(player);
		await confirm.getByRole('button', { name: 'Ask to join and switch ruleset' }).click();
		await expect(player.getByTestId('requests')).toContainText('Withdraw');
	});

	await test.step('the GM lets them in and edits the sheet', async () => {
		// The GM's open page shows the request by itself, and the player's that they got in.
		await expect(gm.getByRole('button', { name: /^Let .* in$/ })).toBeVisible({ timeout: 15_000 });
		await gm.goto('/campaigns');
		await expect(gm.getByTestId('running')).toContainText('1 waiting');
		await gm.getByRole('link', { name: campaign }).click();
		await gm.getByRole('button', { name: /^Let .* in$/ }).click();
		await expect(gm.getByText('Added to the campaign.')).toBeVisible({ timeout: 30_000 });
		await expect(gm.getByTestId('requests')).toHaveCount(0);
		await expect(player.getByTestId('members')).toBeVisible({ timeout: 15_000 });
		await accessible(gm);
		await gm.getByTestId('members').getByRole('link', { name: 'Gentle Earthquake' }).click();
		await expect(gm.getByTestId('played-in')).toHaveText(`Played by player-${suffix}`);
		const saved = gm.waitForResponse((r) => r.url().includes('damage'));
		await gm.getByRole('button', { name: 'Physical box 3' }).click();
		await saved;
		await gm.getByRole('button', { name: 'More', exact: true }).click();
		const manage = gm.getByRole('dialog');
		await expect(manage.getByTestId('ruleset')).toContainText(ruleset);
		await expect(manage.getByText(/Delete|Duplicate|share link|Export/)).toHaveCount(0);
		await manage.getByRole('link', { name: 'Change ruleset' }).click();
		await expect(gm.getByText(`only allows the ruleset ${ruleset}`)).toBeVisible();
	});

	await test.step('both see what the other does without reloading', async () => {
		await player.goto('/campaigns');
		await player.getByTestId('playing').getByRole('link', { name: campaign }).click();
		await player
			.getByTestId('members')
			.getByRole('link', { name: /Earthquake/ })
			.click();
		const onSheet = player.getByTestId('physical-filled');
		await expect(onSheet).toHaveText(/^3 \//);
		const sheet = player.url();
		await gm.goto(sheet);
		await gm.getByTestId('back-to-campaign').click();
		await expect(gm.getByRole('heading', { name: 'GM screen' })).toBeVisible();
		await accessible(gm);
		await expect(gm.getByTestId('gm-screen')).toContainText(`· player-${suffix}`);
		await expect(gm.getByRole('columnheader', { name: 'Dice pools' })).toBeVisible();
		const count = gm.getByTestId('physical-counter');
		await expect(count).toContainText('3 /');
		const column = gm.getByRole('columnheader').filter({ hasText: 'Perception' });
		const at = await column.evaluate((th) => (th as HTMLTableCellElement).cellIndex);
		const cells = gm.getByTestId('gm-screen').locator('tbody tr').first().locator('th, td');
		await expect(cells.nth(at)).toHaveText(/^\d+$/);
		const more = gm.getByRole('button', { name: /^Add physical damage/ });
		await more.click();
		await more.click();
		await expect(count).toContainText('5 /');
		await expect(onSheet).toHaveText(/^5 \//, { timeout: 15_000 });
		const edge = gm.getByTestId('edge-counter');
		const total = Number((await edge.textContent())!.split('/')[1]?.match(/\d+/)?.[0]);
		await player.getByRole('button', { name: `Edge point ${total}`, exact: true }).click();
		await expect(edge).toContainText(`${total - 1} / ${total}`, { timeout: 15_000 });
		// An open editor keeps up too, so the next purchase is not refused.
		await player.goto(`${sheet}/build`);
		const notice = player.getByText('Changed elsewhere. You now see the latest version.');
		await expect(player.getByTestId('save-state')).toBeVisible();
		await gm.getByRole('button', { name: /^Add stun damage/ }).click();
		await expect(notice).toBeVisible({ timeout: 15_000 });
		// Only the owner gets the list of their other characters, for linking a contact to one.
		for (const [page, lists] of [
			[player, true],
			[gm, false]
		] as const) {
			await page.goto(`${sheet}/build`);
			await page.getByRole('tab', { name: 'Contacts' }).click();
			await page.getByRole('button', { name: /^Umlag/ }).click();
			await expect(page.getByRole('button', { name: 'Remove Umlag' })).toBeVisible();
			const links = page.getByLabel(/linked character$/);
			if (lists) await expect(links).toBeVisible();
			else await expect(links).toHaveCount(0);
		}
	});

	await test.step('the GM keeps a calendar, and the player sees what is shared', async () => {
		const phone = info.project.name === 'phone';
		await gm.goto('/campaigns');
		await gm.getByRole('link', { name: campaign }).click();
		// The same links are on each page of the campaign.
		const pages = gm.getByRole('navigation', { name: 'Pages of this campaign' });
		await pages.getByRole('link', { name: 'Downtime' }).click();
		await expect(gm.getByRole('heading', { name: 'Downtime' })).toBeVisible();
		// The row stays where it is from page to page, and shows the open page on a phone too.
		await expect(pages.getByRole('link', { name: 'Downtime' })).toBeInViewport({ ratio: 1 });
		await expect(pages.getByRole('link')).toHaveText([
			'Campaign',
			'GM screen',
			'Calendar',
			'Contacts',
			'Downtime'
		]);
		await expect(pages.getByRole('link', { name: 'Downtime' })).toHaveAttribute(
			'aria-current',
			'page'
		);
		await pages.getByRole('link', { name: 'Calendar' }).click();
		await expect(gm.getByRole('heading', { name: 'Calendar', exact: true })).toBeVisible();
		await expect(gm.getByTestId('campaign-date')).toHaveText('Saturday, May 1, 2077');
		await player.goto(gm.url());
		await expect(player.getByTestId('campaign-date')).toHaveText('Saturday, May 1, 2077');
		await expect(
			player.getByRole('button', { name: /^Next (day|week)|^Pick|^Add note/ })
		).toHaveCount(0);
		await gm.getByRole('button', { name: 'Next week' }).click();
		await confirm(gm, 'Move on a week');
		await expect(gm.getByTestId('campaign-date')).toHaveText('Saturday, May 8, 2077');
		// Without a connection the page says that it was not saved.
		await gm.route(/\?\/advance$/, (route) => route.abort());
		await gm.getByRole('button', { name: 'Next week' }).click();
		await confirm(gm, 'Move on a week');
		await expect(gm.getByRole('alert')).toHaveText(/^Not saved\. Check your connection/);
		await gm.unroute(/\?\/advance$/);
		await expect(gm.getByTestId('campaign-date')).toHaveText('Saturday, May 8, 2077');
		await gm.getByRole('button', { name: 'Pick a date' }).click();
		await gm.getByLabel('New date in the campaign').fill('2077-05-10');
		await expect(gm.getByRole('radio', { name: /^Only set the date/ })).toBeChecked();
		await accessible(gm);
		await gm.getByRole('button', { name: 'Set date' }).click();
		await expect(gm.getByTestId('campaign-date')).toHaveText('Monday, May 10, 2077');
		await gm.getByRole('button', { name: 'Back a day' }).click();
		await expect(gm.getByTestId('campaign-date')).toHaveText('Sunday, May 9, 2077');
		await expect(gm.getByRole('alert')).toHaveCount(0);

		const write = async (title: string, share: boolean, kind: 'event' | 'note') => {
			const dialog = gm.getByRole('dialog');
			await dialog.getByLabel('Title').fill(title);
			await dialog
				.getByLabel(kind === 'event' ? 'Details' : 'Note', { exact: true })
				.fill(`${title}, 10 pm`);
			if (share) await dialog.getByRole('radio', { name: 'Everyone in the campaign' }).check();
			await accessible(gm);
			await dialog.getByRole('button', { name: `Add ${kind}` }).click();
			await expect(dialog).toHaveCount(0);
		};
		if (phone) {
			await gm.getByRole('button', { name: 'Add event', exact: true }).click();
			await gm.getByRole('dialog').getByLabel('Date', { exact: true }).fill('2077-05-20');
		} else {
			await gm.getByRole('button', { name: 'Add event on May 20, 2077' }).click();
			await expect(gm.getByRole('dialog').getByLabel('Date', { exact: true })).toHaveValue(
				'2077-05-20'
			);
		}
		await gm.getByRole('dialog').getByLabel('Time').fill('22:00');
		await write('Meet the fixer', true, 'event');
		// A second event on the same day, that runs on for two more.
		if (phone) {
			await gm.getByRole('button', { name: 'Add event', exact: true }).click();
			await gm.getByRole('dialog').getByLabel('Date', { exact: true }).fill('2077-05-20');
		} else await gm.getByRole('button', { name: 'Add event on May 20, 2077' }).click();
		await gm.getByRole('dialog').getByLabel('Last day').fill('2077-05-22');
		await write('Lone Star sweep', false, 'event');
		await gm.getByRole('button', { name: 'Add note' }).click();
		await write('Who the traitor is', false, 'note');
		const month = (page: Page) => page.getByTestId(phone ? 'month-list' : 'month');
		await expect(month(gm).getByRole('button', { name: 'Meet the fixer' })).toHaveCount(1);
		await expect(month(gm).getByRole('button', { name: 'Lone Star sweep' })).toHaveCount(
			phone ? 1 : 3
		);
		await expect(gm.getByTestId('undated')).toContainText('Who the traitor is');
		await accessible(gm);

		// The player's open calendar follows by itself.
		await expect(player.getByTestId('campaign-date')).toHaveText('Sunday, May 9, 2077', {
			timeout: 15_000
		});
		await expect(month(player)).toContainText('Meet the fixer', { timeout: 15_000 });
		await expect(player.getByText(/Who the traitor is|Lone Star/)).toHaveCount(0);
		await month(player).getByRole('button', { name: 'Meet the fixer' }).click();
		const details = player.getByRole('dialog');
		await expect(details).toContainText('Thursday, May 20, 2077, 10 PM');
		await expect(details.getByTestId('details')).toHaveText('Meet the fixer, 10 pm');
		await expect(details.getByRole('button', { name: /^Change/ })).toHaveCount(0);
		await accessible(player);
		await player.keyboard.press('Escape');
		await player.getByRole('link', { name: 'Next month' }).click();
		await expect(player.getByRole('heading', { name: 'June 2077' })).toBeVisible();

		// The player shares an event of their own with the GM, who cannot change it.
		await player.getByRole('link', { name: 'Today' }).click();
		// The month that is loading would close a panel opened now.
		await expect(player.getByRole('heading', { name: 'May 2077' })).toBeVisible();
		await player.getByRole('button', { name: 'Add event', exact: true }).click();
		const mine = player.getByRole('dialog');
		await mine.getByLabel('Title').fill('Settle a debt');
		await mine.getByRole('radio', { name: 'Specific people' }).check();
		await mine.getByRole('checkbox', { name: 'GM' }).check();
		await accessible(player);
		await mine.getByRole('button', { name: 'Add event' }).click();
		await expect(mine).toHaveCount(0);
		await month(player).getByRole('button', { name: 'Settle a debt' }).click();
		await expect(mine.getByTestId('sharing')).toHaveText('Shared with GM');
		await player.keyboard.press('Escape');
		await month(gm).getByRole('button', { name: 'Settle a debt' }).click({ timeout: 15_000 });
		await expect(gm.getByTestId('sharing')).toContainText('Shared by ');
		await expect(gm.getByRole('button', { name: 'Change event' })).toHaveCount(0);
		await gm.keyboard.press('Escape');

		// The GM sees the details first, and changes them from there.
		await month(gm).getByRole('button', { name: 'Meet the fixer' }).click();
		await expect(gm.getByTestId('sharing')).toHaveText('Shared with everyone in the campaign');
		await accessible(gm);
		await gm.getByRole('button', { name: 'Change event' }).click();
		await gm.getByLabel('Title').fill('Meet the new fixer');
		await gm.getByRole('button', { name: 'Save event' }).click();
		await expect(gm.getByRole('dialog')).toHaveCount(0);
		await expect(month(gm)).toContainText('Meet the new fixer');

		await gm.getByTestId('undated').getByRole('button', { name: 'Who the traitor is' }).click();
		await gm.getByRole('dialog').getByRole('button', { name: 'Delete note' }).click();
		await confirm(gm, 'Delete note');
		await expect(gm.getByRole('dialog')).toHaveCount(0);
		await expect(gm.getByText('Who the traitor is')).toHaveCount(0);
	});

	await test.step('the player sees who changed it, then leaves', async () => {
		await player.goto('/campaigns');
		await player.getByTestId('playing').getByRole('link', { name: campaign }).click();
		await player
			.getByTestId('members')
			.getByRole('link', { name: /Earthquake/ })
			.click();
		await expect(player.getByTestId('physical-filled')).toHaveText(/^5 \//);
		await player.getByRole('tab', { name: 'History' }).click();
		await expect(player.getByTestId('history')).toContainText(`gm-${suffix}`);
		const sheet = player.url();
		await player.getByTestId('played-in').getByRole('link', { name: campaign }).click();
		await player.getByRole('button', { name: /^Leave with/ }).click();
		await confirm(player, 'Leave');
		await expect(player.getByRole('link', { name: 'Ask to join' })).toBeVisible();
		expect((await gm.goto(sheet))?.status()).toBe(404);
	});

	await test.step('the GM makes it private and deletes it', async () => {
		await gm.goto('/campaigns');
		await gm.getByRole('link', { name: campaign }).click();
		await gm.getByRole('button', { name: 'Settings' }).click();
		const dialog = gm.getByRole('dialog');
		await dialog.getByRole('radio', { name: /^Private/ }).check();
		await dialog.getByRole('button', { name: 'Save settings' }).click();
		await expect(dialog.getByText('Settings saved.')).toBeVisible();
		await accessible(gm);
		await player.goto('/campaigns');
		await expect(player.getByText(campaign)).toHaveCount(0);
		await dialog.getByRole('button', { name: 'Delete campaign' }).click();
		await accessible(gm);
		await confirm(gm, 'Delete campaign');
		await expect(gm).toHaveURL(/\/campaigns$/);
		await expect(gm.getByText(campaign)).toHaveCount(0);
	});
	await Promise.all([admin, gm, player].map((p) => p.context().close()));
});

test('an invite link survives logging in first', async ({ page, browser }, info) => {
	await login(page, ADMIN.username, ADMIN.password);
	const name = `Private ${info.project.name}${info.retry}`;
	await page.goto('/campaigns/new');
	await page.getByLabel('Name', { exact: true }).fill(name);
	await page.getByRole('button', { name: 'Start campaign' }).click();
	const invite = page.getByTestId('invite-url');
	const old = (await invite.textContent())!.trim();
	await page.getByRole('button', { name: 'New link' }).click();
	await confirm(page, 'Make a new link');
	await expect(page.getByText('The old invite link no longer works.')).toBeVisible();
	const link = (await invite.textContent())!.trim();
	expect(link).not.toBe(old);
	const other = await (await browser.newContext(info.project.use)).newPage();
	await other.goto(link);
	await expect(other).toHaveURL(/\/login\?next=/);
	await other.getByLabel('Username').fill(ADMIN.username);
	await other.getByLabel('Password').fill(ADMIN.password);
	await other.getByRole('button', { name: 'Log in' }).click();
	await expect(other.getByRole('heading', { name: `Join ${name}` })).toBeVisible();
	await other.context().close();
});
