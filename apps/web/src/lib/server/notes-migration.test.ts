// SPDX-License-Identifier: GPL-3.0-or-later
// The migration that moves Notes and Game Notes out of the characters.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './db/test-db.ts';

let t: TestDb;
beforeAll(async () => (t = await createTestDb()));
afterAll(() => t.cleanup());

it('gives characters a folder with their notes, and NPCs only when they have some', async () => {
	const sql = t.client;
	await sql`insert into "user" (id, name, email) values ('u', 'u', 'u@users.invalid')`;
	const character = (id: string, identity: object) =>
		sql`insert into characters (id, owner_id, name, metatype, build_method, doc, schema_version)
			values (${id}, 'u', ${id}, 'Human', 'Karma', ${JSON.stringify({ identity, karma: 3 })}::text::jsonb, 1)`;
	await character('written', { name: 'W', notes: 'Hi', gameNotes: 'Owes' });
	await character('blank', { name: 'B' });
	await character('ganger', { name: 'G', notes: ' ' });
	await character('boss', { name: 'X', notes: '', gameNotes: 'Dies' });
	await sql`insert into campaigns (id, gm_id, name, invite_token) values ('c', 'u', 'c', 'c')`;
	for (const id of ['ganger', 'boss'])
		await sql`insert into campaign_characters (character_id, campaign_id, status) values (${id}, 'c', 'npc')`;

	const file = fileURLToPath(new URL('../../../drizzle/0018_notes.sql', import.meta.url));
	const moves = readFileSync(file, 'utf8')
		.split('--> statement-breakpoint')
		.filter((s) => /^\s*(INSERT|UPDATE)/.test(s));
	expect(moves).toHaveLength(3);
	for (const s of moves) await sql.unsafe(s);

	const rows =
		await sql`select f.name, n.title, n.body, n.chummer, n.character_id = f.character_id as own
		from notes n join note_folders f on f.id = n.folder_id order by f.name, n.position`;
	expect(rows.map((r) => Object.values(r) as unknown[])).toEqual([
		['blank', 'Notes', '', 'notes', true],
		['blank', 'Game Notes', '', 'gameNotes', true],
		['boss', 'Notes', '', 'notes', true],
		['boss', 'Game Notes', 'Dies', 'gameNotes', true],
		['written', 'Notes', 'Hi', 'notes', true],
		['written', 'Game Notes', 'Owes', 'gameNotes', true]
	]);
	const [{ doc }] = await sql`select doc from characters where id = 'written'`;
	expect(doc).toEqual({ identity: { name: 'W', notes: '', gameNotes: '' }, karma: 3 });
});
