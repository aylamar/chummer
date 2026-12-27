// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, it } from 'vitest';
import { GET } from './licence/+server.ts';

it('serves the full licence as plain text', async () => {
	const res = await GET({} as Parameters<typeof GET>[0]);
	expect(res.headers.get('content-type')).toContain('text/plain');
	const text = await res.text();
	expect(text).toContain('GNU GENERAL PUBLIC LICENSE');
	expect(text).toContain('END OF TERMS AND CONDITIONS');
});
