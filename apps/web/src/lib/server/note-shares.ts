// SPDX-License-Identifier: GPL-3.0-or-later
// Who may see whose notes. A note, or a folder with all that is in it, is shared with a campaign or
// with one person in it, and
// that counts for as long as both the owner and that person are in the campaign: as its GM, or with
// a character that was let in. Being an admin gives no access.
import { randomUUID } from 'node:crypto';
import { and, asc, eq, exists, inArray, isNull, or, sql, type SQL } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import {
	folderAndInside,
	MAX_FOLDER_DEPTH,
	type NoteAccess,
	type SharedNotes,
	type ShareLevel,
	type ShareOptions
} from '#lib/notes.ts';
import type { Viewer } from './characters.ts';
import * as schema from './db/schema.ts';
import { NoteError } from './note-error.ts';
import type { AppDb } from './users.ts';

const { notes, noteFolders: folders, noteShares: shares, campaigns } = schema;
const { campaignCharacters: members, characters } = schema;

/** A condition: this user is in this campaign. */
function takesPart(db: AppDb, user: string | PgColumn, campaign: PgColumn): SQL {
	return or(
		exists(
			db
				.select({ one: sql`1` })
				.from(campaigns)
				.where(and(eq(campaigns.id, campaign), eq(campaigns.gmId, user)))
		),
		exists(
			db
				.select({ one: sql`1` })
				.from(members)
				.innerJoin(characters, eq(characters.id, members.characterId))
				.where(
					and(
						eq(members.campaignId, campaign),
						eq(members.status, 'member'),
						eq(characters.ownerId, user)
					)
				)
		)
	)!;
}

/** A condition on a share of something of `owner`: it counts for the viewer. */
const counts = (db: AppDb, viewer: Viewer, owner: PgColumn) =>
	and(
		sql`${owner} <> ${viewer.id}`,
		or(isNull(shares.userId), eq(shares.userId, viewer.id)),
		takesPart(db, viewer.id, shares.campaignId),
		takesPart(db, owner, shares.campaignId)
	);

/** The id of a folder and of those it is in, the closest first. Sharing any of them shares it. */
async function lineage(db: AppDb, folderId: string | null): Promise<string[]> {
	if (folderId === null) return [];
	const rows = await db.execute<{ id: string }>(sql`
		with recursive up (id, parent_id, depth) as (
			select id, parent_id, 0 from ${folders} where id = ${folderId}
			union all
			select f.id, f.parent_id, up.depth + 1 from ${folders} f join up on f.id = up.parent_id
			where up.depth < ${MAX_FOLDER_DEPTH}
		)
		select id from up order by depth`);
	return rows.map((r) => r.id);
}

/** What the viewer may do with a note outside the trash; undefined when it is not there for them. */
export async function noteAccess(
	db: AppDb,
	viewer: Viewer,
	id: string
): Promise<{ access: NoteAccess; ownerId: string; owner: string | null } | undefined> {
	const [note] = await db
		.select({ ownerId: notes.ownerId, folderId: notes.folderId, owner: schema.user.username })
		.from(notes)
		.innerJoin(schema.user, eq(schema.user.id, notes.ownerId))
		.where(and(eq(notes.id, id), isNull(notes.deletedAt)));
	if (!note) return undefined;
	const { ownerId, owner } = note;
	if (ownerId === viewer.id) return { access: 'owner', ownerId, owner: null };
	const rows = await db
		.select({ canWrite: shares.canWrite })
		.from(shares)
		.innerJoin(notes, eq(notes.id, id))
		.where(
			and(
				or(eq(shares.noteId, id), inArray(shares.folderId, await lineage(db, note.folderId))),
				counts(db, viewer, notes.ownerId)
			)
		);
	if (!rows.length) return undefined;
	return { access: rows.some((r) => r.canWrite) ? 'write' : 'read', ownerId, owner };
}

/** Whose folder it is, when someone shares it or a folder around it with the viewer. */
export async function folderAccess(
	db: AppDb,
	viewer: Viewer,
	id: string
): Promise<{ access: NoteAccess; ownerId: string } | undefined> {
	const rows = await db
		.select({ canWrite: shares.canWrite, ownerId: folders.ownerId })
		.from(shares)
		.innerJoin(folders, eq(folders.id, shares.folderId))
		.where(and(inArray(folders.id, await lineage(db, id)), counts(db, viewer, folders.ownerId)));
	if (!rows.length) return undefined;
	return { access: rows.some((r) => r.canWrite) ? 'write' : 'read', ownerId: rows[0].ownerId };
}

