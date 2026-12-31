// SPDX-License-Identifier: GPL-3.0-or-later
// M7 acceptance: a street samurai and a mage are built from scratch on a phone with each of the four
// build methods and finished, and the server refuses a tampered save.
import { existsSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { ADMIN, DATA_DIR, login, expectNoZoom } from './helpers.ts';

test.skip(!existsSync(DATA_DIR), 'Run pnpm fixtures to get the rules data');
test.skip(({ isMobile }) => !isMobile, 'Character building is tested on the phone');

async function start(page: Page, name: string, method: string) {
	await login(page, ADMIN.username, ADMIN.password);
	await page.goto('/characters');
	await page.getByRole('link', { name: 'New character' }).click();
	await page.getByLabel('Name').fill(name);
	await page.getByLabel(method).check();
	await page.getByRole('button', { name: 'Start building' }).click();
	await expect(page).toHaveURL(/\/build$/);
	await expect(page.getByTestId('points-bar')).toBeVisible();
}

const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true }).click();

/** Wait for every queued save to finish. */
async function settled(page: Page) {
	await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
}

async function raise(page: Page, label: string, times: number) {
	const group = page.getByRole('group', { name: label, exact: true });
	for (let i = 0; i < times; i++) {
		const before = Number(await group.locator('[aria-live]').textContent());
		await group.getByRole('button', { name: `Raise ${label}` }).click();
		await expect(group.locator('[aria-live]')).toHaveText(String(before + 1));
	}
}

async function pick(page: Page, button: string, search: string, name = search) {
	await page.getByRole('button', { name: button }).click();
	const dialog = page.getByRole('dialog');
	await dialog.getByRole('textbox').fill(search);
	await dialog
		.getByRole('button', { name: new RegExp(`^${escape(name)}`) })
		.first()
		.click();
	// Things bought with nuyen ask for a rating, a quantity and so on first.
	if (/^Add (weapon|armor|gear|vehicle|cyberware|bioware|accessory|mod|part|item)/.test(button))
		await dialog.getByRole('button', { name: `Add ${name}` }).click();
	await expect(dialog).toBeHidden();
	await settled(page);
}
/** Open an item's row on the Gear tab, to reach its controls. */
const unfold = (page: Page, name: string) =>
	page
		.getByRole('tabpanel')
		.getByRole('button', { name: new RegExp(`^${escape(name)}`), expanded: false })
		.click();
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

async function priorities(page: Page, p: Record<string, string>) {
	await expect(page.locator('#prio-skills')).toContainText('A: 46 skill points, 10 group points');
	for (const [key, value] of Object.entries(p)) {
		await page.locator(`#prio-${key}`).selectOption(value);
		await settled(page);
	}
}

/** What a pool in the points bar has left, as shown. */
const left = (page: Page, key: string) => page.getByTestId(`pool-${key}`).getByTestId('left');

async function finish(page: Page) {
	await tab(page, 'Finish');
	await expect(page.getByTestId('build-problems')).toHaveCount(0);
	// Starting nuyen: finishing waits for the lifestyle's dice result.
	const button = page.getByRole('button', { name: 'Move to career mode' });
	await expect(button).toBeDisabled();
	await page.getByRole('button', { name: 'Roll', exact: true }).click();
	await expect(page.getByTestId('starting-nuyen-total')).toContainText('¥ from the roll');
	await button.click();
	await expect(page).not.toHaveURL(/\/build$/);
	await expect(page.getByText('Career ·')).toBeVisible();
}

/** Move to career mode whatever is missing, with karma to spend, and open the editor there. */
async function play(page: Page, karma: number) {
	const id = /characters\/([^/]+)/.exec(page.url())![1];
	const { origin } = new URL(page.url());
	const edit = async (data: object) => {
		const current = await page.request.get(`/api/characters/${id}/version`);
		const { stamp } = (await current.json()) as { stamp: string };
		const res = await page.request.post(`/api/characters/${id}/edit`, {
			headers: { origin },
			data: { version: parseInt(stamp), ...data }
		});
		expect(res.ok(), await res.text()).toBe(true);
	};
	await edit({ commands: [], finish: { roll: 1, ignoreProblems: true } });
	await edit({
		commands: [{ type: 'addExpense', kind: 'Karma', amount: karma, reason: 'Milk run' }]
	});
	await page.goto(`/characters/${id}/career`);
	await expect(page.getByTestId('karma')).toBeVisible();
}

const METHODS = [
	{ method: 'Priority', label: 'Priority' },
	{ method: 'SumtoTen', label: 'Sum to Ten' },
	{ method: 'Karma', label: 'Point buy (karma)' },
	{ method: 'LifeModule', label: 'Life modules' }
] as const;
type Method = (typeof METHODS)[number]['method'];
const usesPriorities = (m: Method) => m === 'Priority' || m === 'SumtoTen';

/** Attribute or skill steppers: points in priority builds, karma otherwise. */
const levels = (m: Method, name: string) => `${name} ${usesPriorities(m) ? 'points' : 'karma'}`;

async function skill(page: Page, m: Method, name: string, rating: number) {
	await pick(page, 'Add skill', name);
	await raise(page, levels(m, name), rating - 1);
}

async function nationality(page: Page, m: Method) {
	if (m !== 'LifeModule') return;
	await tab(page, 'Life modules');
	await pick(page, 'Add Nationality module', 'General UCAS');
	await expect(page.getByTestId('life-modules')).toContainText('General UCAS');
}

