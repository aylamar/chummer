// SPDX-License-Identifier: GPL-3.0-or-later
import { eq } from 'drizzle-orm';
import { strToU8 } from 'fflate';
import * as Y from 'yjs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { importCharacters } from '#lib/server/characters.ts';
import * as schema from '#lib/server/db/schema.ts';
import { closeNotes, MAX_OPEN, peersOf } from '#lib/server/note-live.ts';
import { characterNotes, MAX_NOTE_VERSIONS, MAX_NOTES } from '#lib/server/notes.ts';
import { storageUsed } from '#lib/server/quota.ts';
import { PackStorage } from '#lib/server/rules/storage.ts';
import {
	call,
	chum5,
	cleanup,
	db,
	env,
	seedCharacter,
	seedRules,
	signedIn
} from '#lib/server/test-app.ts';
import {
	folderPath,
	fromBase64,
	toBase64,
	type NoteEvent,
	type NoteFolder,
	type NoteItem,
	type SharedNotes,
	type ShareOptions
} from '#lib/notes.ts';

vi.mock('$app/env/private', async () => (await import('#lib/server/test-app.ts')).env);
vi.mock('$app/server', async () => (await import('#lib/server/test-app.ts')).appServer);

import { load as layout } from './+layout.server.ts';
import { actions, load as page } from './+page.server.ts';
import { load as openPage } from './[id]/+page.server.ts';
import { load as trashPage } from './trash/+page.server.ts';
import { GET as read, POST as write } from '../api/notes/[id]/+server.ts';
import { GET as live } from '../api/notes/[id]/live/+server.ts';
import { GET as shareList } from '../api/notes/shares/+server.ts';
import { GET as listVersion } from '../api/notes/version/+server.ts';
import { GET as history } from '../api/notes/[id]/versions/+server.ts';
import { GET as version } from '../api/notes/[id]/versions/[version]/+server.ts';
import { GET as exportFile } from '../characters/[id]/export.chum5/+server.ts';
import { actions as sheetActions, load as sheet } from '../characters/[id]/+page.server.ts';
import { actions as newCharacter } from '../characters/new/+page.server.ts';
import { POST as edit } from '../api/characters/[id]/edit/+server.ts';

interface Lists {
	folders: NoteFolder[];
	loose: NoteItem[];
	shared: SharedNotes[];
}
type Who = Awaited<ReturnType<typeof signedIn>>;
let alice: Who, bob: Who, admin: Who;
let rulesetId: string;
beforeAll(async () => {
	[alice, bob, admin] = [
		await signedIn('alice'),
		await signedIn('bob'),
		await signedIn('admin', 'admin')
	];
	rulesetId = await seedRules();
});
afterAll(cleanup);

const act = (name: keyof typeof actions, form: Record<string, string> = {}, who = alice) =>
	call(actions[name], { ...who, form }) as Promise<{
		created?: string;
		status?: number;
		data?: { message: string };
		ok?: boolean;
	}>;
const create = async (form: Record<string, string> = {}, who = alice) =>
	(await act('create', form, who)).created!;
const list = async (who = alice) => ((await call(layout, who)) as { notes: Lists }).notes;
const titles = async (who = alice) => {
	const { folders, loose } = await list(who);
	return {
		'': loose.map((n) => n.title),
		...Object.fromEntries(folders.map((f) => [f.name, f.notes.map((n) => n.title)]))
	};
};
const api = async (handler: unknown, id: string, o: object = {}, who = alice) => {
	const { params, ...rest } = o as { params?: object };
	const res = (await call(handler, { ...who, params: { id, ...params }, ...rest })) as Response;
	return { status: res.status, ...((await res.json()) as Record<string, never>) } as {
		status: number;
		version: number;
		title: string;
		body: string;
		message: string;
		state: string;
		access: string;
		owner: string | null;
		versions: { version: number; title: string; by: string[] }[];
	};
};
const post = (id: string, json: unknown, who = alice) => api(write, id, { json }, who);
/** A copy of a note, as a browser has it. */
const copyOf = async (id: string, who = alice) => {
	const doc = new Y.Doc();
	Y.applyUpdate(doc, fromBase64((await api(read, id, {}, who)).state));
	const updates: Uint8Array[] = [];
	doc.on('update', (u: Uint8Array) => updates.push(u));
	return {
		doc,
		text: doc.getText('body'),
		/** What was changed since, as a browser sends it. */
		take: () => toBase64(Y.mergeUpdates(updates.splice(0)))
	};
};
/** Write a note anew. */
const save = async (id: string, body: string, more: object = {}, who = alice, title = 'T') => {
	const { doc, text, take } = await copyOf(id, who);
	doc.transact(() => {
		doc.getMap('note').set('title', title);
		text.delete(0, text.length);
		text.insert(0, body);
	});
	return post(id, { client: doc.clientID, update: take(), ...more }, who);
};

