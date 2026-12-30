// SPDX-License-Identifier: GPL-3.0-or-later
// The character pages, share links and the JSON routes behind the editor.
import { gunzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { importChum5 } from '@chummer/chum5';
import { getCharacter } from '#lib/server/characters.ts';
import {
	call,
	chum5,
	cleanup,
	db,
	env,
	file,
	seedCharacter,
	seedRules,
	signedIn,
	type CallOptions
} from '#lib/server/test-app.ts';
import * as home from '../+page.server.ts';
import * as descriptions from '../api/descriptions/+server.ts';
import { POST as edit } from '../api/characters/[id]/edit/+server.ts';
import { POST as quote } from '../api/characters/[id]/quote/+server.ts';
import { GET as records } from '../api/characters/[id]/records/+server.ts';
import { GET as wishlist } from '../api/characters/[id]/wishlist/+server.ts';
import { POST as story } from '../api/characters/[id]/story/+server.ts';
import { GET as bundle } from '../api/rulesets/[id]/bundle/+server.ts';
import * as rules from '../rules/+page.server.ts';
import * as shared from '../share/[token]/+page.server.ts';
import { GET as sharedPortrait } from '../share/[token]/portrait/+server.ts';
import * as list from './+page.server.ts';
import * as sheet from './[id]/+page.server.ts';
import * as build from './[id]/build/+page.server.ts';
import * as career from './[id]/career/+page.server.ts';
import { GET as exportFile } from './[id]/export.chum5/+server.ts';
import * as imported from './[id]/import/+page.server.ts';
import { GET as portrait } from './[id]/portraits/[pid]/+server.ts';
import * as create from './new/+page.server.ts';

vi.mock('$app/env/private', async () => (await import('#lib/server/test-app.ts')).env);
vi.mock('$app/server', async () => (await import('#lib/server/test-app.ts')).appServer);

type Session = Awaited<ReturnType<typeof signedIn>>;
let alice: Session;
let bob: Session;
let boss: Session;
let rulesetId: string;
/** Alice's finished character. */
let id: string;

beforeAll(async () => {
	alice = await signedIn('alice');
	bob = await signedIn('bob');
	boss = await signedIn('boss', 'admin');
	rulesetId = await seedRules();
	id = await seedCharacter(alice.user, rulesetId, 'Grit');
});
afterAll(cleanup);

const notFound = { error: 404, message: 'Character not found' };
/** Call as Alice, on her character unless `o` names another. */
const asAlice = (handler: unknown, o: CallOptions = {}) =>
	call(handler, { ...alice, params: { id }, ...o });
const act = (name: string, form: CallOptions['form'] = {}) =>
	asAlice(sheet.actions[name], { form });
const body = async (r: unknown) => (await (r as Response).json()) as Record<string, unknown>;
const status = (r: unknown) => (r as Response).status;
const png = file('me.png', new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]));

describe('who may open a character', () => {
	const pages = { sheet, build, career, imported };
	const read = [
		...Object.entries(pages).map(([name, m]) => [name, m.load] as const),
		['export', exportFile] as const,
		['records', records] as const,
		['story', story] as const
	];
	it.each(read)('%s: the owner and admins', async (_, handler) => {
		expect(await call(handler, { ...bob, params: { id } })).toMatchObject({ error: 404 });
		// What each does for the owner is tested below; here only that an admin is not refused.
		expect(await call(handler, { ...boss, params: { id }, url: '/?kind=gear' })).not.toHaveProperty(
			'error'
		);
	});

	it.each(['damage', 'share', 'tags', 'duplicate', 'delete'])(
		'%s: not for others',
		async (name) => {
			const form = { track: 'physical', value: '1', tags: 'mine' };
			const params = { id };
			expect(await call(sheet.actions[name], { ...bob, params, form })).toEqual(notFound);
		}
	);

	it.each([...Object.entries(sheet.actions), ['import', list.actions.import] as const])(
		'%s: signed-in users only',
		async (_, action) => {
			expect(await call(action, { params: { id }, form: {} })).toEqual({ redirect: '/login' });
		}
	);

	it.each(Object.entries({ edit, quote, records, wishlist, story, bundle, ...descriptions }))(
		'%s answers 401 without a login',
		async (_, handler) => {
			expect(await call(handler, { params: { id }, json: {} })).toMatchObject({ error: 401 });
		}
	);
});

