// SPDX-License-Identifier: GPL-3.0-or-later
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as schema from './db/schema.ts';
import { createTestDb, type TestDb } from './db/test-db.ts';
import {
	addPortrait,
	getPortrait,
	getSharedPortrait,
	listPortraits,
	MAX_PORTRAITS,
	portraitsForExport,
	PortraitError,
	removePortrait,
	setMainPortrait,
	sniffImage,
	storePortraits
} from './portraits.ts';
import { QuotaError, storageUsed } from './quota.ts';
import { createShare } from './sheets.ts';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 2]);
const GIF = new TextEncoder().encode('GIF89a...');
const WEBP = new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 ');
const SVG = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>');

let t: TestDb;
const alice = { id: 'alice', role: 'user' };
const bob = { id: 'bob', role: 'user' };

beforeAll(async () => {
	t = await createTestDb();
	for (const u of [alice, bob])
		await t.db.insert(schema.user).values({
			id: u.id,
			name: u.id,
			username: u.id,
			email: `${u.id}@users.invalid`,
			role: u.role
		});
	await t.db.insert(schema.characters).values({
		id: 'c1',
		ownerId: alice.id,
		name: 'Rook',
		metatype: 'Ork',
		buildMethod: 'Karma',
		doc: {},
		schemaVersion: 1
	});
});
afterAll(() => t.cleanup());

describe('portraits', () => {
	it('knows image types by their bytes', () => {
		expect([PNG, JPEG, GIF, WEBP, SVG].map(sniffImage)).toEqual([
			'image/png',
			'image/jpeg',
			'image/gif',
			'image/webp',
			undefined
		]);
	});

	it('adds, picks a main one, removes and exports', async () => {
		const first = await addPortrait(t.db, alice, 'c1', PNG);
		const second = await addPortrait(t.db, alice, 'c1', JPEG);
		expect(await listPortraits(t.db, alice, 'c1')).toMatchObject([
			{ id: first, position: 0, main: true, mime: 'image/png' },
			{ id: second, position: 1, main: false, mime: 'image/jpeg' }
		]);
		expect(await listPortraits(t.db, bob, 'c1')).toEqual([]);
		expect(await getPortrait(t.db, bob, 'c1', first)).toBeUndefined();
		expect((await getPortrait(t.db, alice, 'c1'))!.mime).toBe('image/png');

		expect(await setMainPortrait(t.db, bob, 'c1', second)).toBe(false);
		expect(await setMainPortrait(t.db, alice, 'c1', 'nope')).toBe(false);
		expect(await setMainPortrait(t.db, alice, 'c1', second)).toBe(true);
		expect((await getPortrait(t.db, alice, 'c1'))!.mime).toBe('image/jpeg');
		expect(await portraitsForExport(t.db, 'c1')).toEqual({
			mugshots: [Buffer.from(PNG).toString('base64'), Buffer.from(JPEG).toString('base64')],
			main: 1
		});

		expect(await removePortrait(t.db, bob, 'c1', second)).toBe(false);
		expect(await removePortrait(t.db, alice, 'c1', 'nope')).toBe(false);
		expect(await removePortrait(t.db, alice, 'c1', second)).toBe(true);
		expect(await listPortraits(t.db, alice, 'c1')).toMatchObject([
			{ id: first, position: 0, main: true }
		]);

		const share = (await createShare(t.db, alice, 'c1'))!;
		const shared = await getSharedPortrait(t.db, share.token);
		expect(shared?.mime).toBe('image/png');
		expect(await getSharedPortrait(t.db, 'nope')).toBeUndefined();
		await removePortrait(t.db, alice, 'c1', first);
	});

	it('stores imported mugshots with their main one and skips bad images', async () => {
		const ids = await storePortraits(t.db, 'c1', [PNG, SVG, GIF], 2);
		expect(ids).toHaveLength(2);
		expect(await listPortraits(t.db, alice, 'c1')).toMatchObject([
			{ mime: 'image/png', main: false },
			{ mime: 'image/gif', main: true }
		]);
		await storePortraits(t.db, 'c1', [WEBP], 0);
		expect((await listPortraits(t.db, alice, 'c1')).filter((p) => p.main)).toMatchObject([
			{ mime: 'image/webp' }
		]);
	});

	it('refuses other files, strangers and too many portraits', async () => {
		await expect(addPortrait(t.db, alice, 'c1', SVG)).rejects.toThrow(PortraitError);
		await expect(addPortrait(t.db, bob, 'c1', PNG)).rejects.toThrow('Character not found.');
		await expect(addPortrait(t.db, alice, 'c1', new Uint8Array(6 * 1024 * 1024))).rejects.toThrow(
			'too large'
		);
		const have = (await listPortraits(t.db, alice, 'c1')).length;
		await storePortraits(t.db, 'c1', Array(MAX_PORTRAITS - have).fill(PNG));
		await expect(addPortrait(t.db, alice, 'c1', PNG)).rejects.toThrow('at most');
	});

	it('counts portraits towards the storage quota', async () => {
		await t.db.insert(schema.characters).values({
			id: 'c2',
			ownerId: bob.id,
			name: 'Pawn',
			metatype: 'Elf',
			buildMethod: 'Karma',
			doc: {},
			schemaVersion: 1
		});
		const before = await storageUsed(t.db, bob.id);
		await expect(addPortrait(t.db, bob, 'c2', PNG, before)).rejects.toThrow(QuotaError);
		await addPortrait(t.db, bob, 'c2', PNG, before + PNG.length);
		expect(await storageUsed(t.db, bob.id)).toBeGreaterThan(before);
		await addPortrait(t.db, bob, 'c2', PNG, 0); // no limit
	});
});
