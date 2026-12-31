// SPDX-License-Identifier: GPL-3.0-or-later
import { resolve } from 'node:path';
import { expect, type Page } from '@playwright/test';

/** Chummer's data folder from pnpm fixtures. */
export const DATA_DIR = resolve(import.meta.dirname, '../../../.fixtures/data');

export const ADMIN = { username: 'admin', password: 'e2e-admin-password' };

export async function login(page: Page, username: string, password: string) {
	await page.goto('/login');
	await page.getByLabel('Username').fill(username);
	await page.getByLabel('Password').fill(password);
	await page.getByRole('button', { name: 'Log in' }).click();
	await expect(page).not.toHaveURL(/\/login/);
}

export async function logout(page: Page) {
	// A panel closed just before goes back over its history entry, which can cancel this.
	await expect(async () => void (await page.goto('/account'))).toPass();
	await page.getByRole('button', { name: 'Log out' }).click();
	await expect(page).toHaveURL(/\/login/);
}

/** The button of the dice roller, such as "Roll 9 dice" or "Roll 3d6". */
export const ROLL = /^Roll( 1 die| \d+ dice| \d+d6)?$/;

/** Chummer's sample characters from pnpm fixtures. */
export const CHARACTERS_DIR = resolve(import.meta.dirname, '../../../.fixtures/characters');

/** On the characters page: open the import form, if it is not open yet, and import files. */
export async function importFiles(page: Page, files: string | string[]) {
	const form = page.getByRole('button', { name: 'Import', exact: true });
	const submit = page.getByRole('button', { name: 'Import files' });
	await expect(async () => {
		if ((await form.getAttribute('aria-expanded')) !== 'true') await form.click();
		await expect(submit).toBeVisible({ timeout: 500 });
	}).toPass();
	await page.getByLabel('.chum5 or .chum5lz files').setInputFiles(files);
	await submit.click();
}

/** iOS zooms the page into a field whose text is smaller than 16px. */
export async function expectNoZoom(page: Page) {
	const small = await page
		.locator(
			'select, textarea, input:not([type=checkbox], [type=radio], [type=range], [type=file])'
		)
		.evaluateAll((fields) =>
			fields
				.filter((f) => f.checkVisibility() && parseFloat(getComputedStyle(f).fontSize) < 16)
				.map((f) => f.outerHTML.slice(0, 200))
		);
	expect(small).toEqual([]);
}

/** Say yes to the question that opens before something is deleted, shown or ended. */
export async function confirm(page: Page, action: string) {
	const question = page.getByRole('alertdialog');
	await question.getByRole('button', { name: action, exact: true }).click();
	await expect(question).toHaveCount(0);
}
