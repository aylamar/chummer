// SPDX-License-Identifier: GPL-3.0-or-later
// Contacts that the GM keeps for the whole campaign, and the copies on the characters' sheets.
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { parseCharacter, type AnyCommand } from '@chummer/engine';
import {
	MAX_CONTACTS,
	type CampaignContact,
	type CampaignContactsView
} from '#lib/server/campaign-contacts.ts';
import {
	createCampaign,
	deleteCampaign,
	joinCampaign,
	removeFromCampaign
} from '#lib/server/campaigns.ts';
import { MAX_CHARACTER_BYTES } from '#lib/server/characters.ts';
import * as schema from '#lib/server/db/schema.ts';
import { editCharacter, loadForEdit } from '#lib/server/edit.ts';
import { PackStorage } from '#lib/server/rules/storage.ts';
import { setSpoilers } from '#lib/server/spoilers.ts';
import {
	call,
	cleanup,
	db,
	env,
	seedCharacter,
	seedRules,
	signedIn
} from '#lib/server/test-app.ts';
import * as api from '../api/campaigns/[id]/contacts/+server.ts';
import * as page from './[id]/contacts/+page.server.ts';

vi.mock('$app/env/private', async () => (await import('#lib/server/test-app.ts')).env);
vi.mock('$app/server', async () => (await import('#lib/server/test-app.ts')).appServer);

type Session = Awaited<ReturnType<typeof signedIn>>;
const storage = new PackStorage(env.DATA_DIR);
const settings = { name: 'Seattle', description: '', visibility: 'private', rulesetId: '' };
let gm: Session;
let player: Session;
let other: Session;
let admin: Session;
let core: string;
let campaign: string;
let grit: string;
let ace: string;

const join = async (as: Session, name: string) => {
	const characterId = await seedCharacter(as.user, core, name);
	const [{ token }] = await db
		.select({ token: schema.campaigns.inviteToken })
		.from(schema.campaigns)
		.where(eq(schema.campaigns.id, campaign));
	await joinCampaign(db, storage, as.user, campaign, { characterId, token });
	return characterId;
};
beforeAll(async () => {
	gm = await signedIn('gamemaster');
	player = await signedIn('player');
	other = await signedIn('other');
	admin = await signedIn('boss', 'admin');
	core = await seedRules();
});
afterAll(cleanup);
beforeEach(async () => {
	await db.delete(schema.campaigns);
	campaign = await createCampaign(db, gm.user, settings);
	[grit, ace] = [await join(player, 'Grit'), await join(other, 'Ace')];
});

const act = (action: keyof typeof page.actions, form: Record<string, string>, as = gm) =>
	call(page.actions[action], { ...as, params: { id: campaign }, form });
const open = async (as: Session, url?: string) =>
	(await call(page.load, { ...as, params: { id: campaign }, url })) as {
		campaign: CampaignContactsView;
		from: { id: string } | null;
	};
/** Without `shown`, as an unticked box is sent. */
const HIDDEN = {
	...{ id: '', name: 'Mr. Kay', role: 'Fixer', location: 'Redmond', connection: '4' },
	...{ about: 'Pays on time.', gmNotes: 'Works for Aztechnology.' }
};
const FIXER = { ...HIDDEN, shown: 'on' };
const save = (changes: Record<string, string> = {}, as = gm) =>
	act('save', { ...FIXER, ...changes }, as);
const only = async (as = gm): Promise<CampaignContact> => (await open(as)).campaign.contacts[0];
const give = (id: string, characterId: string, loyalty = '3', as = gm) =>
	act('give', { id, characterId, loyalty }, as);
const rowOf = async (id: string) =>
	(await db.select().from(schema.characters).where(eq(schema.characters.id, id)))[0];
const contactsOf = async (id: string) => parseCharacter((await rowOf(id)).doc).contacts;
const edit = async (id: string, commands: AnyCommand[], as = player, more = {}) =>
	editCharacter(db, storage, as.user, id, {
		version: (await rowOf(id)).version,
		commands,
		...more
	});
const says = (message: RegExp, status = 400) => ({
	status,
	data: { message: expect.stringMatching(message) as string }
});

it('shows players what the GM adds, without the GM’s notes', async () => {
	expect((await open(player)).campaign).toMatchObject({ contacts: [], edits: false });
	expect(await save()).toEqual({ ok: true });
	expect(await only()).toMatchObject({ name: 'Mr. Kay', gmNotes: 'Works for Aztechnology.' });
	const seen = (await open(player, `/?character=${grit}`)) as object;
	expect(seen).toMatchObject({
		from: { id: grit, name: 'Grit' },
		campaign: {
			manages: false,
			contacts: [{ name: 'Mr. Kay', connection: 4, about: 'Pays on time.', gmNotes: '', on: [] }],
			characters: [{ name: 'Grit' }]
		}
	});
	expect(JSON.stringify(seen)).not.toContain('Aztechnology');
	// Another's character is not told of.
	expect((await open(player, `/?character=${ace}`)).from).toBeNull();
});