const importNotes = async (who: Who, name: string, notes: string, gameNotes: string) => {
	const xml = chum5(name).replace(
		'</character>',
		`<notes>${notes}</notes><gamenotes>${gameNotes}</gamenotes></character>`
	);
	const [out] = await importCharacters(db, new PackStorage(env.DATA_DIR), {
		owner: who.user,
		rulesetId,
		files: [{ name: `${name}.chum5`, bytes: strToU8(xml) }]
	});
	if (!out?.ok) throw new Error('import failed');
	return out.id;
};
const exported = async (id: string, who = alice) => {
	const xml = await ((await call(exportFile, { ...who, params: { id } })) as Response).text();
	return ['notes', 'gamenotes'].map(
		(t) => new RegExp(`\\n\\s{2}<${t}>([^]*?)</${t}>`).exec(xml)?.[1] ?? ''
	);
};

it('keeps notes in folders, in the order the user gives them', async () => {
	expect(await call(page, {})).toEqual({ redirect: '/login' });
	await call(page, alice);
	await act('createFolder', { name: ' Seattle ' });
	await act('createFolder', { name: 'Runs' });
	const [seattle, runs] = (await list()).folders;
	const [a, b] = [await create({ title: 'a' }), await create({ title: 'b' })];
	const c = await create({ title: 'c', folderId: seattle.id });
	await create();
	expect(await titles()).toEqual({ '': ['a', 'b', 'Untitled'], Seattle: ['c'], Runs: [] });

	await act('move', { id: b, folderId: '', before: a });
	expect((await titles())['']).toEqual(['b', 'a', 'Untitled']);
	await act('move', { id: b, folderId: seattle.id, before: c });
	await act('move', { id: a, folderId: seattle.id });
	expect(await titles()).toMatchObject({ '': ['Untitled'], Seattle: ['b', 'c', 'a'] });

	await act('moveFolder', { id: runs.id, before: seattle.id });
	expect(Object.keys(await titles())).toEqual(['', 'Runs', 'Seattle']);
	await act('renameFolder', { id: runs.id, name: 'Jobs' });
	expect((await act('renameFolder', { id: runs.id, name: ' ' })).status).toBe(400);
	expect((await act('renameFolder', { id: 'no', name: 'x' })).status).toBe(404);
	expect((await act('move', { id: 'no' })).status).toBe(404);
	expect((await act('move', { id: a, folderId: 'no' })).status).toBe(404);

	// Deleting a folder puts its notes in the trash, from where they return to no folder.
	await act('deleteFolder', { id: seattle.id });
	expect(await titles()).toEqual({ '': ['Untitled'], Jobs: [] });
	await act('restore', { id: c });
	expect((await titles())['']).toEqual(['Untitled', 'c']);
});

it('keeps folders inside folders', async () => {
	const who = await signedIn('nina');
	const add = (name: string, folderId = '') => act('createFolder', { name, folderId }, who);
	const find = async (name: string) => (await list(who)).folders.find((f) => f.name === name)!;
	const tree = async () => {
		const { folders } = await list(who);
		return folders
			.map((f) =>
				folderPath(folders, f.id)
					.map((x) => x.name)
					.join('/')
			)
			.sort();
	};
	await add('A');
	const a = (await find('A')).id;
	await add('B', a);
	await add('C', a);
	const [b, c] = [(await find('B')).id, (await find('C')).id];
	await add('D', b);
	const d = (await find('D')).id;
	expect(await tree()).toEqual(['A', 'A/B', 'A/B/D', 'A/C']);
	expect((await add('x', 'no')).status).toBe(404);
	expect((await act('createFolder', { name: 'x', folderId: a }, bob)).status).toBe(404);

	const move = (id: string, folderId: string, before = '') =>
		act('moveFolder', { id, folderId, before }, who);
	await move(c, a, b);
	expect((await list(who)).folders.filter((f) => f.parentId === a).map((f) => f.name)).toEqual([
		'C',
		'B'
	]);
	for (const to of [a, b, d]) expect((await move(a, to)).status).toBe(400);
	expect((await move(a, 'no')).status).toBe(404);
	await move(b, '');
	expect(await tree()).toEqual(['A', 'A/C', 'B', 'B/D']);
	// Two moves at once that would put each in the other: one of them is refused.
	const both = await Promise.all([move(a, b), move(b, a)]);
	expect(both.map((r) => r.status ?? 200).sort()).toEqual([200, 400]);
	await move(a, '');
	await move(b, a);

	// Ten deep is the most, also when a folder moves with those in it.
	let last = d;
	for (let i = 4; i <= 10; i++) {
		await add(`L${i}`, last);
		last = (await find(`L${i}`)).id;
	}
	expect((await add('L11', last)).status).toBe(400);
	expect((await move(b, c)).status).toBe(400);
	expect((await move(b, a, c)).ok).toBe(true);
	expect((await move(b, '')).ok).toBe(true);
	expect((await move(b, a)).ok).toBe(true);

	const [deep, top] = [
		await create({ title: 'deep', folderId: last }, who),
		await create({ title: 'top', folderId: a }, who)
	];
	await act('deleteFolder', { id: b }, who);
	expect(await tree()).toEqual(['A', 'A/C']);
	expect((await api(read, deep, {}, who)).status).toBe(404);
	expect((await api(read, top, {}, who)).status).toBe(200);
	await act('restore', { id: deep }, who);
	expect((await list(who)).loose.map((n) => n.title)).toEqual(['deep']);
});

