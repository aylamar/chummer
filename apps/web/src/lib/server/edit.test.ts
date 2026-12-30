// SPDX-License-Identifier: GPL-3.0-or-later
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { parseCharacter, type Command } from '@chummer/engine';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as schema from './db/schema.ts';
import { createTestDb, type TestDb } from './db/test-db.ts';
import {
	createCharacter,
	editCharacter,
	EditError,
	loadForEdit,
	planPurchases,
	quotePurchase
} from './edit.ts';
import { listRecordPage, listRecords } from './records.ts';
import { importPackUpload } from './rules/packs.ts';
import { createRuleset } from './rules/rulesets.ts';
import { PackStorage } from './rules/storage.ts';
import { rulesFor } from './sheets.ts';
import { getCharacter, MAX_CHARACTER_BYTES } from './characters.ts';

const limits = (min: number, max: number) =>
	['bod', 'agi', 'rea', 'str', 'cha', 'int', 'log', 'wil', 'edg']
		.map((a) => `<${a}min>${min}</${a}min><${a}max>${max}</${a}max><${a}aug>${max + 4}</${a}aug>`)
		.join('');
const tinyBase = {
	'data/books.xml':
		'<chummer><books><book><id>b1</id><name>Core</name><code>SR5</code></book></books></chummer>',
	'data/qualities.xml':
		'<chummer><qualities><quality><id>11111111-1111-1111-1111-111111111111</id><name>Lucky</name><bonus><memory>2</memory></bonus><karma>12</karma><category>Positive</category><source>SR5</source></quality><quality><id>11111111-1111-1111-1111-111111111112</id><name>Hidden</name><hide /></quality><quality><id>11111111-1111-1111-1111-111111111113</id><name>Fortunate</name><karma>5</karma><category>Positive</category><source>SR5</source><required><oneof><quality>Lucky</quality></oneof></required></quality></qualities></chummer>',
	'data/weapons.xml':
		'<chummer><weapons><weapon><id>55555555-5555-5555-5555-555555555555</id><name>Ares Predator V</name><category>Heavy Pistols</category><damage>8P</damage><ap>-1</ap><accuracy>5 (7)</accuracy><mode>SA</mode><ammo>15(c)</ammo><cost>725</cost><source>SR5</source></weapon><weapon><id>55555555-5555-5555-5555-555555555556</id><name>Stick</name><category>Clubs</category><damage>({STR}+1)P</damage><ap>-</ap><ammo>0</ammo><source>SR5</source></weapon></weapons></chummer>',
	'data/gear.xml':
		'<chummer><gears><gear><id>66666666-6666-6666-6666-666666666661</id><name>Medkit</name><category>Biotech</category><rating>6</rating><avail>Rating</avail><cost>Rating * 250</cost><source>SR5</source></gear><gear><id>66666666-6666-6666-6666-666666666662</id><name>Critter Medkit</name><category>Critter Gear</category><rating>6</rating><cost>Rating * 250</cost><source>SR5</source></gear><gear><id>66666666-6666-6666-6666-666666666663</id><name>[Model] Autosoft</name><category>Autosofts</category><cost>500</cost><source>SR5</source></gear></gears></chummer>',
	'data/cyberware.xml':
		'<chummer><grades><grade><id>77777777-7777-7777-7777-777777777771</id><name>Standard</name><ess>1</ess><cost>1</cost><avail>0</avail><source>SR5</source></grade><grade><id>77777777-7777-7777-7777-777777777772</id><name>Alphaware</name><ess>0.8</ess><cost>1.2</cost><avail>+2</avail><source>SR5</source></grade></grades><cyberwares><cyberware><id>77777777-7777-7777-7777-777777777773</id><name>Datajack</name><category>Headware</category><ess>0.1</ess><capacity>0</capacity><avail>2</avail><cost>1000</cost><source>SR5</source></cyberware></cyberwares></chummer>',
	'data/skills.xml':
		'<chummer><skills><skill><id>33333333-3333-3333-3333-333333333333</id><name>Pistols</name><attribute>AGI</attribute><category>Combat Active</category><default>True</default></skill></skills></chummer>',
	'data/lifestyles.xml':
		'<chummer><lifestyles><lifestyle><id>44444444-4444-4444-4444-444444444444</id><name>Street</name><cost>0</cost><dice>1</dice><multiplier>20</multiplier><source>SR5</source></lifestyle></lifestyles></chummer>',
	'data/metatypes.xml': `<chummer><metatypes><metatype><id>22222222-2222-2222-2222-222222222222</id><name>Human</name><category>Metahuman</category>${limits(1, 6)}<essmax>6</essmax></metatype></metatypes></chummer>`
};

