// SPDX-License-Identifier: GPL-3.0-or-later
// M8 admin overview: every character with its owner, filterable, and openable by the admin.
import { existsSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { strToU8, zipSync } from 'fflate';
import { ADMIN, confirm, DATA_DIR, login } from './helpers.ts';

test('the admin sees and opens every character', async ({ page }) => {
	await login(page, ADMIN.username, ADMIN.password);
	await page.goto('/characters/new');
	await page.getByLabel('Name').fill('Overview Runner');
	await page.getByRole('button', { name: 'Start building' }).click();
	await expect(page).toHaveURL(/\/build$/);

	await page.goto('/admin/characters');
	await expect(page.getByRole('heading', { name: 'Characters', level: 1 })).toBeVisible();
	// Admin stays marked in the main navigation on each of its pages.
	await expect(page.getByRole('link', { name: 'Admin', exact: true })).toHaveAttribute(
		'aria-current',
		'page'
	);
	await expect(page.getByRole('link', { name: 'Characters', exact: true }).first()).toBeVisible();
	await expect(page.getByTestId('admin-stats')).toContainText('Characters');
	await page.getByLabel('Search characters').fill('Overview Runner');
	await page.getByLabel('Owner').selectOption({ label: ADMIN.username });
	await expect(page).toHaveURL(/q=Overview.*owner=/);
	const list = page.getByTestId('admin-characters');
	await expect(list).toContainText(`Overview Runner`);
	await expect(list).toContainText(`${ADMIN.username} ·`);
	await list.getByRole('link').first().click();
	await expect(page.getByTestId('character-name')).toHaveText('Overview Runner');
});

test('custom data packs go into a ruleset in the order chosen', async ({ page }, info) => {
	test.skip(!existsSync(DATA_DIR), 'Run pnpm fixtures to get the rules data');
	test.setTimeout(90_000);
	const suffix = info.project.name;
	const packs = [`House guns ${suffix}`, `House edits ${suffix}`];
	const weapons = (name: string, body: string) => ({
		[`${name}/amend_house_weapons.xml`]: strToU8(
			`<?xml version="1.0"?><chummer><weapons>${body}</weapons></chummer>`
		)
	});
	const bodies = [
		`<weapon><name>Ares Predator V</name><notes>${suffix}</notes></weapon>`,
		`<weapon><name>No such gun ${suffix}</name><cost amendoperation="replace">2</cost></weapon>`
	];
	await login(page, ADMIN.username, ADMIN.password);
	await page.goto('/admin/data');
	for (const [i, name] of packs.entries()) {
		await page.getByLabel('Zip file').setInputFiles({
			name: `${name}.zip`,
			mimeType: 'application/zip',
			buffer: Buffer.from(zipSync(weapons(name, bodies[i])))
		});
		await page.getByRole('button', { name: 'Upload' }).click();
		await expect(page.getByTestId('pack-list')).toContainText(name);
	}

	const ruleset = `Ordered ${suffix}`;
	await page.getByRole('button', { name: 'New ruleset' }).click();
	const sheet = page.getByRole('dialog');
	await sheet.getByLabel('Name', { exact: true }).fill(ruleset);
	const order = sheet.locator('div:has(> input[name="customPackIds"])');
	for (const name of packs) await sheet.getByRole('checkbox', { name }).check();
	await expect(order).toHaveText([new RegExp(`1. ${packs[0]}`), new RegExp(`2. ${packs[1]}`)]);
	await order.first().getByRole('button', { name: 'Move down' }).click();
	await expect(order).toHaveText([new RegExp(`1. ${packs[1]}`), new RegExp(`2. ${packs[0]}`)]);
	// The last one has nowhere lower to go.
	await order.last().getByRole('button', { name: 'Move down' }).click();
	await expect(order).toHaveText([new RegExp(`1. ${packs[1]}`), new RegExp(`2. ${packs[0]}`)]);
	await sheet.getByRole('button', { name: 'Save and compile' }).click();
	await expect(page.getByText(`Saved and compiled "${ruleset}"`)).toBeVisible({ timeout: 60_000 });
	const row = page.getByTestId('ruleset-list').getByRole('listitem').filter({ hasText: ruleset });
	await expect(row).toContainText(new RegExp(`\\+ ${packs[1]}\\s*\\+ ${packs[0]}`));

	// The report says which of their changes matched nothing.
	await row.getByRole('button', { name: 'Report' }).click();
	const report = page.getByRole('dialog', { name: `Compile report: ${ruleset}` });
	await expect(report).toContainText('Parse errors (0)');
	await expect(report).toContainText(`No such gun ${suffix}`);
	await report.getByRole('button', { name: 'Close' }).click();
	await expect(report).toHaveCount(0);

	// Taking a pack out again, so that it can be deleted.
	await row.getByRole('button', { name: 'Edit' }).click();
	await sheet.getByRole('checkbox', { name: packs[0] }).uncheck();
	await expect(order).toHaveCount(1);
	await sheet.getByRole('button', { name: 'Save and compile' }).click();
	await expect(row).not.toContainText(packs[0]);
	await expect(sheet).toHaveCount(0);
	await page.getByRole('button', { name: `Delete the ruleset ${ruleset}` }).click();
	await confirm(page, 'Delete ruleset');
	await expect(row).toHaveCount(0);
	for (const name of packs) {
		await page.getByRole('button', { name: `Delete the data pack ${name}` }).click();
		await confirm(page, 'Delete data pack');
		await expect(page.getByTestId('pack-list')).not.toContainText(name);
	}
});

test('an admin resets a password, and the new one works', async ({ page, browser }, info) => {
	const username = `forgetful-${info.project.name}`;
	await login(page, ADMIN.username, ADMIN.password);
	await page.goto('/admin/users');
	await page.getByRole('button', { name: 'New user' }).click();
	const sheet = page.getByRole('dialog');
	await sheet.getByLabel('Username').fill(username);
	await sheet.getByLabel('Password').fill('first-password');
	await sheet.getByRole('button', { name: 'Create user' }).click();
	await expect(sheet).toHaveCount(0);
	const row = page.getByRole('listitem').filter({ hasText: username });
	await row.getByRole('button', { name: /password/i }).click();
	await sheet.getByLabel('New password').fill('second-password');
	await sheet.getByRole('button', { name: 'Reset password' }).click();
	await expect(sheet).toHaveCount(0);
	const other = await browser.newContext();
	await login(await other.newPage(), username, 'second-password');
	await other.close();
});
