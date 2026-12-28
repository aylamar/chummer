// SPDX-License-Identifier: GPL-3.0-or-later
// The history of a character, through the same calls the pages make.
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { AnyCommand } from '@chummer/engine';
import { POST as edit } from '../../routes/api/characters/[id]/edit/+server.ts';
import { GET as list } from '../../routes/api/characters/[id]/history/+server.ts';
import {
	GET as detail,
	POST as restore
} from '../../routes/api/characters/[id]/history/[version]/+server.ts';
import type { HistoryDetail, HistoryPage } from '../rules/history.ts';
import { duplicateCharacter, getCharacter } from './characters.ts';
import { characterVersions, characters, rulesets } from './db/schema.ts';
import { createCharacter } from './edit.ts';
import { MAX_VERSIONS } from './history.ts';
import { requireRoom, storageUsed, trimHistory } from './quota.ts';
import { createRuleset } from './rules/rulesets.ts';
import { setDamage } from './sheets.ts';
import {
	auditActions,
	call,
	cleanup,
	db,
	seedCharacter,
	seedRules,
	signedIn,
	type CallOptions
} from './test-app.ts';

vi.mock('$app/env/private', async () => (await import('#lib/server/test-app.ts')).env);
vi.mock('$app/server', async () => (await import('#lib/server/test-app.ts')).appServer);

type Session = Awaited<ReturnType<typeof signedIn>>;
let alice: Session;
let bob: Session;
let boss: Session;
let rulesetId: string;

beforeAll(async () => {
	alice = await signedIn('alice');
	bob = await signedIn('bob');
	boss = await signedIn('boss', 'admin');
	rulesetId = await seedRules();
});
afterAll(cleanup);

/** A draft of Alice's, at version 1. */
const draft = () =>
	createCharacter(db, alice.user, { name: 'Draft', rulesetId, buildMethod: 'Karma' });
const read = async <T>(answer: unknown) => {
	const res = answer as Response;
	return { status: res.status, body: (await res.json()) as T };
};
const page = async (id: string, who = alice, query = '') =>
	(await read<HistoryPage>(await call(list, { ...who, params: { id }, url: `/${query}` }))).body;
const look = async (id: string, version: number, who = alice) =>
	(await read<HistoryDetail>(await call(detail, { ...who, params: { id, version: `${version}` } })))
		.body;
const send = async (id: string, json: object, who = alice) =>
	read<{ version: number; message?: string }>(await call(edit, { ...who, params: { id }, json }));
const rename = (value: string): AnyCommand[] => [{ type: 'setIdentity', field: 'name', value }];
const goBack = async (id: string, to: number | string, version: number, who = alice) =>
	read<{ version?: number; message?: string }>(
		await call(restore, { ...who, params: { id, version: `${to}` }, json: { version } })
	);
const saved = async (id: string) => (await getCharacter(db, boss.user, id))!;
const versions = async (id: string) => (await page(id)).entries.map((e) => e.version);

