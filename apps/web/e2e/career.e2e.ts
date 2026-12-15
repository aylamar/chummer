// SPDX-License-Identifier: GPL-3.0-or-later
// M8 career mode: log karma, spend it, undo it, and buy gear with nuyen on a phone.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { ADMIN, CHARACTERS_DIR, login } from './helpers.ts';

test.skip(!existsSync(CHARACTERS_DIR), 'Run pnpm fixtures to get the sample characters');
test.skip(({ isMobile }) => !isMobile, 'Career mode is tested on the phone');

test('spend karma, undo it, and buy gear in career mode', async ({ page }) => {
	await login(page, ADMIN.username, ADMIN.password);
	await page.goto('/characters');
	await page
		.getByLabel('.chum5 or .chum5lz files')
		.setInputFiles(join(CHARACTERS_DIR, 'Glessner.chum5'));
	await page.getByRole('button', { name: 'Import' }).click();
	const results = page.getByTestId('import-results');
	await expect(results).toContainText('from Glessner.chum5', { timeout: 60_000 });
	await results.getByRole('link').first().click();
	await page.getByRole('link', { name: 'Karma, nuyen and advancement' }).click();
	await expect(page).toHaveURL(/\/career$/);

	const karma = page.getByTestId('karma');
	const nuyen = page.getByTestId('nuyen');
	await expect(karma).toHaveText('11');
	await expect(nuyen).toHaveText('8,855¥');

	await page.getByRole('tab', { name: 'Log' }).click();
	await page.getByLabel('Amount').fill('40');
	await page.getByLabel('Reason').fill('Milk run');
	await page.getByRole('button', { name: 'Add', exact: true }).click();
	await expect(karma).toHaveText('51');

	await page.getByRole('tab', { name: 'Advance' }).click();
	const raise = page.getByRole('button', { name: 'Raise WIL' });
	const cost = Number((await raise.textContent())!.match(/for (\d+)/)![1]);
	await raise.click();
	expect(cost).toBe(30);
	await expect(karma).toHaveText(String(51 - cost));

	await page.getByRole('tab', { name: 'Log' }).click();
	await page.getByRole('button', { name: 'Undo Improve WIL' }).click();
	await expect(karma).toHaveText('51');

	// A specialization costs karma (7 by default).
	await page.getByRole('tab', { name: 'Advance' }).click();
	await page.getByRole('combobox', { name: 'Specialization' }).fill('Testing');
	const learnSpec = page.getByRole('button', { name: /^Learn for \d+$/ });
	const specCost = Number((await learnSpec.textContent())!.match(/(\d+)/)![1]);
	await learnSpec.click();
	await expect(karma).toHaveText(String(51 - specCost));
	await page.getByRole('tab', { name: 'Log' }).click();
	await page.getByRole('button', { name: /^Undo Learn specialization / }).click();
	await expect(karma).toHaveText('51');
	await page.getByRole('tab', { name: 'Advance' }).click();

	// Martial arts cost their style's karma; the first technique comes with it.
	await page.getByRole('tab', { name: 'Advance' }).click();
	await page.getByRole('button', { name: 'Learn martial art' }).click();
	const picker = page.getByRole('dialog');
	await picker.getByRole('textbox').fill('Aikido');
	await picker
		.getByRole('button', { name: /^Aikido/ })
		.first()
		.click();
	await expect(karma).toHaveText('44');
	await page.getByRole('button', { name: 'Learn technique for Aikido' }).click();
	await picker.getByRole('textbox').fill('Counterstrike');
	await picker
		.getByRole('button', { name: /^Counterstrike/ })
		.first()
		.click();
	await expect(page.getByRole('list', { name: 'Techniques of Aikido' })).toContainText(
		'Counterstrike'
	);
	await expect(karma).toHaveText('44');
	await page.getByRole('tab', { name: 'Log' }).click();
	await page.getByRole('button', { name: 'Undo Learn Counterstrike' }).click();
	await page.getByRole('button', { name: 'Undo Learn Aikido' }).click();
	await expect(karma).toHaveText('51');

	// Qualities cost twice their karma in play, and negative ones are bought off.
	await page.getByRole('tab', { name: 'Advance' }).click();
	await page.getByRole('button', { name: 'Take quality' }).click();
	await picker.getByRole('textbox').fill('Bad Luck');
	await picker
		.getByRole('button', { name: /^Bad Luck/ })
		.first()
		.click();
	await expect(karma).toHaveText('51');
	await page.getByRole('button', { name: 'Buy off Bad Luck for 24' }).click();
	await expect(karma).toHaveText('27');
	await expect(page.getByTestId('career-qualities')).not.toContainText('Bad Luck');
	await page.getByRole('tab', { name: 'Log' }).click();
	await page.getByRole('button', { name: 'Undo Buy off Bad Luck' }).click();
	await expect(karma).toHaveText('51');
	await page.getByRole('button', { name: 'Undo Add negative quality Bad Luck' }).click();

	await page.getByRole('tab', { name: 'Buy' }).click();
	await page.getByRole('button', { name: 'Buy armor' }).click();
	const dialog = page.getByRole('dialog');
	await dialog.getByRole('textbox').fill('Armor Vest');
	await dialog
		.getByRole('button', { name: /^Armor Vest/ })
		.first()
		.click();
	await expect(nuyen).toHaveText('8,355¥');
	await page.getByRole('tab', { name: 'Log' }).click();
	await expect(page.getByTestId('expense-log')).toContainText('Purchased Armor Vest');

	// Mods are bought for a piece of armor.
	await page.getByRole('tab', { name: 'Buy' }).click();
	await page.getByRole('button', { name: 'Buy mod for Armor Vest' }).last().click();
	await dialog.getByRole('textbox').fill('Fire Resistance');
	await dialog
		.getByRole('button', { name: /^Fire Resistance/ })
		.first()
		.click();
	await expect(nuyen).toHaveText('8,105¥');

	// Another month of a lifestyle is paid from the Buy tab.
	const lifestyles = page.getByTestId('career-lifestyles');
	const first = lifestyles.getByRole('button', { name: /^Pay a month of / }).first();
	const row = lifestyles.locator('li').first();
	const was = Number((await row.innerText()).match(/(\d+)\s+months?/)![1]);
	await first.click();
	await expect(row).toContainText(`${was + 1} months`);
	await page.getByRole('tab', { name: 'Log' }).click();
	await page
		.getByRole('button', { name: /^Undo Lifestyle / })
		.first()
		.click();
	await expect(nuyen).toHaveText('8,105¥');
	await page.getByRole('tab', { name: 'Buy' }).click();

	// Selling the vest at half price brings back half of it and its mod: (500 + 250) / 2.
	await page.getByRole('button', { name: 'Sell Armor Vest' }).first().click();
	await expect(nuyen).toHaveText('8,480¥');

	// Gear whose bonus needs a text asks for it before buying.
	await page.getByRole('button', { name: 'Buy gear' }).click();
	await dialog.getByRole('textbox').fill('Fake SIN');
	await dialog
		.getByRole('button', { name: /^Fake SIN/ })
		.first()
		.click();
	const ask = page.getByRole('dialog', { name: 'Choose for Fake SIN' });
	await ask.getByLabel('Text').fill('Jane Roe');
	await ask.getByRole('button', { name: 'Buy Fake SIN' }).click();
	await page.getByRole('tab', { name: 'Log' }).click();
	await expect(page.getByTestId('expense-log')).toContainText('Purchased Fake SIN');

	// Spirits bind for free in play.
	await page.getByRole('tab', { name: 'Magic' }).click();
	const spirits = page.getByTestId('spirits');
	await expect(spirits).toBeVisible();
	const before = await spirits.locator('li').count();
	await page.getByRole('button', { name: 'Bind', exact: true }).click();
	await expect(spirits.getByRole('button', { name: /^Remove / })).toHaveCount(
		before === 1 && (await spirits.textContent())!.includes('None yet') ? 1 : before + 1
	);
	await expect(karma).toHaveText('51');
});
