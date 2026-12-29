// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, it } from 'vitest';
import { characterName } from './character-name.ts';

it('prefers the alias, and is never empty', () => {
	expect(characterName({ alias: 'Razor', name: 'Jane Roe' })).toBe('Razor');
	expect(characterName({ alias: ' ', name: 'Jane Roe' })).toBe('Jane Roe');
	expect(characterName({ alias: '', name: '' })).toBe('Unnamed character');
	expect(characterName({ alias: '', name: '' }, 'Runner')).toBe('Runner');
});