describe('the character list', () => {
	const names = async (o: CallOptions) =>
		((await call(list.load, o)) as { characters: { name: string }[] }).characters.map(
			(c) => c.name
		);

	it('shows your own, and everyone’s to an admin who asks', async () => {
		expect(await names(alice)).toEqual(['Grit']);
		expect(await names({ ...bob, url: '/characters?all=1' })).toEqual([]);
		expect(await names(boss)).toEqual([]);
		expect(await names({ ...boss, url: '/characters?all=1' })).toEqual(['Grit']);
		expect(await call(home.load, alice)).toMatchObject({ recent: [{ id, name: 'Grit' }] });
		expect(await call(home.load)).toEqual({ recent: [] });
	});

	it('imports files one by one, so a bad one does not stop the rest', async () => {
		const post = (form: CallOptions['form']) => call(list.actions.import, { ...bob, form });
		const good = file('ghost.chum5', chum5('Ghost'));
		expect(await post({ rulesetId })).toMatchObject({ status: 400 });
		expect(await post({ files: good })).toMatchObject({
			status: 400,
			data: { message: 'Pick a ruleset.' }
		});
		expect(await post({ files: good, rulesetId: 'nope' })).toMatchObject({ status: 400 });
		// A failure of the database itself is not shown: its message has the query in it.
		await expect(post({ files: good, rulesetId: 'a\0b' })).rejects.toThrow();
		expect(await post({ rulesetId, files: [file('bad.chum5', 'nope'), good] })).toMatchObject({
			results: [
				{ ok: false, fileName: 'bad.chum5', error: expect.any(String) as unknown },
				{ ok: true, fileName: 'ghost.chum5', name: 'Ghost', unmatched: 0, missingBooks: [] }
			]
		});
		expect(await names(bob)).toEqual(['Ghost']);
	});

	it('starts a new character and opens the builder', async () => {
		expect(await call(create.load, alice)).toMatchObject({
			rulesets: [{ id: rulesetId, name: 'Core', isDefault: true }],
			buildMethods: expect.arrayContaining(['Priority', 'Karma']) as unknown
		});
		const post = (buildMethod: string) =>
			call(create.actions.default, { ...bob, form: { name: 'New', rulesetId, buildMethod } });
		expect(await post('Lottery')).toMatchObject({
			status: 400,
			data: { message: 'Pick a build method.' }
		});
		expect(await post('Karma')).toEqual({
			redirect: expect.stringMatching(/^\/characters\/[0-9a-f-]+\/build$/) as unknown
		});
	});
});

