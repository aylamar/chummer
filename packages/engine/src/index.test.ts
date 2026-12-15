// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { packageName } from './index.ts';

describe('@chummer/engine', () => {
	it('exports its name', () => {
		expect(packageName).toBe('@chummer/engine');
	});
});
