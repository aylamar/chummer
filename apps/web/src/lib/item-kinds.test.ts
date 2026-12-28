// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, it } from 'vitest';
import { kindLabel } from './item-kinds.ts';

it('names kinds of items', () => {
	expect(kindLabel('armorMod')).toBe('Armor mod');
	expect(kindLabel('gear')).toBe('Gear');
});