it('shows a note to nobody but its owner', async () => {
	const id = await create({ title: 'Secret' });
	expect(await call(openPage, { ...alice, params: { id } })).toMatchObject({
		note: { title: 'Secret', body: '', access: 'owner', owner: null }
	});
	for (const who of [bob, admin]) {
		expect(await call(openPage, { ...who, params: { id } })).toEqual({ note: null });
		expect((await api(read, id, {}, who)).status).toBe(404);
		expect((await post(id, { update: 'AAA=' }, who)).status).toBe(404);
		expect((await post(id, { keep: true }, who)).status).toBe(404);
		expect(await call(live, { ...who, params: { id }, url: '/?client=1' })).toMatchObject({
			error: 404
		});
		expect((await api(history, id, {}, who)).status).toBe(404);
		expect((await api(version, id, { params: { version: '1' } }, who)).status).toBe(404);
		for (const name of ['move', 'trash', 'restore'] as const)
			expect((await act(name, { id }, who)).status).toBe(404);
		await act('trash', { id });
		await act('purge', { id }, who);
		await act('emptyTrash', {}, who);
		expect((await act('restore', { id })).ok).toBe(true);
	}
	const mine = (await list()).folders[0].id;
	for (const name of ['deleteFolder', 'moveFolder', 'renameFolder'] as const)
		expect((await act(name, { id: mine, name: 'x' }, bob)).status).toBe(404);
	expect((await act('create', { folderId: mine }, bob)).status).toBe(404);
	expect(await call(read, { params: { id } })).toMatchObject({ error: 401 });
	expect(await call(actions.create, { form: {} })).toMatchObject({ error: 401 });
});

it('saves text, and merges what two devices type', async () => {
	const id = await create();
	expect(await save(id, 'one two')).toMatchObject({ status: 200, version: 2, title: 'T' });
	const [a, b] = [await copyOf(id), await copyOf(id)];
	a.text.insert(0, 'zero ');
	b.text.insert(7, ' three');
	b.doc.getMap('note').set('title', '');
	const late = a.take();
	await post(id, { client: 1, update: b.take() });
	await post(id, { client: 2, update: late });
	expect(await api(read, id)).toMatchObject({ title: 'Untitled', body: 'zero one two three' });
	// Sending something again, because the answer was lost, changes nothing.
	const { version } = await post(id, { client: 2, update: late });
	expect(version).toBe(4);
	expect((await api(read, id)).body).toBe('zero one two three');

	expect((await save(id, 'x'.repeat(200_001))).status).toBe(400);
	expect((await save(id, 'a\r\nb')).status).toBe(400);
	expect((await post(id, { update: '/////w==' })).status).toBe(400);
	expect((await post(id, '{')).status).toBe(400);
	expect((await post(id, { client: 1 })).status).toBe(200);
	expect((await post('no', { keep: true })).status).toBe(404);
	expect((await api(read, 'no')).status).toBe(404);
	expect((await api(read, id)).body).toBe('zero one two three');
});

