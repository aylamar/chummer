// SPDX-License-Identifier: GPL-3.0-or-later
// Changing a character's ruleset, through its page.
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { parseCharacter } from '@chummer/engine';
import { moveAndDeleteRuleset, type RulesetPreview } from '#lib/server/change-ruleset.ts';
import { getCharacter } from '#lib/server/characters.ts';
import * as schema from '#lib/server/db/schema.ts';
import { createCharacter, EditError, editCharacter, loadForEdit } from '#lib/server/edit.ts';
import { historyDetail, listHistory } from '#lib/server/history.ts';
import { importPackUpload } from '#lib/server/rules/packs.ts';
import {
	compileRulesetById,
	createRuleset,
	deleteRuleset,
	listRulesets
} from '#lib/server/rules/rulesets.ts';
import { PackStorage } from '#lib/server/rules/storage.ts';
import {
	auditActions,
	call,
	cleanup,
	db,
	env,
	RULES,
	seedCharacter,
	seedRules,
	signedIn,
	zip
} from '#lib/server/test-app.ts';
import * as admin from '../admin/data/+page.server.ts';
import * as sheet from './[id]/+page.server.ts';
import * as report from './[id]/import/+page.server.ts';
import * as page from './[id]/ruleset/+page.server.ts';

vi.mock('$app/env/private', async () => (await import('#lib/server/test-app.ts')).env);
vi.mock('$app/server', async () => (await import('#lib/server/test-app.ts')).appServer);

type Session = Awaited<ReturnType<typeof signedIn>>;
let alice: Session;
let bob: Session;
let core: string;
/** Rules without the Medkit, with stronger humans, a settings file and a book turned off. */
let table: string;
let id: string;
const storage = new PackStorage(env.DATA_DIR);

const setting = (method: string, name: string, id = '') =>
	`<name>${name}</name><buildmethod>${method}</buildmethod><buildpoints>700</buildpoints><karmacost><karmaattribute>5</karmaattribute></karmacost>${id}`;

beforeAll(async () => {
	alice = await signedIn('alice');
	bob = await signedIn('bob');
	core = await seedRules();
	const { added } = await importPackUpload(db, storage, {
		bytes: zip({
			...RULES,
			'data/books.xml':
				'<chummer><books><book><id>b1</id><name>Core</name><code>SR5</code></book><book><id>b2</id><name>Run Faster</name><code>RF</code></book></books></chummer>',
			'data/gear.xml':
				'<chummer><gears><gear><id>66666666-6666-6666-6666-666666666662</id><name>Rope</name><category>Survival</category><rating>0</rating><cost>50</cost><source>SR5</source></gear></gears></chummer>',
			'data/qualities.xml': RULES['data/qualities.xml'].replace('>SR5<', '>RF<'),
			'data/metatypes.xml': RULES['data/metatypes.xml'].replace('<bodmin>1<', '<bodmin>2<'),
			'data/settings.xml': `<chummer><settings><setting>${setting('Karma', 'Point Buy', '<id>aaaaaaaa-0000-0000-0000-000000000001</id>')}</setting></settings></chummer>`
		}),
		fileName: 'data.zip',
		uploadedBy: null
	});
	table = (
		await createRuleset(db, {
			name: 'Table',
			basePackId: added[0].id,
			enabledBooks: ['SR5'],
			settingsFile: {
				fileName: 'Table.xml',
				xml: `<settings>${setting('Karma', 'Our Table')}</settings>`
			}
		})
	).id;
});
afterAll(cleanup);

beforeEach(async () => {
	id = await seedCharacter(alice.user, core, 'Grit');
});

const open = (o: { to?: string; as?: Session; of?: string } = {}) =>
	call(page.load, {
		...(o.as ?? alice),
		params: { id: o.of ?? id },
		url: `/?to=${o.to ?? ''}`
	}) as Promise<{ preview: RulesetPreview | null; problem: string; [k: string]: unknown }>;
const change = (rulesetId: string, version: number, as = alice, of = id) =>
	call(page.actions.default, {
		...as,
		params: { id: of },
		form: { rulesetId, version: String(version) }
	});
const row = async (of = id) => (await getCharacter(db, alice.user, of))!;
const addQuality = (version: number, of = id) =>
	editCharacter(db, storage, alice.user, of, {
		version,
		commands: [{ type: 'addItem', kind: 'quality', name: 'Lucky' }]
	});

