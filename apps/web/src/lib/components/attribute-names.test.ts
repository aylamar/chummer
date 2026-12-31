// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, it } from 'vitest';
import { partName } from './attribute-names.ts';

it('writes attributes out and leaves other lines as they are', () => {
	expect(partName('REA')).toBe('Reaction');
	expect(partName('Armor')).toBe('Armor');
	expect(partName('constructor')).toBe('constructor');
});