it('keeps a history, in which quick saves are one entry', async () => {
	const id = await create();
	const versions = async () => (await api(history, id)).versions.map((v) => v.version);
	await save(id, 'a');
	await save(id, 'ab');
	expect(await versions()).toEqual([3]);
	// Saved by hand: that text stays an entry of its own.
	await post(id, { keep: true });
	await save(id, 'abc');
	expect(await versions()).toEqual([4, 3]);
	await save(id, 'ab', { apart: true, keep: true });
	await save(id, 'abcd');
	expect(await versions()).toEqual([6, 5, 4, 3]);
	expect(await api(version, id, { params: { version: '4' } })).toMatchObject({ body: 'abc' });
	for (const v of ['99', 'x'])
		expect((await api(version, id, { params: { version: v } })).status).toBe(404);
	// Later typing is another entry.
	const old = new Date(Date.now() - 11 * 60 * 1000);
	await db
		.update(schema.noteVersions)
		.set({ startedAt: old })
		.where(eq(schema.noteVersions.noteId, id));
	await save(id, 'later');
	expect((await versions())[0]).toBe(7);

	await db.insert(schema.noteVersions).values(
		[...Array(MAX_NOTE_VERSIONS).keys()].map((i) => ({
			id: `old${i}`,
			noteId: id,
			title: 'x',
			body: 'x',
			version: -i
		}))
	);
	await save(id, 'last', { apart: true });
	expect(await versions()).toHaveLength(MAX_NOTE_VERSIONS);
});

it('counts notes towards the storage of their owner', async () => {
	const id = await create({}, bob);
	const before = await storageUsed(db, bob.user.id);
	const text = [...Array(3000).keys()].join(' ');
	await save(id, text, {}, bob);
	expect(await storageUsed(db, bob.user.id)).toBeGreaterThan(before + 5000);
	env.STORAGE_QUOTA_MB = 0.01;
	try {
		const full = await save(id, text + text, {}, bob);
		expect(full).toMatchObject({ status: 400 });
		expect(full.message).toContain('storage is full');
		expect((await save(id, 'short', {}, bob)).status).toBe(200);
	} finally {
		env.STORAGE_QUOTA_MB = 500;
	}
});

it('limits how many notes and folders there are', async () => {
	const { user } = bob;
	const many = (n: number) => [...Array(n).keys()].map((i) => ({ id: `m${i}`, ownerId: user.id }));
	await db.insert(schema.notes).values(many(MAX_NOTES).map((r) => ({ ...r, title: 'x' })));
	expect((await act('create', {}, bob)).data?.message).toContain('Delete some');
	await db.insert(schema.noteFolders).values(many(200).map((r) => ({ ...r, name: 'x' })));
	expect((await act('createFolder', { name: 'y' }, bob)).status).toBe(400);
	await db.delete(schema.notes).where(eq(schema.notes.ownerId, user.id));
	await db.delete(schema.noteFolders).where(eq(schema.noteFolders.ownerId, user.id));
});

it('keeps deleted notes for 30 days', async () => {
	const trash = async () =>
		((await call(trashPage, alice)) as { trash: NoteItem[] }).trash.map((n) => n.id);
	await act('emptyTrash');
	const [a, b, c] = [await create(), await create(), await create()];
	for (const id of [a, b, c]) await act('trash', { id });
	expect((await act('trash', { id: a })).status).toBe(404);
	expect((await post(a, { keep: true })).status).toBe(404);
	expect(await trash()).toEqual([c, b, a]);
	await act('purge', { id: b });
	const days = (n: number) => new Date(Date.now() - n * 24 * 60 * 60 * 1000);
	await db
		.update(schema.notes)
		.set({ deletedAt: days(29) })
		.where(eq(schema.notes.id, a));
	await db
		.update(schema.notes)
		.set({ deletedAt: days(31) })
		.where(eq(schema.notes.id, c));
	expect((await act('restore', { id: c })).status).toBe(404);
	expect(await trash()).toEqual([a]);
	await act('restore', { id: a });
	expect((await api(read, a)).status).toBe(200);
	await act('trash', { id: a });
	await act('emptyTrash');
	expect(await trash()).toEqual([]);
});

