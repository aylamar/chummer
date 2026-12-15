// SPDX-License-Identifier: GPL-3.0-or-later
// In-memory limiter for failed logins. One process serves a self-hosted instance, so memory is
// enough; a restart clears it.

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
		const list = this.recent(key);
		list.push(this.now());
		this.failures.set(key, list);
	}

	reset(key: string): void {
		this.failures.delete(key);
	}
}

/** 10 failed logins per IP and username in 15 minutes. */
export const loginLimiter = new FailureRateLimiter(10, 15 * 60_000);
