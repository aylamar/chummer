// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { addressKey, FailureRateLimiter, visitorAddress } from './rate-limit.ts';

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

	it('takes back an attempt that succeeded', () => {
		const rl = new FailureRateLimiter(1, 1000, () => 0);
		rl.fail('k');
		rl.forgive('k');
		rl.forgive('other');
		expect(rl.retryAfter('k')).toBe(0);
	});

	it('forgets old keys instead of growing for ever', () => {
		let now = 0;
		const rl = new FailureRateLimiter(3, 1000, () => now);
		for (let i = 0; i < 10_000; i++) rl.fail(`k${i}`);
		now = 2000;
		rl.fail('new');
		expect(rl.size).toBe(1);
	});
});

describe('visitor addresses', () => {
	it('groups IPv6 addresses by /64 and unwraps IPv4', () => {
		expect(addressKey('203.0.113.9')).toBe('203.0.113.9');
		expect(addressKey('::ffff:203.0.113.9')).toBe('203.0.113.9');
		expect(addressKey('2001:DB8:0:1:aaaa::1')).toBe('2001:db8:0:1::/64');
		expect(addressKey('2001:db8:0000:0001:2:3:4:5')).toBe('2001:db8:0:1::/64');
		expect(addressKey('::1')).toBe('0:0:0:0::/64');
	});

	it('copes with a missing proxy header', () => {
		expect(visitorAddress(() => '198.51.100.1')).toBe('198.51.100.1');
		expect(
			visitorAddress(() => {
				throw new Error('Address header was specified but is absent');
			})
		).toBe('unknown');
	});
});