describe('the sheet', () => {
	it('loads the sheet with everything the page shows', async () => {
		expect(await asAlice(sheet.load)).toMatchObject({
			character: { id, name: 'Grit', metatype: 'Human', career: true, owns: true },
			sheet: { name: 'Grit', gear: [{ name: 'Medkit' }] },
			imported: { fileName: 'Grit.chum5', unmatched: 0 },
			shares: [],
			portraits: []
		});
		expect(await call(sheet.load, { ...boss, params: { id } })).toMatchObject({
			character: { owns: true, player: 'alice' }
		});
		expect(await asAlice(imported.load)).toMatchObject({
			importInfo: { fileName: 'Grit.chum5', appVersion: '5.202.0', report: { unmatched: [] } }
		});
	});

	it('keeps damage within each monitor', async () => {
		const damage = async (track: string, value: string) => {
			expect(await act('damage', { track, value })).toEqual({ ok: true });
			const row = (await getCharacter(db, alice.user, id))!;
			return (row.doc as { condition: Record<string, number> }).condition[track];
		};
		expect(await damage('stun', '2')).toBe(2);
		expect(await damage('stun', '99')).toBe(9);
		// 8 + half of Body 2, and an overflow of Body + 1.
		expect(await damage('physical', '99')).toBe(9 + 3);
		expect(await damage('physical', '0')).toBe(0);
		expect(await damage('edge', '99')).toBe(2);
		expect(await act('damage', { track: 'matrix', value: '1' })).toMatchObject({ status: 400 });
	});

	it('saves tags', async () => {
		expect(await act('tags', { tags: 'home game, , Home Game,npc' })).toEqual({ tagsSaved: true });
		expect(await call(list.load, { ...alice, url: '/characters?tag=npc' })).toMatchObject({
			tags: ['home game', 'npc'],
			characters: [{ id }]
		});
	});

	it('copies and deletes', async () => {
		const copy = (await act('duplicate')) as { redirect: string };
		const newId = copy.redirect.replace('/characters/', '');
		expect((await getCharacter(db, alice.user, newId))?.name).toBe('Grit (copy)');
		expect(await asAlice(sheet.actions.delete, { params: { id: newId }, form: {} })).toEqual({
			redirect: '/characters'
		});
		expect(await getCharacter(db, alice.user, newId)).toBeUndefined();
	});

	it('stops at the storage quota', async () => {
		env.STORAGE_QUOTA_MB = 0.000001;
		try {
			expect(await act('duplicate')).toMatchObject({
				status: 400,
				data: { duplicateError: expect.stringContaining('storage is full') as unknown }
			});
			expect(await act('portrait', { portrait: png })).toMatchObject({
				status: 400,
				data: { portraitError: expect.stringContaining('storage is full') as unknown }
			});
		} finally {
			env.STORAGE_QUOTA_MB = 500;
		}
	});

	it('exports a file that imports again', async () => {
		const res = (await asAlice(exportFile)) as Response;
		expect(res.headers.get('content-disposition')).toBe("attachment; filename*=UTF-8''Grit.chum5");
		const { character } = importChum5(new Uint8Array(await res.arrayBuffer()));
		expect(character.identity.name).toBe('Grit');
		expect(character.gear).toMatchObject([{ name: 'Medkit', rating: 3 }]);
	});
});

describe('portraits and share links', () => {
	it('adds, picks and removes portraits', async () => {
		const portraits = async () =>
			((await asAlice(sheet.load)) as { portraits: { id: string; main: boolean }[] }).portraits;
		const show = (pid: string, who: Session) => call(portrait, { ...who, params: { id, pid } });
		expect(await show('main', alice)).toMatchObject({ error: 404 });
		expect(await act('portrait')).toMatchObject({ data: { portraitError: 'Pick an image.' } });
		expect(await act('portrait', { portrait: file('x.svg', '<svg/>') })).toMatchObject({
			status: 400
		});
		expect(await act('portrait', { portrait: png })).toEqual({ portraitAdded: true });
		expect(await act('portrait', { portrait: png })).toEqual({ portraitAdded: true });
		const [first, second] = await portraits();
		expect([first.main, second.main]).toEqual([true, false]);

		await act('mainPortrait', { portraitId: second.id });
		expect((await portraits()).map((p) => p.main)).toEqual([false, true]);
		const image = (await show('main', alice)) as Response;
		expect(image.headers.get('content-type')).toBe('image/png');
		expect((await image.arrayBuffer()).byteLength).toBe(7);
		expect(await show(second.id, bob)).toMatchObject({ error: 404 });

		await act('removePortrait', { portraitId: first.id });
		expect(await portraits()).toEqual([{ id: second.id, main: true }]);
	});

	it('shows a shared sheet to anyone until the link is revoked', async () => {
		expect(await act('share')).toEqual({ shared: true });
		const { shares } = (await asAlice(sheet.load)) as { shares: { id: string; token: string }[] };
		const params = { token: shares[0].token };
		// Descriptions reach visitors without the name of who wrote them.
		const written = { file: 'gear.xml', id: '66666666-6666-6666-6666-666666666661' };
		const json = { ...written, name: 'Medkit', text: 'Patches you up.', version: 0 };
		expect(status(await asAlice(descriptions.PUT, { json }))).toBe(200);
		const page = (await call(shared.load, { params })) as Record<string, object>;
		expect(page).toMatchObject({ character: { name: 'Grit' }, portrait: true });
		expect(Object.values(page.descriptions)).toEqual([{ text: 'Patches you up.', version: 1 }]);
		expect(status(await call(sharedPortrait, { params }))).toBe(200);

		expect(await act('unshare', { share: shares[0].id })).toEqual({ unshared: true });
		expect(await call(shared.load, { params })).toMatchObject({ error: 404 });
		expect(await call(sharedPortrait, { params })).toMatchObject({ error: 404 });
	});
});

