// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, it } from 'vitest';
import { securityHeaders } from './security-headers.ts';

it('asks for https only when the site uses it', () => {
	expect(securityHeaders('https://chummer.example.com')).toMatchObject({
		'x-frame-options': 'DENY',
		'strict-transport-security': 'max-age=31536000'
	});
	expect(securityHeaders('http://localhost:3000')).not.toHaveProperty('strict-transport-security');
});