describe('the history', () => {
	it('lists each change with who made it', async () => {
		const id = await draft();
		await send(id, { version: 1, commands: rename('Razor') });
		await send(
			id,
			{ version: 2, commands: [{ type: 'setAttribute', abbrev: 'AGI', karma: 2 }] },
			boss
		);
		const { current, more, entries } = await page(id);
		expect({ current, more }).toEqual({ current: 3, more: false });
		expect(entries.map((e) => [e.version, e.summary, e.by])).toEqual([
			[3, 'Raised Agility.', 'boss'],
			[2, 'Changed the name.', null],
			[1, 'Started the character.', null]
		]);
		expect(await look(id, 3)).toEqual({
			changes: [{ title: 'Attributes', changes: ['Agility +2'] }],
			restore: []
		});
		expect(await look(id, 1)).toEqual({
			changes: null,
			restore: [
				{ title: 'Profile and notes', changes: ['Name: Razor → Draft'] },
				{ title: 'Attributes', changes: ['Agility −2'] }
			]
		});
	});

	it('says where imports and copies came from, and starts a copy afresh', async () => {
		const id = await seedCharacter(alice.user, rulesetId, 'Grit');
		await send(id, { version: 1, commands: rename('Gritty') });
		const copy = (await duplicateCharacter(db, alice.user, id))!;
		expect((await page(id)).entries.at(-1)!.summary).toBe('Imported from Grit.chum5.');
		expect((await page(copy)).entries.map((e) => e.summary)).toEqual(['Copied from Gritty.']);
	});

	it('is for the owner and admins', async () => {
		const id = await draft();
		await send(id, { version: 1, commands: rename('Razor') });
		const params = { id, version: '1' };
		const json = { version: 2 };
		for (const [handler, o] of [
			[list, {}],
			[detail, {}],
			[restore, { json }]
		] as [unknown, CallOptions][]) {
			expect(await call(handler, { params, ...o })).toMatchObject({ error: 401 });
			const other = await call(handler, { ...bob, params, ...o });
			expect(other instanceof Response ? other.status : (other as { error: number }).error).toBe(
				404
			);
		}
		expect((await saved(id)).version).toBe(2);
		expect((await page(id, boss)).entries[0].by).toBe('alice');
	});

	it('answers bad requests', async () => {
		const id = await draft();
		const params = { id, version: 'x' };
		expect(await call(list, { ...alice, params, url: '/?before=x' })).toMatchObject({ error: 400 });
		expect(await call(detail, { ...alice, params })).toMatchObject({ error: 404 });
		expect(await call(detail, { ...alice, params: { id, version: '9' } })).toMatchObject({
			error: 404
		});
		const bad = await read(await call(restore, { ...alice, params, json: '{' }));
		expect(bad.status).toBe(400);
	});

	it('comes in pages and drops the oldest past the limit', async () => {
		const id = await draft();
		const [first] = await db
			.select()
			.from(characterVersions)
			.where(eq(characterVersions.characterId, id));
		await db.insert(characterVersions).values(
			Array.from({ length: MAX_VERSIONS - 1 }, (_, i) => ({
				...first,
				id: undefined,
				version: i + 2
			}))
		);
		await db.update(characters).set({ version: MAX_VERSIONS }).where(eq(characters.id, id));
		await send(id, { version: MAX_VERSIONS, commands: rename('Razor') });
		const newest = await page(id);
		expect(newest.more).toBe(true);
		expect(newest.entries).toHaveLength(50);
		const oldest = await page(id, alice, '?before=10');
		expect(oldest).toMatchObject({ more: false });
		expect(oldest.entries.map((e) => e.version)).toEqual([9, 8, 7, 6, 5, 4, 3, 2]);
	});
});

describe('damage', () => {
	const hit = (id: string, track: 'physical' | 'edge', n: number, who = alice) =>
		setDamage(db, who.user, id, track, n, 10);

	it('joins taps made together into one entry', async () => {
		const id = await draft();
		await hit(id, 'physical', 1);
		await hit(id, 'physical', 3);
		await hit(id, 'physical', 3);
		await hit(id, 'edge', 1);
		expect((await page(id)).entries.map((e) => [e.version, e.summary])).toEqual([
			[4, 'Physical damage 0 to 3, Edge spent 0 to 1.'],
			[1, 'Started the character.']
		]);
		await hit(id, 'physical', 0);
		await hit(id, 'edge', 0);
		expect((await page(id)).entries[0].summary).toBe('Changed the damage and back.');
		// Someone else's taps, and taps after a break, are their own entries.
		await hit(id, 'physical', 1, boss);
		expect(await versions(id)).toEqual([7, 6, 1]);
		await db
			.update(characterVersions)
			.set({ savedAt: new Date(Date.now() - 3_600_000) })
			.where(eq(characterVersions.characterId, id));
		await hit(id, 'physical', 2, boss);
		expect((await page(id)).entries[0]).toMatchObject({ summary: 'Physical damage 1 to 2.' });
		expect(await versions(id)).toEqual([8, 7, 6, 1]);
	});

	it('keeps every one of taps that overlap', async () => {
		const id = await draft();
		await Promise.all([hit(id, 'physical', 4), hit(id, 'edge', 2)]);
		expect(await saved(id)).toMatchObject({
			version: 3,
			doc: { condition: { physical: 4, edge: 2 } }
		});
	});
});

