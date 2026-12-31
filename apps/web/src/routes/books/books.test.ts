// SPDX-License-Identifier: GPL-3.0-or-later
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { call, cleanup, db, seedRules, signedIn } from '#lib/server/test-app.ts';
import { importPackUpload } from '#lib/server/rules/packs.ts';
import { createRuleset } from '#lib/server/rules/rulesets.ts';
import { packStorage } from '#lib/server/rules/index.ts';
import { strToU8, zipSync } from 'fflate';
import { load } from './+page.server.ts';

vi.mock('$app/env/private', async () => (await import('#lib/server/test-app.ts')).env);
vi.mock('$app/server', async () => (await import('#lib/server/test-app.ts')).appServer);

let ann: Awaited<ReturnType<typeof signedIn>>;
beforeAll(async () => {
	ann = await signedIn('ann');
	await seedRules();
});
afterAll(cleanup);

it('lists the books of every ruleset with what tells their PDFs apart', async () => {
	const xml = (root: string) => strToU8(`<?xml version="1.0"?><chummer>${root}</chummer>`);
	const { added } = await importPackUpload(db, packStorage, {
		bytes: zipSync({
			'data/books.xml': xml(`<books>
				<book><id>1</id><name>Zoo Guide</name><code>ZG</code><matches><match><language>en-us</language><text>Do not feed them</text><page>4</page></match></matches></book>
				<book><id>2</id><name>Atlas</name><code>AT</code></book>
				<book><id>3</id><name>No code</name></book></books>`),
			'data/qualities.xml': xml('<qualities></qualities>'),
			'data/skills.xml': xml('<skills></skills>')
		}),
		fileName: 'more.zip',
		uploadedBy: null
	});
	await createRuleset(db, { name: 'More', basePackId: added[0].id });
	const { known } = (await call(load, ann)) as {
		known: { code: string; name: string; matches: unknown[] }[];
	};
	expect(known.find((b) => b.code === 'ZG')).toEqual({
		code: 'ZG',
		name: 'Zoo Guide',
		matches: [{ language: 'en-us', text: 'Do not feed them', page: 4 }]
	});
	expect(known.find((b) => b.code === 'AT')!.matches).toEqual([]);
	const names = known.map((b) => b.name);
	expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
	expect(names).not.toContain('No code');
});