describe('the change ruleset page', () => {
	it('offers the other rulesets', async () => {
		expect(await open()).toMatchObject({
			character: { id, name: 'Grit', version: 1 },
			current: 'Core',
			others: [{ id: table, name: 'Table' }],
			preview: null,
			problem: ''
		});
		expect(await open({ to: core })).toMatchObject({ preview: null, problem: '' });
		expect(await open({ to: 'nope' })).toMatchObject({ preview: null, problem: 'Pick a ruleset.' });
	});

	it('is for the owner', async () => {
		expect(await open({ as: bob })).toMatchObject({ error: 404 });
		expect(await change(table, 1, bob)).toMatchObject({ error: 404 });
		expect((await row()).rulesetId).toBe(core);
	});

	it('shows what would change and saves nothing', async () => {
		const { preview } = await open({ to: table });
		expect(preview).toMatchObject({
			ruleset: { id: table, name: 'Table' },
			settings: { from: 'Point Buy', to: 'Our Table' },
			unmatched: [{ kind: 'gear', name: 'Medkit' }],
			found: [],
			problems: [],
			blocking: []
		});
		expect(preview!.totals).toContainEqual({ label: 'BOD', from: 2, to: 3 });
		expect(await row()).toMatchObject({ rulesetId: core, version: 1 });
	});
});

describe('changing the ruleset', () => {
	it('keeps edits and the items the new ruleset lacks, and can be changed back', async () => {
		await call(sheet.actions.damage, {
			...alice,
			params: { id },
			form: { track: 'physical', value: '2' }
		});
		const before = parseCharacter((await row()).doc);
		expect(await change(table, 2)).toEqual({ redirect: `/characters/${id}` });
		const moved = await row();
		expect(moved).toMatchObject({ rulesetId: table, version: 3 });
		const doc = parseCharacter(moved.doc);
		expect(doc).toMatchObject({ settings: 'Table.xml', condition: { physical: 2 } });
		expect(doc.gear[0].snapshot).toMatchObject({ n: 'gear' });
		expect(await auditActions()).toContain('character.ruleset');

		// The sheet and the import report describe the ruleset the character has now.
		expect(await call(sheet.load, { ...alice, params: { id } })).toMatchObject({
			character: { ruleset: 'Table' },
			imported: { unmatched: 1 }
		});
		expect(await call(report.load, { ...alice, params: { id } })).toMatchObject({
			importInfo: { report: { unmatched: [{ name: 'Medkit' }], missingBooks: [] } }
		});

		expect((await open({ to: core })).preview).toMatchObject({
			found: [{ name: 'Medkit' }],
			unmatched: []
		});
		await change(core, 3);
		expect(parseCharacter((await row()).doc)).toMatchObject({
			gear: before.gear,
			condition: before.condition
		});
	});

	it('refuses a stale page, the same ruleset and one that does not load', async () => {
		expect(await change(table, 7)).toMatchObject({ status: 409 });
		expect(await change(core, 1)).toMatchObject({
			status: 400,
			data: { message: 'The character already uses Core.' }
		});
		expect(await change('', 1)).toMatchObject({ status: 400 });
		const [good] = await db.select().from(schema.rulesets).where(eq(schema.rulesets.id, core));
		await db
			.insert(schema.rulesets)
			.values({ ...good, id: 'broken', name: 'Broken', isDefault: false, customPackIds: ['gone'] });
		expect(await open({ to: 'broken' })).toMatchObject({
			problem: 'Broken could not be loaded. Ask an admin.'
		});
		await deleteRuleset(db, 'broken');
		expect(await row()).toMatchObject({ rulesetId: core, version: 1 });
	});

	it('keeps to the storage quota', async () => {
		const quota = env.STORAGE_QUOTA_MB;
		env.STORAGE_QUOTA_MB = 0.0001;
		try {
			expect(await change(table, 1)).toMatchObject({ status: 400 });
		} finally {
			env.STORAGE_QUOTA_MB = quota;
		}
	});

	it('an unfinished build takes the new settings, and its last edit can no longer be undone', async () => {
		const of = await createCharacter(db, alice.user, {
			name: 'New',
			rulesetId: core,
			buildMethod: 'Karma'
		});
		await addQuality(1, of);
		const { preview } = await open({ to: table, of });
		expect(preview!.offBooks).toEqual([{ book: 'Run Faster', items: ['Lucky'] }]);
		expect(preview!.totals.map((t) => t.label)).toContain('Karma left');
		await change(table, 2, alice, of);
		const edit = await loadForEdit(db, storage, alice.user, of);
		expect(edit).toMatchObject({ version: 3, settings: { name: 'Our Table', buildKarma: 700 } });
		expect(edit.doc.qualities).toHaveLength(1);
		await expect(
			editCharacter(db, storage, alice.user, of, { version: 3, commands: [], undo: true })
		).rejects.toThrow('can no longer be undone');
	});

	it('gives a character whose ruleset was deleted a new one', async () => {
		const [good] = await db.select().from(schema.rulesets).where(eq(schema.rulesets.id, core));
		await db
			.insert(schema.rulesets)
			.values({ ...good, id: 'short', name: 'Short', isDefault: false });
		const of = await seedCharacter(alice.user, 'short', 'Lost');
		await deleteRuleset(db, 'short');
		expect(await call(sheet.load, { ...alice, params: { id: of } })).toMatchObject({
			character: { ruleset: null },
			imported: { unmatched: 0 }
		});
		expect(await open({ to: core, of })).toMatchObject({
			current: null,
			preview: { settings: null, unmatched: [], found: [], totals: [], pools: [] }
		});
		await change(core, 1, alice, of);
		expect((await row(of)).rulesetId).toBe(core);
		expect((await listHistory(db, alice.user, of))!.entries[0].summary).toBe(
			'Changed the ruleset to Core.'
		);
	});

	it('warns about what a stricter ruleset would break', async () => {
		const { added } = await importPackUpload(db, storage, {
			bytes: zip({
				...RULES,
				'data/metatypes.xml': RULES['data/metatypes.xml']
					.replace('<bodmax>6<', '<bodmax>2<')
					.replace('<agimin>1<', '<agimin>2<')
			}),
			fileName: 'data.zip',
			uploadedBy: null
		});
		const strict = await createRuleset(db, {
			name: 'Strict',
			basePackId: added[0].id,
			settingsFile: {
				fileName: 'Strict.xml',
				xml: `<settings>${setting('Karma', 'Strict').replace('>700<', '>1<')}</settings>`
			}
		});
		const of = await createCharacter(db, alice.user, {
			name: 'Bruiser',
			rulesetId: core,
			buildMethod: 'Karma'
		});
		await editCharacter(db, storage, alice.user, of, {
			version: 1,
			commands: [
				{ type: 'setAttribute', abbrev: 'BOD', karma: 3 },
				{ type: 'setSkill', name: 'Pistols', karma: 2 }
			]
		});
		const { preview } = await open({ to: strict.id, of });
		expect(preview!.blocking).toEqual(['BOD 4 is above its maximum of 2.']);
		expect(preview!.problems).toContainEqual(expect.stringMatching(/karma/i));
		expect(preview!.pools).toEqual([{ label: 'Pistols', from: 3, to: 4 }]);
		// It is a warning: the change can still be made, and taken back.
		await change(strict.id, 2, alice, of);
		await change(core, 3, alice, of);
		expect((await open({ to: strict.id, of })).preview!.blocking).toHaveLength(1);
	});

	it('lets only one of two changes made at once through', async () => {
		const out = await Promise.all([change(table, 1), change(table, 1)]);
		expect(out).toContainEqual({ redirect: `/characters/${id}` });
		expect(await row()).toMatchObject({ rulesetId: table, version: 2 });
		expect(out.filter((r) => (r as { status?: number }).status)).toHaveLength(1);
	});

	it('is in the history, and restoring an earlier version puts the old ruleset back', async () => {
		await change(table, 1);
		expect((await listHistory(db, alice.user, id))!.entries[0]).toMatchObject({
			version: 2,
			summary: 'Changed the ruleset from Core to Table.'
		});
		expect((await historyDetail(db, alice.user, id, 2))!.changes).toContainEqual({
			title: 'Ruleset',
			changes: ['Core → Table']
		});
		await editCharacter(db, storage, alice.user, id, { version: 2, commands: [], restore: 1 });
		const back = await row();
		expect(back).toMatchObject({ rulesetId: core, version: 3 });
		expect(parseCharacter(back.doc).gear[0].snapshot).toBeUndefined();
	});
});