let t: TestDb;
let dir: string;
let storage: PackStorage;
let rulesetId: string;
const alice = { id: 'alice', role: 'user' };
const bob = { id: 'bob', role: 'user' };

beforeAll(async () => {
	t = await createTestDb();
	dir = mkdtempSync(join(tmpdir(), 'chummer-edit-'));
	storage = new PackStorage(dir);
	for (const u of [alice, bob])
		await t.db.insert(schema.user).values({
			id: u.id,
			name: u.id,
			username: u.id,
			email: `${u.id}@users.invalid`,
			role: u.role
		});
	const zip = zipSync(
		Object.fromEntries(Object.entries(tinyBase).map(([k, v]) => [k, strToU8(v)]))
	);
	const { added } = await importPackUpload(t.db, storage, {
		bytes: zip,
		fileName: 'data.zip',
		uploadedBy: null
	});
	rulesetId = (await createRuleset(t.db, { name: 'Core', basePackId: added[0].id })).id;
});
afterAll(async () => {
	await t.cleanup();
	rmSync(dir, { recursive: true, force: true });
});

const fails = async (p: Promise<unknown>, status: number) => {
	const e = await p.then(
		() => undefined,
		(err: unknown) => err
	);
	expect(e).toBeInstanceOf(EditError);
	expect((e as EditError).status).toBe(status);
	return e as EditError;
};

describe('a ruleset with a settings file', () => {
	const xml =
		'<settings><id>00000000-0000-0000-0000-000000000000</id><name>My Table</name><buildmethod>SumtoTen</buildmethod><buildpoints>40</buildpoints><karmacost><karmaattribute>4</karmaattribute></karmacost></settings>';
	it('starts new characters of its build method with the settings', async () => {
		const [core] = await t.db.select().from(schema.rulesets);
		const rs = await createRuleset(t.db, {
			name: 'My Table',
			basePackId: core.basePackId,
			defaultBuildMethod: 'SumtoTen',
			settingsFile: { fileName: 'My Table.xml', xml }
		});
		const start = async (buildMethod: string) => {
			const id = await createCharacter(t.db, alice, { name: 'x', rulesetId: rs.id, buildMethod });
			return loadForEdit(t.db, storage, alice, id);
		};
		const own = await start('SumtoTen');
		expect(own.doc).toMatchObject({ settings: 'My Table.xml', buildKarma: 40 });
		expect(own.settings).toMatchObject({ name: 'My Table', buildKarma: 40 });
		expect(own.settings.karma.attribute).toBe(4);
		expect(own.gameplayOptions.map((o) => o.name)).toEqual(['My Table']);
		const other = await start('Karma');
		expect(other.doc).toMatchObject({ settings: 'default.xml', buildKarma: 800 });
		expect(other.settings.karma.attribute).toBe(5);
	});
});