describe('the editor', () => {
	let draft: string;
	const post = (json: unknown) => asAlice(edit, { params: { id: draft }, json });
	const name = (value: string) => [{ type: 'setIdentity', field: 'name', value }];

	beforeAll(async () => {
		const made = (await call(create.actions.default, {
			...alice,
			form: { name: 'Draft', rulesetId, buildMethod: 'Karma' }
		})) as { redirect: string };
		draft = made.redirect.split('/')[2];
	});

	it('opens characters in the mode they are in', async () => {
		const params = { id: draft };
		expect(await asAlice(build.load, { params })).toMatchObject({ state: { id: draft } });
		expect(await asAlice(career.load, { params })).toEqual({
			redirect: `/characters/${draft}/build`
		});
		expect(await asAlice(career.load)).toMatchObject({ state: { id } });
		expect(await asAlice(build.load)).toEqual({ redirect: `/characters/${id}` });
		expect(await asAlice(imported.load, { params })).toMatchObject({ importInfo: null });
	});

	it('saves, undoes and finishes', async () => {
		const saved = await body(await post({ version: 1, commands: name('Razor') }));
		expect(saved).toMatchObject({ version: 2, doc: { identity: { name: 'Razor' } } });
		expect(await body(await post({ version: 2, undo: true }))).toMatchObject({
			version: 3,
			doc: { identity: { name: 'Draft' } }
		});
		// `finish: true` has no roll, so it is refused rather than guessed.
		expect(status(await post({ version: 3, finish: true }))).toBe(400);
		expect(await body(await post({ version: 3, finish: { roll: 4 } }))).toMatchObject({
			doc: { created: true },
			career: { balances: { nuyen: 80 } }
		});
	});

	it('answers a save with all that opening the editor shows', async () => {
		const made = (await call(create.actions.default, {
			...alice,
			form: { name: 'Ruled', rulesetId, buildMethod: 'Karma' }
		})) as { redirect: string };
		const params = { id: made.redirect.split('/')[2] };
		const save = async (json: unknown) => body(await asAlice(edit, { params, json }));
		const opened = async () => {
			const { state } = (await asAlice(build.load, { params })) as { state: unknown };
			return JSON.parse(JSON.stringify(state)) as unknown;
		};
		const rule = (value: number | null) => [{ type: 'setHouseRule', key: 'buildKarma', value }];

		const changed = await save({ version: 1, commands: rule(900) });
		expect(changed).toMatchObject({ settings: { buildKarma: 900 } });
		expect(changed).toEqual(await opened());
		expect(await save({ version: 2, commands: rule(null) })).toMatchObject({
			settings: { buildKarma: 800 }
		});
		expect(await save({ version: 3, undo: true })).toMatchObject({ settings: { buildKarma: 900 } });
	});

	it('says why an edit was refused', async () => {
		expect(status(await post('not json'))).toBe(400);
		const stale = await post({ version: 1, commands: name('Late') });
		expect(status(stale)).toBe(409);
		expect((await body(stale)).message).toContain('Someone else changed this character');
		expect(status(await call(edit, { ...bob, params: { id }, json: { version: 1 } }))).toBe(404);
	});

	it('prices an item', async () => {
		const item = { type: 'addItem', kind: 'gear', name: 'Medkit', rating: 2 };
		expect(await body(await asAlice(quote, { json: { item } }))).toMatchObject({ cost: 500 });
		expect(status(await asAlice(quote, { json: {} }))).toBe(400);
		expect(status(await asAlice(quote, { json: { item: { ...item, name: 'Nope' } } }))).toBe(400);
	});

	it('prices the wishlist, and lists what fits something on it', async () => {
		const { state } = (await asAlice(career.load)) as { state: { version: number } };
		const { version } = state;
		const wish = (name: string) => ({
			type: 'addWish',
			item: { type: 'addItem', kind: 'gear', name, rating: 2 }
		});
		const saved = (await body(
			await asAlice(edit, { json: { version, commands: [wish('Medkit')] } })
		)) as { doc: { wishlist: { id: string }[] }; version: number };
		const [{ id: wished }] = saved.doc.wishlist;
		expect(await body(await asAlice(wishlist))).toMatchObject({
			cost: 500,
			version: saved.version,
			wishes: [{ id: wished }]
		});
		expect(status(await call(wishlist, { ...bob, params: { id } }))).toBe(404);
		const fits = (parentId: string) =>
			asAlice(records, { url: `/?kind=gear&parentId=${parentId}` });
		expect(await body(await fits(wished))).toMatchObject({ total: 1 });
	});

	it('lists records for the pickers, with their descriptions', async () => {
		const get = (query: string) => asAlice(records, { url: `/?${query}` });
		expect(await body(await get('kind=gear&q=med'))).toMatchObject({
			total: 1,
			categories: ['Biotech'],
			records: [{ name: 'Medkit', description: 'Patches you up.' }]
		});
		expect(await body(await get('kind=gear&category=Tools'))).toMatchObject({ total: 0 });
		expect(await get('kind=secrets')).toMatchObject({ error: 400 });
	});

	it('writes a story from the life modules', async () => {
		expect(await body(await asAlice(story))).toEqual({ story: expect.any(String) as unknown });
	});
});

