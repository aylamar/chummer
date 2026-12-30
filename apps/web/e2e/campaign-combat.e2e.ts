// SPDX-License-Identifier: GPL-3.0-or-later
// The initiative tracker: a GM runs a fight on the GM screen, and a second screen keeps up.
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

test('the GM runs a fight', async ({ browser }, info) => {
	test.setTimeout(120_000);
	const context = await browser.newContext(info.project.use);
	context.setDefaultTimeout(15_000);
	const gm = await context.newPage();
	await login(gm, ADMIN.username, ADMIN.password);
	await gm.goto('/characters');
	await importFiles(gm, join(CHARACTERS_DIR, 'Munin_Career.chum5'));
	await expect(gm.getByTestId('import-results')).toContainText('Imported', { timeout: 60_000 });
	await gm.getByTestId('import-results').getByRole('link').first().click();
	const name = (await gm.getByTestId('character-name').textContent())!.trim();
	const character = new URL(gm.url()).pathname.split('/').at(-1)!;
	await gm.goto('/campaigns/new');
	await gm
		.getByLabel('Name', { exact: true })
		.fill(`Fight ${info.project.name}${info.retry}${info.repeatEachIndex}`);
	await gm.getByRole('button', { name: 'Start campaign' }).click();
	const invite = (await gm.getByTestId('invite-url').textContent())!.trim();
	const home = new URL(gm.url()).pathname;
	await gm.goto(new URL(invite).pathname);
	await gm.getByRole('combobox').selectOption(character);
	await gm.getByRole('button', { name: 'Continue' }).click();
	await gm.getByRole('button', { name: /^Join/ }).click();
	await gm.goto(`${home}/gm`);
	const other = await context.newPage();
	await other.goto(`${home}/gm`);

	await test.step('the GM counts the Overwatch Score', async () => {
		const counter = gm.getByTestId('overwatch-counter');
		await gm.getByRole('button', { name: `Raise the Overwatch Score, ${name}` }).click();
		await expect(counter).toContainText('1 / 40');
		await gm.getByRole('button', { name: /^15 min: / }).click();
		await expect(counter).toContainText(/Rolled \d \+ \d: \d+ more/);
		const more = Number((await counter.innerText()).match(/: (\d+) more/)![1]);
		await expect(counter).toContainText(`${1 + more} / 40`);
	});

	const dialog = gm.getByRole('dialog');
	await gm.getByRole('button', { name: 'Add NPCs' }).click();
	await dialog.getByLabel('Name', { exact: true }).fill('Guard');
	await dialog.getByLabel('Initiative', { exact: true }).fill('7');
	await dialog.getByLabel('Physical boxes').fill('10');
	await dialog.getByRole('button', { name: 'Add', exact: true }).click();
	await expect(dialog).toHaveCount(0);
	await gm.getByRole('button', { name: 'Start a combat' }).click();
	await expect(dialog.getByRole('checkbox', { name })).toBeChecked();
	await expect(dialog.getByRole('checkbox', { name: 'Guard' })).not.toBeChecked();
	await dialog.getByRole('checkbox', { name: 'Guard' }).check();
	await accessible(gm);
	await dialog.getByRole('button', { name: 'Start combat' }).click();
	await expect(dialog).toHaveCount(0);
	const status = gm.getByTestId('combat-status');
	await expect(status).toHaveText('2 still to roll initiative');
	await expect(gm.getByRole('button', { name: 'Start turn 1' })).toBeDisabled();
	const kind = gm.getByLabel(`Initiative used by ${name}`);
	const munin = gm.getByTestId('fighter').filter({ hasText: name });
	await expect(gm.getByLabel('Initiative used by Guard')).toHaveCount(0);
	await kind.selectOption('Astral');
	await expect(munin).toContainText('4 + 3d6');
	await kind.selectOption('Physical');
	await expect(munin).toContainText('4 + 1d6');
	await gm.getByLabel(`Initiative rolled by ${name}`).fill('24');
	await gm.getByRole('button', { name: `Set score of ${name}` }).click();
	await expect(status).toHaveText('1 still to roll initiative');
	await gm.getByRole('button', { name: 'Roll for Guard' }).click();
	await gm.getByRole('button', { name: 'Start turn 1' }).click();
	await expect(status).toHaveText(`${name} is acting`);
	await accessible(gm);

	await test.step('going into VR mid-fight, with dice the player rolled', async () => {
		await kind.selectOption('Matrix, hot sim');
		await expect(munin).toContainText('8 + 4d6');
		await expect(gm.getByText('If the player rolls instead')).toBeVisible();
		await gm.getByLabel(`New score for ${name}`).fill('30');
		await gm.getByRole('button', { name: `Set score of ${name}` }).click();
		await expect(munin.getByTestId('score')).toHaveText('30');
		await kind.selectOption('Physical');
		await expect(munin).toContainText('4 + 1d6');
		await gm.getByLabel(`New score for ${name}`).fill('24');
		await gm.getByRole('button', { name: `Set score of ${name}` }).click();
		await expect(munin.getByTestId('score')).toHaveText('24');
	});

	await test.step('wounds and interrupts change the score', async () => {
		const score = gm.getByTestId('fighter').filter({ hasText: name }).getByTestId('score');
		await gm.getByRole('button', { name: `-5 for ${name}` }).click();
		await expect(score).toHaveText('19');
		const more = gm.getByRole('button', { name: `Add physical damage, ${name}` });
		// High Pain Tolerance puts the first wound off by a box.
		for (let i = 0; i < 4; i++) await more.click();
		await expect(score).toHaveText('18');
	});

	await gm.getByRole('button', { name: 'Next: Guard' }).click();
	await expect(status).toHaveText('Guard is acting');
	await gm.getByRole('button', { name: `Next pass: ${name}` }).click();
	await expect(gm.getByRole('heading', { name: 'Combat turn 1, pass 2' })).toBeVisible();
	await expect(other.getByTestId('combat-status')).toHaveText(`${name} is acting`, {
		timeout: 15_000
	});
	await gm.getByRole('button', { name: 'Back', exact: true }).click();
	await expect(status).toHaveText('Guard is acting');
	await gm.getByRole('button', { name: 'Add fighters' }).click();
	await dialog.getByLabel('Name').fill('Drone');
	await dialog.getByLabel('Initiative', { exact: true }).fill('7');
	await dialog.getByRole('button', { name: 'Add to the fight' }).click();
	await expect(gm.getByTestId('fighter')).toHaveCount(3);
	await test.step('an NPC that is knocked out is passed over', async () => {
		const more = gm.getByRole('button', { name: 'Add physical damage, Guard' });
		for (let i = 0; i < 10; i++) await more.click();
		await expect(gm.getByTestId('fighter').filter({ hasText: 'Guard' })).toContainText('Down');
	});
	await test.step('players see the order without hidden NPCs, on its own page and the sheet', async () => {
		const wait = { timeout: 15_000 };
		await other.goto(home);
		const turns = other.getByTestId('turn-order');
		await expect(turns.getByTestId('turn')).toHaveCount(1);
		await expect(turns).toContainText(`Your turn: ${name}`);
		await expect(turns).not.toContainText('Guard');
		await gm
			.getByTestId('fighter')
			.filter({ hasText: 'Drone' })
			.getByRole('button', { name: 'Show Drone to players' })
			.click();
		await confirm(gm, 'Show');
		await expect(turns.getByTestId('turn')).toHaveCount(2, wait);
		await accessible(other);
		await other.goto(`/characters/${character}`);
		await expect(other.getByTestId('turn-line')).toContainText('It’s your turn');
		await accessible(other);
		await gm.getByRole('button', { name: 'Act now: Drone' }).click();
		await expect(other.getByTestId('turn-line')).toContainText('Drone is acting', wait);
	});
	await gm.getByRole('button', { name: 'End combat' }).click();
	await confirm(gm, 'End combat');
	await expect(gm.getByRole('button', { name: 'Start a combat' })).toBeVisible();
	await context.close();
});