for (const { method, label } of METHODS) {
	test(`build a street samurai (${label})`, async ({ page }) => {
		await start(page, `Razor ${method}`, label);
		// Points mean nothing before the priorities, so the other steps lead back to them.
		await tab(page, 'Skills');
		const first = page.getByRole('button', { name: 'Pick your priorities first' });
		if (usesPriorities(method)) await first.click();
		else {
			await expect(first).toHaveCount(0);
			await tab(page, 'Basics');
		}
		if (usesPriorities(method))
			await priorities(page, {
				metatype: 'C',
				attributes: 'A',
				special: 'E',
				skills: 'D',
				resources: 'B'
			});
		else await raise(page, 'Karma for nuyen', 25);
		await pick(page, 'Change', 'Ork');
		await expect(page.getByTestId('metatype')).toHaveText('Ork');
		await nationality(page, method);

		await tab(page, 'Attributes');
		await raise(page, levels(method, 'BOD'), 3);
		await raise(page, levels(method, 'AGI'), 4);
		await raise(page, levels(method, 'REA'), 3);
		await raise(page, levels(method, 'STR'), 2);

		await tab(page, 'Skills');
		await skill(page, method, 'Automatics', 5);
		await skill(page, method, 'Pistols', 4);

		await tab(page, 'Gear');
		await pick(page, 'Add weapon', 'Ares Alpha');
		await pick(page, 'Add armor', 'Armor Jacket');
		await pick(page, 'Add cyberware', 'Wired Reflexes');
		await expect(page.getByTestId('items-cyberware')).toContainText('Wired Reflexes');
		await expect(page.getByTestId('items-weapon')).toContainText('Ares Alpha');
		await expect(page.getByTestId('items-weapon')).toContainText('2,650¥');
		await expect(first).toHaveCount(0);

		await tab(page, 'Contacts');
		await page.getByRole('button', { name: 'Add contact' }).click();
		await page.getByLabel('Contact name').fill('Mister Johnson');
		await page.getByLabel('Contact role').fill('Fixer');
		await page.getByRole('button', { name: 'Add', exact: true }).click();
		await expect(page.getByTestId('contact-editor')).toContainText('Mister Johnson');
		await page.getByLabel('Mister Johnson Family').check();
		await expect(page.getByLabel('Mister Johnson Family')).toBeChecked();
		const contact = page.getByTestId('contact-editor');
		await contact.getByLabel('Location', { exact: true }).fill('Redmond');
		await contact.getByLabel('Notes', { exact: true }).fill('Pays late.');
		await contact.getByLabel('Name', { exact: true }).fill('Mister Smith');
		await contact.getByLabel('Name', { exact: true }).blur();
		await settled(page);
		await expect(contact).toContainText('Mister Smith');
		await expect(contact).toContainText('Redmond');
		await expect(contact.getByLabel('Notes', { exact: true })).toHaveValue('Pays late.');

		// The points bar shows Chummer's arithmetic. Karma build: 800 - Ork 50 - 25 for nuyen
		// - attributes 250 (BOD 4->7 90, AGI 1->5 70, REA 1->4 45, STR 3->5 45, at new rating x 5)
		// - Automatics 30 and Pistols 20 (2 to learn, then new rating x 2) = 425. Life modules start
		// at 750 and pay 15 for General UCAS plus 5 for its FreeNegativeQualities with no SINner
		// taken. Nuyen: Ares Alpha 2,650 + Armor Jacket 1,000 + Wired Reflexes 1 39,000 = 42,650
		// from 275,000 (resources B) or 50,000 (25 karma x 2,000).
		await settled(page);
		const expected = {
			Priority: ['25', '232,350'],
			SumtoTen: ['25', '232,350'],
			Karma: ['425', '7,350'],
			LifeModule: ['355', '7,350']
		}[method];
		await expect(left(page, 'karma')).toHaveText(expected[0]);
		await expect(left(page, 'nuyen')).toHaveText(expected[1]);
		await finish(page);
		await expect(page.getByTestId('character-name')).toHaveText(`Razor ${method}`);
	});

	test(`build a mage (${label})`, async ({ page }) => {
		await start(page, `Hex ${method}`, label);
		if (usesPriorities(method)) {
			await priorities(page, {
				metatype: 'D',
				attributes: 'B',
				special: 'A',
				skills: 'C',
				resources: 'E'
			});
			await page.locator('#talent').selectOption('Magician');
			await settled(page);
		} else await raise(page, 'Karma for nuyen', 2);
		await pick(page, 'Change', 'Elf');
		await nationality(page, method);
		if (!usesPriorities(method)) {
			await tab(page, 'Qualities');
			await pick(page, 'Add quality', 'Magician');
			await expect(page.getByTestId('items-quality')).toContainText('Magician');
		}

		await tab(page, 'Attributes');
		await raise(page, levels(method, 'WIL'), 4);
		await raise(page, levels(method, 'LOG'), 3);
		if (!usesPriorities(method)) await raise(page, 'MAG karma', 4);

		await tab(page, 'Skills');
		await skill(page, method, 'Spellcasting', 6);
		await skill(page, method, 'Summoning', 4);

		await tab(page, 'Magic');
		await pick(page, 'Choose tradition', 'Hermetic');
		await expect(page.getByTestId('tradition')).toHaveText('Hermetic');
		await pick(page, 'Add spell', 'Manabolt');
		await pick(page, 'Add spell', 'Heal');
		await expect(page.getByTestId('items-spell')).toContainText('Manabolt');
		// Initiate, take a metamagic, then take the grade back to stay in budget.
		await page.getByRole('button', { name: 'Initiate to grade 1' }).click();
		await pick(page, 'Add art to grade 1', 'Centering');
		await pick(page, 'Add metamagic to grade 1', 'Centering');
		await pick(page, 'Add metamagic to grade 1', 'Improved Astral Form');
		await expect(page.getByRole('list', { name: 'Initiation grade 1' })).toContainText(
			'Improved Astral Form'
		);
		await page.getByRole('button', { name: 'Take back grade 1' }).click();
		await expect(page.getByTestId('initiation')).toContainText('Not initiated yet.');

		await tab(page, 'Gear');
		await pick(page, 'Add lifestyle', 'Low');
		// Karma build: 800 - Elf 40 - Magician 30 - 2 for nuyen - WIL 1->5 70 - LOG 1->4 45
		// - MAG 1->5 70 - Spellcasting 42 - Summoning 20 - two spells at 5 = 471. Life modules: 750,
		// General UCAS 15 + 5, and its free LOG level makes LOG 2->5 cost 60. With priorities the
		// two spells come from the ten free ones of Magician A.
		await settled(page);
		const expected = {
			Priority: ['25', '4,000'],
			SumtoTen: ['25', '4,000'],
			Karma: ['471', '2,000'],
			LifeModule: ['386', '2,000']
		}[method];
		await expect(left(page, 'karma')).toHaveText(expected[0]);
		await expect(left(page, 'nuyen')).toHaveText(expected[1]);
		if (usesPriorities(method)) await expect(left(page, 'spells')).toHaveText('8');

		await finish(page);
		await page.getByRole('tab', { name: 'Magic' }).click();
		await expect(page.getByRole('tabpanel')).toContainText('Manabolt');
	});
}

