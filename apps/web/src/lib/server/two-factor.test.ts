// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { totp } from './test-totp.ts';
import { authenticatorEntry, newBackupCodes, readCode } from './two-factor.ts';

describe('codes', () => {
	it('makes ten different backup codes that readCode accepts as they are', () => {
		const codes = newBackupCodes();
		expect(new Set(codes).size).toBe(10);
		for (const code of codes) {
			expect(code).toMatch(/^[a-hjkmnp-z2-9]{5}-[a-hjkmnp-z2-9]{5}$/);
			expect(readCode(code)).toEqual({ kind: 'backup', code });
		}
	});

	it('reads codes however they are typed', () => {
		expect(readCode(' 123 456 ')).toEqual({ kind: 'app', code: '123456' });
		expect(readCode('K7M2P X9QHD')).toEqual({ kind: 'backup', code: 'k7m2p-x9qhd' });
		expect(readCode('k7m2px9qhd')).toEqual({ kind: 'backup', code: 'k7m2p-x9qhd' });
	});

	it('labels the authenticator entry with the username, not the placeholder email', () => {
		const { uri, secret } = authenticatorEntry(
			'otpauth://totp/Chummer%20Web:bob%40users.invalid?secret=ABC234&issuer=Chummer+Web&digits=6&period=30',
			'Bob'
		);
		expect(secret).toBe('ABC234');
		// %20 for the space: some apps show a "+" as it is.
		expect(uri).toBe(
			'otpauth://totp/Chummer%20Web:Bob?secret=ABC234&issuer=Chummer%20Web&digits=6&period=30'
		);
	});

	it('has a test authenticator that follows RFC 6238', () => {
		// The RFC's own secret and time, last six digits.
		expect(totp('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 59_000)).toBe('287082');
	});
});