describe('descriptions', () => {
	const ref = { file: 'qualities.xml', id: '11111111-1111-1111-1111-111111111111' };
	it('keeps the newer text when two people write at once', async () => {
		const put = (json: unknown) => asAlice(descriptions.PUT, { json });
		const first = { ...ref, name: 'Lucky', text: 'One more Edge.', version: 0 };
		expect(status(await put(first))).toBe(200);
		const late = await put({ ...first, text: 'Too late.' });
		expect(status(late)).toBe(409);
		expect(await body(late)).toMatchObject({ current: { text: 'One more Edge.', by: 'alice' } });
		const url = `/?file=${ref.file}&id=${ref.id}`;
		expect(await body(await asAlice(descriptions.GET, { url }))).toMatchObject({
			description: { text: 'One more Edge.' }
		});
		expect(await put('[')).toMatchObject({ error: 400 });
	});
});

describe('rules bundles', () => {
	it('sends the compiled rules once per version', async () => {
		const params = { id: rulesetId };
		const res = (await asAlice(bundle, { params })) as Response;
		const etag = res.headers.get('etag')!;
		expect(etag).toBe(`"${res.headers.get('x-bundle-hash')}"`);
		const text = gunzipSync(new Uint8Array(await res.arrayBuffer())).toString();
		expect(text).toContain('Medkit');
		const again = { params, headers: { 'if-none-match': etag } };
		expect(status(await asAlice(bundle, again))).toBe(304);
		expect(await asAlice(bundle, { params: { id: 'nope' } })).toMatchObject({ error: 404 });
		expect(await call(rules.load, alice)).toMatchObject({
			rulesets: [{ id: rulesetId, compiledHash: res.headers.get('x-bundle-hash') }]
		});
	});
});
