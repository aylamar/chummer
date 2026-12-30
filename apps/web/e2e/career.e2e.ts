// SPDX-License-Identifier: GPL-3.0-or-later
// M8 career mode: log karma, spend it, undo it, and buy gear with nuyen on a phone.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { ADMIN, CHARACTERS_DIR, login, importFiles, expectNoZoom } from './helpers.ts';

test.skip(!existsSync(CHARACTERS_DIR), 'Run pnpm fixtures to get the sample characters');
test.skip(({ isMobile }) => !isMobile, 'Career mode is tested on the phone');

test('spend karma, undo it, and buy gear in career mode', async ({ page }) => {
	await login(page, ADMIN.username, ADMIN.password);
	await page.goto('/characters');
	await importFiles(page, join(CHARACTERS_DIR, 'Glessner.chum5'));
	const results = page.getByTestId('import-results');
	await expect(results).toContainText('from Glessner.chum5', { timeout: 60_000 });
	await results.getByRole('link').first().click();
	await page.getByRole('link', { name: 'Edit attributes' }).click();
	await expect(page).toHaveURL(/\/career(\?|$)/);

	const karma = page.getByTestId('karma');
	const nuyen = page.getByTestId('nuyen');
	await expect(karma).toHaveText('11');
	await expect(nuyen).toHaveText('8,855¥');

	await page.getByRole('tab', { name: 'Karma and nuyen' }).click();
	await page.getByRole('button', { name: 'Karma gained' }).click();
	await page.getByLabel('Amount').fill('40');
	await page.getByLabel('Reason').fill('Milk run');
	await page.getByRole('button', { name: 'Add entry' }).click();
	await expect(karma).toHaveText('51');

	await page.getByRole('tab', { name: 'Advance' }).click();
	const raise = page.getByRole('button', { name: 'Raise WIL' });
	const cost = Number((await raise.textContent())!.match(/for (\d+)/)![1]);
	await raise.click();
	expect(cost).toBe(30);
	await expect(karma).toHaveText(String(51 - cost));
	// The change says what it was, and can be taken back right there.
	await expect(page.getByRole('status')).toHaveText(`Raised Willpower for ${cost} karma.`);
	await expect(page.getByTestId('save-state')).toHaveText('Saved');
	await page.getByRole('button', { name: 'Undo', exact: true }).click();
	await expect(page.getByRole('status')).toHaveText('Undone.');
	await expect(karma).toHaveText('51');
	await raise.click();
	await expect(karma).toHaveText(String(51 - cost));

	await page.getByRole('tab', { name: 'Karma and nuyen' }).click();
	await page.getByRole('button', { name: 'Undo Improve WIL' }).click();
	await expect(karma).toHaveText('51');

	// A specialization costs karma (7 by default).
	await page.getByRole('tab', { name: 'Advance' }).click();
	const skills = page.getByTestId('career-skills');
	await skills
		.getByRole('button', { name: /Rating \d/ })
		.first()
		.click();
	await skills.getByRole('combobox', { name: /^New specialization of / }).fill('Testing');
	const learnSpec = page.getByRole('button', { name: /^Learn · \d+ karma$/ });
	const specCost = Number((await learnSpec.textContent())!.match(/(\d+)/)![1]);
	expect(specCost).toBe(7);
	await learnSpec.click();
	await expect(karma).toHaveText(String(51 - specCost));
	await page.getByRole('tab', { name: 'Karma and nuyen' }).click();
	await page.getByRole('button', { name: /^Undo Learn specialization / }).click();
	await expect(karma).toHaveText('51');
	await page.getByRole('tab', { name: 'Advance' }).click();

	// Martial arts cost their style's karma; the first technique comes with it.
	await page.getByRole('tab', { name: 'Advance' }).click();
	await page.getByRole('button', { name: 'Learn martial art' }).click();
	const picker = page.getByRole('dialog');
	await picker.getByRole('textbox').fill('Aikido');
	await picker
		.getByRole('button', { name: /^Aikido.*7 karma/ })
		.first()
		.click();
	// Nothing is spent until the last step, which says what it costs.
	await expect(picker.getByTestId('learn-total')).toHaveText('7 karma');
	await expect(karma).toHaveText('51');
	await picker.getByRole('button', { name: 'Learn Aikido' }).click();
	await expect(karma).toHaveText('44');
	await page.getByRole('button', { name: 'Learn technique for Aikido' }).click();
	await picker.getByRole('textbox').fill('Counterstrike');
	await picker
		.getByRole('button', { name: /^Counterstrike/ })
		.first()
		.click();
	await expect(picker.getByTestId('learn-total')).toHaveText('0 karma');
	await picker.getByRole('button', { name: 'Learn Counterstrike' }).click();
	await expect(page.getByRole('list', { name: 'Techniques of Aikido' })).toContainText(
		'Counterstrike'
	);
	await expect(karma).toHaveText('44');
	await page.getByRole('tab', { name: 'Karma and nuyen' }).click();
	await page
		.getByTestId('karma-log')
		.getByLabel(/Show free entries/)
		.check();
	await page.getByRole('button', { name: 'Undo Learn Counterstrike' }).click();
	await page.getByRole('button', { name: 'Undo Learn Aikido' }).click();
	await expect(karma).toHaveText('51');

	// Qualities cost twice their karma in play, and negative ones are bought off.
	await page.getByRole('tab', { name: 'Advance' }).click();
	await page.getByRole('button', { name: 'Take quality' }).click();
	await picker.getByRole('textbox').fill('Ambidextrous');
	// The list has the price in play, not the 4 karma it costs at creation.
	await expect(picker.getByRole('button', { name: /^Ambidextrous.* 8 karma/ })).toBeVisible();
	await picker.getByRole('textbox').fill('Bad Luck');
	await picker
		.getByRole('button', { name: /^Bad Luck/ })
		.first()
		.click();
	await picker.getByRole('button', { name: 'Take Bad Luck' }).click();
	await expect(karma).toHaveText('51');
	await page.getByRole('button', { name: 'Buy off · 24 karma: Bad Luck' }).click();
	await expect(karma).toHaveText('27');
	await expect(page.getByTestId('career-qualities')).not.toContainText('Bad Luck');
	await page.getByRole('tab', { name: 'Karma and nuyen' }).click();
	await page.getByRole('button', { name: 'Undo Buy off Bad Luck' }).click();
	await expect(karma).toHaveText('51');
	await page
		.getByTestId('karma-log')
		.getByLabel(/Show free entries/)
		.check();
	await page.getByRole('button', { name: 'Undo Add negative quality Bad Luck' }).click();

	await page.getByRole('tab', { name: 'Gear' }).click();
	await page.getByRole('button', { name: 'Buy armor' }).click();
	const dialog = page.getByRole('dialog');
	await dialog.getByRole('textbox').fill('Armor Vest');
	await dialog
		.getByRole('button', { name: /^Armor Vest/ })
		.first()
		.click();
	await dialog.getByRole('button', { name: 'Buy Armor Vest' }).click();
	await expect(dialog).toHaveCount(0);
	await expect(nuyen).toHaveText('8,355¥');
	await page.getByRole('tab', { name: 'Karma and nuyen' }).click();
	await expect(page.getByTestId('nuyen-log')).toContainText('Purchased Armor Vest');

	// Mods are bought for a piece of armor.
	await page.getByRole('tab', { name: 'Gear' }).click();
	const vest = page.getByTestId('inventory-armor').getByRole('button', { name: /^Armor Vest/ });
	await vest.last().click();
	await page.getByRole('button', { name: 'Buy mod for Armor Vest' }).click();
	await dialog.getByRole('textbox').fill('Fire Resistance');
	await dialog
		.getByRole('button', { name: /^Fire Resistance/ })
		.first()
		.click();
	await dialog.getByRole('button', { name: 'Buy Fire Resistance' }).click();
	await expect(dialog).toHaveCount(0);
	await expect(nuyen).toHaveText('8,105¥');

	// Another month of a lifestyle is paid from the Buy tab.
	await page.getByRole('tab', { name: 'Gear' }).click();
	const lifestyles = page.getByTestId('career-lifestyles');
	const first = lifestyles.getByRole('button', { name: /^Pay a month of / }).first();
	const row = lifestyles.locator('li').first();
	const was = Number((await row.innerText()).match(/(\d+)\s+months?/)![1]);
	await first.click();
	await expect(row).toContainText(`${was + 1} months`);
	await page.getByRole('tab', { name: 'Karma and nuyen' }).click();
	await page
		.getByRole('button', { name: /^Undo Lifestyle / })
		.first()
		.click();
	await expect(nuyen).toHaveText('8,105¥');

	// Selling the vest at half price brings back half of it and its mod: (500 + 250) / 2.
	await page.getByRole('tab', { name: 'Gear' }).click();
	await vest.last().click();
	await page.getByRole('button', { name: 'Sell Armor Vest' }).click();
	await expect(page.getByRole('status')).toHaveText('Sold Armor Vest for 375¥.');
	// A sale can be taken back: the vest returns with its mod.
	await page.getByRole('button', { name: 'Undo', exact: true }).click();
	await expect(page.getByRole('status')).toHaveText('Undone.');
	await page.getByRole('button', { name: 'Sell Armor Vest' }).click();
	await expect(nuyen).toHaveText('8,480¥');

	// Gear whose bonus needs a text asks for it before buying.
	await page.getByRole('button', { name: 'Buy gear' }).click();
	await dialog.getByRole('textbox').fill('Fake SIN');
	await dialog
		.getByRole('button', { name: /^Fake SIN/ })
		.first()
		.click();
	// Its price follows the rating.
	await expect(dialog.getByTestId('buy-total')).toHaveText('2,500¥');
	await dialog.getByText('2', { exact: true }).click();
	await expect(dialog.getByTestId('buy-total')).toHaveText('5,000¥');
	await dialog.getByLabel('Text').fill('Jane Roe');
	await dialog.getByRole('button', { name: 'Buy Fake SIN' }).click();
	await page.getByRole('tab', { name: 'Karma and nuyen' }).click();
	await expect(page.getByTestId('nuyen-log')).toContainText('Purchased Fake SIN');
	await page.getByRole('tab', { name: 'Gear' }).click();
	await page.getByLabel('Search gear').fill('Jane Roe');
	await expect(
		page.getByTestId('inventory-gear').getByText('Fake SIN (Jane Roe) R2')
	).toBeVisible();

	// A greyed-out button says why when it is tapped, and does nothing else.
	await page.getByRole('tab', { name: 'Advance' }).click();
	const hint = page.getByTestId('blocked-hint');
	const learnFirst = skills.getByRole('button', { name: /^Learn · \d+ karma$/ });
	await skills
		.getByRole('button', { name: /Rating \d/ })
		.first()
		.click();
	await learnFirst.dispatchEvent('click');
	await expect(hint).toHaveText('Type or choose a specialization first');
	await page.keyboard.press('Escape');
	await expect(hint).toHaveCount(0);
	// The browser reports a scroll after the tap that follows it. The hint stays until the button moves.
	await learnFirst.evaluate(async (button: HTMLElement) => {
		const reported = new Promise((done) => {
			document.addEventListener('scroll', done, { once: true });
		});
		const at = scrollY;
		scrollBy(0, 40);
		if (scrollY === at) scrollBy(0, -40);
		button.click();
		await reported;
	});
	await expect(hint).toBeVisible();
	await page.evaluate(() => scrollTo(0, scrollY > 40 ? 0 : 200));
	await expect(hint).toHaveCount(0);
	await expect(karma).toHaveText('51');

	// Spirits bind for free in play.
	await page.getByRole('tab', { name: 'Magic' }).click();
	const spirits = page.getByTestId('spirits');
	await expect(spirits).toBeVisible();
	const before = await spirits.locator('li').count();
	// Nothing is bound until a type is chosen.
	const bind = page.getByRole('button', { name: 'Bind', exact: true });
	await expect(bind).toBeDisabled();
	await page.getByLabel('Spirit type').selectOption({ index: 1 });
	await bind.click();
	await expect(spirits.getByRole('button', { name: /^Remove / })).toHaveCount(
		before === 1 && (await spirits.textContent())!.includes('None yet') ? 1 : before + 1
	);
	await expect(karma).toHaveText('51');
});

