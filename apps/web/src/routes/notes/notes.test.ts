// SPDX-License-Identifier: GPL-3.0-or-later
import { eq } from 'drizzle-orm';
import { strToU8 } from 'fflate';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { importCharacters } from '#lib/server/characters.ts';
import * as schema from '#lib/server/db/schema.ts';
import { characterNotes, MAX_NOTE_VERSIONS, MAX_NOTES } from '#lib/server/notes.ts';
import { storageUsed } from '#lib/server/quota.ts';
import { PackStorage } from '#lib/server/rules/storage.ts';
import { call, chum5, cleanup, db, env, seedRules, signedIn } from '#lib/server/test-app.ts';
import type { NoteContent, NoteFolder, NoteItem } from '#lib/notes.ts';

vi.mock('$app/env/private', async () => (await import('#lib/server/test-app.ts')).env);
vi.mock('$app/server', async () => (await import('#lib/server/test-app.ts')).appServer);

import { load as layout } from './+layout.server.ts';
import { actions, load as page } from './+page.server.ts';
import { load as openPage } from './[id]/+page.server.ts';
import { load as trashPage } from './trash/+page.server.ts';
import { GET as read, POST as write } from '../api/notes/[id]/+server.ts';
import { GET as history } from '../api/notes/[id]/versions/+server.ts';
import { GET as version } from '../api/notes/[id]/versions/[version]/+server.ts';
import { GET as exportFile } from '../characters/[id]/export.chum5/+server.ts';
import { actions as sheetActions, load as sheet } from '../characters/[id]/+page.server.ts';
import { actions as newCharacter } from '../characters/new/+page.server.ts';
import { POST as edit } from '../api/characters/[id]/edit/+server.ts';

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
const list = async (who = alice) =>
	((await call(layout, who)) as { notes: { folders: NoteFolder[]; loose: NoteItem[] } }).notes;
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
		conflict: NoteContent;
		versions: { version: number; title: string }[];
	};
};
const save = (id: string, body: string, version: number, more: object = {}, who = alice) =>
	api(write, id, { json: { title: 'T', body, version, ...more } }, who);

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

it('shows a note to nobody but its owner', async () => {
	const id = await create({ title: 'Secret' });
	expect(await call(openPage, { ...alice, params: { id } })).toMatchObject({
		note: { title: 'Secret', body: '', version: 1 }
	});
	for (const who of [bob, admin]) {
		expect(await call(openPage, { ...who, params: { id } })).toMatchObject({ error: 404 });
		expect((await api(read, id, {}, who)).status).toBe(404);
		expect((await save(id, 'x', 1, {}, who)).status).toBe(404);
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

it('saves text, and keeps two devices from overwriting each other', async () => {
	const id = await create();
	expect(await save(id, 'one\0', 1)).toMatchObject({ status: 200, version: 2, title: 'T' });
	expect(await api(read, id)).toMatchObject({ body: 'one', version: 2 });
	expect(await save(id, 'other', 1)).toMatchObject({
		status: 409,
		conflict: { body: 'one', version: 2 }
	});
	// The same text again is no conflict: the first answer may have been lost.
	expect(await save(id, 'one', 1)).toMatchObject({ status: 200, version: 2 });
	expect((await save(id, 'x'.repeat(200_001), 2)).status).toBe(400);
	expect((await api(write, id, { json: { title: 'T' } })).status).toBe(400);
	expect((await api(write, id, { json: '{' })).status).toBe(400);
	expect((await save('no', 'x', 1)).status).toBe(404);
	expect((await api(read, 'no')).status).toBe(404);
});

it('keeps a history, in which quick saves are one entry', async () => {
	const id = await create();
	const versions = async () => (await api(history, id)).versions.map((v) => v.version);
	await save(id, 'a', 1);
	await save(id, 'ab', 2);
	expect(await versions()).toEqual([3]);
	// Saved by hand: that text stays an entry of its own.
	await save(id, 'ab', 3, { keep: true });
	await save(id, 'abc', 3);
	expect(await versions()).toEqual([4, 3]);
	await save(id, 'ab', 4, { apart: true, keep: true });
	await save(id, 'abcd', 5);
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
	await save(id, 'later', 6);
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
	await save(id, 'last', 7, { apart: true });
	expect(await versions()).toHaveLength(MAX_NOTE_VERSIONS);
});

it('counts notes towards the storage of their owner', async () => {
	const id = await create({}, bob);
	const before = await storageUsed(db, bob.user.id);
	const text = [...Array(3000).keys()].join(' ');
	await save(id, text, 1, {}, bob);
	expect(await storageUsed(db, bob.user.id)).toBeGreaterThan(before + 5000);
	env.STORAGE_QUOTA_MB = 0.01;
	try {
		const full = await save(id, text + text, 2, {}, bob);
		expect(full).toMatchObject({ status: 400 });
		expect(full.message).toContain('storage is full');
		expect((await save(id, 'short', 2, {}, bob)).status).toBe(200);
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
	expect((await save(a, 'x', 1)).status).toBe(404);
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
	await api(write, notes.id, { json: { title: 'Mine', body: '**x** y', version: 1 } });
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
	await save(id, 'new', 1);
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