describe('undo and restore', () => {
	it('goes back, and forward again', async () => {
		const id = await draft();
		await send(id, { version: 1, commands: rename('Razor') });
		await send(id, { version: 2, commands: rename('Blade') });
		expect(await goBack(id, 1, 2)).toMatchObject({ status: 409 });
		expect(await goBack(id, 3, 3)).toMatchObject({ status: 400 });
		expect(await goBack(id, 'x', 3)).toMatchObject({ status: 400 });
		expect(await goBack(id, 1, 3)).toEqual({ status: 200, body: { version: 4 } });
		expect(await saved(id)).toMatchObject({ name: 'Draft', version: 4 });
		const { entries } = await page(id);
		expect(entries[0]).toMatchObject({ version: 4, restoredFrom: entries.at(-1)!.savedAt });
		expect(await goBack(id, 3, 4)).toMatchObject({ status: 200 });
		expect(await saved(id)).toMatchObject({ name: 'Blade' });
		expect(await auditActions()).toContain('character.restore');
		// A restore is taken back by restoring, not with Undo.
		expect(await send(id, { version: 5, undo: true })).toMatchObject({ status: 400 });
	});

	it('saves only one of two edits made at the same time, in the history too', async () => {
		const id = await draft();
		const answers = await Promise.all([
			send(id, { version: 1, commands: rename('Razor') }),
			send(id, { version: 1, commands: rename('Blade') })
		]);
		expect(answers.map((r) => r.status).sort()).toEqual([200, 409]);
		expect(await versions(id)).toEqual([2, 1]);
		const { name } = await saved(id);
		expect((await look(id, 2)).changes).toEqual([
			{ title: 'Profile and notes', changes: [`Name: Draft → ${name}`] }
		]);
	});

	it('says what was undone', async () => {
		const id = await draft();
		await send(id, { version: 1, commands: rename('Razor') });
		await send(id, { version: 2, undo: true });
		expect((await page(id)).entries[0].summary).toBe('Undid: Changed the name.');
	});

	it('returns a finished character to creation', async () => {
		const id = await draft();
		await send(id, { version: 1, finish: { roll: 4, ignoreProblems: true } });
		expect(await saved(id)).toMatchObject({ career: true });
		expect((await page(id)).entries[0].summary).toBe('Moved to career mode.');
		await goBack(id, 1, 2);
		expect(await saved(id)).toMatchObject({ career: false });
	});

	it('works for a character from before there was a history, and after an unrecorded save', async () => {
		const id = await draft();
		await db.delete(characterVersions).where(eq(characterVersions.characterId, id));
		expect((await page(id)).entries).toEqual([]);
		await send(id, { version: 1, commands: rename('Razor') });
		expect((await page(id)).entries.map((e) => e.summary)).toEqual([
			'Changed the name.',
			'History starts here.'
		]);
		await db.update(characters).set({ version: 5 }).where(eq(characters.id, id));
		await send(id, { version: 5, commands: rename('Blade') });
		expect((await page(id)).entries[1]).toMatchObject({
			version: 5,
			summary: 'Changed the character.'
		});
		expect(await send(id, { version: 6, undo: true })).toMatchObject({ status: 200 });
		expect((await saved(id)).name).toBe('Razor');
	});

	it('puts back the ruleset too, unless it was deleted', async () => {
		const id = await draft();
		const { basePackId } = (await db.select().from(rulesets).where(eq(rulesets.id, rulesetId)))[0];
		const other = await createRuleset(db, { name: 'Other', basePackId });
		await db.update(characters).set({ rulesetId: other.id }).where(eq(characters.id, id));
		await db
			.update(characterVersions)
			.set({ rulesetId: other.id })
			.where(eq(characterVersions.characterId, id));
		await send(id, { version: 1, commands: rename('Razor') });
		await db.update(characters).set({ rulesetId, version: 3 }).where(eq(characters.id, id));
		expect((await look(id, 2)).restore).toEqual([{ title: 'Ruleset', changes: ['Core → Other'] }]);
		await goBack(id, 2, 3);
		expect((await saved(id)).rulesetId).toBe(other.id);
		await goBack(id, 3, 4);
		expect((await saved(id)).rulesetId).toBe(rulesetId);
		await db.delete(rulesets).where(eq(rulesets.id, other.id));
		await goBack(id, 1, 5);
		expect(await saved(id)).toMatchObject({ rulesetId, name: 'Draft' });
	});
});

describe('the storage quota', () => {
	it('drops the oldest history, but never what undo needs', async () => {
		const carol = await signedIn('carol');
		const id = await createCharacter(db, carol.user, {
			name: 'A',
			rulesetId,
			buildMethod: 'Karma'
		});
		for (let v = 1; v < 6; v++)
			await send(id, { version: v, commands: rename(`Name ${v}`) }, carol);
		const kept = async () => (await page(id, carol)).entries.map((e) => e.version);
		const used = await storageUsed(db, carol.user.id);
		const [{ docGz }] = await db
			.select()
			.from(characterVersions)
			.where(eq(characterVersions.characterId, id));

		await trimHistory(db, carol.user.id, 0);
		await trimHistory(db, carol.user.id, used + docGz.length * 10);
		expect(await kept()).toEqual([6, 5, 4, 3, 2, 1]);
		await trimHistory(db, carol.user.id, used + docGz.length * 4.5);
		expect(await kept()).toEqual([6, 5, 4, 3]);
		// A new portrait or character pushes history out too, and is refused only without it.
		await requireRoom(db, carol.user.id, 100, used + 100);
		expect(await kept()).toEqual([6, 5]);
		await expect(requireRoom(db, carol.user.id, 101, used + 100)).rejects.toThrow(
			'storage is full'
		);
	});
});
