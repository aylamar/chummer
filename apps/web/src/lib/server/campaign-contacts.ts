// SPDX-License-Identifier: GPL-3.0-or-later
// The contacts of a campaign. The GM describes each once, and everyone in the campaign sees it.
// Characters can have them on their sheet, each with its own loyalty; when the GM changes one, it
// changes on those sheets too.
import { createHash, randomUUID } from 'node:crypto';
import { and, asc, count, eq, inArray, sql } from 'drizzle-orm';
import { parseCharacter, type Character } from '@chummer/engine';
import type { SharedContact } from '#lib/rules/campaign-contacts.ts';
import { campaignFor, SHARED_CONTACT } from './campaign-access.ts';
import { CampaignError } from './campaigns.ts';
import type { Viewer } from './characters.ts';
import * as schema from './db/schema.ts';
import { EditError, editCharacter } from './edit.ts';
import type { PackStorage } from './rules/storage.ts';
import { seesHidden } from './spoilers.ts';
import { logAudit, type AppDb } from './users.ts';

const { campaigns, campaignContacts: contacts, campaignCharacters: members, characters } = schema;

/** Most contacts in one campaign. */
export const MAX_CONTACTS = 200;
/** Longest name, role and location, as on a character. */
const MAX_LINE = 200;
const MAX_TEXT = 5000;
const MAX_CONNECTION = 12;
const MAX_LOYALTY = 6;

export interface CampaignContact extends SharedContact {
	/** Whether every player sees it. Always true for a player who only sees it because of that. */
	shown: boolean;
	/** For whoever may change it. */
	gmNotes: string;
	/** The characters that have it, as far as the viewer may open them. */
	on: { id: string; name: string; loyalty: number }[];
}

export interface CampaignContactsView {
	id: string;
	name: string;
	manages: boolean;
	/** Whether the viewer adds and changes contacts: the GM, and admins who asked for spoilers. */
	edits: boolean;
	contacts: CampaignContact[];
	/** The characters the viewer can give contacts to: the GM everyone's, a player their own. */
	characters: { id: string; name: string }[];
	/** Changes whenever any of this does. */
	stamp: string;
}

type SheetContact = Partial<Character['contacts'][number]>;

/** The campaign's contacts as the viewer may see them. Undefined for those who may not. */
export async function campaignContacts(
	db: AppDb,
	viewer: Viewer,
	campaignId: string
): Promise<CampaignContactsView | undefined> {
	const c = await campaignFor(db, viewer, campaignId);
	if (!c || !(c.manages || c.plays)) return undefined;
	const edits = c.manages && (await seesHidden(db, viewer, c));
	const rows = await db
		.select({ ...SHARED_CONTACT, gmNotes: contacts.gmNotes, shown: contacts.shown })
		.from(contacts)
		.where(eq(contacts.campaignId, campaignId))
		.orderBy(asc(sql`lower(${contacts.name})`), asc(contacts.id));
	const open = await db
		.select({
			id: characters.id,
			name: characters.name,
			contacts: sql<SheetContact[] | null>`${characters.doc}->'contacts'`
		})
		.from(members)
		.innerJoin(characters, eq(characters.id, members.characterId))
		.where(
			and(
				eq(members.campaignId, campaignId),
				eq(members.status, 'member'),
				c.manages ? undefined : eq(characters.ownerId, viewer.id)
			)
		)
		.orderBy(asc(characters.name), asc(characters.id));
	const view = {
		id: c.id,
		name: c.name,
		manages: c.manages,
		edits,
		contacts: rows
			.map((row) => ({
				...row,
				gmNotes: edits ? row.gmNotes : '',
				on: open.flatMap((x) =>
					(x.contacts ?? [])
						.filter((held) => held.campaignContact === row.id)
						.map((held) => ({ id: x.id, name: x.name, loyalty: held.loyalty ?? 1 }))
				)
			}))
			// Whoever has a hidden one on a sheet knows of it already.
			.filter((row) => edits || row.shown || row.on.length),
		characters: open.map(({ id, name }) => ({ id, name }))
	};
	const stamp = createHash('sha256').update(JSON.stringify(view)).digest('base64url');
	return { ...view, stamp };
}

export interface ContactInput {
	/** The contact to change; empty for a new one. */
	id: string;
	name: string;
	role: string;
	location: string;
	/** As typed. */
	connection: string;
	group: boolean;
	about: string;
	gmNotes: string;
	shown: boolean;
}

function whole(text: string, label: string, max: number): number {
	const n = Number(text.trim() || NaN);
	if (!Number.isInteger(n) || n < 1 || n > max)
		throw new CampaignError(`${label} goes from 1 to ${max}.`);
	return n;
}

function clean(input: ContactInput) {
	const line = (text: string, label: string) => {
		const out = text.trim().replace(/\s+/g, ' ');
		if (out.length > MAX_LINE)
			throw new CampaignError(`${label} can have ${MAX_LINE} characters at most.`);
		return out;
	};
	const long = (text: string, label: string) => {
		const out = text.replace(/\r\n/g, '\n').trim();
		if (out.length > MAX_TEXT)
			throw new CampaignError(`${label} can have ${MAX_TEXT} characters at most.`);
		return out;
	};
	const name = line(input.name, 'The name');
	if (!name) throw new CampaignError('Give the contact a name.');
	return {
		name,
		role: line(input.role, 'The role'),
		location: line(input.location, 'The location'),
		connection: whole(input.connection, 'Connection', MAX_CONNECTION),
		isGroup: input.group,
		about: long(input.about, 'What players see'),
		gmNotes: long(input.gmNotes, 'Your notes'),
		shown: input.shown
	};
}