it('takes Notes and Game Notes from a .chum5 file and puts them back', async () => {
	const id = await importNotes(alice, 'Razor', '{\\rtf1 Pays \\b late\\b0}', 'Owes Sly');
	const folder = (await list()).folders.find((f) => f.characterId === id)!;
	expect([folder.name, ...folder.notes.map((n) => n.title)]).toEqual([
		'Razor',
		'Notes',
		'Game Notes'
	]);
	const [notes, gameNotes] = folder.notes;
	expect((await api(read, notes.id)).body).toBe('Pays **late**');
	// The character itself, which a GM may read, does not hold them.
	const [row] = await db.select().from(schema.characters).where(eq(schema.characters.id, id));
	expect(JSON.stringify(row.doc)).not.toMatch(/late|Sly/);

	// Another name or folder does not matter; formatting becomes rich text.
	await save(notes.id, '**x** y', {}, alice, 'Mine');
	await act('move', { id: notes.id });
	const [n, g] = await exported(id);
	expect(n).toMatch(/^\{\\rtf1[^]*\\b x\\b0 {2}y\}$/);
	expect(g).toBe('Owes Sly');
	expect(await exported(id, admin)).toEqual(['', '']);
	await act('trash', { id: gameNotes.id });
	expect((await exported(id))[1]).toBe('');

	// The character's name is the folder's until the owner picks another.
	const rename = (name: string, version: number) =>
		call(edit, {
			...alice,
			params: { id },
			json: { version, commands: [{ type: 'setIdentity', field: 'name', value: name }] }
		});
	const named = async () => (await list()).folders.find((f) => f.id === folder.id)?.name;
	await rename('Blade', 1);
	expect(await named()).toBe('Blade');
	await act('renameFolder', { id: folder.id, name: 'My runner' });
	await rename('Edge', 2);
	expect(await named()).toBe('My runner');

	await call(sheetActions.delete, { ...alice, params: { id }, form: {} });
	expect(await named()).toBe('My runner');
	expect((await api(read, notes.id)).body).toBe('**x** y');
});

it('reads rich text that was moved over from before', async () => {
	const id = await create();
	await db
		.update(schema.notes)
		.set({ body: '{\\rtf1 a \\i b\\i0}' })
		.where(eq(schema.notes.id, id));
	expect((await api(read, id)).body).toBe('a *b*');
	await save(id, 'new');
	expect((await api(version, id, { params: { version: '1' } })).body).toBe('a *b*');
});

it('shows a character’s notes on its sheet to its player alone', async () => {
	const id = await importNotes(alice, 'Miko', 'Hi', '');
	const shown = async (who: Who) =>
		((await call(sheet, { ...who, params: { id } })) as { notes: NoteItem[] | null }).notes?.map(
			(n) => n.title
		) ?? null;
	expect(await shown(alice)).toEqual(['Notes', 'Game Notes']);
	expect(await shown(admin)).toBeNull();
	await create({ title: 'Third', characterId: id });
	expect(await shown(alice)).toEqual(['Notes', 'Game Notes', 'Third']);
	expect((await act('create', { characterId: id }, bob)).status).toBe(404);

	// Without its folder, a note started on the sheet makes it again.
	const copyOf = async (who: Who) => {
		const out = (await call(sheetActions.duplicate, { ...who, params: { id }, form: {} })) as {
			redirect: string;
		};
		return { id: out.redirect.split('/').at(-1)!, ownerId: who.user.id };
	};
	const copy = await copyOf(alice);
	expect((await characterNotes(db, alice.user, copy))?.map((n) => n.title)).toEqual([
		'Notes',
		'Game Notes',
		'Third'
	]);
	expect(await exported(copy.id)).toEqual(['Hi', '']);
	expect(await characterNotes(db, admin.user, await copyOf(admin))).toEqual([]);
	const folder = (await list()).folders.find((f) => f.characterId === id)!;
	await act('deleteFolder', { id: folder.id });
	expect(await shown(alice)).toEqual([]);
	await create({ title: 'Again', characterId: id });
	expect(await shown(alice)).toEqual(['Again']);
});

it('gives a character made here both notes', async () => {
	const out = (await call(newCharacter.default, {
		...bob,
		form: { name: 'Nova', rulesetId, buildMethod: 'Karma' }
	})) as { redirect: string };
	expect(out.redirect).toContain('/build');
	expect(await titles(bob)).toEqual({ '': [], Nova: ['Notes', 'Game Notes'] });
});

/** What an open note gets to hear, one event at a time. */
async function follow(id: string, who: Who, client: number) {
	const stop = new AbortController();
	const res = await live({
		locals: { user: who.user },
		params: { id },
		url: new URL(`http://localhost/?client=${client}`),
		request: new Request('http://localhost/', { headers: who.headers, signal: stop.signal })
	} as never);
	const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
	return {
		stop: () => stop.abort(),
		next: async (): Promise<NoteEvent | undefined> => {
			const { value, done } = await reader.read();
			return done ? undefined : (JSON.parse(value.slice('data: '.length)) as NoteEvent);
		}
	};
}