test('the server refuses a tampered save', async ({ page }) => {
	await start(page, 'Cheater', 'Priority');
	const id = /characters\/([^/]+)\/build/.exec(page.url())![1];
	const edit = (body: unknown) => page.request.post(`/api/characters/${id}/edit`, { data: body });

	const tampered = await edit({
		version: 1,
		commands: [{ type: 'setAttribute', abbrev: 'AGI', karma: 12 }]
	});
	expect(tampered.status()).toBe(422);
	expect(((await tampered.json()) as { problems: string[] }).problems.join()).toMatch(/AGI/);

	const stale = await edit({ version: 0, commands: [] });
	expect(stale.status()).toBe(409);

	// A legal-looking save that overspends cannot be finished.
	const over = await edit({
		version: 1,
		commands: [
			{ type: 'setNuyenKarma', karma: 10 },
			{ type: 'setAttribute', abbrev: 'BOD', base: 5 }
		],
		finish: { roll: 3 }
	});
	expect(over.status()).toBe(422);
});

test('a life module that asks for choices', async ({ page }) => {
	await start(page, 'Star', 'Life modules');
	await tab(page, 'Life modules');
	await page.getByRole('button', { name: 'Add Real Life module' }).click();
	const picker = page.getByRole('dialog');
	await picker.getByRole('textbox').fill('Celebrity');
	await picker
		.getByRole('button', { name: /^Celebrity/ })
		.first()
		.click();
	const choices = page.getByRole('dialog', { name: 'Choices for Celebrity' });
	await choices.getByLabel('Attribute 1').selectOption('STR');
	await choices.getByLabel('Attribute 2').selectOption('LOG');
	await choices.getByRole('button', { name: 'Add Celebrity' }).click();
	await settled(page);
	await expect(page.getByTestId('life-modules')).toContainText('Celebrity');
	await tab(page, 'Attributes');
	await expect(page.getByTestId('attribute-editor')).toContainText(/LOG Logic\s*2 of/);

	// The story builder writes a background from the modules.
	await tab(page, 'Basics');
	const builder = page.getByTestId('story-builder');
	await builder.getByRole('button', { name: 'Write a story from the life modules' }).click();
	const story = builder.locator('p');
	await expect(story).toContainText('Star');
	await expect(story).not.toContainText('$');
	const text = await story.innerText();
	await builder.getByRole('button', { name: 'Use as background' }).click();
	await expect(page.getByLabel('Background')).toHaveValue(text);
});

test('a mentor spirit with a bonus choice', async ({ page }) => {
	await start(page, 'Bearclaw', 'Point buy (karma)');
	await tab(page, 'Qualities');
	await pick(page, 'Add quality', 'Mystic Adept');
	await pick(page, 'Add quality', 'Mentor Spirit');
	await tab(page, 'Magic');
	await page.getByRole('button', { name: 'Choose mentor spirit' }).click();
	const picker = page.getByRole('dialog');
	await picker.getByRole('textbox').fill('Bear');
	await picker.getByRole('button', { name: /^Bear/ }).first().click();
	const choices = page.getByRole('dialog', { name: 'Choices for Bear' });
	await choices.getByLabel('Choice 1').selectOption('Adept: 1 free level of Rapid Healing');
	await choices.getByRole('button', { name: 'Choose Bear' }).click();
	await settled(page);
	await expect(page.getByTestId('mentor')).toContainText('Bear');
	await expect(page.getByTestId('mentor')).toContainText('Rapid Healing');
	// The free power is listed, and goes with the mentor.
	const powers = page.getByTestId('items-power');
	await expect(powers).toContainText('Rapid Healing');
	await expect(powers).toContainText('Free');
	await page.getByRole('button', { name: 'Choose mentor spirit' }).click();
	await picker.getByRole('textbox').fill('Dog');
	await picker.getByRole('button', { name: /^Dog/ }).first().click();
	const dog = page.getByRole('dialog', { name: 'Choices for Dog' });
	await dog.getByLabel('Choice 1').selectOption('Adept: 2 free Improved Sense powers');
	await dog.getByRole('button', { name: 'Choose Dog' }).click();
	await settled(page);
	await expect(powers).not.toContainText('Rapid Healing');
	const sense = page.getByTestId('mentor').getByLabel('Improved Sense').first();
	await sense.fill('Smell');
	await sense.press('Enter');
	await settled(page);
	await expect(powers).toContainText('Improved Sense (Smell)');
});

