// SPDX-License-Identifier: GPL-3.0-or-later
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isConsumable } from './consumables.ts';

const GEAR = resolve(import.meta.dirname, '../../../../.fixtures/data/gear.xml');

describe.skipIf(!existsSync(GEAR))('isConsumable (needs pnpm fixtures)', () => {
	const gear = existsSync(GEAR)
		? [
				...readFileSync(GEAR, 'utf8').matchAll(
					/<gear>[^]*?<name>(.*?)<\/name>[^]*?<category>(.*?)<\/category>/g
				)
			].map(([, name, category]) => ({ name, category }))
		: [];
	const used = (name: string) => {
		const found = gear.filter((g) => g.name === name);
		expect(found, name).not.toEqual([]);
		return found.every(isConsumable);
	};

	it.each([
		'Slap Patch, Stim Patch',
		'Medkit Supplies',
		'Reagents, per dram',
		'Grenade: Flash-Bang',
		'Minigrenade: Gas',
		'Kamikaze',
		'Plastic Explosive',
		'Pack of Cigarettes',
		'Miniwelder Fuel Canister',
		'Restraint, Plastic'
	])('%s is used up', (name) => expect(used(name)).toBe(true));

	it.each([
		'Medkit',
		'Ammo: APDS',
		'Meta Link',
		'Grenade-Cam',
		'Miniwelder',
		'Restraint, Metal',
		'Hard-Shell Briefcase',
		'Power Focus',
		'Spare Clip'
	])('%s is not', (name) => expect(used(name)).toBe(false));

	it('counts words like Charge only among explosives', () => {
		expect(isConsumable({ name: 'Shaped Charge', category: 'Explosives' })).toBe(true);
		expect(isConsumable({ name: 'Shaped Charge', category: 'Tools' })).toBe(false);
		expect(isConsumable({ name: 'Unlisted' })).toBe(false);
	});
});
