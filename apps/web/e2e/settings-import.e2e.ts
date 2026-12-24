// SPDX-License-Identifier: GPL-3.0-or-later
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { ADMIN, DATA_DIR, login } from './helpers.ts';

test.skip(!existsSync(DATA_DIR), 'Run pnpm fixtures to get Chummer data');

/** Chummer's Standard setting as a settings file of its own, with a few options changed. */
function settingsFile(name: string): string {
	const all = readFileSync(join(DATA_DIR, 'settings.xml'), 'utf8');
	const standard = /<setting>([\s\S]*?)<\/setting>/.exec(all)![1];
	return `<settings>${standard}</settings>`
		.replace(/<id>[^<]*<\/id>/, '<id>00000000-0000-0000-0000-000000000000</id>')
		.replace(/<name>[^<]*<\/name>/, `<name>${name}</name>`)
		.replace('<buildmethod>Priority<', '<buildmethod>SumtoTen<')
		.replace('<restrictedcostmultiplier>1<', '<restrictedcostmultiplier>2<')
		.replace(
			'<customdatadirectorynames />',
			'<customdatadirectorynames><customdatadirectoryname><directoryname>Our Pack</directoryname><order>0</order><enabled>True</enabled></customdatadirectoryname></customdatadirectorynames>'
		);
}

test('import a settings file as a ruleset and start a character with it', async ({
	page
}, info) => {
	const name = `Table ${info.project.name}`;
	await login(page, ADMIN.username, ADMIN.password);
	await page.goto('/admin/data');
	await page.getByLabel('Import a Chummer settings file').setInputFiles({
		name: `${name}.xml`,
		mimeType: 'text/xml',
		buffer: Buffer.from(settingsFile(name))
	});
	await page.getByRole('button', { name: 'Import settings' }).click();

	const sheet = page.getByRole('dialog');
	await expect(sheet.getByLabel('Name', { exact: true })).toHaveValue(name);
	await expect(sheet.getByLabel('Default build method')).toHaveValue('SumtoTen');
	await expect(sheet.getByText('Our Pack')).toBeVisible();
	await expect(sheet.getByText('restrictedcostmultiplier: 2 (Standard: 1)')).toBeVisible();
	await expect(sheet.getByRole('checkbox', { name: /\(SR5\)/ })).toBeChecked();
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	await sheet.getByRole('button', { name: 'Save and compile' }).click();
	await expect(page.getByText(`Saved and compiled "${name}"`)).toBeVisible({ timeout: 60_000 });
	await expect(page.getByTestId('ruleset-list')).toContainText(`settings from ${name}.xml`);

	await page.goto('/characters/new');
	await page.getByLabel('Ruleset').selectOption({ label: name });
	await expect(page.getByRole('radio', { name: 'Sum to Ten' })).toBeChecked();
	await page.getByRole('button', { name: 'Start building' }).click();
	await expect(page).toHaveURL(/\/build$/, { timeout: 30_000 });
});