test('a quality that asks for a skill', async ({ page }) => {
	await start(page, 'Ace', 'Point buy (karma)');
	await tab(page, 'Qualities');
	await page.getByRole('button', { name: 'Add quality' }).click();
	const picker = page.getByRole('dialog');
	await picker.getByRole('textbox').fill('Aptitude');
	await picker
		.getByRole('button', { name: /^Aptitude/ })
		.first()
		.click();
	const ask = page.getByRole('dialog', { name: 'Choose for Aptitude' });
	await ask.getByLabel('Skill').selectOption('Pistols');
	await ask.getByRole('button', { name: 'Add Aptitude' }).click();
	await settled(page);
	await expect(page.getByTestId('items-quality')).toContainText('Aptitude (Pistols)');
	// Martial arts and their techniques.
	await pick(page, 'Add martial art', 'Aikido');
	await pick(page, 'Add technique to Aikido', 'Counterstrike');
	await expect(page.getByRole('list', { name: 'Techniques on Aikido' })).toContainText(
		'Counterstrike'
	);
});

test('limbs go on a side and items the character may not take are marked', async ({ page }) => {
	await start(page, 'Lefty', 'Point buy (karma)');
	await raise(page, 'Karma for nuyen', 10);
	await tab(page, 'Qualities');
	await page.getByRole('button', { name: 'Add quality' }).click();
	const picker = page.getByRole('dialog');
	await picker.getByRole('textbox').fill('Mentor Spirit');
	const mentor = picker.getByRole('button', { name: /^Mentor Spirit/ }).first();
	await expect(mentor).toBeDisabled();
	await expect(mentor).toContainText('Not available: One of: Quality: Adept');
	// Each result says what it does.
	await picker.getByRole('textbox').fill('Catlike');
	await expect(picker.getByRole('button', { name: /^Catlike/ })).toContainText(
		'+2 dice on Sneaking'
	);
	await page.keyboard.press('Escape');
	await tab(page, 'Gear');
	await page.getByRole('button', { name: 'Add cyberware' }).click();
	await expect(page.getByRole('dialog')).toContainText(/Showing the first \d+ of [\d,]+\. Search/);
	await picker.getByRole('textbox').fill('Obvious Full Arm');
	await picker
		.getByRole('button', { name: /^Obvious Full Arm/ })
		.first()
		.click();
	await picker.getByLabel('Side').selectOption('Left');
	await picker.getByRole('button', { name: 'Add Obvious Full Arm' }).click();
	await expect(picker).toBeHidden();
	await settled(page);
	await expect(page.getByTestId('items-cyberware')).toContainText(/Obvious Full Arm\s*Left/);
	// Prototype transhuman: the quality asks for its negative quality, then ware can use it.
	await tab(page, 'Qualities');
	await page.getByRole('button', { name: 'Add quality' }).click();
	await picker.getByRole('textbox').fill('Prototype Transhuman');
	await picker
		.getByRole('button', { name: /^Prototype Transhuman/ })
		.first()
		.click();
	const proto = page.getByRole('dialog', { name: 'Choose for Prototype Transhuman' });
	await proto.getByLabel('Quality').selectOption('Wanted');
	await proto.getByRole('button', { name: 'Add Prototype Transhuman' }).click();
	await settled(page);
	await expect(page.getByTestId('items-quality')).toContainText('Wanted');
	await tab(page, 'Gear');
	await unfold(page, 'Obvious Full Arm');
	await page.getByTestId('items-cyberware').getByLabel('Prototype').check();
	await settled(page);
	await expect(page.getByTestId('items-cyberware')).toContainText(/Left · Standard · 0 essence/);
	// Lifestyle qualities change the monthly cost.
	await pick(page, 'Add lifestyle', 'Low');
	await unfold(page, 'Low');
	await pick(page, 'Add quality to Low', 'Cramped');
	await expect(page.getByRole('list', { name: 'Qualities on Low' })).toContainText('Cramped');
	await expect(page.getByTestId('items-lifestyle')).toContainText('1,800¥ a month');
	// An advanced lifestyle buys comforts with lifestyle points: 10% more a point.
	const low = page.getByTestId('lifestyle-points').getByTestId('lifestyle-Low');
	await low.getByLabel('Advanced').check();
	await expect(low.getByTestId('lifestyle-lp')).toHaveText('2 of 3 LP left');
	await low.getByRole('button', { name: 'Raise Comforts for Low' }).click();
	await expect(low.getByTestId('lifestyle-lp')).toHaveText('1 of 3 LP left');
	await expect(page.getByTestId('items-lifestyle')).toContainText('1,980¥ a month');
});

