// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { variables } from './env.ts';

type Name = 'REGISTRATION' | 'STORAGE_QUOTA_MB' | 'DATA_DIR' | 'ADMIN_USERNAME';
/** What the app sees for a value in the environment, or why the server refuses to start. */
const read = (name: Name) => (value: string | undefined) => {
	const result = variables[name].schema['~standard'].validate(value);
	if (result instanceof Promise) throw new Error('not checked at once');
	if (result.issues) throw new Error(result.issues[0].message);
	return result.value;
};

describe('environment variables', () => {
	it('fall back to safe defaults', () => {
		expect(read('REGISTRATION')(undefined)).toBe('invite');
		expect(read('STORAGE_QUOTA_MB')(undefined)).toBe(500);
		expect(read('DATA_DIR')('')).toBe('./data');
		expect(read('ADMIN_USERNAME')('')).toBeUndefined();
	});

	it('are checked at start, so a typo does not open sign-up or lift the quota', () => {
		expect(read('REGISTRATION')('Open')).toBe('open');
		expect(() => read('REGISTRATION')('opne')).toThrow('must be open, invite or closed');
		expect(read('STORAGE_QUOTA_MB')('0')).toBe(0);
		for (const bad of ['lots', '-1'])
			expect(() => read('STORAGE_QUOTA_MB')(bad)).toThrow('must be a number');
	});
});
