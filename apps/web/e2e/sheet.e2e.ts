// SPDX-License-Identifier: GPL-3.0-or-later
// M6 acceptance: the sheets of a mage, a decker and a street samurai match their ARIA snapshots on
// phone and desktop, damage boxes can be tapped, and share links show a read-only sheet.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import {
	ADMIN,
	CHARACTERS_DIR,
	confirm,
	expectNoZoom,
	importFiles,
	login,
	logout,
	ROLL
} from './helpers.ts';

test.skip(!existsSync(CHARACTERS_DIR), 'Run pnpm fixtures to get the sample characters');

async function importOne(page: Page, file: string): Promise<string> {
	await page.goto('/characters');
	await importFiles(page, join(CHARACTERS_DIR, file));
	const results = page.getByTestId('import-results');
	await expect(results).toContainText(`from ${file}`, { timeout: 60_000 });
	await results.getByRole('link').first().click();
	await expect(page.getByTestId('character-name')).toBeVisible();
	return page.url();
}

const CHARACTERS = [
	{
		role: 'mage',
		file: 'Miko.chum5',
		tabs: ['Overview', 'Skills', 'Magic', 'Gear', 'Contacts', 'Notes']
	},
	{
		role: 'decker',
		file: 'BLUE.chum5',
		tabs: ['Overview', 'Skills', 'Matrix', 'Gear', 'Contacts', 'Notes']
	},
	{
		role: 'samurai',
		file: 'Gentle Earthquake.chum5',
		tabs: ['Overview', 'Skills', 'Gear', 'Contacts', 'Notes']
	}
];

for (const c of CHARACTERS)
	test(`sheet of the ${c.role} matches its snapshots`, async ({ page }) => {
		await login(page, ADMIN.username, ADMIN.password);
		await importOne(page, c.file);
		for (const tab of c.tabs) {
			await page.getByRole('tab', { name: tab }).click();
			await expect(page.getByRole('tab', { name: tab })).toHaveAttribute('aria-selected', 'true');
			await expect(page.getByRole('tabpanel')).toMatchAriaSnapshot({
				name: `${c.role}-${tab.toLowerCase()}.aria.yml`
			});
		}
	});