it('changes on every sheet that has it when the GM changes it once', async () => {
	await save();
	const { id } = await only();
	expect(await give(id, grit, '3', player)).toEqual({ done: 'Mr. Kay is now a contact of Grit.' });
	expect(await give(id, ace, '1')).toMatchObject({ done: expect.any(String) as string });
	const [mine] = await contactsOf(grit);
	expect(mine).toMatchObject({ role: 'Fixer', connection: 4, loyalty: 3, about: 'Pays on time.' });
	await edit(grit, [{ type: 'updateContact', id: mine.id, notes: 'Owes me.', loyalty: 4 }]);

	const before = [await rowOf(grit), await rowOf(ace)].map((r) => r.version);
	const changed = { name: 'Kay', connection: '6', about: '', location: 'Dead drop', group: 'on' };
	expect(await save({ ...changed, id })).toEqual({ ok: true });
	const now = { name: 'Kay', connection: 6, location: 'Dead drop', group: true };
	expect(await contactsOf(grit)).toMatchObject([{ ...now, loyalty: 4, notes: 'Owes me.' }]);
	expect((await contactsOf(grit))[0].about).toBeUndefined();
	expect(await contactsOf(ace)).toMatchObject([{ ...now, loyalty: 1 }]);
	// Open sheets notice, and the history says why.
	expect([await rowOf(grit), await rowOf(ace)].map((r) => r.version)).toEqual(
		before.map((v) => v + 1)
	);
	const v = schema.characterVersions;
	const kinds = await db
		.select({ summary: v.summary, by: v.actorId })
		.from(v)
		.where(and(eq(v.characterId, grit), eq(v.kind, 'contact')));
	expect(kinds).toEqual([{ summary: 'The campaign’s contact Kay changed.', by: gm.user.id }]);
	expect((await only()).on).toEqual([
		{ id: ace, name: 'Ace', loyalty: 1 },
		{ id: grit, name: 'Grit', loyalty: 4 }
	]);
	expect((await only(player)).on).toEqual([{ id: grit, name: 'Grit', loyalty: 4 }]);

	// What only the GM sees is no change to anyone's sheet.
	await save({ ...changed, id, gmNotes: 'Dead.' });
	expect((await rowOf(grit)).version).toBe(before[0] + 1);
});

it('keeps the GM’s side of a contact whatever the player sends or restores', async () => {
	await save();
	const { id } = await only();
	await give(id, grit, '2', player);
	const { version } = await rowOf(grit);
	const [mine] = await contactsOf(grit);
	const cheat = await edit(grit, [
		{ type: 'updateContact', id: mine.id, connection: 12, name: 'Pal', loyalty: 5 }
	]);
	expect(cheat.doc.contacts).toMatchObject([{ name: 'Mr. Kay', connection: 4, loyalty: 5 }]);
	expect(cheat.campaign).toEqual({ id: campaign, name: 'Seattle' });
	await save({ id, connection: '5' });
	const back = await edit(grit, [], player, { restore: version });
	expect(back.doc.contacts).toMatchObject([{ connection: 5, loyalty: 2 }]);
	expect(await give(id, grit)).toMatchObject(says(/already has that contact/));
	// One that is made up is an ordinary contact.
	const made = await edit(grit, [{ type: 'addContact', name: 'X', campaignContact: 'made-up' }]);
	expect(made.doc.contacts[1]).not.toHaveProperty('campaignContact');
});

it('takes over a contact of the same name that is already on the sheet', async () => {
	await edit(grit, [{ type: 'addContact', name: 'mr. kay ', connection: 1, loyalty: 6 }]);
	await save();
	expect(await give((await only()).id, grit, '1', player)).toEqual({
		done: 'Grit already had Mr. Kay. It now follows the campaign, with loyalty 6 as before.'
	});
	expect(await contactsOf(grit)).toMatchObject([{ name: 'Mr. Kay', connection: 4, loyalty: 6 }]);
});