describe('deleting a ruleset that is in use', () => {
	let boss: Session;
	let old: string;
	beforeAll(async () => {
		boss = await signedIn('boss', 'admin');
	});
	beforeEach(async () => {
		const [{ basePackId }] = await listRulesets(db);
		old = (await createRuleset(db, { name: 'Old', basePackId })).id;
		await compileRulesetById(db, storage, old);
		id = await seedCharacter(alice.user, old, 'Grit');
	});
	afterEach(() => deleteRuleset(db, old));
	const remove = (moveTo: string, as = boss) =>
		call(admin.actions.deleteRuleset, { ...as, form: { id: old, moveTo } });
	const campaign = async () =>
		(
			await db
				.insert(schema.campaigns)
				.values({
					id: randomUUID(),
					name: 'Runs',
					gmId: bob.user.id,
					rulesetId: old,
					inviteToken: randomUUID()
				})
				.returning()
		)[0];
	const rulesets = async () => (await listRulesets(db)).map((r) => r.name);

	it('says how many characters and campaigns use each one', async () => {
		await campaign();
		const { rulesets } = (await call(admin.load, boss)) as {
			rulesets: { id: string; users: object }[];
		};
		expect(rulesets.find((r) => r.id === old)?.users).toEqual({ characters: 1, campaigns: 1 });
	});

	it('moves them first, whatever their campaign or a full account says', async () => {
		const c = await campaign();
		await db
			.insert(schema.campaignCharacters)
			.values({ campaignId: c.id, characterId: id, status: 'member' });
		const second = await seedCharacter(bob.user, old, 'Vex');
		const quota = env.STORAGE_QUOTA_MB;
		env.STORAGE_QUOTA_MB = 0.0001;
		try {
			expect(await remove(table)).toMatchObject({
				ok: true,
				message: 'Ruleset deleted. Moved 2 characters to Table.'
			});
		} finally {
			env.STORAGE_QUOTA_MB = quota;
		}
		expect(await rulesets()).not.toContain('Old');
		expect(await row()).toMatchObject({ rulesetId: table, version: 2 });
		expect(await getCharacter(db, bob.user, second)).toMatchObject({ rulesetId: table });
		expect(
			await db.select().from(schema.campaigns).where(eq(schema.campaigns.id, c.id))
		).toMatchObject([{ rulesetId: table }]);
		expect((await listHistory(db, alice.user, id))!.entries[0]).toMatchObject({
			summary: 'Changed the ruleset from Old to Table.',
			by: 'boss'
		});
		// The version from before the move can still be restored, with the rules it has now.
		await editCharacter(db, storage, alice.user, id, { version: 2, commands: [], restore: 1 });
		expect(await row()).toMatchObject({ rulesetId: table, version: 3 });
	});

	it('leaves them without rules when asked to', async () => {
		expect(await remove('')).toMatchObject({ ok: true, message: 'Ruleset deleted.' });
		expect(await row()).toMatchObject({ rulesetId: null, version: 1 });
	});

	it('keeps the ruleset when a character cannot be moved', async () => {
		expect(await remove(old)).toMatchObject({ status: 400 });
		expect(await remove('nope')).toMatchObject({ status: 400 });
		await db.update(schema.characters).set({ doc: {} }).where(eq(schema.characters.id, id));
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		expect(await remove(table)).toMatchObject({
			status: 409,
			data: { message: expect.stringContaining('Grit could not be moved') as unknown }
		});
		expect(log).toHaveBeenCalledOnce();
		log.mockRestore();
		expect(await rulesets()).toContain('Old');
		expect(await row()).toMatchObject({ rulesetId: old });
	});

	it('moves an NPC the admin does not know of, and does not name it when that fails', async () => {
		const c = { id: 'hush', gmId: bob.user.id, name: 'Hush', inviteToken: 'hush' };
		await db.insert(schema.campaigns).values(c);
		const npc = { characterId: id, campaignId: c.id, status: 'npc' };
		await db.insert(schema.campaignCharacters).values(npc);
		const here = eq(schema.characters.id, id);
		const [{ doc }] = await db.select().from(schema.characters).where(here);
		await db.update(schema.characters).set({ doc: {} }).where(here);
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		const failed = JSON.stringify(await remove(table));
		log.mockRestore();
		expect(failed).toContain('An NPC its GM keeps hidden could not be moved');
		expect(failed).not.toContain('Grit');
		await db.update(schema.characters).set({ doc }).where(here);
		expect(await remove(table)).toMatchObject({ ok: true });
		await db.delete(schema.campaigns).where(eq(schema.campaigns.id, c.id));
		expect(await row()).toMatchObject({ rulesetId: table });
	});

	it('tries again when a character was saved meanwhile, but not for ever', async () => {
		let conflicts = 3;
		const busy = new Proxy(db, {
			get: (t, key) =>
				key === 'transaction' && conflicts-- > 0
					? () => Promise.reject(new EditError('Someone else changed this character.', 409))
					: (Reflect.get(t, key) as unknown)
		});
		const move = () => moveAndDeleteRuleset(busy, storage, boss.user, old, { moveTo: table });
		await expect(move()).rejects.toMatchObject({
			status: 409,
			message: expect.stringContaining('It is being edited.') as unknown
		});
		expect(await row()).toMatchObject({ rulesetId: old, version: 1 });
		conflicts = 1;
		expect(await move()).toBe(1);
		expect(await row()).toMatchObject({ rulesetId: table, version: 2 });
	});

	it('says when the new ruleset does not load', async () => {
		const [{ basePackId }] = await listRulesets(db);
		const bad = { id: 'bad', name: 'Bad', basePackId, customPackIds: ['gone'] };
		await db.insert(schema.rulesets).values(bad);
		expect(await remove('bad')).toMatchObject({
			status: 409,
			data: { message: expect.stringContaining('Bad could not be loaded') as unknown }
		});
		await deleteRuleset(db, 'bad');
		expect(await row()).toMatchObject({ rulesetId: old });
	});

	it('is for admins', async () => {
		expect(await remove(table, alice)).toMatchObject({ error: 403 });
		expect(await rulesets()).toContain('Old');
	});
});