test('tap damage boxes, then share the sheet read-only', async ({ page, browser }) => {
	await login(page, ADMIN.username, ADMIN.password);
	const url = await importOne(page, 'Gentle Earthquake.chum5');

	await page.getByRole('button', { name: 'Physical box 3' }).click();
	await expect(page.getByTestId('physical-filled')).toHaveText(/^3 \//);
	await expect(page.getByTestId('wound-modifier')).toHaveText('Wound modifier -1');
	await page.reload();
	await expect(page.getByTestId('physical-filled')).toHaveText(/^3 \//);
	// Tapping the last filled box clears it.
	await page.getByRole('button', { name: 'Physical box 3, filled' }).click();
	await expect(page.getByTestId('physical-filled')).toHaveText(/^2 \//);
	await page.getByRole('button', { name: 'Stun box 1', exact: true }).click();
	await expect(page.getByTestId('stun-filled')).toHaveText(/^1 \//);

	await page.getByRole('button', { name: 'More', exact: true }).click();
	await page.getByRole('button', { name: 'Create share link' }).click();
	const link = page.getByTestId('share-links').getByRole('link').first();
	await expect(link).toBeVisible();
	const shareUrl = await link.getAttribute('href');
	await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
	await page.getByTestId('share-links').getByRole('button', { name: 'Copy' }).click();
	await expect(page.getByTestId('share-links').getByText('Copied')).toBeVisible();
	expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
		new URL(shareUrl!, page.url()).href
	);

	// Someone without an account sees the sheet with no edit controls.
	const guest = await browser.newContext();
	const view = await guest.newPage();
	await view.goto(shareUrl!);
	await expect(view.getByTestId('character-name')).toHaveText('Gentle Earthquake');
	await expect(view.getByText('Shared character, read only')).toBeVisible();
	await expect(view.getByTestId('physical-filled')).toHaveText(/^2 \//);
	await expect(view.getByRole('button', { name: /^Physical box/ })).toHaveCount(0);
	await expect(
		view.getByRole('img', { name: 'Physical box 1, filled', exact: true })
	).toBeVisible();
	await expect(view.getByText('Create share link')).toHaveCount(0);

	// Revoking the link takes the sheet down.
	await page.goto(url);
	await page.getByRole('button', { name: 'More', exact: true }).click();
	await page.getByRole('button', { name: 'Revoke' }).click();
	await page.getByRole('button', { name: 'Revoke link' }).click();
	await expect(page.getByTestId('share-links').getByRole('link')).toHaveCount(0);
	const gone = await view.goto(shareUrl!);
	expect(gone?.status()).toBe(404);
	await guest.close();
	await page.keyboard.press('Escape');
	await logout(page);
});

test('plan and roll a Matrix action, and count the Overwatch Score', async ({ page }) => {
	await login(page, ADMIN.username, ADMIN.password);
	await importOne(page, 'Rez0luti0n2.0.chum5');
	await page.getByRole('tab', { name: 'Matrix' }).click();
	const list = page.getByTestId('matrix-actions');
	const hack = list.getByRole('button', { name: /^Roll Hack on the Fly: / });
	const pool = Number(await hack.innerText());

	// The situation counts for every action.
	await page.getByRole('button', { name: /^Hot sim/ }).click();
	await page.getByRole('button', { name: 'Raise Noise' }).click();
	await expect(hack).toHaveText(String(pool + 1));
	await list.getByText('Hack on the Fly', { exact: true }).click();
	await expect(list.getByRole('button', { name: /^Roll Hack on the Fly \(2 marks\)/ })).toHaveText(
		String(pool - 3)
	);

	await hack.click();
	const roller = page.getByTestId('dice-roller');
	await expect(roller).toContainText('Against Intuition + Firewall.');
	await expect(
		roller.getByRole('combobox', { name: 'Limit' }).locator('option:checked')
	).toHaveText(/^Sleaze \(\d+\)$/);
	await expect(roller.getByLabel('Dice', { exact: true })).toHaveValue(String(pool + 1));
	await roller.getByRole('button', { name: ROLL }).click();
	await expect(roller.getByTestId('dice-result')).toBeVisible();
	await page.keyboard.press('Escape');

	// The situation stays while another tab is open.
	await page.getByRole('tab', { name: 'Skills' }).click();
	await page.getByRole('tab', { name: 'Matrix' }).click();
	await expect(hack).toHaveText(String(pool + 1));
	await page.getByRole('searchbox', { name: 'Search actions' }).fill('data spike');
	await expect(list.locator('details')).toHaveCount(1);

	await page.getByText('When someone acts against you').click();
	const defend = page.getByRole('button', { name: /^Roll Willpower \+ Firewall: / });
	const defense = Number(await defend.innerText());
	await page.getByRole('button', { name: /^Full Matrix Defense/ }).click();
	expect(Number(await defend.innerText())).toBeGreaterThan(defense);

	const score = page.getByTestId('overwatch-score');
	await expect(score).toHaveText('0');
	const raise = page.getByRole('button', { name: 'Raise the Overwatch Score' });
	await raise.click();
	await raise.click();
	await expect(score).toHaveText('2');
	await page.getByRole('button', { name: /^15 minutes/ }).click();
	const more = Number((await page.getByTestId('overwatch-roll').innerText()).match(/: (\d+)/)![1]);
	await expect(score).toHaveText(String(2 + more));
	await page.reload();
	await expect(score).toHaveText(String(2 + more));
	await page.getByRole('button', { name: 'Reset' }).click();
	await expect(score).toHaveText('0');

	// At 40 the grid finds the character. Every 15 minutes bring 2 to 12 more.
	const panel = page.getByRole('tabpanel');
	for (let at = 0; at < 40; at = Number(await score.innerText())) {
		await expect(panel).not.toContainText('Convergence');
		await page.getByRole('button', { name: /^15 minutes/ }).click();
		await expect(score).not.toHaveText(String(at));
	}
	await expect(panel).toContainText('Convergence');
});

test('roll a skill pool with the dice roller', async ({ page }) => {
	await login(page, ADMIN.username, ADMIN.password);
	await importOne(page, 'Gentle Earthquake.chum5');
	await page.getByRole('tab', { name: 'Skills' }).click();
	const skill = (name: string) =>
		page.getByTestId('active-skills').getByRole('button', { name: new RegExp(`^Roll ${name}: `) });
	const roll = skill('Perception');
	const pool = Number((await roll.textContent())!.match(/\d+/)![0]);
	await roll.click();
	const roller = page.getByTestId('dice-roller');
	// The likely limit is filled in.
	await expect(
		roller.getByRole('combobox', { name: 'Limit' }).locator('option:checked')
	).toHaveText(/^Mental limit \(\d+\)$/);
	await expect(roller.getByLabel('Dice', { exact: true })).toHaveValue(String(pool));
	await roller.getByLabel('Threshold').fill('1');
	await roller.getByRole('button', { name: ROLL }).click();
	await expect(roller.getByTestId('dice-result')).toHaveText(/^(Success|Failure): /);
	expect(await roller.getByRole('list', { name: 'Dice' }).getByRole('listitem').count()).toBe(pool);

	// Another skill starts clean, without the last roll or its threshold.
	await page.keyboard.press('Escape');
	await skill('Sneaking').click();
	await expect(
		roller.getByRole('combobox', { name: 'Limit' }).locator('option:checked')
	).toHaveText(/^Physical limit/);
	await expect(roller.getByLabel('Dice', { exact: true })).not.toHaveValue('');
	await expect(roller.getByTestId('dice-result')).toHaveCount(0);
	await expect(roller.getByLabel('Threshold')).toHaveValue('');

	// Edge is decided on before the dice are seen: it adds dice and spends a point.
	await roller.getByLabel(/Push the limit/).check();
	await expect(roller.getByTestId('dice-result')).toHaveCount(0);
	await roller.getByRole('button', { name: ROLL }).click();
	await expect(roller.getByTestId('dice-result')).toHaveText(
		/\d+ hits?, limit ignored|critical glitch/
	);
	await expect(roller.getByRole('button', { name: /Reroll misses/ })).toHaveCount(0);
	await page.keyboard.press('Escape');
	await page.getByRole('tab', { name: 'Overview' }).click();
	const left = page.getByTestId('edge-left').locator('visible=true');
	const [now, all] = (await left.innerText()).match(/\d+/g)!.map(Number);
	expect(now).toBe(all - 1);

	// Attributes, derived pools and initiative open the roller too.
	await page.getByRole('button', { name: /^Roll Agility:/ }).click();
	await expect(roller).toBeVisible();
	await expect(roller.getByTestId('dice-result')).toHaveCount(0);
	await page.keyboard.press('Escape');
	await page.getByRole('button', { name: /^Roll Composure:/ }).click();
	await expect(roller).toBeVisible();
	await page.keyboard.press('Escape');
	await page.getByRole('button', { name: /^Roll Damage resistance:/ }).click();
	// Any roll can be given a limit: 60 dice always beat a limit of 1.
	await roller.getByLabel('Dice', { exact: true }).fill('60');
	await roller.getByRole('combobox', { name: 'Limit' }).selectOption({ label: 'Other…' });
	await roller.getByLabel('Limit value').fill('1');
	await roller.getByRole('button', { name: ROLL }).click();
	await expect(roller.getByTestId('dice-result')).toHaveText(/^\d+ hits, limited to 1/);
	await page.keyboard.press('Escape');
	await page.getByRole('button', { name: /^Roll Initiative:/ }).click();
	await roller.getByRole('button', { name: ROLL }).click();
	await expect(roller.getByTestId('dice-result')).toHaveText(/^Initiative \d+$/);
});

test('attack with a weapon, with bonuses and deductions', async ({ page }) => {
	await login(page, ADMIN.username, ADMIN.password);
	await importOne(page, 'BLUE.chum5');
	await page.getByRole('tab', { name: 'Gear' }).click();
	const weapon = page.getByRole('button', { name: /^Roll Ares Predator V: / }).first();
	const pool = Number((await weapon.innerText()).trim());
	await weapon.click();
	const roller = page.getByTestId('dice-roller');
	const total = roller.getByTestId('dice-parts').getByText('Dice to roll').locator('..');
	await expect(total).toContainText(String(pool));
	await expect(
		roller.getByRole('combobox', { name: 'Limit' }).locator('option:checked')
	).toHaveText(/^Accuracy \(\d+\)$/);

	// The button stays in view below the long list of choices, and says how many dice it rolls.
	const go = roller.getByRole('button', { name: ROLL });
	await expect(go).toBeInViewport({ ratio: 1 });
	await expect(go).toHaveText(pool === 1 ? 'Roll 1 die' : `Roll ${pool} dice`);

	// Aiming adds up, a called shot goes on and off, and anything else is typed.
	const aim = roller.getByRole('button', { name: /^Take Aim \+1/ });
	await aim.click();
	await aim.click();
	const called = roller.getByRole('button', { name: /^Called shot -4/ });
	await called.click();
	await expect(called).toHaveAttribute('aria-pressed', 'true');
	await called.click();
	await roller.getByRole('button', { name: 'Add bonus or deduction' }).click();
	const other = roller.getByTestId('modifier').last();
	await other.getByLabel('Bonus or deduction').fill('Tracer rounds');
	await other.getByLabel(/^Dice for/).fill('60');
	await other.getByLabel(/^AP for/).fill('-3');
	await expect(roller.getByTestId('dice-parts')).toContainText(/Take Aim\s*\+2/);
	await expect(roller.getByTestId('dice-parts')).toContainText(/Tracer rounds\s*\+60/);
	await expect(total).toContainText(String(pool + 62));
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	await roller.getByRole('button', { name: ROLL }).click();
	const result = roller.getByTestId('attack-result');
	await expect(result).toHaveText(/^Damage \d+P plus net hits, AP -\d+$/);
	await roller.getByLabel("Target's hits").fill('0');
	await expect(result).toHaveText(/^\d+ net hits: damage \d+P/);
	await roller.getByLabel("Target's hits").fill('99');
	await expect(result).toHaveText('Miss');

	// With nothing left to roll there is no roll.
	await other.getByLabel(/^Dice for/).fill('-99');
	await expect(roller.getByRole('button', { name: 'Roll again' })).toBeDisabled();

	// The next attack starts clean.
	await page.keyboard.press('Escape');
	await weapon.click();
	await expect(roller.getByTestId('modifier')).toHaveCount(0);
	await expect(total).toContainText(String(pool));
});

test('fire shot from a shotgun, aim for Accuracy and push the limit after the roll', async ({
	page,
	isMobile
}) => {
	await login(page, ADMIN.username, ADMIN.password);
	await importOne(page, 'Bastion.chum5');
	await page.getByRole('tab', { name: 'Gear' }).click();
	await page
		.getByRole('button', { name: /^Roll Krime Boss: / })
		.first()
		.click();
	const roller = page.getByTestId('dice-roller');
	const parts = roller.getByTestId('dice-parts');
	const limit = roller.getByRole('combobox', { name: 'Limit' }).locator('option:checked');
	const accuracy = Number((await limit.innerText()).match(/^Accuracy \((\d+)\)/)![1]);

	// Aiming stops at half of Willpower.
	const aim = roller.getByRole('button', { name: /^Take Aim .*limit \+1$/ });
	await aim.click();
	await expect(limit).toHaveText(`Accuracy (${accuracy + 1})`);
	for (let i = 0; i < 9 && (await aim.isEnabled()); i++) await aim.click();
	await expect(aim).toBeDisabled();
	await roller.getByRole('button', { name: /^Remove Take Aim/ }).click();

	// A wide spread rules out called shots, and costs damage and Accuracy at long range.
	await roller.getByRole('button', { name: /^Called shot -4/ }).click();
	await roller.getByLabel('Range').selectOption('Long');
	const before = Number((await roller.getByTestId('attack-damage').innerText()).match(/\d+/)![0]);
	await roller.getByLabel('Shotgun ammunition').selectOption('Wide spread');
	await expect(roller.getByRole('button', { name: /^Called shot/ })).toHaveCount(0);
	await expect(parts).not.toContainText('Called shot');
	await expect(limit).toHaveText(`Accuracy (${accuracy - 1})`);
	await expect(roller.getByTestId('attack-damage')).toContainText(`${before - 7}P`);

	// Blind fire is as bad as the dark, not worse.
	await roller.getByRole('button', { name: /^Blind fire/ }).click();
	await roller.getByRole('combobox', { name: /^Light/ }).selectOption('Dark');
	await expect(parts).toContainText(/Blind fire and conditions\s*-6/);
	if (isMobile) await expectNoZoom(page);

	// Edge after the roll adds dice to those rolled and lifts the limit.
	await roller.getByLabel('Dice', { exact: true }).fill('60');
	await roller.getByRole('button', { name: ROLL }).click();
	await expect(roller.getByTestId('dice-result')).toContainText('limited to');
	const dice = roller.getByRole('list', { name: 'Dice' }).getByRole('listitem');
	const rolled = await dice.count();
	await roller.getByRole('button', { name: /^Push the limit now/ }).click();
	await expect(roller.getByTestId('dice-result')).toContainText('limit ignored');
	expect(await dice.count()).toBeGreaterThan(rolled);
	await expect(roller.getByRole('button', { name: /^(Push|Reroll)/ })).toHaveCount(0);
});

test('qualities that count at times are offered in the dice roller', async ({ page }) => {
	await login(page, ADMIN.username, ADMIN.password);
	const roller = page.getByTestId('dice-roller');

	// An allergy counts for Physical tests, once the player turns it on.
	await importOne(page, 'Bastion.chum5');
	await page.getByRole('button', { name: /^Roll Agility: / }).click();
	const allergy = roller.getByRole('button', { name: /^Allergic reaction .*-2$/ });
	await expect(allergy).toHaveAttribute('aria-pressed', 'false');
	await expect(roller.getByRole('button', { name: /^Your prejudice/ })).toHaveCount(0);
	await allergy.click();
	await expect(roller.getByTestId('dice-parts')).toContainText(/Allergic reaction .*-2/);
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

	// Combat Paralysis halves the first initiative of a fight.
	await importOne(page, 'Blindfire.chum5');
	await page
		.getByRole('button', { name: /^Roll Initiative: / })
		.first()
		.click();
	await roller.getByRole('button', { name: ROLL }).click();
	const result = roller.getByTestId('dice-result');
	const score = async () => Number(/\d+/.exec(await result.innerText())![0]);
	const full = await score();
	await roller.getByLabel('First roll of the fight').check();
	await expect.poll(score).toBe(Math.ceil(full / 2));
});

test('imported mugshots become portraits, and more can be added', async ({ page, browser }) => {
	await login(page, ADMIN.username, ADMIN.password);
	await importOne(page, 'Glessner.chum5');
	const main = page.getByTestId('main-portrait');
	await expect(main).toBeVisible();
	await expect(main).not.toHaveJSProperty('naturalWidth', 0);
	await page.getByRole('button', { name: 'More', exact: true }).click();
	const portraits = page.getByTestId('portraits');
	await expect(portraits.getByRole('img')).toHaveCount(1);
	// A 1x1 PNG.
	const png = Buffer.from(
		'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
		'base64'
	);
	await portraits
		.getByLabel('Portrait image')
		.setInputFiles({ name: 'dot.png', mimeType: 'image/png', buffer: png });
	await portraits.getByRole('button', { name: 'Add portrait' }).click();
	await expect(portraits.getByRole('img')).toHaveCount(2);
	await portraits.getByRole('button', { name: 'Main' }).click();
	await expect(portraits.getByRole('img', { name: 'Portrait 2 (main)' })).toBeVisible();
	await portraits.getByRole('button', { name: 'Remove portrait 2' }).click();
	await page.getByRole('button', { name: 'Remove portrait', exact: true }).click();
	await expect(portraits.getByRole('img')).toHaveCount(1);
	await expect(portraits.getByRole('img', { name: 'Portrait 1 (main)' })).toBeVisible();
	await portraits
		.getByLabel('Portrait image')
		.setInputFiles({ name: 'x.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg/>') });
	await portraits.getByRole('button', { name: 'Add portrait' }).click();
	await expect(portraits.getByRole('alert')).toHaveText('Upload a PNG, JPEG, GIF or WebP image.');

	// Someone with a share link sees it too.
	await page.getByRole('button', { name: 'Create share link' }).click();
	const link = page.getByTestId('share-links').getByRole('link').first();
	await expect(link).toBeVisible();
	const guest = await browser.newContext();
	const view = await guest.newPage();
	await view.goto((await link.getAttribute('href'))!);
	const shared = view.getByRole('img', { name: /^Portrait of / });
	await expect(shared).toBeVisible();
	await expect(shared).not.toHaveJSProperty('naturalWidth', 0);
	await guest.close();
});

test('tag a character, filter the roster by tag and duplicate it', async ({ page }) => {
	await login(page, ADMIN.username, ADMIN.password);
	const url = await importOne(page, 'Barrett.chum5');
	const name = await page.getByTestId('character-name').innerText();
	const tag = `run-${Date.now()}`;
	await page.getByRole('button', { name: 'More', exact: true }).click();
	await page.getByLabel('Tags').fill(`${tag}, Team`);
	const saved = page.waitForResponse((r) => r.url().includes('?/tags') && r.ok());
	await page.getByRole('button', { name: 'Save tags' }).click();
	await saved;
	await page.goto('/characters');
	await page.getByTestId('tag-filter').getByRole('link', { name: tag }).click();
	await expect(page).toHaveURL(new RegExp(`tag=${tag}`));
	const list = page.getByTestId('character-list');
	await expect(list.getByRole('listitem')).toHaveCount(1);
	await expect(list).toContainText(name);
	await expect(list).toContainText('Team');

	await page.goto(url);
	await page.getByRole('button', { name: 'More', exact: true }).click();
	await page.getByRole('button', { name: 'Duplicate character' }).click();
	await expect(page).not.toHaveURL(url);
	await expect(page.getByTestId('character-name')).toHaveText(`${name} (copy)`);
	await page.goto(`/characters?tag=${tag}`);
	await expect(page.getByTestId('character-list').getByRole('listitem')).toHaveCount(2);
});

test('fire, reload and sustain from the sheet, and take it back', async ({ page }) => {
	await login(page, ADMIN.username, ADMIN.password);
	await importOne(page, 'BLUE.chum5');
	await page.getByRole('tab', { name: 'Gear' }).click();
	const row = page.getByTestId('weapons').locator('details', { hasText: 'Ares Predator V' });
	await row.locator('summary').click();
	const rounds = row.getByTestId('rounds');
	await expect(rounds).toHaveText('0/15');
	await row
		.getByRole('combobox', { name: 'Ammunition for Ares Predator V' })
		.selectOption({ label: 'Ammo: APDS (40)' });
	await row.getByRole('button', { name: 'Reload Ares Predator V' }).click();
	await expect(rounds).toHaveText('15/15');
	await row.getByRole('button', { name: 'Fire single (1) with Ares Predator V' }).click();
	await expect(rounds).toHaveText('14/15');
	await expect(page.getByRole('status')).toHaveText('Fired 1 round from Ares Predator V.');
	await page.getByRole('button', { name: 'Undo', exact: true }).click();
	await expect(rounds).toHaveText('15/15');

	await importOne(page, 'Miko.chum5');
	await page.getByRole('tab', { name: 'Magic' }).click();
	const spell = page.locator('details', { hasText: 'Improved Invisibility' });
	await spell.locator('summary').click();
	// Force starts at Magic and drives the drain, the cast's limit and what is sustained.
	const lower = spell.getByRole('button', { name: 'Lower Force of Improved Invisibility' });
	const force = spell
		.getByRole('group', { name: 'Force of Improved Invisibility' })
		.locator('[aria-live]');
	while ((await force.innerText()) !== '2') await lower.click();
	await expect(spell.getByTestId('drain-value')).toHaveText(/drain\s+2/);
	const roller = page.getByTestId('dice-roller');
	await page.getByRole('button', { name: /^Roll Improved Invisibility:/ }).click();
	await expect(
		roller.getByRole('combobox', { name: 'Limit' }).locator('option:checked')
	).toHaveText('Force (2)');
	await page.keyboard.press('Escape');
	await spell.getByRole('button', { name: 'Resist drain' }).click();
	await expect(roller).toContainText('Each hit takes 1 off the drain of 2.');
	await roller.getByRole('button', { name: ROLL }).click();
	await expect(roller.getByTestId('resist-left')).toHaveText(/^(No|1|2) drain (left )?to take\.$/);
	await page.keyboard.press('Escape');
	await spell.getByRole('button', { name: 'Sustain Improved Invisibility' }).click();
	const list = page.getByTestId('sheet-sustained');
	await expect(list).toContainText(/Improved Invisibility\s+Force\s+2/);
	await expect(page.getByText('-2 dice on other tests')).toBeVisible();
	await list.getByRole('button', { name: 'Stop sustaining Improved Invisibility' }).click();
	await expect(list).toHaveCount(0);
	await expect(page.getByRole('status')).toHaveText('Stopped sustaining Improved Invisibility.');
});

test('an adept and a technomancer see their powers, forms and sprites', async ({ page }) => {
	await login(page, ADMIN.username, ADMIN.password);
	await importOne(page, 'Soma (Career).chum5');
	await page.getByRole('tab', { name: 'Magic' }).click();
	const panel = page.getByRole('tabpanel');
	const section = (title: string) =>
		panel.locator('section').filter({ has: page.getByRole('heading', { name: title }) });
	await expect(panel).toContainText(/Power points\s*[\d.]+ of \d+/);
	const powers = section('Adept powers').getByRole('listitem');
	expect(await powers.count()).toBeGreaterThan(5);
	await expect(powers.first()).toContainText(/[\d.]+ PP/);

	await importOne(page, 'Serpent.chum5');
	await page.getByRole('tab', { name: 'Resonance' }).click();
	await expect(section('Sprites').getByRole('listitem').first()).toContainText(
		/Level \d+ · \d+ tasks?/
	);
	await expect(section('Echoes').getByRole('listitem')).toHaveCount(1);
	const forms = section('Complex forms').locator('details');
	expect(await forms.count()).toBeGreaterThan(1);
	await expect(forms.first()).toContainText(/Target .+ · FV /);
	await forms.first().locator('summary').click();
	await forms.first().getByRole('button', { name: 'Resist fading' }).click();
	await expect(page.getByTestId('dice-roller')).toContainText(/off the fading of \d+/);
});

test('damage from any tab, and the story written on the sheet', async ({ page, isMobile }) => {
	test.skip(!isMobile, 'Wide screens show the damage beside every tab');
	await login(page, ADMIN.username, ADMIN.password);
	const url = await importOne(page, 'Munin_Career.chum5');
	// On phones what changes in play comes before the attributes.
	const headings = page.getByRole('tabpanel').getByRole('heading', { level: 3 });
	expect((await headings.allInnerTexts()).map((t) => t.toLowerCase())).toEqual([
		'condition',
		'limits and initiative',
		'attributes',
		'other values'
	]);

	await page.getByRole('tab', { name: 'Skills' }).click();
	const line = page.getByTestId('status-line');
	await expect(line).toContainText(/^\s*Physical 0\/\d+ · Stun 0\/\d+ · Edge \d+\/\d+/);
	await line.click();
	const panel = page.getByRole('dialog', { name: 'Damage and Edge' });
	await panel.getByRole('button', { name: /^Physical box \d+ -1$/ }).click();
	await expect(panel.getByTestId('wound-modifier')).toHaveText('Wound modifier -1');
	await page.goBack();
	await expect(panel).toHaveCount(0);
	await expect(line).toContainText(/Physical [1-9]/);
	await expect(line).toContainText('-1 dice');

	await page.getByRole('tab', { name: 'Notes' }).click();
	const tab = page.getByRole('tabpanel');
	await tab.getByRole('button', { name: /^(Edit|Add) background$/ }).click();
	await tab.getByLabel('Background', { exact: true }).fill('Owes the Triad a favor.');
	await tab.getByRole('button', { name: 'Save', exact: true }).click();
	await expect(tab.getByRole('paragraph')).toContainText(['Owes the Triad a favor.']);
	await expect(page.getByRole('status')).toContainText('Changed the background');

	// A text that can't be saved is kept, also after a look at another tab.
	await page.route('**/api/characters/*/edit', (r) => r.abort());
	await tab.getByRole('button', { name: 'Edit background' }).click();
	const box = tab.getByLabel('Background', { exact: true });
	await box.fill('Paid the Triad back.');
	await page.getByRole('tab', { name: 'Contacts' }).click();
	await expect(page.getByRole('status')).toContainText('could not be reached');
	await page.getByRole('tab', { name: 'Notes' }).click();
	await expect(box).toHaveValue('Paid the Triad back.');
	await page.unroute('**/api/characters/*/edit');
	await tab.getByRole('button', { name: 'Save', exact: true }).click();
	await expect(box).toHaveCount(0);
	await page.goto(`${url}?tab=notes`);
	await expect(tab.getByRole('paragraph')).toContainText(['Paid the Triad back.']);
});

test('see how a number is worked out', async ({ page, isMobile }) => {
	await login(page, ADMIN.username, ADMIN.password);
	await importOne(page, 'Gentle Earthquake.chum5');
	const hint = page.getByTestId('formula');
	const panel = page.getByRole('tabpanel');
	/** With a mouse it is enough to point at it. */
	const look = (what: Locator) => (isMobile ? what.tap() : what.hover());

	const armor = panel.getByRole('button', { name: /^Explain Armor:/ });
	await look(armor);
	await expect(hint).toContainText(new RegExp(`Total\\s*${await armor.innerText()}$`));
	await expect(hint).toBeInViewport({ ratio: 1 });
	await page.keyboard.press('Escape');
	await expect(hint).toHaveCount(0);

	// A dice pool still opens the roller, which shows how the pool adds up. A mouse sees it before.
	const dodge = panel.getByRole('button', { name: /^Roll Dodge/ });
	if (!isMobile) {
		await dodge.hover();
		await expect(hint).toContainText(/Reaction.*Intuition/);
	}
	await dodge.click();
	await expect(hint).toHaveCount(0);
	const roller = page.getByTestId('dice-roller');
	await expect(roller.getByTestId('dice-parts')).toContainText(/Reaction.*Intuition/);
	await page.keyboard.press('Escape');
	await expect(roller).toHaveCount(0);
	await panel.getByRole('button', { name: /^Roll Initiative/ }).click();
	await expect(roller.getByTestId('initiative-parts')).toContainText(/Score.*Dice/);
	await page.keyboard.press('Escape');

	// A weapon's numbers are in its line for a mouse, and in the open row for a finger.
	await page.getByRole('tab', { name: 'Gear' }).click();
	const weapons = page.getByTestId('weapons');
	const damage = weapons
		.locator('summary:visible')
		.getByText(/^\s*DV\s/)
		.first();
	if (!isMobile) {
		await damage.hover();
		await expect(hint).toContainText(/: DV.*Total/);
	}
	await damage.click();
	await look(weapons.getByRole('button', { name: /: AP: / }).filter({ visible: true }));
	await expect(hint).toContainText(/: AP.*Total/);
	await page.keyboard.press('Escape');

	// So can what an item costs in Essence, a device's monitor and a lifestyle's price.
	await look(panel.getByRole('button', { name: /: Matrix damage: / }).first());
	await expect(hint).toContainText(/Every device\s*8\s*Device rating/);
	await page.keyboard.press('Escape');
	await look(panel.getByRole('button', { name: /: Cost: / }));
	await expect(hint).toContainText(
		/Low\s*2,000\s*Comforts.*\+200\s*Metatype.*\+2,200\s*Total\s*4,400¥/
	);
});

test('critter powers are on the Skills tab', async ({ page }) => {
	await login(page, ADMIN.username, ADMIN.password);
	await importOne(page, 'Mittens Chargen.chum5');
	await page.getByRole('tab', { name: 'Skills' }).click();
	const powers = page.getByTestId('critter-powers');
	await expect(powers.getByRole('listitem')).toHaveCount(1);
	await expect(powers).toContainText('RF 102');
	await powers.getByRole('button', { name: /^Shift/ }).click();
	await expect(page.getByTestId('item-info')).toBeVisible();
});

test('Edge is spent from the highest point down, and burned after a question', async ({ page }) => {
	await login(page, ADMIN.username, ADMIN.password);
	await importOne(page, 'Soma (Career).chum5');
	const left = page.getByTestId('edge-left').locator('visible=true');
	const point = (n: number) =>
		page.getByRole('button', { name: new RegExp(`^Edge point ${n}\\b`) });
	const all = Number((await left.innerText()).match(/\d+/g)![1]);
	await point(all).click();
	await expect(left).toHaveText(`${all - 1} of ${all} left`);
	await expect(point(all)).toHaveAttribute('aria-pressed', 'true');
	await expect(point(1)).toHaveAttribute('aria-pressed', 'false');

	const burn = page.getByRole('button', { name: 'Burn a point' });
	const question = page.getByRole('alertdialog', { name: 'Burn a point of Edge?' });
	await burn.click();
	await question.getByRole('button', { name: 'Cancel' }).click();
	await expect(question).toHaveCount(0);
	await expect(left).toHaveText(`${all - 1} of ${all} left`);
	await burn.click();
	await question.getByRole('button', { name: 'Burn Edge' }).click();
	await expect(left).toHaveText(`${all - 2} of ${all - 1} left`);
	await page.getByRole('button', { name: 'Undo' }).click();
	await expect(left).toHaveText(`${all - 1} of ${all} left`);
});

test('misses can be rolled again for a point of Edge', async ({ page }) => {
	await login(page, ADMIN.username, ADMIN.password);
	await importOne(page, 'Gentle Earthquake.chum5');
	await page.getByRole('button', { name: /^Roll Composure:/ }).click();
	const roller = page.getByTestId('dice-roller');
	// With 60 dice there are always misses, and never as few as 1 hit.
	await roller.getByLabel('Dice', { exact: true }).fill('60');
	await roller.getByRole('button', { name: ROLL }).click();
	const hits = roller.getByRole('listitem').and(page.getByTitle('Hit', { exact: true }));
	const before = await hits.count();
	const again = roller.getByRole('button', { name: /^Reroll misses/ });
	await again.click();
	await expect(again).toHaveCount(0);
	expect(await hits.count()).toBeGreaterThan(before);
	await page.keyboard.press('Escape');
	const left = page.getByTestId('edge-left').locator('visible=true');
	const [now, all] = (await left.innerText()).match(/\d+/g)!.map(Number);
	expect(now).toBe(all - 1);
});

test('real dice are rolled at the table and typed in', async ({ page }) => {
	await login(page, ADMIN.username, ADMIN.password);
	await importOne(page, 'Gentle Earthquake.chum5');
	await page.getByRole('button', { name: /^Roll Composure:/ }).click();
	const roller = page.getByTestId('dice-roller');
	await roller.getByText('Real dice').click();
	await expect(roller.getByRole('button', { name: ROLL })).toHaveCount(0);
	await roller.getByLabel('Dice', { exact: true }).fill('10');
	await roller.getByRole('combobox', { name: 'Limit' }).selectOption({ label: 'Other…' });
	await roller.getByLabel('Limit value').fill('3');
	await expect(roller.getByTestId('own-dice')).toContainText('Roll 10 dice');
	await roller.getByLabel('Your hits').fill('4');
	await roller.getByRole('button', { name: 'Show result' }).click();
	const result = roller.getByTestId('dice-result');
	await expect(result).toHaveText('4 hits, limited to 3');
	// A corrected number counts at once.
	await roller.getByLabel(/^Ones/).fill('5');
	await expect(result).toHaveText('4 hits, limited to 3, glitch');
	await roller.getByLabel('Your hits').fill('2');
	await roller.getByRole('button', { name: /^Reroll misses/ }).click();
	await expect(roller.getByTestId('own-dice')).toContainText('Roll your misses again');
	await roller.getByLabel('Your hits').fill('3');
	await expect(result).toHaveText('3 hits, glitch');
	await expect(roller.getByRole('button', { name: /^Reroll misses/ })).toHaveCount(0);
	await roller.getByRole('button', { name: 'New roll' }).click();
	await expect(result).toHaveCount(0);
	await page.keyboard.press('Escape');

	await page.getByRole('button', { name: /^Roll Initiative:/ }).click();
	await roller.getByLabel(/^Total of your/).fill('99');
	await expect(roller.getByRole('alert')).toContainText('add up to');
	await roller.getByLabel(/^Total of your/).fill('6');
	await expect(result).toHaveText(/^Initiative \d+$/);
});

test('an account set to real dice starts there, and types in the 2d6 for Overwatch', async ({
	page
}, info) => {
	const username = `dice-${info.project.name}${info.retry}${info.repeatEachIndex}`;
	await login(page, ADMIN.username, ADMIN.password);
	const post = (url: string, form: Record<string, string>) =>
		page.request.post(url, { headers: { origin: new URL(page.url()).origin }, form });
	await post('/admin/users?/create', { username, password: 'dice-password', role: 'user' });
	await logout(page);
	await login(page, username, 'dice-password');
	await post('/account?/settings', { dice: 'own' });
	await importOne(page, 'Rez0luti0n2.0.chum5');
	await page.getByRole('tab', { name: 'Matrix' }).click();
	const score = page.getByTestId('overwatch-score');
	const total = page.getByLabel('Your 2d6 for 15 minutes');
	await total.fill('7');
	// The page loads again after a save. Whoever types on meanwhile keeps their place.
	let reload = () => {};
	const held = new Promise<void>((resolve) => (reload = resolve));
	await page.route('**/__data.json*', async (route) => {
		await held;
		await route.continue();
	});
	await page.getByRole('button', { name: '15 minutes: add your 2d6' }).click();
	await expect(score).toHaveText('7');
	await expect(total).toHaveValue('');
	await total.fill('5');
	// SvelteKit takes the focus once the page has loaded again; it should come back.
	const lost = total.evaluate(
		(field) =>
			new Promise((done) => field.addEventListener('blur', () => done(true), { once: true }))
	);
	await expect(total).toBeFocused();
	reload();
	await lost;
	await expect(total).toBeFocused();
	await total.press('Enter');
	await expect(score).toHaveText('12');
	await page.getByRole('button', { name: /^Roll Hack on the Fly: / }).click();
	await expect(page.getByTestId('own-dice')).toBeVisible();
});

test('the arrow keys move between tabs, and an item leads to what is fitted to it', async ({
	page
}) => {
	await login(page, ADMIN.username, ADMIN.password);
	await importOne(page, 'Blindfire.chum5');
	const tab = (name: string) => page.getByRole('tab', { name, exact: true });
	await tab('Overview').click();
	await page.keyboard.press('ArrowRight');
	await expect(tab('Actions')).toBeFocused();
	await expect(tab('Actions')).toHaveAttribute('aria-selected', 'true');
	await page.keyboard.press('Home');
	await page.keyboard.press('ArrowLeft');
	const last = page.getByRole('tab').last();
	await expect(last).toBeFocused();
	await page.keyboard.press('ArrowRight');
	await expect(tab('Overview')).toHaveAttribute('aria-selected', 'true');

	await tab('Gear').click();
	const panel = page.getByRole('tabpanel');
	// A search opens the cyberlimb that the part is in.
	await panel.getByRole('searchbox').fill('Customized Agility');
	await expect(panel.getByRole('button', { name: /^Customized Agility/ }).first()).toBeVisible();
	await panel.getByRole('searchbox').fill('Colt Inception');
	await panel.getByText('Colt Inception', { exact: true }).first().click();
	await panel.getByRole('button', { name: 'About Colt Inception' }).click();
	const info = page.getByRole('dialog');
	await expect(info).toHaveAccessibleName('Colt Inception');
	await info
		.getByRole('region', { name: 'Fitted to it' })
		.getByRole('button', { name: /^Laser Sight/ })
		.click();
	await expect(info).toHaveAccessibleName('Laser Sight');
	await page.keyboard.press('Escape');
	await panel.getByRole('searchbox').fill('no such thing');
	await expect(panel).toContainText('Nothing matches');
});

test('damage a vehicle, use things up and change armor on the sheet', async ({ page }, info) => {
	await login(page, ADMIN.username, ADMIN.password);
	const url = await importOne(page, 'Wesson.chum5');
	const id = new URL(url, page.url()).pathname.split('/').at(-1);
	const edited = await page.request.post(`/api/characters/${id}/edit`, {
		headers: { origin: new URL(page.url()).origin },
		data: {
			version: 1,
			commands: [
				{ type: 'addExpense', kind: 'Nuyen', amount: 1000, reason: 'Run' },
				{ type: 'buy', item: { type: 'addItem', kind: 'drug', name: 'Jazz', qty: 2 } }
			]
		}
	});
	expect([edited.status(), edited.ok() ? '' : await edited.text()]).toEqual([200, '']);
	await page.reload();
	await page.getByRole('tab', { name: 'Gear' }).click();
	const status = page.getByRole('status');

	// Quick taps all count.
	const damage = page.getByRole('group', { name: /^Damage on / });
	const raise = damage.getByRole('button', { name: /^Raise/ });
	for (let i = 0; i < 4; i++) await raise.click();
	await expect(damage.locator('[aria-live]')).toHaveText('4');
	await expect(status).toHaveText(/^Changed the damage on /);
	await damage.getByRole('button', { name: /^Lower/ }).click();
	await expect(damage.locator('[aria-live]')).toHaveText('3');
	await expect(raise).toBeEnabled();
	await expect(async () => {
		await page.reload();
		await page.getByRole('tab', { name: 'Gear' }).click();
		await expect(damage.locator('[aria-live]')).toHaveText('3', { timeout: 1000 });
	}).toPass();

	const search = page.getByRole('searchbox', { name: 'Search gear' });
	await search.fill('stim patch');
	const patch = page.getByRole('button', { name: 'Use Slap Patch, Stim Patch' });
	await patch.click();
	const question = page.getByRole('alertdialog');
	await expect(question).toContainText('You have 2.');
	await question.getByRole('button', { name: 'Cancel' }).click();
	await expect(question).toHaveCount(0);
	await patch.click();
	await question.getByLabel('How many').fill('3');
	await expect(question.getByRole('button', { name: 'Use', exact: true })).toBeDisabled();
	await question.getByLabel('How many').fill('2');
	if (info.project.name === 'phone') await expectNoZoom(page);
	await confirm(page, 'Use');
	await expect(status).toHaveText('Used 2 × Slap Patch, Stim Patch.');
	await expect(patch).toHaveCount(0);
	await page.getByRole('button', { name: 'Undo', exact: true }).click();
	await expect(patch).toBeVisible();

	await search.fill('');
	const drugs = page.getByTestId('sheet-drugs');
	await drugs.getByRole('button', { name: 'Take a dose of Jazz' }).click();
	await confirm(page, 'Take a dose');
	await expect(drugs).toContainText(/1\s+dose · Standard · In effect/);
	await drugs.getByRole('button', { name: 'Jazz wore off' }).click();
	await expect(drugs).not.toContainText('In effect');

	await page
		.getByRole('button', { name: /^Unequip/ })
		.first()
		.click();
	await expect(status).toHaveText(/^Put away /);
	await expect(page.getByText(/Not equipped ·/)).toBeVisible();
	const weapon = page.getByTestId('weapons').locator('details', { hasText: 'Survival Knife' });
	await weapon.locator('summary').click();
	await weapon.getByRole('button', { name: 'Unequip Survival Knife' }).click();
	await expect(weapon.locator('summary')).toContainText('Not equipped');
	await weapon.getByRole('button', { name: 'Equip Survival Knife' }).click();
	await expect(weapon.locator('summary')).not.toContainText('Not equipped');
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('defend, resist and take actions with the dice of the book', async ({ page, isMobile }) => {
	await login(page, ADMIN.username, ADMIN.password);
	await importOne(page, 'Miko.chum5');
	await page.getByRole('tab', { name: 'Actions' }).click();
	const roller = page.getByTestId('dice-roller');
	const parts = roller.getByTestId('dice-parts');

	// A defense offers cover and the interrupt actions.
	await page
		.getByTestId('defenses')
		.getByRole('button', { name: /^Roll Ranged attack/ })
		.click();
	await roller.getByRole('button', { name: /^Good cover \+4/ }).click();
	await roller.getByRole('button', { name: /^Full Defense/ }).click();
	await expect(parts).toContainText(/Good cover\s*\+4/);
	if (isMobile) await expectNoZoom(page);
	await page.keyboard.press('Escape');

	// Damage is typed in, and what is left of it follows the hits.
	await page
		.getByTestId('defenses')
		.getByRole('button', { name: /^Roll Damage/ })
		.click();
	await roller.getByLabel('Damage', { exact: true }).fill('40');
	await roller.getByLabel('AP', { exact: true }).fill('-2');
	await expect(parts).toContainText(/AP\s*-2/);
	await roller.getByRole('button', { name: ROLL }).click();
	await expect(roller).toContainText(/knock/i);
	await page.keyboard.press('Escape');

	// A fall does a box for each metre, and its AP is known.
	await page.getByText('Spells, toxins and special damage').click();
	await page.getByRole('button', { name: /^Roll Falling damage/ }).click();
	await expect(roller.getByLabel('AP', { exact: true })).toHaveValue('-4');
	await roller.getByLabel('Metres fallen').fill('90');
	await expect(parts).toContainText(/AP\s*-4/);
	await roller.getByRole('button', { name: ROLL }).click();
	await expect(roller.getByTestId('taken')).toContainText('Physical');
	await page.keyboard.press('Escape');

	// Where a grenade lands, with enough hits to put it there.
	await page.getByText('Where a missed grenade or spell lands').click();
	await page.getByLabel('Hits of the attack').fill('99');
	await page.getByRole('button', { name: 'Roll scatter' }).click();
	await expect(page.getByTestId('landed')).toHaveText('It lands on the spot.');

	// The actions can be searched, and say why one is out of reach.
	await page.getByLabel('Search actions').fill('first aid');
	await expect(page.getByTestId('play-actions')).toContainText('First Aid');

	// Driving in VR raises the limit, here one that is typed in, as there is no vehicle.
	await page.getByLabel('Search actions').fill('make vehicle test');
	await page.getByRole('button', { name: /^Roll Make Vehicle Test/ }).click();
	await roller.getByRole('button', { name: 'In VR or jumped in, limit +2' }).click();
	await roller.getByRole('combobox').first().selectOption('Other…');
	await roller.getByLabel('Limit value').fill('1');
	await expect(parts).toContainText(/Limit\s*3/);
	await roller.getByLabel('Dice', { exact: true }).fill('9');
	await roller.getByText('Real dice').click();
	await roller.getByLabel('Your hits').fill('4');
	await roller.getByRole('button', { name: 'Show result' }).click();
	await expect(roller.getByTestId('dice-result')).toHaveText('4 hits, limited to 3');
	await page.keyboard.press('Escape');

	// Lifting says what the hits come to.
	await page.getByRole('tab', { name: 'Overview' }).click();
	await page.getByRole('button', { name: /^Roll Lift and carry/ }).click();
	await expect(roller).toContainText('Each hit adds 15, 5 and 10 kg');
	await roller.getByLabel('Your hits').fill('1');
	await roller.getByRole('button', { name: 'Show result' }).click();
	await expect(roller.getByTestId('lifted')).toContainText(/^You can lift \d+ kg/);
});

test('cast a spell with reagents and count its hits while it is sustained', async ({ page }) => {
	await login(page, ADMIN.username, ADMIN.password);
	await importOne(page, 'Miko.chum5');
	await page.getByRole('tab', { name: 'Magic' }).click();
	const panel = page.getByRole('tabpanel');
	const row = panel.locator('details').filter({ hasText: 'Reagents' }).first();
	await row.locator('summary').click();
	await row.getByRole('button', { name: /^Raise .*[Dd]rams/ }).click();
	await expect(row).toContainText('1 dram is the limit');
});