/**
 * Everything others share with the viewer. Folders inside a shared one are listed after it. A note in
 * any of them is listed there only.
 */
export async function listShared(db: AppDb, viewer: Viewer): Promise<SharedNotes[]> {
	const [direct, single] = await Promise.all([
		db
			.select({ id: folders.id, canWrite: shares.canWrite, ownerId: folders.ownerId })
			.from(folders)
			.innerJoin(shares, eq(shares.folderId, folders.id))
			.where(counts(db, viewer, folders.ownerId)),
		db
			.select({
				id: notes.id,
				title: notes.title,
				ownerId: notes.ownerId,
				owner: schema.user.username
			})
			.from(notes)
			.innerJoin(shares, eq(shares.noteId, notes.id))
			.innerJoin(schema.user, eq(schema.user.id, notes.ownerId))
			.where(and(isNull(notes.deletedAt), counts(db, viewer, notes.ownerId)))
			.orderBy(asc(notes.position), asc(notes.id))
	]);
	const groups = new Map<string, SharedNotes>();
	if (direct.length) {
		const all = await db
			.select({
				id: folders.id,
				name: folders.name,
				parentId: folders.parentId,
				owner: schema.user.username
			})
			.from(folders)
			.innerJoin(schema.user, eq(schema.user.id, folders.ownerId))
			.where(inArray(folders.ownerId, [...new Set(direct.map((f) => f.ownerId))]))
			.orderBy(asc(folders.position), asc(folders.createdAt), asc(folders.id));
		const reach = (rows: typeof direct) =>
			new Set(rows.flatMap((f) => [...folderAndInside(all, f.id)]));
		const [seen, writable] = [reach(direct), reach(direct.filter((f) => f.canWrite))];
		for (const { id, name, parentId, owner } of all.filter((f) => seen.has(f.id)))
			groups.set(id, {
				owner: owner ?? '',
				folder: {
					id,
					name,
					canWrite: writable.has(id),
					parentId: parentId !== null && seen.has(parentId) ? parentId : null
				},
				notes: []
			});
		const inside = await db
			.select({ id: notes.id, title: notes.title, folderId: notes.folderId })
			.from(notes)
			.where(and(inArray(notes.folderId, [...seen]), isNull(notes.deletedAt)))
			.orderBy(asc(notes.position), asc(notes.createdAt), asc(notes.id));
		for (const { id, title, folderId } of inside) groups.get(folderId!)?.notes.push({ id, title });
	}
	const listed = new Set([...groups.values()].flatMap((g) => g.notes.map((n) => n.id)));
	for (const { id, title, ownerId, owner } of single) {
		if (listed.has(id)) continue;
		listed.add(id);
		const key = `of ${ownerId}`;
		if (!groups.has(key)) groups.set(key, { owner: owner ?? '', folder: null, notes: [] });
		groups.get(key)!.notes.push({ id, title });
	}
	return [...groups.values()].sort((a, b) => a.owner.localeCompare(b.owner));
}

/** What is shared: one of the viewer's own notes or folders. */
export interface ShareTarget {
	kind: 'note' | 'folder';
	id: string;
}

const onTarget = ({ kind, id }: ShareTarget) =>
	kind === 'note' ? eq(shares.noteId, id) : eq(shares.folderId, id);

async function requireOwn(db: AppDb, viewer: Viewer, { kind, id }: ShareTarget) {
	const [row] =
		kind === 'note'
			? await db
					.select({ folderId: notes.folderId })
					.from(notes)
					.where(and(eq(notes.id, id), eq(notes.ownerId, viewer.id), isNull(notes.deletedAt)))
			: await db
					.select({ folderId: folders.parentId })
					.from(folders)
					.where(and(eq(folders.id, id), eq(folders.ownerId, viewer.id)));
	if (!row) throw new NoteError(`That ${kind} is no longer there.`, 404);
	return row;
}