test('bind a spirit and bond a focus', async ({ page }) => {
	await start(page, 'Summoner', 'Point buy (karma)');
	await tab(page, 'Qualities');
	await pick(page, 'Add quality', 'Magician');
	await tab(page, 'Magic');
	await pick(page, 'Choose tradition', 'Hermetic');
	await page.getByLabel('Spirit type').selectOption('Spirit of Air');
	await page.getByRole('button', { name: 'Bind', exact: true }).click();
	await settled(page);
	await expect(page.getByTestId('spirits')).toContainText('Spirit of Air');
	await raise(page, 'Spirit of Air services', 2);
	// One optional power for every 3 points of Force.
	await expect(page.getByLabel('Spirit type')).toContainText('Spirit of Fire (Combat)');
	const powers = page.getByRole('group', { name: 'Optional powers of Spirit of Air' });
	await expect(powers).toBeHidden();
	await raise(page, 'Spirit of Air Force', 2);
	await powers.getByRole('button', { name: 'Energy Aura' }).click();
	await settled(page);
	await expect(powers).toContainText('1 of 1 picked');
	await expect(powers.getByRole('button', { name: 'Fear' })).toBeDisabled();
	// Taking one off makes room for another.
	await powers.getByRole('button', { name: 'Energy Aura' }).click();
	await settled(page);
	await powers.getByRole('button', { name: 'Fear' }).click();
	await settled(page);
	await page.getByRole('checkbox', { name: 'Fettered' }).check();
	await settled(page);
	await expect(page.getByTestId('points-bar')).toBeVisible();

	await tab(page, 'Gear');
	await pick(page, 'Add gear', 'Power Focus');
	await pick(page, 'Add gear', 'Masking Focus');
	await tab(page, 'Magic');
	await page.getByRole('button', { name: 'Bond Power Focus' }).click();
	await settled(page);
	await expect(page.getByTestId('foci')).toContainText('bonded');
	await page.getByRole('button', { name: 'Unbond Power Focus' }).click();
	await settled(page);
	// Stack the two foci and bond the stack.
	const stack = page.getByTestId('stack-foci');
	await stack.getByRole('checkbox', { name: /Power Focus/ }).check();
	await stack.getByRole('checkbox', { name: /Masking Focus/ }).check();
	await stack.getByRole('button', { name: 'Stack foci' }).click();
	await settled(page);
	const stacked = page.getByTestId('stacked-focus');
	await expect(stacked).toContainText('Stacked Focus: Power Focus, Masking Focus');
	await stacked.getByRole('button', { name: /^Bond Stacked Focus/ }).click();
	await settled(page);
	await expect(stacked).toContainText('bonded');

	// The sheet has the bound spirit's stats at its Force, with the power picked for it.
	await page.goto(page.url().replace(/\/build.*$/, ''));
	await page.getByRole('tab', { name: 'Magic' }).click();
	const spirit = page
		.getByRole('tabpanel')
		.getByRole('button', { name: /^Spirit of Air.*Force 3/ });
	await expect(spirit).toContainText('fettered');
	await spirit.click();
	await expect(page.getByTestId('spirit-stats')).toContainText(/Optional powers:\s*Fear/);
	await page
		.getByTestId('callable-spirits')
		.getByRole('button', { name: /^Spirit of Air/ })
		.click();
	await page.getByRole('button', { name: 'Raise Force to summon at' }).click({ clickCount: 3 });
	await expect(page.getByTestId('callable-spirits')).toContainText(/Pick 1:.*Energy Aura/);
});