test('an admin sees no hidden NPCs until they ask for spoilers', async ({ browser }, info) => {
	test.setTimeout(90_000);
	const newPage = async () => {
		const context = await browser.newContext(info.project.use);
		context.setDefaultTimeout(15_000);
		return context.newPage();
	};
	const tag = `${info.project.name}${info.retry}${info.repeatEachIndex}`;
	const password = 'campaign-password';
	const first = await newPage();
	await login(first, ADMIN.username, ADMIN.password);
	// An admin of its own: the setting would get in the way of other tests.
	for (const [username, role] of [
		[`fight-gm-${tag}`, 'user'],
		[`fight-admin-${tag}`, 'admin']
	]) {
		const added = await first.request.post('/admin/users?/create', {
			headers: { origin: new URL(first.url()).origin },
			form: { username, password, role }
		});
		expect(await added.text()).toContain('admin.user.create');
	}
	const [gm, admin] = [await newPage(), await newPage()];
	await login(gm, `fight-gm-${tag}`, password);
	await gm.goto('/campaigns/new');
	await gm.getByLabel('Name', { exact: true }).fill(`Ambush ${tag}`);
	await gm.getByRole('button', { name: 'Start campaign' }).click();
	await expect(gm.getByTestId('invite-url')).toBeVisible();
	const screen = `${new URL(gm.url()).pathname}/gm`;
	await gm.goto(screen);
	await gm.getByRole('button', { name: 'Start a combat' }).click();
	await gm.getByRole('dialog').getByLabel('Name').fill('Sniper');
	await gm.getByRole('dialog').getByLabel('Initiative', { exact: true }).fill('9');
	await gm.getByRole('button', { name: 'Start combat' }).click();
	await expect(gm.getByTestId('fighter')).toHaveCount(1);

	await login(admin, `fight-admin-${tag}`, password);
	await admin.goto(screen);
	await expect(admin.getByTestId('spoiler-free')).toBeVisible();
	await expect(admin.getByText('Sniper')).toHaveCount(0);
	await expect(admin.getByTestId('npcs')).toHaveCount(0);
	await accessible(admin);
	await admin.goto(screen.replace(/gm$/, 'calendar'));
	await expect(admin.getByTestId('spoiler-free')).toContainText('private events');
	await accessible(admin);
	await admin.goto('/admin/characters');
	await expect(admin.getByTestId('spoiler-free')).toBeVisible();
	await admin.getByTestId('spoiler-free').getByRole('link').click();
	await admin.getByRole('button', { name: 'Show spoilers' }).click();
	await expect(admin.getByTestId('spoilers')).toContainText('Shown');
	await accessible(admin);
	await admin.goto(screen);
	await expect(admin.getByTestId('fighter')).toContainText('Sniper');
	await expect(admin.getByTestId('npcs')).toBeVisible();
	await expect(admin.getByTestId('spoiler-free')).toHaveCount(0);
	await admin.goto('/account');
	await admin.getByRole('button', { name: 'Hide spoilers' }).click();
	await expect(admin.getByTestId('spoilers')).toContainText('Off');
	for (const p of [first, gm, admin]) await p.context().close();
});