test('manage gear, contacts, reputation and notes in play', async ({ page }) => {
	await login(page, ADMIN.username, ADMIN.password);
	await page.goto('/characters');
	await importFiles(page, join(CHARACTERS_DIR, 'Glessner.chum5'));
	const results = page.getByTestId('import-results');
	await expect(results).toContainText('from Glessner.chum5', { timeout: 60_000 });
	await results.getByRole('link').first().click();
	await page.getByRole('link', { name: 'Edit attributes' }).click();
	await expect(page).toHaveURL(/\/career(\?|$)/);

	// Buy a pistol and a box of rounds, then load and fire it.
	await page.getByRole('tab', { name: 'Gear' }).click();
	const dialog = page.getByRole('dialog');
	await page.getByRole('button', { name: 'Buy weapon' }).click();
	await dialog.getByRole('textbox').fill('Ares Predator V');
	await dialog
		.getByRole('button', { name: /^Ares Predator V/ })
		.first()
		.click();
	await dialog.getByRole('button', { name: 'Buy Ares Predator V' }).click();
	await expect(dialog).toHaveCount(0);
	await page.getByRole('button', { name: 'Buy gear' }).click();
	await dialog.getByRole('textbox').fill('Ammo: Regular Ammo');
	await dialog
		.getByRole('button', { name: /^Ammo: Regular Ammo/ })
		.first()
		.click();
	await dialog.getByLabel(/^Quantity/).fill('20');
	await expect(dialog.getByTestId('buy-total')).toHaveText('40¥');
	await dialog.getByRole('button', { name: 'Buy Ammo: Regular Ammo' }).click();
	await expect(dialog).toHaveCount(0);
	await page.getByRole('tab', { name: 'Gear' }).click();
	await page
		.getByTestId('inventory-weapon')
		.getByRole('button', { name: /^Ares Predator V/ })
		.click();
	const pistolAmmo = page.locator('[data-testid^="ammo-"]').filter({
		has: page.getByRole('button', { name: 'Reload Ares Predator V' })
	});
	await pistolAmmo
		.getByRole('combobox', { name: 'Ammunition for Ares Predator V' })
		.selectOption({ label: 'Ammo: Regular Ammo (20)' });
	await pistolAmmo.getByRole('button', { name: 'Reload Ares Predator V' }).click();
	await expect(pistolAmmo.getByTestId('rounds')).toHaveText('15/15');
	await pistolAmmo.getByRole('button', { name: 'Fire single (1) with Ares Predator V' }).click();
	await expect(pistolAmmo.getByTestId('rounds')).toHaveText('14/15');

	// Matrix: buy a commlink, make it the active device, and mark matrix damage.
	await page.getByRole('tab', { name: 'Gear' }).click();
	await page.getByRole('button', { name: 'Buy gear' }).click();
	await dialog.getByRole('textbox').fill('Meta Link');
	await dialog
		.getByRole('button', { name: /^Meta Link/ })
		.first()
		.click();
	await dialog.getByRole('button', { name: 'Buy Meta Link' }).click();
	await expect(dialog).toHaveCount(0);
	// Until it is saved, the last device is the one he already had.
	await expect(page.getByText(/^Bought Meta Link for/)).toBeVisible();
	await page.getByRole('tab', { name: 'Gear' }).click();
	// Glessner already carries a Meta Link; the new one is listed last.
	const metaLink = page.getByTestId('matrix-devices').locator('li').last();
	await metaLink.getByRole('button', { name: /^Meta Link/ }).click();
	await expect(metaLink.getByTestId('matrix-stats')).toContainText('DP 1');
	await metaLink.getByRole('button', { name: 'Use Meta Link for matrix initiative' }).click();
	await expect(page.getByTestId('matrix-devices').getByText('Active', { exact: true })).toHaveCount(
		1
	);
	await expect(metaLink.getByText('Active', { exact: true })).toBeVisible();
	await metaLink.getByRole('button', { name: 'Raise Matrix damage on Meta Link' }).click();
	await expect(metaLink.getByTestId('matrix-cm')).toHaveText('1/9');

	// Vehicles: buy a drone and mark damage on it.
	await page.getByRole('tab', { name: 'Gear' }).click();
	await page.getByRole('button', { name: 'Buy vehicle' }).click();
	await dialog.getByRole('textbox').fill('MCT Fly-Spy');
	await dialog
		.getByRole('button', { name: /^MCT Fly-Spy/ })
		.first()
		.click();
	await dialog.getByRole('button', { name: 'Buy MCT Fly-Spy' }).click();
	await expect(dialog).toHaveCount(0);
	await page.getByRole('tab', { name: 'Gear' }).click();
	const drone = page.getByTestId('inventory-vehicle').locator('li').last();
	await drone.getByRole('button', { name: /^MCT Fly-Spy/ }).click();
	await drone.getByRole('button', { name: /^Raise Damage on MCT Fly-Spy/ }).click();
	await expect(drone.getByTestId('vehicle-cm')).toHaveText(/^1\//);

	// Drugs: buy two doses of Jazz, take one, and build a custom drug.
	await page.getByRole('button', { name: 'Buy drug' }).click();
	await dialog.getByRole('textbox').fill('Jazz');
	await dialog.getByRole('button', { name: /^Jazz/ }).first().click();
	const jazz = page.getByTestId('drug-Jazz');
	await expect(jazz.getByTestId('drug-effects')).toContainText('Initiative dice +2');
	await jazz.getByRole('button', { name: 'Take a dose' }).click();
	await expect(jazz.getByTestId('drug-qty')).toHaveText('0');
	await expect(jazz.getByRole('checkbox', { name: 'In effect' })).toBeChecked();
	await page.getByRole('button', { name: 'Build a drug' }).click();
	const builder = page.getByTestId('drug-builder');
	await builder.getByRole('textbox', { name: 'Drug name' }).fill('Red Line');
	await builder.getByRole('combobox', { name: 'Foundation' }).selectOption('Tank');
	await builder.getByRole('combobox', { name: 'Block or enhancer' }).selectOption('Crush');
	await builder.getByRole('button', { name: 'Add', exact: true }).click();
	await builder.getByRole('button', { name: 'Buy the drug' }).click();
	await expect(page.getByTestId('drug-Red Line')).toContainText('Tank, Crush');

	// Calendar: start it, add a week and write notes.
	await page.getByRole('tab', { name: 'More' }).click();
	await page.getByRole('tab', { name: 'Calendar' }).click();
	const calendar = page.getByTestId('calendar');
	await calendar.getByLabel('Start year').fill('2080');
	await calendar.getByLabel('Start week').fill('52');
	await calendar.getByRole('button', { name: 'Start the calendar' }).click();
	await expect(calendar.getByTestId('calendar-week')).toHaveCount(1);
	await calendar.getByRole('button', { name: 'Add a week' }).click();
	await expect(calendar.getByTestId('calendar-week').first()).toContainText('2081, week 1');
	await calendar.getByLabel('Notes for 2081, week 1').fill('Ran the Ares job');
	const noted = page.waitForResponse((r) => r.url().endsWith('/edit') && r.ok());
	await calendar.getByLabel('Notes for 2081, week 1').blur();
	await noted;
	await page.reload();
	await page.getByRole('tab', { name: 'More' }).click();
	await page.getByRole('tab', { name: 'Calendar' }).click();
	await expect(calendar.getByLabel('Notes for 2081, week 1')).toHaveValue('Ran the Ares job');

	// Effects: a limit modifier and a custom improvement that can be switched off.
	await page.getByRole('tab', { name: 'More' }).click();
	await page.getByRole('tab', { name: 'Effects' }).click();
	const effects = page.getByTestId('effects');
	await effects.getByLabel('Limit modifier name').fill('Formal wear');
	await effects.getByLabel('Limit', { exact: true }).selectOption('Social');
	await effects.getByRole('button', { name: 'Add modifier' }).click();
	await expect(effects.getByTestId('limit-modifiers')).toContainText('Formal wear');
	await effects.getByText('Advanced: custom improvements').click();
	await effects.getByLabel('Search bonuses').fill('physical boxes');
	await effects.getByRole('button', { name: /^Physical damage boxes PhysicalCM/ }).click();
	await effects.getByLabel('Improvement name').fill('Old injury');
	await effects.getByRole('button', { name: 'Add improvement' }).click();
	const toggle = effects.getByRole('checkbox', { name: 'Apply Old injury' });
	await expect(toggle).toBeChecked();
	await toggle.uncheck();
	await expect(toggle).not.toBeChecked();

	// Gear: file armor under a new location, take it off, and write a note.
	await page.getByRole('tab', { name: 'Gear' }).click();
	const inventory = page.getByTestId('inventory');
	const armor = page.getByTestId('inventory-armor');
	await armor
		.getByRole('button', { name: /Armor \d/ })
		.first()
		.click();
	const location = inventory.getByRole('combobox', { name: /^Location of / }).first();
	await location.selectOption({ label: 'New location…' });
	await expect(location).toHaveValue('');
	await expectNoZoom(page);
	await armor.getByLabel(/^New location for /).fill('Safehouse');
	await armor.getByRole('button', { name: 'Put it there' }).click();
	await expect(location).toHaveValue('Safehouse');
	await armor.getByText('Locations (1)').click();
	await expect(inventory.getByRole('button', { name: 'Remove location Safehouse' })).toBeVisible();
	const equipped = inventory.getByRole('checkbox', { name: /^Equipped/ }).first();
	const was = await equipped.isChecked();
	await equipped.click();
	await expect(equipped).toBeChecked({ checked: !was });
	await inventory
		.getByRole('button', { name: /^Notes for / })
		.first()
		.click();
	await inventory.getByRole('textbox', { name: /^Notes for / }).fill('Smells of smoke');
	await inventory.getByRole('button', { name: 'Save notes' }).click();
	await expect(armor.getByText('Smells of smoke')).toBeVisible();
	await expect(armor.getByRole('button', { name: /Has notes/ })).toHaveCount(1);

	// Contacts can be met in play.
	await page.getByRole('tab', { name: 'Contacts' }).click();
	await page.getByRole('button', { name: 'Add contact' }).click();
	await page.getByLabel('Contact name').fill('Sly');
	await page.getByLabel('Contact role').fill('Fixer');
	await page.getByRole('button', { name: 'Add', exact: true }).click();
	await expect(page.getByTestId('contact-editor')).toContainText('Sly');
	// Link Sly to another of the user's characters, then unlink.
	const link = page.getByLabel('Sly linked character');
	await link.selectOption({ index: 1 });
	const open = page.getByTestId('contact-editor').getByRole('link', { name: 'Open' });
	await expect(open).toHaveAttribute('href', /^\/characters\/[\w-]+$/);
	await link.selectOption('');
	await expect(open).toHaveCount(0);

	// Reputation adjustments change the totals; the profile is kept.
	await page.getByRole('tab', { name: 'More' }).click();
	await page.getByRole('tab', { name: 'Profile' }).click();
	const cred = page.getByTestId('rep-streetCred');
	const before = Number(await cred.innerText());
	await page.getByRole('button', { name: 'Raise Street cred adjustment' }).click();
	await expect(cred).toHaveText(String(before + 1));
	await page.getByLabel('Background').fill('Owes Sly a favour');
	const saved = page.waitForResponse((r) => r.url().endsWith('/edit') && r.ok());
	await page.getByLabel('Background').blur();
	await saved;
	await page.reload();
	await page.getByRole('tab', { name: 'More' }).click();
	await page.getByRole('tab', { name: 'Profile' }).click();
	await expect(page.getByLabel('Background')).toHaveValue('Owes Sly a favour');
});

test('buy a cyberdeck and swap two of its attributes', async ({ page }) => {
	await login(page, ADMIN.username, ADMIN.password);
	await page.goto('/characters');
	await importFiles(page, join(CHARACTERS_DIR, 'Glessner.chum5'));
	const results = page.getByTestId('import-results');
	await expect(results).toContainText('from Glessner.chum5', { timeout: 60_000 });
	await results.getByRole('link').first().click();
	await page.getByRole('link', { name: 'Edit attributes' }).click();
	await page.getByRole('tab', { name: 'Karma and nuyen' }).click();
	await page.getByRole('button', { name: 'Nuyen gained' }).click();
	await page.getByLabel('Amount').fill('100000');
	await page.getByLabel('Reason').fill('Data steal');
	await page.getByRole('button', { name: 'Add entry' }).click();
	await expect(page.getByTestId('nuyen')).toHaveText('108,855¥');

	await page.getByRole('tab', { name: 'Gear' }).click();
	await page.getByRole('button', { name: 'Buy gear' }).click();
	const dialog = page.getByRole('dialog');
	await dialog.getByRole('textbox').fill('Erika MCD-1');
	await dialog
		.getByRole('button', { name: /^Erika MCD-1/ })
		.first()
		.click();
	await dialog.getByRole('button', { name: 'Buy Erika MCD-1' }).click();
	await expect(dialog).toHaveCount(0);
	const deck = page.getByTestId('matrix-devices').locator('li', { hasText: 'Erika MCD-1' });
	await deck.getByRole('button', { name: /^Erika MCD-1/ }).click();
	const stats = deck.getByTestId('matrix-stats');
	await expect(stats).toContainText(/Attack\s*4\s*Sleaze\s*3\s*DP\s*2\s*Firewall\s*1/);
	await deck
		.getByRole('combobox', { name: 'First attribute to swap on Erika MCD-1' })
		.selectOption('Sleaze');
	await deck
		.getByRole('combobox', { name: 'Second attribute to swap on Erika MCD-1' })
		.selectOption('Firewall');
	await deck.getByRole('button', { name: 'Swap attributes on Erika MCD-1' }).click();
	await expect(stats).toContainText(/Attack\s*4\s*Sleaze\s*1\s*DP\s*2\s*Firewall\s*3/);
});

test('sustain a spell, overclock a deck and switch clips in the editor', async ({ page }) => {
	await login(page, ADMIN.username, ADMIN.password);
	await page.goto('/characters');
	await importFiles(page, join(CHARACTERS_DIR, 'Glessner.chum5'));
	const results = page.getByTestId('import-results');
	await expect(results).toContainText('from Glessner.chum5', { timeout: 60_000 });
	await results.getByRole('link').first().click();
	await expect(page.getByTestId('character-name')).toBeVisible();
	const sheet = page.url().replace(/\?.*/, '');
	const buy = (kind: string, name: string, qty = 1) => ({
		type: 'buy',
		item: { type: 'addItem', kind, name, qty },
		free: true
	});
	const edited = await page.request.post(`/api/characters/${sheet.split('/').at(-1)}/edit`, {
		headers: { origin: new URL(sheet).origin },
		data: {
			version: 1,
			commands: [
				{ type: 'addExpense', kind: 'Karma', amount: 50, reason: 'Run' },
				{ type: 'takeQuality', name: 'Overclocker' },
				buy('gear', 'Erika MCD-1'),
				buy('weapon', 'Ares Predator V'),
				buy('gear', 'Ammo: Regular Ammo', 20)
			]
		}
	});
	expect([edited.status(), edited.ok() ? '' : await edited.text()]).toEqual([200, '']);
	await page.goto(`${sheet}/career`);

	await page.getByRole('tab', { name: 'Gear' }).click();
	const deck = page.getByTestId('matrix-devices').locator('li', { hasText: 'Erika MCD-1' });
	await deck.getByRole('button', { name: /^Erika MCD-1/ }).click();
	const stats = deck.getByTestId('matrix-stats');
	await expect(stats).toContainText(/Attack\s*4\s*Sleaze\s*3/);
	await deck.getByLabel('Overclocked').selectOption({ label: 'Sleaze' });
	await expect(stats).toContainText(/Attack\s*4\s*Sleaze\s*4/);
	await deck.getByLabel('Overclocked').selectOption({ label: 'None' });
	await expect(stats).toContainText(/Attack\s*4\s*Sleaze\s*3/);

	// A spare clip gives the pistol a second one, with its own rounds.
	const gun = page.getByTestId('inventory-weapon');
	await gun.getByRole('button', { name: /^Ares Predator V/ }).click();
	const clip = gun.getByRole('combobox', { name: 'Clip in use for Ares Predator V' });
	await expect(gun.getByRole('button', { name: 'Reload Ares Predator V' })).toBeVisible();
	await expect(clip).toHaveCount(0);
	await gun.getByRole('button', { name: 'Buy accessory for Ares Predator V' }).click();
	const dialog = page.getByRole('dialog');
	await dialog.getByRole('textbox').fill('Spare Clip');
	await dialog
		.getByRole('button', { name: /^Spare Clip/ })
		.first()
		.click();
	await dialog.getByRole('button', { name: 'Buy Spare Clip' }).click();
	await expect(dialog).toHaveCount(0);
	await expect(clip.locator('option')).toHaveText(['Clip 1: 0', 'Clip 2: 0']);
	await clip.selectOption('1');
	await expect(page.getByText('Switched the clip of Ares Predator V.')).toBeVisible();
	await gun
		.getByRole('combobox', { name: 'Ammunition for Ares Predator V' })
		.selectOption({ label: 'Ammo: Regular Ammo (20)' });
	await gun.getByRole('button', { name: 'Reload Ares Predator V' }).click();
	await expect(clip.locator('option')).toHaveText(['Clip 1: 0', 'Clip 2: 15']);
	await gun.getByRole('button', { name: 'Unload Ares Predator V' }).click();
	await expect(clip.locator('option')).toHaveText(['Clip 1: 0', 'Clip 2: 0']);

	// A sustained spell costs dice until it is dropped.
	await page.getByRole('tab', { name: 'More' }).click();
	await page.getByRole('tab', { name: 'Effects' }).click();
	const effects = page.getByTestId('effects');
	await effects.getByLabel('Spell or form to sustain').selectOption({ index: 1 });
	await effects.getByRole('button', { name: 'Raise Force to sustain' }).click();
	const force = await effects
		.getByRole('group', { name: 'Force to sustain' })
		.locator('[aria-live]')
		.innerText();
	await effects.getByRole('button', { name: 'Sustain', exact: true }).click();
	await expect(effects.getByTestId('sustaining-penalty')).toHaveText('-2 dice');
	const spell = effects.getByTestId('sustained').getByRole('listitem');
	const level = (name: RegExp) => spell.getByRole('group', { name }).locator('[aria-live]');
	await expect(level(/^Force of/)).toHaveText(force);
	await spell.getByRole('button', { name: /^Lower Force of/ }).click();
	await expect(level(/^Force of/)).toHaveText(String(Number(force) - 1));
	await spell.getByRole('button', { name: /^Raise Net hits of/ }).click();
	await expect(level(/^Net hits of/)).toHaveText('1');
	// Someone else's spell does not.
	await spell.getByRole('checkbox', { name: /^By / }).uncheck();
	await expect(effects.getByTestId('sustaining-penalty')).toHaveCount(0);
	await spell.getByRole('button', { name: /^Stop sustaining/ }).click();
	await expect(spell).toHaveCount(0);

	// The balance chart tells what an entry was, under the finger.
	await page.getByRole('tab', { name: 'Karma and nuyen' }).click();
	const chart = page.getByRole('img', { name: /^Karma .*over \d+ entries/ });
	const { width } = (await chart.boundingBox())!;
	await chart.click({ position: { x: width - 1, y: 20 } });
	await expect(page.locator('figure').filter({ has: chart })).toContainText('Overclocker');
});