it('shows a hidden contact only to players who have it on a sheet', async () => {
	await act('save', HIDDEN);
	const { id } = await only();
	expect((await open(player)).campaign.contacts).toEqual([]);
	expect(await give(id, grit, '1', player)).toMatchObject(says(/deleted/, 409));
	await give(id, grit);
	expect((await open(player)).campaign.contacts).toMatchObject([{ id, shown: false, gmNotes: '' }]);
	expect((await open(other)).campaign.contacts).toEqual([]);

	// An admin sees what players see until they ask for more.
	const asAdmin = (await open(admin)).campaign;
	expect(asAdmin).toMatchObject({ manages: true, edits: false, contacts: [{ gmNotes: '' }] });
	expect(await save({ id }, admin)).toMatchObject(says(/campaign spoilers/));
	await setSpoilers(db, admin.user, true);
	expect(await save({ id }, admin)).toEqual({ ok: true });
	await setSpoilers(db, admin.user, false);
});

it('stays with the character when it is deleted or the character leaves', async () => {
	await save();
	const { id } = await only();
	await give(id, grit);
	await give(id, ace);
	const [mine] = await contactsOf(ace);
	await edit(ace, [{ type: 'updateContact', id: mine.id, notes: 'Mine.' }], other);
	await removeFromCampaign(db, other.user, campaign, ace);
	const left = await loadForEdit(db, storage, other.user, ace);
	expect(left.campaign).toBeNull();
	const own = { name: 'Mr. Kay', connection: 4, loyalty: 3 };
	expect(left.doc.contacts).toMatchObject([{ ...own, notes: 'Pays on time.\n\nMine.' }]);
	expect(left.doc.contacts[0]).not.toHaveProperty('campaignContact');
	await save({ id, name: 'Someone else' });
	expect(await contactsOf(ace)).toMatchObject([{ name: 'Mr. Kay' }]);

	expect(await act('delete', { id })).toEqual({ ok: true });
	expect((await open(gm)).campaign.contacts).toEqual([]);
	expect(await save({ id })).toMatchObject(says(/deleted/, 409));
	const saved = await edit(grit, [
		{ type: 'updateContact', id: (await contactsOf(grit))[0].id, connection: 2 }
	]);
	expect(saved.doc.contacts).toMatchObject([{ name: 'Someone else', connection: 2 }]);
	await deleteCampaign(db, gm.user, campaign);
	expect(await contactsOf(grit)).toHaveLength(1);
});

it('refuses what makes no sense and those who may not', async () => {
	for (const [changes, message] of [
		[{ name: ' ' }, /a name/],
		[{ name: 'x'.repeat(201) }, /200/],
		[{ about: 'x'.repeat(5001) }, /5000/],
		[{ connection: '13' }, /1 to 12/],
		[{ connection: '' }, /1 to 12/],
		[{ connection: '1.5' }, /1 to 12/]
	] as const)
		expect(await save(changes)).toMatchObject(says(message));
	await save();
	const { id } = await only();
	expect(await give(id, grit, '7')).toMatchObject(says(/1 to 6/));
	expect(await give(id, ace, '1', player)).toMatchObject(says(/Pick a character/));
	const gone = { error: 404, message: 'Campaign not found' };
	const stranger = await signedIn(`stranger-${Date.now()}`);
	for (const as of [player, stranger]) {
		expect(await save({ id }, as)).toMatchObject({ error: 404 });
		expect(await act('delete', { id }, as)).toMatchObject({ error: 404 });
	}
	expect(await give(id, grit, '1', stranger)).toMatchObject({ error: 404 });
	expect(await open(stranger)).toEqual(gone);

	const at = { params: { id: campaign } };
	expect(await call(api.GET, at)).toMatchObject({ error: 401 });
	expect(await call(api.GET, { ...stranger, ...at })).toEqual(gone);
	const res = (await call(api.GET, { ...player, ...at })) as Response;
	expect(await res.json()).toEqual({ stamp: (await open(player)).campaign.stamp });

	await db.insert(schema.campaignContacts).values(
		Array.from({ length: MAX_CONTACTS - 1 }, (_, i) => ({
			id: `c${i}`,
			campaignId: campaign,
			name: `C${i}`
		}))
	);
	expect(await save()).toMatchObject(says(/200 contacts/));
});

it('changes nothing when one of the characters cannot take the change', async () => {
	await save();
	const { id } = await only();
	await give(id, grit);
	const doc = parseCharacter((await rowOf(grit)).doc);
	doc.identity.background = 'x'.repeat(MAX_CHARACTER_BYTES);
	await db.update(schema.characters).set({ doc }).where(eq(schema.characters.id, grit));
	expect(await save({ id, role: 'Fixer and smuggler' })).toMatchObject(
		says(/because of Grit: .*too large/)
	);
	expect(await only()).toMatchObject({ role: 'Fixer' });
});
