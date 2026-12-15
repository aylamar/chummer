// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { packageName } from './index.ts';

describe('@chummer/chum5', () => {
	it('exports its name', () => {
		expect(packageName).toBe('@chummer/chum5');
	});
});