describe('creating and editing characters', () => {
	it('lists a character by alias before and after an edit, as an import does', async () => {
		const id = await createCharacter(t.db, alice, { name: 'x', rulesetId, buildMethod: 'Karma' });
		await editCharacter(t.db, storage, alice, id, {
			version: 1,
			commands: [
				{ type: 'setIdentity', field: 'name', value: 'Walter Haley' },
				{ type: 'setIdentity', field: 'alias', value: 'Serpent' }
			]
		});
		expect((await getCharacter(t.db, alice, id))!.name).toBe('Serpent');
	});

	it('takes back the latest change once, and not after another one', async () => {
		const id = await createCharacter(t.db, alice, { name: 'x', rulesetId, buildMethod: 'Karma' });
		const edit = (version: number, opts: { value?: string; undo?: boolean }) =>
			editCharacter(t.db, storage, alice, id, {
				version,
				commands: opts.value ? [{ type: 'setIdentity', field: 'name', value: opts.value }] : [],
				undo: opts.undo
			});
		await fails(edit(1, { undo: true }), 400);
		await edit(1, { value: 'Razor' });
		await edit(2, { value: 'Blade' });
		await fails(edit(2, { undo: true }), 409);
		const back = await edit(3, { undo: true });
		expect(back).toMatchObject({ version: 4, doc: { identity: { name: 'Razor' } } });
		expect((await getCharacter(t.db, alice, id))!.name).toBe('Razor');
		await fails(edit(4, { undo: true }), 400);
	});

	it('creates, edits with commands and locks against stale versions', async () => {
		await fails(
			createCharacter(t.db, alice, { name: 'x', rulesetId: 'nope', buildMethod: 'Karma' }),
			400
		);
		await fails(
			createCharacter(t.db, alice, { name: 'x', rulesetId, buildMethod: 'Lottery' }),
			400
		);
		const id = await createCharacter(t.db, alice, {
			name: ' Razor ',
			rulesetId,
			buildMethod: 'Karma'
		});
		const start = await loadForEdit(t.db, storage, alice, id);
		expect(start).toMatchObject({ version: 1, doc: { buildMethod: 'Karma', created: false } });
		expect(start.build?.pools.karma.available).toBe(800);

		const r = await editCharacter(t.db, storage, alice, id, {
			version: 1,
			commands: [
				{ type: 'setIdentity', field: 'name', value: 'Razorback' },
				{ type: 'setAttribute', abbrev: 'AGI', karma: 3 },
				{ type: 'setSkill', name: 'Pistols', karma: 2 },
				{ type: 'addItem', kind: 'quality', name: 'Lucky' }
			]
		});
		expect(r.version).toBe(2);
		expect(r.sheet.attributes.find((a) => a.abbrev === 'AGI')!.totalValue).toBe(4);
		expect(r.build!.pools.karma.used).toBe(10 + 15 + 20 + 2 + 4 + 12);
		const row = (await getCharacter(t.db, alice, id))!;
		expect(row).toMatchObject({ name: 'Razorback', version: 2 });

		await fails(editCharacter(t.db, storage, alice, id, { version: 1, commands: [] }), 409);
		await fails(editCharacter(t.db, storage, bob, id, { version: 2, commands: [] }), 404);
		await fails(loadForEdit(t.db, storage, bob, id), 404);
		await fails(
			editCharacter(t.db, storage, alice, id, {
				version: 2,
				commands: [{ type: 'addItem', kind: 'quality', name: 'Invented' }]
			}),
			400
		);
		await fails(
			editCharacter(t.db, storage, alice, id, {
				version: 2,
				commands: Array.from({ length: 201 }, (): Command => ({ type: 'setNuyenKarma', karma: 0 }))
			}),
			400
		);
	});

	it("links contacts only to the user's other characters", async () => {
		const mk = (name: string, who = alice) =>
			createCharacter(t.db, who, { name, rulesetId, buildMethod: 'Karma' });
		const id = await mk('Linker');
		const other = await mk('Fixer');
		const bobs = await mk('Stranger', bob);
		const start = await loadForEdit(t.db, storage, alice, id);
		expect(start.linkableCharacters!.map((c) => c.name)).toContain('Fixer');
		expect(start.linkableCharacters!.some((c) => c.id === id || c.id === bobs)).toBe(false);
		const added = await editCharacter(t.db, storage, alice, id, {
			version: 1,
			commands: [{ type: 'addContact', name: 'Sly' }]
		});
		const contact = added.doc.contacts[0].id;
		const link = (to: string) =>
			editCharacter(t.db, storage, alice, id, {
				version: 2,
				commands: [{ type: 'updateContact', id: contact, linkedCharacter: to }]
			});
		await fails(link(id), 400);
		await fails(link(bobs), 400);
		expect((await link(other)).doc.contacts[0].linkedCharacter).toBe(other);
	});

	it('refuses more than one request may do, and a character that gets too large', async () => {
		const input = { name: 'Big', rulesetId, buildMethod: 'Karma' };
		const id = await createCharacter(t.db, alice, input);
		const row = (await getCharacter(t.db, alice, id))!;
		const save = (commands: Command[], version = 1) =>
			editCharacter(t.db, storage, alice, id, { version, commands });
		const note = (text: string): Command => ({
			type: 'setIdentity',
			field: 'concept',
			value: text
		});

		const clock = vi.spyOn(performance, 'now');
		let now = 0;
		clock.mockImplementation(() => (now += 900));
		await fails(save([note('a'), note('b'), note('c'), note('d')]), 400);
		clock.mockRestore();

		const doc = parseCharacter(row.doc);
		doc.identity.background = 'x'.repeat(MAX_CHARACTER_BYTES);
		await t.db.update(schema.characters).set({ doc }).where(eq(schema.characters.id, id));
		await fails(save([note('longer')]), 400);
		// One that was too large before can still be made smaller.
		const cut: Command = { type: 'setIdentity', field: 'background', value: '' };
		expect((await save([cut])).version).toBe(2);
	});

	it('refuses a tampered save that breaks the rules', async () => {
		const id = await createCharacter(t.db, alice, {
			name: 'Cheat',
			rulesetId,
			buildMethod: 'Karma'
		});
		const e = await fails(
			editCharacter(t.db, storage, alice, id, {
				version: 1,
				commands: [{ type: 'setAttribute', abbrev: 'AGI', karma: 12 }]
			}),
			422
		);
		expect(e.problems.join()).toContain('AGI 13 is above its maximum of 6');
		expect((await getCharacter(t.db, alice, id))!.version).toBe(1);
	});

	it('finishes a legal build and then refuses creation edits', async () => {
		const id = await createCharacter(t.db, alice, {
			name: 'Done',
			rulesetId,
			buildMethod: 'Karma'
		});
		const tooMuch = await fails(
			editCharacter(t.db, storage, alice, id, {
				version: 1,
				commands: [{ type: 'setNuyenKarma', karma: 900 }],
				finish: { roll: 3 }
			}),
			422
		);
		expect(tooMuch.problems.join()).toContain('karma can be turned into nuyen');
		// Without a lifestyle the character gets Street, which rolls 1D6 x 20 starting nuyen.
		const loaded = await loadForEdit(t.db, storage, alice, id);
		expect(loaded.startingNuyen).toEqual([
			{ lifestyleId: '', name: 'Street', dice: 1, multiplier: 20 }
		]);
		const noRoll = await fails(
			editCharacter(t.db, storage, alice, id, { version: 1, commands: [], finish: { roll: 7 } }),
			400
		);
		expect(noRoll.message).toBe('Roll 1D6 for Street: enter a result from 1 to 6.');
		const done = await editCharacter(t.db, storage, alice, id, {
			version: 1,
			commands: [],
			finish: { roll: 4 }
		});
		expect(done).toMatchObject({
			version: 2,
			build: null,
			startingNuyen: null,
			doc: { created: true }
		});
		expect(done.career?.balances.nuyen).toBe(80);
		expect((await getCharacter(t.db, alice, id))!.career).toBe(true);
		await fails(
			editCharacter(t.db, storage, alice, id, {
				version: 2,
				commands: [{ type: 'setNuyenKarma', karma: 1 }]
			}),
			400
		);
		// Career mode: the leftover karma (up to 7) starts the log, and karma buys attributes.
		expect(done.career?.balances.karma).toBe(7);
		const run = await editCharacter(t.db, storage, alice, id, {
			version: 2,
			commands: [
				{ type: 'addExpense', kind: 'Karma', amount: 20, reason: 'Run' },
				{ type: 'improveAttribute', abbrev: 'BOD' }
			]
		});
		expect(run.career?.balances.karma).toBe(27 - 10);
		expect(run.doc.attributes.BOD?.karma).toBe(1);
		await fails(
			editCharacter(t.db, storage, alice, id, { version: 3, commands: [], finish: { roll: 1 } }),
			400
		);
	});

	it('finishes a build with problems only when told to ignore them', async () => {
		const id = await createCharacter(t.db, alice, {
			name: 'Over budget',
			rulesetId,
			buildMethod: 'Karma'
		});
		const save = (ignoreProblems?: boolean) =>
			editCharacter(t.db, storage, alice, id, {
				version: 1,
				commands: [{ type: 'setNuyenKarma', karma: 900 }],
				finish: { roll: 3, ignoreProblems }
			});
		await fails(save(), 422);
		await fails(save(false), 422);
		const done = await save(true);
		expect(done.doc.created).toBe(true);
		// Overspent karma does not carry over as a debt.
		expect(done.career?.balances.karma).toBe(0);
	});

	it('prices an item before it is bought, without saving it', async () => {
		const id = await createCharacter(t.db, alice, { name: 'Q', rulesetId, buildMethod: 'Karma' });
		const item = { type: 'addItem', kind: 'gear', name: 'Medkit', rating: 3, qty: 2 } as const;
		expect(await quotePurchase(t.db, storage, alice, id, { item })).toEqual({
			cost: 1500,
			list: 1500,
			rating: { min: 1, max: 6 },
			box: 1
		});
		expect((await quotePurchase(t.db, storage, alice, id, { item, free: true })).cost).toBe(0);
		await fails(quotePurchase(t.db, storage, alice, id, { item: { ...item, rating: 7 } }), 400);
		await fails(quotePurchase(t.db, storage, bob, id, { item }), 404);
		const doc = parseCharacter((await getCharacter(t.db, alice, id))!.doc);
		expect(doc.gear).toEqual([]);
		// Augmentations say what essence they take, by their grade.
		const ware = async (grade: string) =>
			(
				await quotePurchase(t.db, storage, alice, id, {
					item: { type: 'addItem', kind: 'cyberware', name: 'Datajack', grade }
				})
			).essence;
		expect([await ware('Standard'), await ware('Alphaware')]).toEqual([0.1, 0.08]);
	});

	it('tries out the wishlist and buys it, in creation', async () => {
		const id = await createCharacter(t.db, alice, { name: 'W', rulesetId, buildMethod: 'Karma' });
		const item = { type: 'addItem', kind: 'cyberware', name: 'Datajack' } as const;
		const wished = await editCharacter(t.db, storage, alice, id, {
			version: 1,
			commands: [{ type: 'addWish', item }]
		});
		const [wish] = wished.doc.wishlist;
		expect(await planPurchases(t.db, storage, alice, id)).toMatchObject({
			version: 2,
			cost: 1000,
			essence: { before: 6, after: 5.9 },
			wishes: [{ id: wish.id, cost: 1000, essence: 0.1 }]
		});
		// Something can be priced for a wish before that is bought.
		const gear = { type: 'addItem', kind: 'gear', name: 'Medkit' } as const;
		const kit = await editCharacter(t.db, storage, alice, id, {
			version: 2,
			commands: [{ type: 'addWish', item: gear }]
		});
		const inside = { item: { ...gear, parentId: kit.doc.wishlist[1].id } };
		expect((await quotePurchase(t.db, storage, alice, id, inside)).cost).toBe(250);
		// The character may have one datajack, so another does not fit with the wish.
		const second = { item: { ...item, parentId: wish.id } };
		await fails(quotePurchase(t.db, storage, alice, id, second), 400);
		await fails(planPurchases(t.db, storage, bob, id), 404);
		const bought = await editCharacter(t.db, storage, alice, id, {
			version: 3,
			commands: [{ type: 'buyWishes', ids: [wish.id] }]
		});
		expect(bought.doc).toMatchObject({
			wishlist: [{ name: 'Medkit' }],
			cyberware: [{ id: wish.id }]
		});
	});

	it('puts the best match first and says how many there are', async () => {
		const id = await createCharacter(t.db, alice, { name: 'R', rulesetId, buildMethod: 'Karma' });
		const rules = await rulesFor(t.db, storage, (await getCharacter(t.db, alice, id))!);
		const names = (q: string) => listRecords(rules, 'gear', { q }).map((r) => r.name);
		expect(names('medkit')).toEqual(['Medkit', 'Critter Medkit']);
		expect(names('')).toEqual(['Critter Medkit', 'Medkit', '[Model] Autosoft']);
		const page = listRecordPage(rules, 'gear', { limit: 1, category: 'Biotech' });
		expect(page).toMatchObject({ total: 1, categories: ['Autosofts', 'Biotech', 'Critter Gear'] });
		expect(page.records[0]).toMatchObject({ price: '250 to 1,500¥', avail: '1 to 6' });
	});

	it('lists records for pickers, hiding hidden ones', async () => {
		const id = await createCharacter(t.db, alice, { name: 'P', rulesetId, buildMethod: 'Karma' });
		const rules = await rulesFor(t.db, storage, (await getCharacter(t.db, alice, id))!);
		expect(listRecords(rules, 'quality').map((r) => r.name)).toEqual(['Fortunate', 'Lucky']);
		// With the character, items it may not take come last with the reason.
		const doc = parseCharacter((await getCharacter(t.db, alice, id))!.doc);
		expect(listRecords(rules, 'quality', { doc })).toMatchObject([
			{ name: 'Lucky', unmet: undefined },
			{ name: 'Fortunate', unmet: ['One of: Quality: Lucky'] }
		]);
		const refused = await fails(
			editCharacter(t.db, storage, alice, id, {
				version: 1,
				commands: [{ type: 'addItem', kind: 'quality', name: 'Fortunate' }]
			}),
			400
		);
		expect(refused.message).toBe('Fortunate: One of: Quality: Lucky.');
		expect(listRecords(rules, 'quality', { q: 'luc' })[0]).toMatchObject({ karma: '12' });
		// What it does, and which record it is, for the description written for it.
		expect(listRecords(rules, 'quality', { q: 'luc' })[0]).toMatchObject({
			effects: '+2 dice on Memory tests',
			file: 'qualities.xml'
		});
		expect(listRecords(rules, 'quality', { q: 'zzz' })).toEqual([]);
		expect(listRecords(rules, 'quality', { category: 'Negative' })).toEqual([]);
		// The numbers to compare by; what a weapon lacks is left out.
		expect(listRecords(rules, 'weapon').map((r) => r.stats)).toEqual([
			'DV 8P · AP -1 · Acc 5 (7) · SA · Ammo 15(c)',
			'DV ({STR}+1)P'
		]);
		expect(listRecords(rules, 'quality')[0].stats).toBeUndefined();
		expect(listRecords(rules, 'metatype').map((r) => r.name)).toEqual(['Human']);
		expect(listRecords(rules, 'lifeModule', { q: 'ucas', category: 'Nationality' })).toEqual([]);
	});
});
