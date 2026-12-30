// SPDX-License-Identifier: GPL-3.0-or-later
// In-memory limiters for logins and sign-ups. One process serves a self-hosted instance, so memory is
// enough; a restart clears it.

/** Above this many keys, a new failure first drops the keys whose window has passed. */
const PRUNE_AT = 10_000;

export class FailureRateLimiter {
	private readonly failures = new Map<string, number[]>();

	constructor(
		private readonly maxFailures: number,
		private readonly windowMs: number,
		private readonly now: () => number = Date.now
	) {}

	private recent(key: string): number[] {
		const cutoff = this.now() - this.windowMs;
		const list = (this.failures.get(key) ?? []).filter((t) => t > cutoff);
		if (list.length) this.failures.set(key, list);
		else this.failures.delete(key);
		return list;
	}

	/** Milliseconds until another attempt is allowed, or 0 when allowed now. */
	retryAfter(key: string): number {
		const list = this.recent(key);
		if (list.length < this.maxFailures) return 0;
		return list[0] + this.windowMs - this.now();
	}

	fail(key: string): void {
		if (this.failures.size >= PRUNE_AT) for (const k of [...this.failures.keys()]) this.recent(k);
		const list = this.recent(key);
		list.push(this.now());
		this.failures.set(key, list);
	}

	/** Take back the latest failure, for an attempt that was counted before it succeeded. */
	forgive(key: string): void {
		this.failures.get(key)?.pop();
	}

	reset(key: string): void {
		this.failures.delete(key);
	}

	/** How many keys are held in memory. */
	get size(): number {
		return this.failures.size;
	}
}

/**
 * The address a limit counts for. One IPv6 customer gets a whole /64, so those share a key.
 */
export function addressKey(address: string): string {
	const ip = address.trim().toLowerCase();
	const v4 = /^(?:::ffff:)?(\d+\.\d+\.\d+\.\d+)$/.exec(ip);
	if (v4) return v4[1];
	if (!ip.includes(':')) return ip;
	const [head, tail] = ip.split('::');
	const groups = head ? head.split(':') : [];
	if (tail !== undefined) {
		const rest = tail ? tail.split(':') : [];
		while (groups.length + rest.length < 8) groups.push('0');
		groups.push(...rest);
	}
	return `${groups
		.slice(0, 4)
		.map((g) => g.replace(/^0+(?=.)/, ''))
		.join(':')}::/64`;
}

/** The visitor's address, or "unknown" when ADDRESS_HEADER is set but the request lacks it. */
export function visitorAddress(getClientAddress: () => string): string {
	try {
		return addressKey(getClientAddress());
	} catch {
		return 'unknown';
	}
}

const WINDOW_MS = 15 * 60_000;

/** 10 failed logins per IP and username in 15 minutes. */
export const loginLimiter = new FailureRateLimiter(10, WINDOW_MS);
/** 50 failed logins per IP in 15 minutes, whatever the username. */
export const addressLimiter = new FailureRateLimiter(50, WINDOW_MS);
/** 10 new accounts per IP in an hour, where anyone can sign up. */
export const signupLimiter = new FailureRateLimiter(10, 60 * 60_000);
/** Codes from authenticator apps that logged someone in. Each is good for 90 seconds, but only once. */
export const usedCodes = new FailureRateLimiter(1, 2 * 60_000);
