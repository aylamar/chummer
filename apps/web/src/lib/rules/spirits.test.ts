// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, it } from 'vitest';
import { categoryNames } from './spirits.ts';

it('names the spell categories of a spirit', () => {
	expect(categoryNames([])).toBe('');
	expect(categoryNames(['combat'])).toBe('Combat');
	expect(categoryNames(['combat', 'health'])).toBe('Combat and health');
	expect(categoryNames(['combat', 'health', 'illusion'])).toBe('Combat, health and illusion');
});