/** The campaign, for whoever may change its contacts. */
async function managed(db: AppDb, viewer: Viewer, campaignId: string) {
	const c = await campaignFor(db, viewer, campaignId);
	if (!c?.manages) throw new CampaignError('Campaign not found.', 404);
	if (!(await seesHidden(db, viewer, c)))
		throw new CampaignError('Show campaign spoilers on your account page to change contacts.');
}

const log = (db: AppDb, actor: Viewer, action: string, campaignId: string, contact: string) =>
	logAudit(db, {
		actorId: actor.id,
		action: `campaign.contact.${action}`,
		targetType: 'campaign',
		targetId: campaignId,
		details: { contact }
	});

/** One contact of the campaign, locked until the transaction ends. */
async function locked(tx: AppDb, campaignId: string, id: string) {
	const [row] = await tx
		.select()
		.from(contacts)
		.where(and(eq(contacts.id, id), eq(contacts.campaignId, campaignId)))
		.for('update');
	if (!row) throw new CampaignError('That contact was deleted.', 409);
	return row;
}

/** What characters copy. */
const COPIED = ['name', 'role', 'location', 'connection', 'isGroup', 'about'] as const;

/** Add a contact or change one, also on the sheets that have it. */
export async function saveContact(
	db: AppDb,
	storage: PackStorage,
	viewer: Viewer,
	campaignId: string,
	input: ContactInput,
	quota?: number
): Promise<void> {
	await managed(db, viewer, campaignId);
	const values = clean(input);
	await db.transaction(async (tx) => {
		if (!input.id) {
			// Others who add one at the same time wait, so that they are counted.
			await tx
				.select({ id: campaigns.id })
				.from(campaigns)
				.where(eq(campaigns.id, campaignId))
				.for('update');
			const [{ n }] = await tx
				.select({ n: count() })
				.from(contacts)
				.where(eq(contacts.campaignId, campaignId));
			if (n >= MAX_CONTACTS)
				throw new CampaignError(`A campaign can have ${MAX_CONTACTS} contacts. Delete some first.`);
			const id = randomUUID();
			await tx.insert(contacts).values({ id, campaignId, ...values });
			await log(tx, viewer, 'add', campaignId, id);
			return;
		}
		const before = await locked(tx, campaignId, input.id);
		await tx.update(contacts).set(values).where(eq(contacts.id, input.id));
		await log(tx, viewer, 'update', campaignId, input.id);
		if (COPIED.every((key) => before[key] === values[key])) return;
		const holders = await tx
			.select({ id: characters.id, name: characters.name, version: characters.version })
			.from(characters)
			.innerJoin(members, eq(members.characterId, characters.id))
			.where(
				and(
					eq(members.campaignId, campaignId),
					inArray(members.status, ['member', 'npc']),
					sql`${characters.doc}->'contacts' @> ${JSON.stringify([{ campaignContact: input.id }])}::jsonb`
				)
			)
			.orderBy(asc(characters.id))
			.for('update');
		for (const { id, name, version } of holders) {
			try {
				// Saving is enough: it takes over what the campaign has.
				await editCharacter(tx, storage, viewer, id, {
					version,
					commands: [],
					quota,
					record: { kind: 'contact', summary: `The campaign’s contact ${values.name} changed.` }
				});
			} catch (e) {
				if (e instanceof EditError)
					throw new CampaignError(`Nothing was saved, because of ${name}: ${e.message}`);
				throw e;
			}
		}
	});
}

/** Delete a contact. Characters that have it keep it as their own. */
export async function deleteContact(db: AppDb, viewer: Viewer, campaignId: string, id: string) {
	await managed(db, viewer, campaignId);
	await db.delete(contacts).where(and(eq(contacts.id, id), eq(contacts.campaignId, campaignId)));
	await log(db, viewer, 'delete', campaignId, id);
}

/**
 * Put a contact on the sheet of a character in the campaign: a player on their own, the GM on
 * anyone's. A contact of the same name that is already there becomes this one, and keeps its loyalty.
 * Returns what was done.
 */
export async function giveContact(
	db: AppDb,
	storage: PackStorage,
	viewer: Viewer,
	campaignId: string,
	input: { id: string; characterId: string; loyalty: string },
	quota?: number
): Promise<string> {
	const view = await campaignContacts(db, viewer, campaignId);
	if (!view) throw new CampaignError('Campaign not found.', 404);
	const contact = view.contacts.find((c) => c.id === input.id);
	if (!contact) throw new CampaignError('That contact was deleted.', 409);
	const to = view.characters.find((c) => c.id === input.characterId);
	if (!to) throw new CampaignError('Pick a character in the campaign.');
	const loyalty = whole(input.loyalty, 'Loyalty', MAX_LOYALTY);
	return db.transaction(async (tx) => {
		await locked(tx, campaignId, contact.id);
		const [row] = await tx
			.select({ doc: characters.doc, version: characters.version })
			.from(characters)
			.where(eq(characters.id, to.id))
			.for('update');
		if (!row) throw new CampaignError('Pick a character in the campaign.');
		const same = parseCharacter(row.doc).contacts.find(
			(c) => !c.campaignContact && c.name.trim().toLowerCase() === contact.name.toLowerCase()
		);
		const { name, role, connection, group } = contact;
		await editCharacter(tx, storage, viewer, to.id, {
			version: row.version,
			commands: [
				same
					? { type: 'updateContact', id: same.id, campaignContact: contact.id }
					: {
							...{ type: 'addContact', campaignContact: contact.id },
							...{ name, role, connection, group, loyalty }
						}
			],
			quota
		});
		return same
			? `${to.name} already had ${name}. It now follows the campaign, with loyalty ${same.loyalty} as before.`
			: `${name} is now a contact of ${to.name}.`;
	});
}
