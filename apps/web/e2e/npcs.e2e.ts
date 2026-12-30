// SPDX-License-Identifier: GPL-3.0-or-later
// NPCs on the GM screen: adding, copying, showing one to the players and removing them.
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

test('the GM adds NPCs, and players see only the one that is shown', async ({ browser }, info) => {
	test.setTimeout(180_000);
	const suffix = `${info.project.name}${info.retry}${info.repeatEachIndex}`;
	const campaign = `Ambush ${suffix}`;
	const password = 'campaign-password';
	const context = () => browser.newContext(info.project.use);
	const admin = await (await context()).newPage();
	await login(admin, ADMIN.username, ADMIN.password);
	for (const username of [`npc-gm-${suffix}`, `npc-player-${suffix}`]) {
		const added = await admin.request.post('/admin/users?/create', {
			headers: { origin: new URL(admin.url()).origin },
			form: { username, password, role: 'user' }
		});
		expect(await added.text()).toContain('admin.user.create');
	}
	const [gm, player] = [await (await context()).newPage(), await (await context()).newPage()];
	for (const p of [gm, player]) p.setDefaultTimeout(20_000);
	await login(gm, `npc-gm-${suffix}`, password);
	await gm.goto('/campaigns/new');
	await gm.getByLabel('Name', { exact: true }).fill(campaign);
	await gm.getByRole('button', { name: 'Start campaign' }).click();
	const invite = (await gm.getByTestId('invite-url').textContent())!.trim();
	const home = gm.url();

	await login(player, `npc-player-${suffix}`, password);
	await player.goto('/characters');
	await importFiles(player, join(CHARACTERS_DIR, 'Munin_Career.chum5'));
	await expect(player.getByTestId('import-results')).toContainText('Imported', { timeout: 60_000 });
	await player.goto(new URL(invite).pathname);
	await player.getByRole('button', { name: 'Continue' }).click();
	await player.getByRole('button', { name: /^Join/ }).click();
	await expect(player.getByTestId('members')).toBeVisible();

	const rows = gm.getByTestId('gm-npcs').locator('tbody tr');
	const panel = gm.getByRole('dialog');
	const name = 'Gentle Earthquake';
	await test.step('the GM imports one and adds another', async () => {
		await gm.goto(`${home}/gm`);
		await gm.getByRole('button', { name: 'Add NPCs' }).click();
		await accessible(gm);
		await panel.getByRole('radio', { name: /import from Chummer/ }).check();
		await panel
			.getByLabel('.chum5 or .chum5lz files')
			.setInputFiles(join(CHARACTERS_DIR, `${name}.chum5`));
		await panel.getByRole('button', { name: 'Import', exact: true }).click();
		await expect(gm.getByText('Imported 1 NPC.')).toBeVisible({ timeout: 60_000 });
		await expect(panel).toHaveCount(0);
		await expect(rows).toHaveCount(1);
		await gm.getByRole('button', { name: /^Add physical damage, Gentle/ }).click();
		await expect(rows.first().getByTestId('physical-counter')).toContainText(/1 \//);
		await gm.getByRole('button', { name: `Copy ${name}` }).click();
		await expect(rows).toHaveCount(2);
		await expect(rows.nth(1)).toContainText(`${name} 2`);
		await expect(rows.nth(1).getByTestId('physical-counter')).toContainText(/0 \//);
		await accessible(gm);
	});

	await test.step('a player sees one once it is shown', async () => {
		await expect(player.getByTestId('members')).toBeVisible();
		await expect(player.getByTestId('npcs')).toHaveCount(0);
		await gm.getByRole('button', { name: `Show ${name} to players`, exact: true }).click();
		await confirm(gm, 'Show');
		await expect(rows.first()).toContainText('Players see it');
		// The open page shows it by itself.
		const shown = player.getByTestId('npcs');
		await expect(shown.getByRole('listitem')).toHaveCount(1, { timeout: 15_000 });
		// Only the name, after the initial or portrait.
		await expect(shown.getByRole('listitem')).toHaveText(/^\s*G?\s*Gentle Earthquake\s*$/);
		await expect(shown.getByRole('link')).toHaveCount(0);
		await accessible(player);
		await gm.getByRole('button', { name: `Hide ${name} from players`, exact: true }).click();
		await expect(shown).toHaveCount(0, { timeout: 15_000 });
	});

	await test.step('the GM opens the sheet, and builds a new one', async () => {
		await rows.first().getByRole('link', { name }).click();
		await expect(gm.getByTestId('played-in')).toHaveText(`NPC in ${campaign}`);
		await gm.getByTestId('back-to-campaign').click();
		await gm.getByRole('button', { name: 'Add NPCs' }).click();
		await panel.getByRole('radio', { name: /build a new one/ }).check();
		await panel.getByLabel('Name', { exact: true }).fill('Mr. Johnson');
		await panel.getByRole('button', { name: 'Start building' }).click();
		await expect(gm).toHaveURL(/\/build/);
		await expect(gm.getByTestId('save-state')).toBeVisible();
		await gm.goto('/characters');
		await expect(gm.getByTestId('npc-campaigns')).toContainText(`${campaign} (3)`);
	});

	await test.step('the GM types in stats instead of a sheet', async () => {
		await gm.goto(`${home}/gm`);
		await gm.getByRole('button', { name: 'Add NPCs' }).click();
		await expect(panel.getByRole('radio', { name: /^Typed-in stats/ })).toBeChecked();
		await panel.getByLabel('Name', { exact: true }).fill('Aztech Guard');
		await panel.getByLabel('How many').fill('2');
		await panel.getByLabel('REA', { exact: true }).fill('4');
		await panel.getByLabel('INT', { exact: true }).fill('3');
		// The empty field shows what counts.
		await expect(panel.getByLabel('Initiative', { exact: true })).toHaveAttribute(
			'placeholder',
			'7'
		);
		await panel.getByLabel('Physical boxes').fill('10');
		await panel.getByLabel('Armor', { exact: true }).fill('12');
		await panel.getByLabel('Weapon', { exact: true }).fill('Ares Predator V');
		await panel.getByLabel('Dice', { exact: true }).fill('9');
		await panel.getByLabel('Accuracy').fill('5');
		await panel.getByLabel('Damage', { exact: true }).fill('8P');
		await panel.getByLabel('AP', { exact: true }).fill('-1');
		await accessible(gm);
		await panel.getByRole('button', { name: 'Add', exact: true }).click();
		await expect(gm.getByText('Added Aztech Guard, Aztech Guard 2.')).toBeVisible();
		await expect(rows).toHaveCount(5);
		await expect(rows.first()).toContainText('7 + 1d6');
		await expect(rows.first().getByTestId('gm-weapon')).toHaveText(
			/Ares Predator V:\s+9 dice, accuracy 5, 8P, AP -1/
		);
		await accessible(gm);

		// The GM attacks with it, with a called shot at medium range.
		await gm
			.getByRole('button', { name: /^Attack with Ares Predator V: .*, Aztech Guard$/ })
			.click();
		const roller = gm.getByTestId('dice-roller');
		await roller.getByLabel('Range').selectOption('Medium');
		await roller.getByRole('button', { name: /^Called shot, vitals/ }).click();
		await expect(roller.getByTestId('dice-parts')).toContainText(/Dice to roll\s*4/);
		await accessible(gm);
		await roller.getByRole('button', { name: 'Roll', exact: true }).click();
		await expect(roller.getByRole('list', { name: 'Dice' }).getByRole('listitem')).toHaveCount(4);
		await expect(roller.getByTestId('attack-result')).toHaveText('Damage 10P plus net hits, AP -1');
		await gm.keyboard.press('Escape');
		await expect(panel).toHaveCount(0);

		// A full sheet attacks with its own weapons, and can spend its Edge.
		const full = rows.filter({ hasText: name }).first();
		const edge = full.getByTestId('edge-counter');
		const [left] = (await edge.innerText()).match(/\d+/)!.map(Number);
		await full.getByText(/^Weapons \(\d+\)/).click();
		await full
			.getByRole('button', { name: /^Attack with / })
			.first()
			.click();
		await roller.getByLabel(/Push the limit/).check();
		await roller.getByRole('button', { name: 'Roll', exact: true }).click();
		await expect(roller.getByTestId('dice-result')).toHaveText(/limit ignored/);
		await gm.keyboard.press('Escape');
		await expect(edge).toContainText(new RegExp(`${left - 1} /`));
		await rows.first().getByRole('link', { name: 'Aztech Guard' }).click();
		await panel.getByLabel('Initiative', { exact: true }).fill('11');
		await panel.getByRole('button', { name: 'Save stats' }).click();
		await expect(rows.first()).toContainText('11 + 1d6');
		for (const guard of ['Aztech Guard 2', 'Aztech Guard']) {
			await gm.getByRole('button', { name: `Remove ${guard}`, exact: true }).click();
			await panel.getByRole('button', { name: 'Delete' }).click();
			await expect(panel).toHaveCount(0);
		}
		await expect(rows).toHaveCount(3);
	});

	await test.step('the GM removes them', async () => {
		await gm.goto(`${home}/gm`);
		await gm.getByRole('button', { name: `Remove ${name} 2` }).click();
		await panel.getByRole('button', { name: 'Delete' }).click();
		await expect(rows).toHaveCount(2);
		await gm.getByRole('button', { name: `Remove ${name}`, exact: true }).click();
		await panel.getByRole('button', { name: 'Keep the sheet' }).click();
		await expect(rows).toHaveCount(1);
		// Closing the panel goes back a step in the history, which would stop the next page from loading.
		await expect(gm.getByRole('dialog')).toHaveCount(0);
		await gm.waitForFunction(() => !JSON.stringify(history.state).includes('panel'));
		await gm.goto('/characters');
		await expect(gm.getByTestId('character-list')).toContainText(name);
	});

	await test.step('the GM copies the sheet they kept back in', async () => {
		await gm.goto(`${home}/gm`);
		await gm.getByRole('button', { name: 'Add NPCs' }).click();
		await panel.getByRole('radio', { name: /Copy a character or NPC/ }).check();
		const source = panel.getByRole('combobox', { name: 'Character' });
		await expect(source.locator('option:checked')).toContainText(name);
		await panel.getByRole('button', { name: 'Add', exact: true }).click();
		await expect(panel).toHaveCount(0);
		await expect(rows).toHaveCount(2);
		await expect(rows.filter({ hasText: name })).toHaveCount(1);
	});
});