/** The campaigns the viewer is in, with the others in each. NPCs and requests to join are no one. */
async function circles(db: AppDb, viewer: Viewer) {
	const rows = await db
		.select({
			id: campaigns.id,
			name: campaigns.name,
			gmId: campaigns.gmId,
			gm: schema.user.username
		})
		.from(campaigns)
		.innerJoin(schema.user, eq(schema.user.id, campaigns.gmId))
		.where(takesPart(db, viewer.id, campaigns.id))
		.orderBy(asc(campaigns.name), asc(campaigns.id));
	const players = rows.length
		? await db
				.select({
					campaignId: members.campaignId,
					id: characters.ownerId,
					name: schema.user.username,
					character: characters.name
				})
				.from(members)
				.innerJoin(characters, eq(characters.id, members.characterId))
				.innerJoin(schema.user, eq(schema.user.id, characters.ownerId))
				.where(
					and(
						eq(members.status, 'member'),
						inArray(
							members.campaignId,
							rows.map((r) => r.id)
						)
					)
				)
				.orderBy(asc(schema.user.username), asc(characters.name))
		: [];
	return rows.map((c) => {
		const people = [{ id: c.gmId, name: c.gm ?? '', gm: true, characters: [] as string[] }];
		for (const p of players.filter((x) => x.campaignId === c.id)) {
			let person = people.find((x) => x.id === p.id);
			if (!person)
				people.push((person = { id: p.id, name: p.name ?? '', gm: false, characters: [] }));
			person.characters.push(p.character);
		}
		return { id: c.id, name: c.name, people: people.filter((p) => p.id !== viewer.id) };
	});
}

const levelOf = (row: { canWrite: boolean } | undefined): ShareLevel =>
	row ? (row.canWrite ? 'write' : 'read') : 'none';

/** Who a note or folder can be shared with, and how it is. */
export async function shareOptions(
	db: AppDb,
	viewer: Viewer,
	target: ShareTarget
): Promise<ShareOptions> {
	const { folderId } = await requireOwn(db, viewer, target);
	const around = await lineage(db, folderId);
	const [groups, now, sharing] = await Promise.all([
		circles(db, viewer),
		db.select().from(shares).where(onTarget(target)),
		db
			.select({ id: folders.id, name: folders.name })
			.from(folders)
			.innerJoin(shares, eq(shares.folderId, folders.id))
			.where(inArray(folders.id, around))
	]);
	const closest = around.find((id) => sharing.some((f) => f.id === id));
	const level = (campaignId: string, userId: string | null) =>
		levelOf(now.find((s) => s.campaignId === campaignId && s.userId === userId));
	return {
		campaigns: groups.map((c) => ({
			id: c.id,
			name: c.name,
			everyone: level(c.id, null),
			people: c.people.map((p) => ({ ...p, level: level(c.id, p.id) }))
		})),
		folder: sharing.find((f) => f.id === closest)?.name ?? null
	};
}

/** Share a note or folder with a campaign (no `userId`) or someone in it, change that or end it. */
export async function setShare(
	db: AppDb,
	viewer: Viewer,
	target: ShareTarget,
	to: { campaignId: string; userId: string | null; level: string }
) {
	if (!['none', 'read', 'write'].includes(to.level)) throw new NoteError('Pick what they may do.');
	const { campaignId, userId } = to;
	await db.transaction(async (tx) => {
		await requireOwn(tx, viewer, target);
		// Two changes at once would otherwise leave two rows. They wait here for each other.
		const table = target.kind === 'note' ? notes : folders;
		await tx.select({ id: table.id }).from(table).where(eq(table.id, target.id)).for('update');
		if (to.level !== 'none') {
			const campaign = (await circles(tx, viewer)).find((c) => c.id === campaignId);
			if (!campaign || (userId !== null && !campaign.people.some((p) => p.id === userId)))
				throw new NoteError('They are no longer in a campaign with you.');
		}
		await tx
			.delete(shares)
			.where(
				and(
					onTarget(target),
					eq(shares.campaignId, campaignId),
					userId === null ? isNull(shares.userId) : eq(shares.userId, userId)
				)
			);
		if (to.level !== 'none')
			await tx.insert(shares).values({
				id: randomUUID(),
				...(target.kind === 'note' ? { noteId: target.id } : { folderId: target.id }),
				campaignId,
				userId,
				canWrite: to.level === 'write'
			});
	});
}
