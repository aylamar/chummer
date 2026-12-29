// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, it } from 'vitest';
import { needsKarma } from './needs-karma.ts';

it('says how much karma is missing', () => {
	expect(needsKarma(8, 1)).toBe('Needs 7 more karma');
	expect(needsKarma(8)).toBe('Needs 8 more karma');
	expect(needsKarma(8, 8)).toBeUndefined();
	expect(needsKarma(0, -3)).toBe('Needs 3 more karma');
});