test('use a banishing focus for its spirits', async ({ page }) => {
	await start(page, 'Exorcist', 'Point buy (karma)');
	await tab(page, 'Qualities');
	await pick(page, 'Add quality', 'Magician');
	await tab(page, 'Magic');
	await pick(page, 'Choose tradition', 'Hermetic');
	await tab(page, 'Skills');
	await skill(page, 'Karma', 'Banishing', 2);
	await tab(page, 'Gear');
	await page.getByRole('button', { name: 'Add gear' }).click();
	const dialog = page.getByRole('dialog');
	await dialog.getByRole('textbox').fill('Banishing Focus');
	await dialog
		.getByRole('button', { name: /^Banishing Focus/ })
		.first()
		.click();
	await dialog.getByRole('combobox').last().fill('Combat');
	await dialog.getByRole('button', { name: 'Add Banishing Focus' }).click();
	await expect(dialog).toBeHidden();
	await settled(page);
	await tab(page, 'Magic');
	await page.getByRole('button', { name: 'Bond Banishing Focus' }).click();
	await settled(page);

	await page.goto(page.url().replace(/\/build.*$/, ''));
	await page.getByRole('tab', { name: 'Actions' }).click();
	await page.getByLabel('Search actions').fill('banish spirit');
	await page.getByTestId('play-actions').getByRole('button', { name: /^Roll/ }).first().click();
	// Hermetic mages have spirits of fire for combat.
	const focus = page.getByRole('button', { name: /^Banishing Focus \(Spirit of Fire/ });
	await focus.click();
	await expect(focus).toHaveAttribute('aria-pressed', 'true');
	await expect(page.getByRole('dialog')).toContainText('Astral + Banishing Focus');
});

test('install A.I. programs', async ({ page }) => {
	await start(page, 'Ghost', 'Point buy (karma)');
	await pick(page, 'Change', 'A.I.');
	await tab(page, 'Qualities');
	await pick(page, 'Add program', 'Browse');
	await expect(page.getByTestId('ai-programs')).toContainText('Browse');
	const powers = page.getByTestId('critter-powers');
	await page.getByRole('button', { name: 'Add power' }).click();
	await page.getByRole('dialog').getByRole('textbox').fill('Immunity');
	await page
		.getByRole('dialog')
		.getByRole('button', { name: /^Immunity/ })
		.first()
		.click();
	const ask = page.getByRole('dialog', { name: /Immunity/ });
	await ask.getByRole('combobox').fill('Fire');
	await ask.getByRole('button', { name: 'Add Immunity' }).click();
	await expect(powers).toContainText('Immunity (Fire)');
	await powers.getByRole('button', { name: 'Remove Immunity' }).click();
	await expect(powers).not.toContainText('Immunity');

	// In play it lives in a device, and the sheet's Matrix tab moves it to another.
	await tab(page, 'Gear');
	await pick(page, 'Add gear', 'Meta Link');
	await pick(page, 'Add gear', 'Sony Emperor');
	await play(page, 5);
	await tab(page, 'Gear');
	const device = (name: string) =>
		page
			.getByTestId('matrix-devices')
			.getByRole('listitem')
			.filter({ has: page.getByRole('button', { name: new RegExp(`^${name}`) }) });
	await device('Meta Link')
		.getByRole('button', { name: /^Meta Link/ })
		.click();
	await device('Meta Link').getByRole('button', { name: 'Make home node' }).click();
	await settled(page);
	await expect(device('Meta Link')).toContainText('Leave home node');
	await page.getByRole('link', { name: 'Done' }).click();
	await page.getByRole('tab', { name: 'Matrix' }).click();
	const through = page.getByTestId('matrix-situation').getByRole('combobox');
	await expect(through.locator('option:checked')).toHaveText('Meta Link');
	await through.selectOption({ label: 'Sony Emperor' });
	await expect(through).toBeEnabled();
	await page.reload();
	await expect(through.locator('option:checked')).toHaveText('Sony Emperor');
	await page.getByRole('tab', { name: 'Gear' }).click();
	await expect(page.getByRole('tabpanel')).toContainText('Sony Emperor (home node)');
	await expect(page.getByRole('tabpanel')).not.toContainText('Meta Link (home node)');
});

test('a mystic adept buys power points, an enhancement and a skill group', async ({ page }) => {
	await start(page, 'Both ways', 'Point buy (karma)');
	await tab(page, 'Qualities');
	await pick(page, 'Add quality', 'Mystic Adept');
	await pick(page, 'Add quality', "The Artist's Way");
	await tab(page, 'Attributes');
	await raise(page, 'MAG karma', 2);
	await tab(page, 'Magic');
	const points = page.getByTestId('power-points');
	await expect(points.getByRole('button', { name: 'Fewer power points' })).toBeDisabled();
	await points.getByRole('button', { name: 'More power points' }).click();
	await settled(page);
	await points.getByRole('button', { name: 'More power points' }).click();
	await settled(page);
	await points.getByRole('button', { name: 'Fewer power points' }).click();
	await settled(page);
	await expect(points).toContainText(/bought:\s*1/);
	await page.getByRole('button', { name: 'Initiate to grade 1' }).click();
	await pick(page, 'Add enhancement to grade 1', 'Pied Piper');
	const grade = page.getByRole('list', { name: 'Initiation grade 1' });
	await expect(grade).toContainText('Pied Piper');
	await page.getByRole('button', { name: 'Remove Pied Piper' }).click();
	await expect(grade).toHaveCount(0);

	await play(page, 60);
	const karma = page.getByTestId('karma');
	const before = Number(await karma.innerText());
	await tab(page, 'Magic');
	await points.getByRole('button', { name: /^Buy one/ }).click();
	await expect(points).toContainText(/bought:\s*2/);
	await expect(karma).toHaveText(String(before - 5));

	await tab(page, 'Advance');
	const learn = page.getByRole('form', { name: 'Learn a skill group' });
	await learn.getByRole('combobox').selectOption('Stealth');
	await learn.getByRole('button').click();
	await settled(page);
	await expect(learn.locator('option[value="Stealth"]')).toHaveCount(0);
	const raiseGroup = page.getByRole('button', { name: 'Raise Stealth group' });
	const now = Number(await karma.innerText());
	expect(now).toBeLessThan(before - 5);
	await raiseGroup.click();
	await expect(karma).not.toHaveText(String(now));
});

test('house rules change the karma to build with', async ({ page }) => {
	await start(page, 'Ruled', 'Point buy (karma)');
	const pool = page.getByTestId('pool-karma');
	const before = Number(await pool.getByTestId('left').textContent());
	const rules = page.getByTestId('house-rules');
	await expect(rules.getByLabel('Gameplay option')).toHaveValue(/.+/);
	await rules.getByText('House rules', { exact: true }).click();
	await expectNoZoom(page);
	await rules.getByLabel('Karma to build with').fill('900');
	await rules.getByLabel('Karma to build with').blur();
	await expect(pool.getByTestId('left')).toHaveText(String(before + 100));
	await expect(rules).toContainText('House rules (1 changed)');
	await rules.getByRole('button', { name: 'Reset Karma to build with' }).click();
	await expect(pool.getByTestId('left')).toHaveText(String(before));
	await expect(rules.getByLabel('Karma to build with')).toHaveValue('800');
	// Another gameplay option brings its own numbers.
	await rules
		.getByLabel('Gameplay option')
		.selectOption({ label: 'Shadowrun Missions Neotokyo (Point Buy)' });
	await expect(rules.locator('#rule-karma-nuyenPerKarma')).toHaveValue('1000');
});

test('fit an accessory, an armor mod and a vehicle mod', async ({ page }) => {
	await start(page, 'Rigger', 'Point buy (karma)');
	await raise(page, 'Karma for nuyen', 10);
	await tab(page, 'Gear');
	await pick(page, 'Add weapon', 'Ares Predator V');
	await unfold(page, 'Ares Predator V');
	await pick(page, 'Add accessory to Ares Predator V', 'Imaging Scope');
	await expect(page.getByRole('list', { name: 'Accessories on Ares Predator V' })).toContainText(
		'Imaging Scope'
	);
	await pick(page, 'Add armor', 'Armor Jacket');
	await unfold(page, 'Armor Jacket');
	await pick(page, 'Add mod to Armor Jacket', 'Fire Resistance');
	await expect(page.getByRole('list', { name: 'Mods on Armor Jacket' })).toContainText(
		'Fire Resistance'
	);
	await expect(page.getByTestId('items-armor')).toContainText('capacity left 11');
	await pick(page, 'Add vehicle', 'Dodge Scoot', 'Dodge Scoot (Scooter)');
	await unfold(page, 'Dodge Scoot (Scooter)');
	await pick(page, 'Add mod to Dodge Scoot (Scooter)', 'Signature Dampening');
	await expect(page.getByRole('list', { name: 'Mods on Dodge Scoot (Scooter)' })).toContainText(
		'Signature Dampening'
	);
	await page.getByRole('button', { name: 'Remove Imaging Scope from Ares Predator V' }).click();
	await settled(page);
	await expect(page.getByRole('list', { name: 'Accessories on Ares Predator V' })).toHaveCount(0);
});

test('put a program on a commlink and an enhancement in cybereyes', async ({ page }) => {
	await start(page, 'Decker', 'Point buy (karma)');
	await raise(page, 'Karma for nuyen', 10);
	await tab(page, 'Gear');
	await pick(page, 'Add gear', 'Meta Link');
	await unfold(page, 'Meta Link');
	await pick(page, 'Add item to Meta Link', 'Browse');
	await expect(page.getByRole('list', { name: 'Items on Meta Link' })).toContainText('Browse');
	await pick(page, 'Add cyberware', 'Cybereyes Basic System');
	await unfold(page, 'Cybereyes Basic System');
	await pick(page, 'Add part to Cybereyes Basic System', 'Flare Compensation');
	await expect(page.getByRole('list', { name: 'Parts on Cybereyes Basic System' })).toContainText(
		'Flare Compensation'
	);
});

test('choose the rating and quantity of gear while building', async ({ page }) => {
	await start(page, 'Shopper', 'Point buy (karma)');
	await raise(page, 'Karma for nuyen', 1);
	await tab(page, 'Gear');
	const dialog = page.getByRole('dialog');
	await page.getByRole('button', { name: 'Add gear' }).click();
	await dialog.getByRole('textbox').fill('Medkit');
	await dialog.getByRole('button', { name: /^Medkit Biotech/ }).click();
	await dialog.getByText('3', { exact: true }).click();
	await expect(dialog.getByTestId('buy-total')).toHaveText('750¥');
	await dialog.getByRole('button', { name: 'Add Medkit' }).click();
	await expect(dialog).toBeHidden();
	await expect(left(page, 'nuyen')).toHaveText(/1,250/);

	// Ammo comes in boxes of ten, and going over the nuyen is allowed until the build is finished.
	await page.getByRole('button', { name: 'Add gear' }).click();
	await dialog.getByRole('textbox').fill('Ammo: APDS');
	await dialog
		.getByRole('button', { name: /^Ammo: APDS/ })
		.first()
		.click();
	await dialog.getByLabel('Quantity').fill('200');
	await expect(dialog).toContainText('This is 1,150¥ over your nuyen.');
	await dialog.getByLabel('Quantity').fill('30');
	await expect(dialog.getByTestId('buy-total')).toHaveText('360¥');
	await dialog.getByRole('button', { name: 'Add Ammo: APDS' }).click();
	await expect(dialog).toBeHidden();
	await unfold(page, 'Ammo: APDS ×30');
	const quantity = page.getByLabel('Ammo: APDS quantity');
	await expect(quantity).toHaveValue('30');
	await quantity.fill('50');
	await quantity.blur();
	await expect(left(page, 'nuyen')).toHaveText(/650/);
	const gear = page.getByTestId('items-gear');
	await unfold(page, 'Medkit R3');
	await expect(gear.getByRole('group', { name: 'Medkit rating' })).toContainText('3');

	// Search and the section chips work as they do in play.
	await pick(page, 'Add weapon', 'Katana');
	await page.getByRole('searchbox', { name: 'Search gear' }).fill('medk');
	await expect(gear.getByRole('listitem')).toHaveCount(1);
	await expect(page.getByTestId('items-weapon')).toHaveCount(0);
	await page.getByRole('searchbox', { name: 'Search gear' }).fill('zzz');
	await expect(page.getByText('Nothing matches the search.')).toBeVisible();
	await page.getByRole('button', { name: 'Weapons 1' }).click();
	await expect(page.getByTestId('items-weapon')).toContainText('Katana');
	await expect(gear).toHaveCount(0);
});

test('pay from stolen gear, and add a skill group, a specialization and doses', async ({
	page
}) => {
	await start(page, 'Fence', 'Point buy (karma)');
	await raise(page, 'Karma for nuyen', 1);
	await tab(page, 'Qualities');
	await pick(page, 'Add quality', 'Stolen Gear');
	await tab(page, 'Gear');
	const stolen = page.getByTestId('purchase-options').getByRole('checkbox', { name: /stolen/ });
	await expect(page.getByTestId('purchase-options')).toContainText('(0 of 10,000¥ used)');
	const nuyen = await left(page, 'nuyen').innerText();
	await stolen.check();
	await pick(page, 'Add weapon', 'Combat Knife');
	await expect(page.getByTestId('purchase-options')).toContainText('(300 of 10,000¥ used)');
	await expect(left(page, 'nuyen')).toHaveText(nuyen);
	await stolen.uncheck();

	await page.getByRole('button', { name: 'Add drug' }).click();
	const dialog = page.getByRole('dialog');
	await dialog.getByRole('textbox').fill('Jazz');
	await dialog.getByRole('button', { name: /^Jazz/ }).first().click();
	const jazz = page.getByTestId('drug-Jazz');
	await raise(page, 'Doses of Jazz', 1);
	await settled(page);
	await expect(left(page, 'nuyen')).not.toHaveText(nuyen);
	await jazz.getByRole('button', { name: 'Remove' }).click();
	await expect(jazz).toHaveCount(0);
	await expect(left(page, 'nuyen')).toHaveText(nuyen);

	await tab(page, 'Skills');
	await page.getByLabel('Skill group to add').selectOption('Stealth');
	await page.getByRole('button', { name: 'Add group' }).click();
	await expect(
		page.getByRole('group', { name: 'Stealth group karma' }).locator('[aria-live]')
	).toHaveText('1');
	await pick(page, 'Add skill', 'Pistols');
	const editor = page.getByTestId('skill-editor');
	await editor.getByRole('button', { name: 'Specialize Pistols' }).click();
	await expect(page.locator('#spec-options-build option[value="Semi-Automatics"]')).toHaveCount(1);
	await editor.getByLabel('Specialization', { exact: true }).fill('Semi-Automatics');
	await editor.getByRole('button', { name: 'Add', exact: true }).click();
	await expect(editor).toContainText('Semi-Automatics');
	await editor.getByRole('button', { name: 'Remove Semi-Automatics' }).click();
	await expect(editor).not.toContainText('Semi-Automatics');
	await page.getByLabel('Knowledge skill name').fill('Seattle Gangs');
	await page.getByRole('button', { name: 'Add', exact: true }).click();
	await expect(page.getByRole('group', { name: /^Seattle Gangs/ }).first()).toBeVisible();
});

test('a custom tradition picks its spirits, and the sheet shows their stats', async ({ page }) => {
	await start(page, 'Own path', 'Point buy (karma)');
	await tab(page, 'Qualities');
	await pick(page, 'Add quality', 'Magician');
	await tab(page, 'Magic');
	await pick(page, 'Choose tradition', 'Custom');
	const spirits = page.getByTestId('tradition-spirits');
	await spirits.getByLabel('Manipulation').selectOption('Spirit of Fire');
	await settled(page);
	await expect(page.getByLabel('Spirit type')).toContainText('Spirit of Fire (Manipulation)');

	await page.goto(page.url().replace(/\/build.*$/, ''));
	await page.getByRole('tab', { name: 'Magic' }).click();
	const row = page.getByTestId('callable-spirits');
	await expect(row).toContainText('Manipulation');
	await page.getByRole('button', { name: 'Raise Force to summon at' }).click();
	await row.getByRole('button', { name: /^Spirit of Fire/ }).click();
	const stats = row.getByTestId('spirit-stats');
	// Force 2: BOD F+1, and INT F+1 with a rating of 2.
	await expect(stats).toContainText(/BOD\s*3/);
	await stats.getByRole('button', { name: 'Roll Spirit of Fire: Perception: 5' }).click();
	await expect(page.getByRole('dialog')).toContainText('Spirit of Fire: Perception');
});

test('a technomancer learns a complex form, and a change made elsewhere is not overwritten', async ({
	page
}) => {
	await start(page, 'Streams', 'Point buy (karma)');
	await tab(page, 'Qualities');
	await pick(page, 'Add quality', 'Technomancer');
	await tab(page, 'Resonance');
	await pick(page, 'Add complex form', 'Cleaner');
	await expect(page.getByTestId('items-complexForm')).toContainText('Cleaner');

	// The same character, open in another window.
	const other = await page.context().newPage();
	await other.goto(page.url());
	await tab(other, 'Resonance');
	await pick(other, 'Add complex form', 'Editor');
	await other.close();
	await page.getByRole('button', { name: 'Remove Cleaner' }).click();
	const reload = page.getByRole('alert').getByRole('button', { name: 'Reload' });
	await reload.click();
	await tab(page, 'Resonance');
	const forms = page.getByTestId('items-complexForm');
	await expect(forms).toContainText('Editor');
	await expect(forms).toContainText('Cleaner');
});
