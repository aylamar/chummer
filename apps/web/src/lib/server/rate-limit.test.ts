// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { FailureRateLimiter } from './rate-limit.ts';

describe('FailureRateLimiter', () => {
	it('blocks after too many failures and recovers when the window passes', () => {
		let now = 0;
		const rl = new FailureRateLimiter(3, 1000, () => now);
		expect(rl.retryAfter('k')).toBe(0);
		rl.fail('k');
		now = 100;
		rl.fail('k');
		rl.fail('k');
		expect(rl.retryAfter('k')).toBe(900);
		expect(rl.retryAfter('other')).toBe(0);
		now = 1001;
		expect(rl.retryAfter('k')).toBe(0);
		rl.fail('k');
		rl.reset('k');
		expect(rl.retryAfter('k')).toBe(0);
	});
});
