// SPDX-License-Identifier: GPL-3.0-or-later
// Who may see whose notes. A note or folder is shared with a campaign, or with one person in it, and
// that counts for as long as both the owner and that person are in the campaign: as its GM, or with
// a character that was let in. Being an admin gives no access.
import { randomUUID } from 'node:crypto';
import { and, asc, eq, exists, inArray, isNull, or, sql, type SQL } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import type { NoteAccess, SharedNotes, ShareLevel, ShareOptions } from '#lib/notes.ts';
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

/** Notes of others that the viewer may see, one row for each way it is shared with them. */
const sharedWith = (db: AppDb, viewer: Viewer, noteId?: string) =>
	db
		.select({
			id: notes.id,
			title: notes.title,
			canWrite: shares.canWrite,
			ownerId: notes.ownerId,
			owner: schema.user.username,
			folderId: shares.folderId
		})
		.from(notes)
		.innerJoin(shares, or(eq(shares.noteId, notes.id), eq(shares.folderId, notes.folderId)))
		.innerJoin(schema.user, eq(schema.user.id, notes.ownerId))
		.leftJoin(folders, eq(folders.id, shares.folderId))
		.where(
			and(
				noteId === undefined ? undefined : eq(notes.id, noteId),
				isNull(notes.deletedAt),
				sql`${notes.ownerId} <> ${viewer.id}`,
				or(isNull(shares.userId), eq(shares.userId, viewer.id)),
				takesPart(db, viewer.id, shares.campaignId),
				takesPart(db, notes.ownerId, shares.campaignId)
			)
		)
		.orderBy(
			asc(schema.user.username),
			asc(folders.position),
			asc(folders.id),
			asc(notes.position),
			asc(notes.id)
		);

/** What the viewer may do with a note outside the trash; undefined when it is not there for them. */
export async function noteAccess(
	db: AppDb,
	viewer: Viewer,
	id: string
): Promise<{ access: NoteAccess; ownerId: string; owner: string | null } | undefined> {
	const [own] = await db
		.select({ id: notes.id })
		.from(notes)
		.where(and(eq(notes.id, id), eq(notes.ownerId, viewer.id), isNull(notes.deletedAt)));
	if (own) return { access: 'owner', ownerId: viewer.id, owner: null };
	const rows = await sharedWith(db, viewer, id);
	if (!rows.length) return undefined;
	const [{ ownerId, owner }] = rows;
	return { access: rows.some((r) => r.canWrite) ? 'write' : 'read', ownerId, owner };
}

/** Folders of others that are shared as a whole with the viewer, one row for each way they are. */
const sharedFolders = (db: AppDb, viewer: Viewer, folderId?: string) =>
	db
		.select({
			id: folders.id,
			name: folders.name,
			canWrite: shares.canWrite,
			ownerId: folders.ownerId,
			owner: schema.user.username
		})
		.from(folders)
		.innerJoin(shares, eq(shares.folderId, folders.id))
		.innerJoin(schema.user, eq(schema.user.id, folders.ownerId))
		.where(
			and(
				folderId === undefined ? undefined : eq(folders.id, folderId),
				sql`${folders.ownerId} <> ${viewer.id}`,
				or(isNull(shares.userId), eq(shares.userId, viewer.id)),
				takesPart(db, viewer.id, shares.campaignId),
				takesPart(db, folders.ownerId, shares.campaignId)
			)
		)
		.orderBy(asc(folders.position), asc(folders.id));

/** Whose folder it is, when someone shares it with the viewer. */
export async function folderAccess(
	db: AppDb,
	viewer: Viewer,
	id: string
): Promise<{ access: NoteAccess; ownerId: string } | undefined> {
	const rows = await sharedFolders(db, viewer, id);
	if (!rows.length) return undefined;
	return { access: rows.some((r) => r.canWrite) ? 'write' : 'read', ownerId: rows[0].ownerId };
}

/** Everything others share with the viewer. A note in a shared folder is listed there only. */
export async function listShared(db: AppDb, viewer: Viewer): Promise<SharedNotes[]> {
	const [groupRows, rows] = await Promise.all([sharedFolders(db, viewer), sharedWith(db, viewer)]);
	const groups = new Map<string, SharedNotes>();
	for (const { id, name, canWrite, owner } of groupRows) {
		const known = groups.get(id)?.folder;
		if (known) known.canWrite ||= canWrite;
		else groups.set(id, { owner: owner ?? '', folder: { id, name, canWrite }, notes: [] });
	}
	const inFolder = new Set(rows.filter((r) => r.folderId).map((r) => r.id));
	for (const r of rows) {
		if (!r.folderId && inFolder.has(r.id)) continue;
		const key = r.folderId ?? `of ${r.ownerId}`;
		const group = groups.get(key) ?? { owner: r.owner ?? '', folder: null, notes: [] };
		// Shared between the two queries: the folder is there the next time.
		if (r.folderId && !group.folder) continue;
		groups.set(key, group);
		if (!group.notes.some((n) => n.id === r.id)) group.notes.push({ id: r.id, title: r.title });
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
					.select({ folderId: folders.id })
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
	const [groups, now, folder] = await Promise.all([
		circles(db, viewer),
		db.select().from(shares).where(onTarget(target)),
		target.kind === 'note' && folderId
			? db
					.select({ name: folders.name })
					.from(folders)
					.innerJoin(shares, eq(shares.folderId, folders.id))
					.where(eq(folders.id, folderId))
					.limit(1)
			: []
	]);
	const level = (campaignId: string, userId: string | null) =>
		levelOf(now.find((s) => s.campaignId === campaignId && s.userId === userId));
	return {
		campaigns: groups.map((c) => ({
			id: c.id,
			name: c.name,
			everyone: level(c.id, null),
			people: c.people.map((p) => ({ ...p, level: level(c.id, p.id) }))
		})),
		folder: folder.at(0)?.name ?? null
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
