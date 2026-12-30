// SPDX-License-Identifier: GPL-3.0-or-later
// Contacts of a campaign: the GM adds one, a player puts it on a sheet, and it follows the GM's changes.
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

test('the GM changes a contact once and it changes for the players', async ({ browser }, info) => {
	test.setTimeout(180_000);
	const suffix = `${info.project.name}${info.retry}${info.repeatEachIndex}`;
	const password = 'campaign-password';
	const context = () => browser.newContext(info.project.use);
	const admin = await (await context()).newPage();
	await login(admin, ADMIN.username, ADMIN.password);
	for (const username of [`contact-gm-${suffix}`, `contact-player-${suffix}`]) {
		const added = await admin.request.post('/admin/users?/create', {
			headers: { origin: new URL(admin.url()).origin },
			form: { username, password, role: 'user' }
		});
		expect(await added.text()).toContain('admin.user.create');
	}
	const [gm, player] = [await (await context()).newPage(), await (await context()).newPage()];
	for (const p of [gm, player]) p.setDefaultTimeout(20_000);
	await login(gm, `contact-gm-${suffix}`, password);
	await gm.goto('/campaigns/new');
	await gm.getByLabel('Name', { exact: true }).fill(`Rain City ${suffix}`);
	await gm.getByRole('button', { name: 'Start campaign' }).click();
	const invite = (await gm.getByTestId('invite-url').textContent())!.trim();
	await login(player, `contact-player-${suffix}`, password);
	await player.goto('/characters');
	await importFiles(player, join(CHARACTERS_DIR, 'Munin_Career.chum5'));
	await expect(player.getByTestId('import-results')).toContainText('Imported', { timeout: 60_000 });
	await player.goto(new URL(invite).pathname);
	await player.getByRole('button', { name: 'Continue' }).click();
	await player.getByRole('button', { name: /^Join/ }).click();
	await expect(player.getByTestId('members')).toBeVisible();

	const list = (page: Page) => page.getByTestId('campaign-contacts');
	const panel = (page: Page) => page.getByRole('dialog');
	await test.step('the GM adds a contact', async () => {
		await gm.getByRole('link', { name: 'Contacts', exact: true }).click();
		await expect(list(gm)).toContainText('No contacts yet');
		await gm.getByRole('button', { name: 'Add contact' }).click();
		await panel(gm).getByLabel('Name', { exact: true }).fill('Dr. Okafor');
		await panel(gm).getByLabel('Role').fill('Street doc');
		await panel(gm).getByLabel('Location').fill('Touristville');
		await panel(gm).getByLabel('Connection').fill('4');
		await panel(gm).getByLabel('What players see').fill('No questions asked.');
		await panel(gm).getByLabel('Your notes').fill('Sells organs.');
		await accessible(gm);
		if (info.project.name === 'phone') await expectNoZoom(gm);
		await panel(gm).getByRole('button', { name: 'Add contact' }).click();
		await expect(panel(gm)).toHaveCount(0);
		await expect(list(gm)).toContainText('Street doc · Touristville · Connection 4');
		await accessible(gm);
	});

	await test.step('the player puts it on their sheet from the editor', async () => {
		const sheet = await player
			.getByTestId('members')
			.getByRole('link')
			.first()
			.getAttribute('href');
		await player.goto(`${sheet}/career?tab=contacts`);
		await player.getByRole('link', { name: 'From the campaign' }).click();
		await list(player)
			.getByRole('button', { name: /Dr\. Okafor/ })
			.click();
		await expect(panel(player)).toContainText('No questions asked.');
		await expect(panel(player)).not.toContainText('Sells organs.');
		await panel(player).getByLabel('Loyalty').fill('3');
		await accessible(player);
		await panel(player).getByRole('button', { name: 'Add to the sheet' }).click();
		await expect(panel(player)).toContainText('Dr. Okafor is now a contact of');
		await expect(panel(player).getByTestId('holders')).toContainText('Loyalty 3');
		await player.goto(`${sheet}/career?tab=contacts`);
		const row = player.getByTestId('contact-editor').getByRole('listitem');
		await row.filter({ hasText: 'Dr. Okafor' }).getByRole('button').first().click();
		await expect(player.getByTestId('from-campaign')).toContainText('No questions asked.');
		await expect(player.getByRole('group', { name: 'Dr. Okafor loyalty' })).toBeVisible();
		await expect(player.getByRole('group', { name: 'Dr. Okafor connection' })).toHaveCount(0);
		await accessible(player);
	});

	await test.step('a change by the GM shows on the open sheet', async () => {
		await list(gm)
			.getByRole('button', { name: /Dr\. Okafor/ })
			.click();
		await expect(panel(gm).getByTestId('holders')).toContainText('Loyalty 3', { timeout: 15_000 });
		await panel(gm).getByRole('button', { name: 'Change contact' }).click();
		await panel(gm).getByLabel('Location').fill('Puyallup');
		await panel(gm).getByLabel('Connection').fill('5');
		await panel(gm).getByRole('button', { name: 'Save contact' }).click();
		await expect(panel(gm)).toContainText('Puyallup · Connection 5');
		await expect(player.getByTestId('contact-editor')).toContainText(
			'Street doc · Puyallup · Connection 5 · Loyalty 3',
			{ timeout: 15_000 }
		);
	});

	await test.step('the GM deletes it, and the player keeps theirs', async () => {
		await panel(gm).getByRole('button', { name: 'Delete contact' }).click();
		await confirm(gm, 'Delete contact');
		await expect(panel(gm)).toHaveCount(0);
		await expect(list(gm)).toContainText('No contacts yet');
		await player.reload();
		await expect(player.getByTestId('contact-editor')).toContainText('Dr. Okafor');
	});
});