describe('sharing', () => {
	let gm: Who, ann: Who, ben: Who, cat: Who;
	let campaignId: string;
	const runners = new Map<Who, string>();
	const join = (who: Who, status = 'member') =>
		db
			.insert(schema.campaignCharacters)
			.values({ characterId: runners.get(who)!, campaignId, status });
	const leave = (who: Who) =>
		db
			.delete(schema.campaignCharacters)
			.where(eq(schema.campaignCharacters.characterId, runners.get(who)!));
	const share = (kind: string, id: string, level: string, to?: Who, who = ann) =>
		act('share', { kind, id, campaignId, userId: to?.user.id ?? '', level }, who);
	const access = async (id: string, who: Who) => (await api(read, id, {}, who)).access;
	const shared = async (who: Who) =>
		(await list(who)).shared.map((g) => [
			g.owner,
			g.folder?.name ?? null,
			...g.notes.map((n) => n.title)
		]);

	beforeAll(async () => {
		[gm, ann, ben, cat] = [
			await signedIn('dana'),
			await signedIn('ann'),
			await signedIn('ben'),
			await signedIn('cat')
		];
		campaignId = 'c1';
		await db
			.insert(schema.campaigns)
			.values({ id: campaignId, gmId: gm.user.id, name: 'Seattle', inviteToken: 'x' });
		for (const who of [ann, ben, cat])
			runners.set(who, await seedCharacter(who.user, rulesetId, `Runner of ${who.user.username}`));
		await join(ann);
		await join(ben);
		await join(cat, 'pending');
	});

	it('gives a campaign or one person in it a note, to read or to write', async () => {
		const id = await create({ title: 'Plan' }, ann);
		const options = async () =>
			(await (
				(await call(shareList, { ...ann, url: `/?kind=note&id=${id}` })) as Response
			).json()) as ShareOptions;
		expect(await options()).toEqual({
			campaigns: [
				{
					id: 'c1',
					name: 'Seattle',
					everyone: 'none',
					people: [
						{ id: gm.user.id, name: 'dana', gm: true, characters: [], level: 'none' },
						{
							id: ben.user.id,
							name: 'ben',
							gm: false,
							characters: ['Runner of ben'],
							level: 'none'
						}
					]
				}
			],
			folder: null
		});
		await share('note', id, 'read');
		await share('note', id, 'write', ben);
		expect([await access(id, gm), await access(id, ben)]).toEqual(['read', 'write']);
		expect((await options()).campaigns[0]).toMatchObject({
			everyone: 'read',
			people: [{ level: 'none' }, { level: 'write' }]
		});
		expect(await shared(ben)).toEqual([['ann', null, 'Plan']]);
		expect(await api(read, id, {}, ben)).toMatchObject({ owner: 'ann' });
		expect((await list(ann)).loose[0].shared).toBe(true);
		// Someone waiting to be let in, an outsider and an admin get nothing.
		for (const who of [cat, bob, admin]) {
			expect((await api(read, id, {}, who)).status).toBe(404);
			expect(await shared(who)).toEqual([]);
		}

		expect((await save(id, 'by ben', {}, ben, 'Plan B')).status).toBe(200);
		expect(await save(id, 'by gm', {}, gm)).toMatchObject({ status: 403 });
		expect(await api(read, id, {}, ann)).toMatchObject({ title: 'Plan B', body: 'by ben' });
		await save(id, 'by ann', {}, ann);
		expect((await api(history, id, {}, ann)).versions).toMatchObject([{ by: ['ben', 'you'] }]);

		// The rest stays the owner's.
		expect((await api(history, id, {}, ben)).status).toBe(404);
		expect(await save(id, 'old', { apart: true }, ben)).toMatchObject({ status: 403 });
		for (const name of ['trash', 'move'] as const)
			expect((await act(name, { id }, ben)).status).toBe(404);
		expect((await share('note', id, 'write', gm, ben)).status).toBe(404);
		const others = await call(shareList, { ...ben, url: `/?kind=note&id=${id}` });
		expect((others as Response).status).toBe(404);

		await share('note', id, 'none');
		expect((await api(read, id, {}, gm)).status).toBe(404);
		await act('trash', { id }, ann);
		expect((await api(read, id, {}, ben)).status).toBe(404);
	});

	it('refuses to share with someone who is not in the campaign', async () => {
		const id = await create({}, ann);
		for (const to of [cat, bob, ann])
			expect((await share('note', id, 'read', to)).status).toBe(400);
		expect((await share('note', id, 'all')).status).toBe(400);
		expect((await share('folder', 'no', 'read')).status).toBe(404);
		const own = await create({}, bob);
		expect((await share('note', own, 'read', undefined, bob)).status).toBe(400);
	});

	it('shares folders with what is added later, until someone leaves', async () => {
		await act('createFolder', { name: 'Team' }, gm);
		const folder = (await list(gm)).folders.find((f) => f.name === 'Team')!.id;
		await create({ title: 'One', folderId: folder }, gm);
		await share('folder', folder, 'read', undefined, gm);
		const two = await create({ title: 'Two', folderId: folder }, gm);
		await share('note', two, 'write', ann, gm);
		expect(await shared(ann)).toEqual([['dana', 'Team', 'One', 'Two']]);
		expect([await access(two, ann), await access(two, ben)]).toEqual(['write', 'read']);
		const options = await call(shareList, { ...gm, url: `/?kind=note&id=${two}` });
		expect(await (options as Response).json()).toMatchObject({ folder: 'Team' });

		await leave(ben);
		expect(await shared(ben)).toEqual([]);
		await join(ben);
		expect(await shared(ben)).toHaveLength(1);
		await act('move', { id: two }, gm);
		expect((await api(read, two, {}, ben)).status).toBe(404);
		await act('deleteFolder', { id: folder }, gm);
		expect(await shared(ann)).toEqual([['dana', null, 'Two']]);

		// It ends when the one who shares leaves too.
		const mine = await create({}, ben);
		await share('note', mine, 'read', undefined, ben);
		expect(await access(mine, ann)).toBe('read');
		await leave(ben);
		expect((await api(read, mine, {}, ann)).status).toBe(404);
		await join(ben);
	});

	it('lets those who can edit a shared folder add notes to it, for its owner', async () => {
		await act('createFolder', { name: 'Open' }, ann);
		const folder = (await list(ann)).folders.find((f) => f.name === 'Open')!.id;
		const add = (who: Who) => act('create', { title: 'New', folderId: folder }, who);
		expect((await add(ben)).status).toBe(404);
		await share('folder', folder, 'read');
		expect((await add(ben)).status).toBe(403);
		await share('folder', folder, 'write', ben);
		const group = async (who: Who) => (await list(who)).shared.find((g) => g.folder?.id === folder);
		// Empty as it is, it is there to add to.
		expect(await group(ben)).toEqual({
			owner: 'ann',
			folder: { id: folder, name: 'Open', canWrite: true, parentId: null },
			notes: []
		});
		expect((await group(gm))?.folder?.canWrite).toBe(false);

		const id = await create({ title: 'By ben', folderId: folder }, ben);
		expect([await access(id, ben), await access(id, ann)]).toEqual(['write', 'owner']);
		expect((await group(gm))?.notes).toEqual([{ id, title: 'By ben' }]);
		await save(id, 'x', {}, ben);
		expect((await api(history, id, {}, ann)).versions).toMatchObject([{ by: ['ben'] }]);
		await share('folder', folder, 'none', ben);
		expect((await add(ben)).status).toBe(403);
		await share('folder', folder, 'none');
		expect((await api(read, id, {}, ben)).status).toBe(404);
	});

	it('shares a folder with the folders inside it', async () => {
		const add = async (name: string, folderId = '') => {
			await act('createFolder', { name, folderId }, ann);
			return (await list(ann)).folders.find((f) => f.name === name)!.id;
		};
		const top = await add('Top');
		const mid = await add('Mid', top);
		const low = await add('Low', mid);
		const id = await create({ title: 'Deep', folderId: low }, ann);
		const above = await create({ title: 'Above', folderId: top }, ann);
		const seen = async (who: Who) =>
			(await list(who)).shared
				.filter((g) => g.owner === 'ann')
				.map((g) => [g.folder?.name, g.folder?.parentId, g.folder?.canWrite, g.notes.length]);
		await share('folder', mid, 'read');
		await share('folder', low, 'write', ben);
		expect(await seen(gm)).toEqual([
			['Mid', null, false, 0],
			['Low', mid, false, 1]
		]);
		expect(await seen(ben)).toEqual([
			['Mid', null, false, 0],
			['Low', mid, true, 1]
		]);
		expect([await access(id, gm), await access(id, ben)]).toEqual(['read', 'write']);
		expect((await api(read, above, {}, ben)).status).toBe(404);
		const add2 = (folderId: string) => act('create', { title: 'x', folderId }, ben);
		expect([(await add2(low)).ok, (await add2(mid)).status]).toEqual([true, 403]);
		const sharedBy = async (kind: string, of: string) =>
			(await (
				(await call(shareList, { ...ann, url: `/?kind=${kind}&id=${of}` })) as Response
			).json()) as ShareOptions;
		expect((await sharedBy('note', id)).folder).toBe('Low');
		expect((await sharedBy('folder', low)).folder).toBe('Mid');
		expect((await sharedBy('folder', mid)).folder).toBeNull();

		// Taken out of the shared folder, only its own share is left.
		await act('moveFolder', { id: low, folderId: top }, ann);
		expect((await api(read, id, {}, gm)).status).toBe(404);
		expect(await seen(ben)).toEqual([
			['Mid', null, false, 0],
			['Low', null, true, 2]
		]);
		await act('deleteFolder', { id: top }, ann);
		expect(await seen(ben)).toEqual([]);
	});

	it('changes the stamp of the list when something is shared', async () => {
		const stamp = async () =>
			((await ((await call(listVersion, ben)) as Response).json()) as { stamp: string }).stamp;
		const id = await create({ title: 'Stamp' }, ann);
		const before = await stamp();
		expect(await stamp()).toBe(before);
		await share('note', id, 'read');
		expect(await stamp()).not.toBe(before);
	});

	it('passes on what others type, and who is there', async () => {
		const id = await create({ title: 'Live' }, ann);
		await share('note', id, 'write', ben);
		const a = await follow(id, ann, 1);
		expect(await a.next()).toMatchObject({ type: 'sync', access: 'owner', peers: [] });
		const b = await follow(id, ben, 2);
		expect(await b.next()).toMatchObject({ access: 'write', peers: [{ client: 1, name: 'ann' }] });
		expect(await a.next()).toMatchObject({ type: 'peer', peer: { client: 2, name: 'ben' } });

		const copy = await copyOf(id, ben);
		copy.text.insert(0, 'Hi');
		const update = copy.take();
		const cursor = { anchor: { tname: 'body' }, head: { tname: 'body' } };
		await post(id, { client: 2, update, cursor }, ben);
		expect(await a.next()).toEqual({ type: 'update', update });
		expect(await a.next()).toMatchObject({ type: 'peer', peer: { name: 'ben', cursor } });
		// Nobody can move someone else's caret, or send a huge one.
		await post(id, { client: 1, cursor }, ben);
		await post(id, { client: 2, cursor: { anchor: 'x'.repeat(2000), head: 1 } }, ben);
		expect(await a.next()).toMatchObject({ peer: { client: 2, cursor: null } });

		// The same copy again, as after a lost connection, takes the place of the old one.
		const again = await follow(id, ben, 2);
		expect(await a.next()).toEqual({ type: 'gone', client: 2 });
		expect(await a.next()).toMatchObject({ type: 'peer' });
		expect(await b.next()).toBeUndefined();
		expect(await again.next()).toMatchObject({ type: 'sync' });

		await share('note', id, 'read', ben);
		expect(await again.next()).toMatchObject({ type: 'sync', access: 'read' });
		await share('note', id, 'none', ben);
		expect(await again.next()).toEqual({ type: 'closed' });
		expect(await again.next()).toBeUndefined();
		expect(await a.next()).toEqual({ type: 'gone', client: 2 });

		a.stop();
		expect(await a.next()).toBeUndefined();
		expect(peersOf(id, 0)).toEqual([]);
		const last = await follow(id, ann, 3);
		await last.next();
		closeNotes();
		expect(await last.next()).toBeUndefined();
	});

	it('looks again now and then whether a reader is still logged in and allowed', async () => {
		const id = await create({}, ann);
		await share('note', id, 'read', ben);
		vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
		try {
			const b = await follow(id, ben, 1);
			const out = await follow(id, { ...ben, headers: { cookie: '' } }, 2);
			await b.next();
			await b.next();
			await out.next();
			await leave(ben);
			vi.advanceTimersByTime(20_000);
			// A line that is no event keeps the connection open.
			await expect(b.next()).rejects.toThrow(SyntaxError);
			expect((await b.next())?.type).toMatch(/closed|gone/);
			await expect(out.next()).rejects.toThrow(SyntaxError);
			expect(await call(live, { ...ann, params: { id }, url: '/?client=x' })).toMatchObject({
				error: 400
			});
			expect(await call(live, { params: { id } })).toMatchObject({ error: 401 });
		} finally {
			vi.useRealTimers();
			closeNotes();
			await join(ben);
		}
	});

	it('closes the oldest of too many open notes', async () => {
		const id = await create({}, ann);
		const first = await follow(id, ann, 100);
		await first.next();
		for (let i = 1; i <= MAX_OPEN; i++) await follow(id, ann, 100 + i);
		expect(peersOf(id, 0)).toHaveLength(MAX_OPEN);
		closeNotes();
	});
});
