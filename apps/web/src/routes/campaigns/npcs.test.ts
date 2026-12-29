// SPDX-License-Identifier: GPL-3.0-or-later
// NPCs: that players cannot find out about a hidden one anywhere, and what the GM can do with them.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { npcNames, MAX_NPCS } from '#lib/server/campaign-npcs.ts';
import { advance, campaignTime } from '#lib/server/campaign-time.ts';
import {
	approveRequest,
	charactersToJoin,
	createCampaign,
	joinCampaign
} from '#lib/server/campaigns.ts';
import { getCharacter, listCharacters, listTags, setTags } from '#lib/server/characters.ts';
import * as schema from '#lib/server/db/schema.ts';
import type { GmScreen } from '#lib/server/gm-screen.ts';
import { createRuleset } from '#lib/server/rules/rulesets.ts';
import { setSpoilers } from '#lib/server/spoilers.ts';
import { PackStorage } from '#lib/server/rules/storage.ts';
import {
	auditActions,
	call,
	chum5,
	cleanup,
	db,
	env,
	file,
	seedCharacter,
	seedRules,
	signedIn,
	type CallOptions
} from '#lib/server/test-app.ts';
import * as page from './[id]/gm/+page.server.ts';
import * as home from './[id]/+page.server.ts';
import * as portrait from './[id]/portraits/[character]/+server.ts';
import * as sheet from '../characters/[id]/+page.server.ts';
import * as roster from '../characters/+page.server.ts';
import * as version from '../api/campaigns/[id]/version/+server.ts';
import * as homeVersion from '../api/campaigns/[id]/page/+server.ts';

vi.mock('$app/env/private', async () => (await import('#lib/server/test-app.ts')).env);
vi.mock('$app/server', async () => (await import('#lib/server/test-app.ts')).appServer);

type Module = Record<string, unknown> & { actions?: Record<string, unknown> };
/** Every page and endpoint of the app, so that one added later is checked too. */
const modules = import.meta.glob<Module>('../**/+*server.ts', { eager: true });

type Session = Awaited<ReturnType<typeof signedIn>>;
type Who = 'gm' | 'admin' | 'member' | 'requester' | 'otherGm' | 'outsider';
const players: Who[] = ['member', 'requester', 'otherGm', 'outsider'];
const people = {} as Record<Who, Session>;
const storage = new PackStorage(env.DATA_DIR);
const png = () => file('me.png', new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]));
const settings = { description: '', visibility: 'public', rulesetId: '' };
let core: string;
let campaign: string;
/** Run by otherGm, who plays in the first one. The first one's GM plays here. */
let elsewhere: string;
/** By who plays them. */
const pcs = {} as Record<'member' | 'requester' | 'otherGm' | 'gm', string>;

const join = async (who: Who, campaignId: string, name: string, approve = true) => {
	const characterId = await seedCharacter(people[who].user, core, name);
	await joinCampaign(db, storage, people[who].user, campaignId, { characterId });
	if (approve) await approveRequest(db, storage, people.admin.user, campaignId, characterId);
	return characterId;
};

beforeAll(async () => {
	for (const who of ['gm', ...players] as Who[])
		people[who] = await signedIn(who === 'gm' ? 'gamemaster' : who);
	people.admin = await signedIn('boss', 'admin');
	// What admins see without this is in turns.test.ts.
	await setSpoilers(db, people.admin.user, true);
	core = await seedRules();
});
afterAll(cleanup);
beforeEach(async () => {
	await db.delete(schema.campaigns);
	await db.delete(schema.characters);
	campaign = await createCampaign(db, people.gm.user, { ...settings, name: 'Seattle' });
	elsewhere = await createCampaign(db, people.otherGm.user, { ...settings, name: 'Denver' });
	pcs.member = await join('member', campaign, 'Grit');
	pcs.otherGm = await join('otherGm', campaign, 'Ace');
	pcs.requester = await join('requester', campaign, 'Hopeful', false);
	pcs.gm = await join('gm', elsewhere, 'Offduty');
});

const act = (name: keyof typeof page.actions, form: CallOptions['form'], who: Who = 'gm') =>
	call(page.actions[name], { ...people[who], params: { id: campaign }, form });
const screen = async (who: Who = 'gm') =>
	((await call(page.load, { ...people[who], params: { id: campaign } })) as { screen: GmScreen })
		.screen;
const load = async (who: Who = 'gm') =>
	(await call(page.load, { ...people[who], params: { id: campaign } })) as {
		npcOptions: { sources: { id: string; name: string; campaign: string | null }[] };
	};
const names = async () => (await screen()).npcs.map((n) => n.name);
const seen = async (who: Who) =>
	(
		(await call(home.load, { ...people[who], params: { id: campaign } })) as {
			campaign: { npcs: unknown[]; characters: { name: string }[] };
		}
	).campaign;
const stamp = async (handler: unknown, who: Who) =>
	(
		(await (
			(await call(handler, { ...people[who], params: { id: campaign } })) as Response
		).json()) as { stamp: string }
	).stamp;
/** An imported NPC with a portrait. */
async function npc(name = 'Ganger') {
	expect(
		await act('npcImport', { rulesetId: core, files: file(`${name}.chum5`, chum5(name)) })
	).toEqual({ done: 'Imported 1 NPC.' });
	const { id } = (await screen()).npcs.find((n) => n.name === name)!;
	const form = { portrait: png() };
	await call(sheet.actions.portrait, { ...people.gm, params: { id }, form });
	return id;
}

describe('players do not find out about a hidden NPC', () => {
	/** Everything the app answers someone who opens each address with every id they could know. */
	async function everything(who: Who, npcId: string) {
		const [{ inviteToken }] = await db
			.select()
			.from(schema.campaigns)
			.where(eq(schema.campaigns.id, campaign));
		const out: Record<string, unknown> = {};
		for (const [path, m] of Object.entries(modules))
			for (const name of ['load', 'GET'].filter((k) => m[k])) {
				// Its file has a new date in it every time. Nobody but the owner gets it.
				if (path.includes('export.chum5')) continue;
				const ids = path.includes('[id]')
					? [campaign, elsewhere, ...Object.values(pcs), npcId]
					: [''];
				for (const [i, id] of ids.entries())
					for (const [j, character] of [npcId, pcs.member].entries()) {
						const o = {
							...people[who],
							params: { id, character, pid: 'main', version: '1', token: inviteToken },
							url: `/?kind=gear&all=1&invite=${j ? inviteToken : ''}&character=${character}`
						};
						const result = await call(m[name], o).catch((e: unknown) => String(e));
						out[`${path} ${name} ${i} ${j}`] =
							result instanceof Response
								? [result.status, result.ok ? await result.text() : '']
								: JSON.parse(JSON.stringify(result ?? null));
					}
			}
		return out;
	}

	it.each(players)('through any page, list or live update: %s', async (who) => {
		const before = await everything(who, 'nobody');
		// Enough of the pages answered for this to say something.
		const open = Object.values(before).filter((x) => x && !(x as { error?: number }).error);
		expect(open.length).toBeGreaterThan(20);
		const id = await npc('Secret');
		await act('npcCopy', { characterId: id });
		await act('npcNumbers', { characterId: id, 'number:armor': '9' });
		const typed = { name: 'Secret', 'number:initiative': '9', 'number:physical': '10' };
		await act('npcQuick', typed);
		expect(await names()).toHaveLength(3);
		await act('damage', { characterId: id, track: 'physical', value: '2', from: '0' });
		await setTags(db, people.gm.user, id, ['villain']);
		const after = await everything(who, id);
		expect(after).toEqual(before);
		expect(JSON.stringify(after)).not.toContain('Secret');
	});

	it('and neither does an admin who has not asked for spoilers', async () => {
		await setSpoilers(db, people.admin.user, false);
		try {
			// How many characters use a ruleset has to be right for whoever deletes it.
			const answers = async (id: string) =>
				JSON.parse(JSON.stringify(await everything('admin', id)), (key, value: unknown) =>
					key === 'users' && !Array.isArray(value) ? null : value
				) as unknown;
			const before = await answers('nobody');
			const id = await npc('Secret');
			expect(await answers(id)).toEqual(before);

			const params = { id };
			for (const [name, a] of Object.entries(sheet.actions)) {
				const o = { ...people.admin, form: { characterId: id } };
				const result = await call(a, { ...o, params });
				expect([name, result]).toEqual([name, await call(a, { ...o, params: { id: 'nobody' } })]);
			}
			for (const name of Object.keys(page.actions).filter((k) => k.startsWith('npc'))) {
				const form = { characterId: id, name: 'New', rulesetId: core, buildMethod: 'Karma' };
				const files = file('New.chum5', chum5('New'));
				const result = await act(name, { ...form, files }, 'admin');
				expect([name, result]).toMatchObject([
					name,
					{ status: 400, data: { message: expect.stringContaining('spoilers') as unknown } }
				]);
			}
			expect(await names()).toEqual(['Secret']);

			// One that players know of is no secret, and neither is any once they ask.
			await act('npcShow', { characterId: id, shown: 'yes' });
			expect(await getCharacter(db, people.admin.user, id)).toBeDefined();
			await act('npcShow', { characterId: id, shown: 'no' });
			expect(await getCharacter(db, people.admin.user, id)).toBeUndefined();
			await setSpoilers(db, people.admin.user, true);
			expect(await getCharacter(db, people.admin.user, id)).toBeDefined();
		} finally {
			await setSpoilers(db, people.admin.user, true);
		}
	});

	it('or by trying something with its id', async () => {
		const id = await npc();
		const tries = async (who: Who, target: string) => {
			const o = { ...people[who], form: { characterId: target, shown: 'yes', version: '1' } };
			const out: unknown[] = [];
			for (const actions of [page.actions, home.actions, sheet.actions])
				for (const [name, a] of Object.entries(actions)) {
					const params = { id: actions === (sheet.actions as unknown) ? target : campaign };
					out.push([name, await call(a, { ...o, params })]);
				}
			return JSON.parse(JSON.stringify(out)) as unknown;
		};
		for (const who of players) expect(await tries(who, id)).toEqual(await tries(who, 'nobody'));
		expect(await names()).toEqual(['Ganger']);
	});

	it('because the GM lets it in by mistake', async () => {
		const id = await npc();
		const form = { characterId: id };
		expect(
			await call(home.actions.approve, { ...people.gm, params: { id: campaign }, form })
		).toMatchObject({ error: 404 });
		expect((await seen('member')).characters.map((c) => c.name)).toEqual(['Ace', 'Grit']);
	});
});

it('shows players the name and portrait only, until it is hidden again', async () => {
	const id = await npc();
	const image = (who: Who) =>
		call(portrait.GET, { ...people[who], params: { id: campaign, character: id } });
	const gone = { error: 404, message: 'Portrait not found' };
	for (const who of ['gm', 'admin'] as const) expect(await image(who)).toBeInstanceOf(Response);
	expect(await image('member')).toEqual(gone);
	expect((await seen('gm')).npcs).toEqual([]);
	const stamps = [await stamp(homeVersion.GET, 'member'), await stamp(version.GET, 'gm')];

	expect(await act('npcShow', { characterId: id, shown: 'yes' })).toMatchObject({
		done: expect.stringContaining('Players now see') as unknown
	});
	expect((await screen()).npcs).toMatchObject([{ id, shown: true }]);
	expect(await stamp(homeVersion.GET, 'member')).not.toBe(stamps[0]);
	expect(await stamp(version.GET, 'gm')).not.toBe(stamps[1]);
	for (const who of ['gm', 'admin', 'member', 'otherGm'] as const) {
		expect([who, (await seen(who)).npcs]).toEqual([who, [{ id, name: 'Ganger', portrait: true }]]);
		expect(await image(who)).toBeInstanceOf(Response);
	}
	// Those who do not play in it yet see no characters either.
	for (const who of ['requester', 'outsider'] as const) {
		expect([who, (await seen(who)).npcs]).toEqual([who, []]);
		expect(await image(who)).toEqual(gone);
	}
	expect(await getCharacter(db, people.member.user, id)).toBeUndefined();

	await act('npcShow', { characterId: id, shown: 'no' });
	expect(await stamp(homeVersion.GET, 'member')).toBe(stamps[0]);
	expect(await image('member')).toEqual(gone);
});

describe('the GM', () => {
	it('sees NPCs apart from the players’ characters, and changes their damage', async () => {
		const id = await npc();
		await act('damage', { characterId: id, track: 'physical', value: '3', from: '0' });
		for (const who of ['gm', 'admin'] as const) {
			const s = await screen(who);
			expect(s.characters.map((c) => c.name)).toEqual(['Ace', 'Grit']);
			expect(s.npcs).toMatchObject([
				{ name: 'Ganger', player: null, shown: false, physical: { filled: 3 }, wounds: -1 }
			]);
		}
		const opened = (who: Who) => call(sheet.load, { ...people[who], params: { id } });
		expect(await opened('gm')).toMatchObject({
			character: { campaign: { id: campaign, npc: true } },
			time: null
		});
		expect(await opened('member')).toMatchObject({ error: 404 });
	});

	it('builds a new one in the editor, on any ruleset', async () => {
		const other = (
			await createRuleset(db, {
				name: 'Other',
				basePackId: (await db.select().from(schema.dataPacks))[0].id
			})
		).id;
		await db
			.update(schema.campaigns)
			.set({ rulesetId: other })
			.where(eq(schema.campaigns.id, campaign));
		const form = { name: ' Boss ', rulesetId: core, buildMethod: 'Karma' };
		const { redirect } = (await act('npcNew', form)) as { redirect: string };
		const [{ id, career }] = (await screen()).npcs;
		expect([redirect, career]).toEqual([`/characters/${id}/build`, false]);
		expect(await getCharacter(db, people.gm.user, id)).toMatchObject({
			name: 'Boss',
			rulesetId: core
		});
		expect(await act('npcNew', { ...form, name: ' ' })).toMatchObject({ status: 400 });
		expect(await act('npcNew', { ...form, buildMethod: 'Magic' })).toMatchObject({ status: 400 });
		expect(await names()).toEqual(['Boss']);
	});

	it('adds several copies with damage of their own', async () => {
		const template = await seedCharacter(people.gm.user, core, 'Ganger');
		const copy = (characterId: string, copies: string, who: Who = 'gm') =>
			act('npcCopy', { characterId, copies }, who);
		expect(await copy(template, '3')).toEqual({ done: 'Added Ganger, Ganger 2, Ganger 3.' });
		const [first] = (await screen()).npcs;
		await act('damage', { characterId: first.id, track: 'stun', value: '4', from: '0' });
		// Another of the hurt one is fresh.
		expect(await act('npcCopy', { characterId: first.id })).toEqual({ done: 'Added Ganger 4.' });
		expect((await screen()).npcs.map((n) => n.stun.filled)).toEqual([4, 0, 0, 0]);
		// It goes by the same name after an edit, since the sheet has it too.
		const last = (await screen()).npcs[3];
		expect((await getCharacter(db, people.gm.user, last.id))!.doc).toMatchObject({
			identity: { name: 'Ganger 4' }
		});
		expect(await getCharacter(db, people.gm.user, template)).toMatchObject({ name: 'Ganger' });
		for (const copies of ['0', '11', '1.5', 'x'])
			expect(await copy(template, copies)).toMatchObject({ status: 400 });
		// A player's character is not the GM's to copy.
		expect(await copy(pcs.member, '1')).toMatchObject({ status: 400 });
	});

	it('can copy NPCs of their other campaigns, and own characters that play elsewhere', async () => {
		const id = await npc();
		const second = await createCampaign(db, people.gm.user, { ...settings, name: 'Boston' });
		const options = async () =>
			(await load()).npcOptions.sources.map((s) => [s.name, s.campaign] as const);
		expect(await options()).toEqual([['Offduty', null]]);
		campaign = second;
		expect(await options()).toEqual([
			['Ganger', 'Seattle'],
			['Offduty', null]
		]);
		expect(await act('npcCopy', { characterId: id })).toEqual({ done: 'Added Ganger.' });
	});

	it('gets the NPCs an admin adds', async () => {
		const template = await seedCharacter(people.admin.user, core, 'Dragon');
		await act('npcCopy', { characterId: template }, 'admin');
		const [{ id }] = (await screen()).npcs;
		expect(await getCharacter(db, { id: people.gm.user.id }, id)).toMatchObject({
			ownerId: people.gm.user.id
		});
	});

	it('removes one for good, or keeps its sheet', async () => {
		const [a, b] = [await npc('Ann'), await npc('Bob')];
		await act('npcRemove', { characterId: a, keep: 'no' });
		expect(await getCharacter(db, people.gm.user, a)).toBeUndefined();
		await act('npcRemove', { characterId: b, keep: 'yes' });
		expect(await getCharacter(db, people.gm.user, b)).toBeDefined();
		expect(await names()).toEqual([]);
		for (const [name, form] of [
			['npcRemove', { keep: 'no' }],
			['npcShow', { shown: 'yes' }]
		] as const) {
			expect(await act(name, { ...form, characterId: b })).toMatchObject({ status: 409 });
			// Nor does it work on a player's character.
			expect(await act(name, { ...form, characterId: pcs.member })).toMatchObject({ status: 409 });
		}
		expect(await getCharacter(db, people.member.user, pcs.member)).toBeDefined();
		expect(await auditActions()).toEqual(
			expect.arrayContaining(['campaign.npc.add', 'character.delete', 'campaign.leave'])
		);
	});

	it('is told which files could not be imported', async () => {
		const bad = file('bad.chum5', 'nonsense');
		expect(
			await act('npcImport', { rulesetId: core, files: [file('a.chum5', chum5('Ann')), bad] })
		).toMatchObject({
			done: 'Imported 1 NPC.',
			message: expect.stringContaining('bad.chum5') as unknown
		});
		expect(await act('npcImport', { rulesetId: core, files: bad })).toMatchObject({ status: 400 });
		expect(await act('npcImport', { rulesetId: core })).toMatchObject({ status: 400 });
		// A failure of the database itself is not shown: its message has the query in it.
		await expect(act('npcImport', { rulesetId: 'a\0b', files: bad })).rejects.toThrow();
		expect(await act('npcImport', { rulesetId: 'x', files: bad })).toMatchObject({
			data: { message: 'Pick a ruleset.' }
		});
		expect(await names()).toEqual(['Ann']);
	});

	it('cannot go past the limits', async () => {
		const id = await npc();
		const [row] = await db.select().from(schema.characters).where(eq(schema.characters.id, id));
		const extra = Array.from({ length: MAX_NPCS - 1 }, (_, i) => ({ ...row, id: `extra-${i}` }));
		await db.insert(schema.characters).values(extra);
		await db
			.insert(schema.campaignCharacters)
			.values(
				extra.map((c) => ({ characterId: c.id, campaignId: campaign, status: 'npc' as const }))
			);
		const full = { data: { message: `A campaign can have ${MAX_NPCS} NPCs. Remove some first.` } };
		expect(await act('npcCopy', { characterId: id })).toMatchObject(full);
		const files = file('a.chum5', chum5('Ann'));
		expect(await act('npcImport', { rulesetId: core, files })).toMatchObject(full);
		await db.delete(schema.characters).where(eq(schema.characters.id, 'extra-0'));
		env.STORAGE_QUOTA_MB = 0.000001;
		try {
			expect(await act('npcCopy', { characterId: id })).toMatchObject({
				data: { message: expect.stringContaining('storage is full') as unknown }
			});
		} finally {
			env.STORAGE_QUOTA_MB = 500;
		}
	});

	it('finds NPCs on the GM screen and not in the list of characters', async () => {
		const id = await npc();
		await setTags(db, people.gm.user, id, ['villain']);
		const listed = (await call(roster.load, people.gm)) as {
			characters: { name: string }[];
			npcCampaigns: unknown[];
		};
		expect(listed.characters.map((c) => c.name)).toEqual(['Offduty']);
		expect(listed.npcCampaigns).toEqual([{ id: campaign, name: 'Seattle', npcs: 1 }]);
		expect(await listTags(db, people.gm.user)).toEqual([]);
		const all = await listCharacters(db, people.admin.user, { allUsers: true });
		expect(all.some((c) => c.id === id)).toBe(true);
		// They stay with the GM when the campaign goes.
		await call(home.actions.delete, { ...people.gm, params: { id: campaign }, form: {} });
		expect((await listCharacters(db, people.gm.user)).map((c) => c.id)).toContain(id);
	});

	it('gives NPCs no pay, costs, training or awards', async () => {
		const id = await npc();
		expect(
			await act('award', { reason: 'Run', give: id, [`karma:${id}`]: '5', [`nuyen:${id}`]: '' })
		).toMatchObject({ status: 409 });
		await advance(db, storage, people.gm.user, campaign, 'month');
		const time = await campaignTime(db, storage, people.gm.user, campaign);
		expect(time.characters.map((c) => c.name)).toEqual(['Ace', 'Grit']);
		expect((await screen()).dues).toBe(0);
	});
});

describe('typed-in stats', () => {
	const ganger = {
		name: 'Ganger',
		'number:initiative': '9',
		'number:physical': '14',
		'number:armor': '12',
		'number:dodge': '8',
		'weapon:0:name': 'Ares Predator V',
		'weapon:0:dice': '10',
		'weapon:0:accuracy': '5',
		'weapon:0:damage': '8P',
		'weapon:0:ap': '-1',
		'weapon:0:notes': 'SA'
	};
	const pools = (n: GmScreen['npcs'][number]) =>
		Object.fromEntries(n.pools.map((p) => [p.name, p.dice]));

	it('are enough for an NPC, and several get damage of their own', async () => {
		expect(await act('npcQuick', { ...ganger, copies: '2' })).toEqual({
			done: 'Added Ganger, Ganger 2.'
		});
		const [first] = (await screen()).npcs;
		expect(first).toMatchObject({
			metatype: 'Typed-in stats',
			initiative: '9 + 1d6',
			armor: 12,
			physical: { filled: 0, boxes: 14, overflow: 0 },
			stun: { boxes: 0 },
			edge: { total: 0 }
		});
		// What was not typed is not known.
		expect(pools(first)).toMatchObject({ Dodge: 8, 'Damage resistance': null, Memory: null });
		// All 14 boxes count, although the empty sheet behind it has fewer.
		const hit = { characterId: first.id, track: 'physical', value: '13', from: '0' };
		expect(await act('damage', hit)).toEqual({ ok: true });
		const [hurt, other] = (await screen()).npcs;
		expect(hurt).toMatchObject({ physical: { filled: 13 }, wounds: -4, initiative: '5 + 1d6' });
		expect(pools(hurt)).toMatchObject({ Dodge: 4 });
		expect(other).toMatchObject({ physical: { filled: 0 }, wounds: 0 });
		// The dice to attack with, and why there are fewer. The empty sheet adds no weapons.
		expect(hurt).toMatchObject({
			weapons: [],
			typedWeapons: [
				{
					name: 'Ares Predator V',
					dice: 6,
					parts: [
						{ label: 'Typed-in dice', value: 10 },
						{ label: 'Wounds', value: -4 }
					],
					line: '6 dice, accuracy 5, 8P, AP -1, SA'
				}
			]
		});
		expect(await call(sheet.load, { ...people.gm, params: { id: first.id } })).toMatchObject({
			character: { typedNumbers: 'quick' },
			sheet: { derived: { armor: 12 } }
		});
	});

	it('leave the weapons of a full sheet beside those typed in, equipped ones first', async () => {
		const weapon = (n: number, name: string, equipped: string) =>
			`<weapon><guid>b0000000-0000-0000-0000-00000000000${n}</guid><name>${name}</name><category>Heavy Pistols</category><type>Ranged</type><equipped>${equipped}</equipped></weapon>`;
		const armed = chum5('Merc').replace(
			'</character>',
			`<weapons>${weapon(1, 'Spare', 'False')}${weapon(2, 'Sidearm', 'True')}</weapons></character>`
		);
		await act('npcImport', { rulesetId: core, files: file('Merc.chum5', armed) });
		const [{ id }] = (await screen()).npcs;
		await act('npcNumbers', { characterId: id, 'weapon:0:name': 'Bat', 'weapon:0:dice': '4' });
		const [merc] = (await screen()).npcs;
		expect(merc.typedWeapons).toMatchObject([{ name: 'Bat', dice: 4 }]);
		const own = merc.weapons.map((w) => w.name).filter((n) => n === 'Spare' || n === 'Sidearm');
		expect(own).toEqual(['Sidearm', 'Spare']);
		expect(merc.gremlins).toBe(0);
	});

	it('can follow from the attributes', async () => {
		const attributes = { BOD: 5, REA: 4, WIL: 3, LOG: 2, INT: 3, CHA: 1 };
		const fields = Object.fromEntries(
			Object.entries(attributes).map(([k, v]) => [`attribute:${k}`, String(v)])
		);
		await act('npcQuick', { name: 'Ork', ...fields, 'number:armor': '9', 'number:dice': '2' });
		const [ork] = (await screen()).npcs;
		expect(ork).toMatchObject({
			initiative: '7 + 2d6',
			physical: { boxes: 11, overflow: 5 },
			stun: { boxes: 10 }
		});
		expect(pools(ork)).toEqual({
			Dodge: 7,
			'Damage resistance': 14,
			Perception: null,
			Composure: 4,
			'Judge intentions': 4,
			Memory: 5
		});
	});

	it('are checked', async () => {
		const message = async (form: Record<string, string>) =>
			((await act('npcQuick', { ...ganger, ...form })) as { data?: { message: string } }).data
				?.message;
		expect(await message({ name: ' ' })).toMatch(/a name/);
		expect(await message({ copies: '11' })).toMatch(/1 to 10/);
		expect(await message({ 'number:initiative': '' })).toMatch(/Type an initiative/);
		expect(await message({ 'number:physical': '' })).toMatch(/physical boxes/);
		expect(await message({ 'number:dice': '6' })).toMatch(/from 1 to 5/);
		expect(await message({ 'attribute:BOD': '1.5' })).toMatch(/BOD is a whole number/);
		expect(await message({ 'weapon:0:name': '' })).toMatch(/each weapon a name/);
		expect(await message({ 'weapon:0:dice': 'x' })).toMatch(/Dice of a weapon/);
		expect(await names()).toEqual([]);
	});

	it('replace those of a full sheet until they are emptied again', async () => {
		const id = await npc();
		const [before] = (await screen()).npcs;
		const shown = await stamp(version.GET, 'gm');
		const type = (form: Record<string, string>, who: Who = 'gm') =>
			act('npcNumbers', { characterId: id, ...form }, who);
		await type({ 'number:armor': '15', 'number:edge': '4', 'number:initiative': '20' });
		const [typed] = (await screen()).npcs;
		expect(await stamp(version.GET, 'gm')).not.toBe(shown);
		expect(typed).toMatchObject({
			metatype: 'Human',
			armor: 15,
			initiative: '20 + 1d6',
			edge: { total: 4 },
			physical: before.physical
		});
		expect(pools(typed)).toEqual({
			...pools(before),
			'Damage resistance': pools(before)['Damage resistance']! + 15 - before.armor
		});
		// A copy has them too.
		await act('npcCopy', { characterId: id });
		expect((await screen()).npcs[1]).toMatchObject({ armor: 15 });
		await type({});
		expect((await screen()).npcs[0]).toEqual(before);

		await type({ 'number:armor': '15' });
		await act('npcRemove', { characterId: id, keep: 'yes' });
		expect(await getCharacter(db, people.gm.user, id)).toMatchObject({ npcStats: null });
	});

	it('cannot be played, and stay with an NPC that is kept', async () => {
		await act('npcQuick', ganger);
		const [{ id }] = (await screen()).npcs;
		await call(home.actions.delete, { ...people.gm, params: { id: campaign }, form: {} });
		expect(await getCharacter(db, people.gm.user, id)).toMatchObject({
			npcStats: { quick: true }
		});
		expect((await charactersToJoin(db, people.gm.user)).map((c) => c.id)).not.toContain(id);
		await expect(
			joinCampaign(db, storage, people.gm.user, elsewhere, { characterId: id })
		).rejects.toThrow(/can only be an NPC/);
		campaign = await createCampaign(db, people.gm.user, { ...settings, name: 'Next' });
		await act('npcCopy', { characterId: id });
		expect((await screen()).npcs).toMatchObject([{ name: 'Ganger', armor: 12 }]);
	});

	it('are the GM’s to type, for NPCs only', async () => {
		const id = await npc();
		const form = { characterId: id, 'number:armor': '50' };
		for (const who of players) {
			expect(await act('npcNumbers', form, who)).toMatchObject({ error: 404 });
			expect(await act('npcQuick', ganger, who)).toMatchObject({ error: 404 });
		}
		expect(await act('npcNumbers', { ...form, characterId: pcs.member })).toMatchObject({
			status: 409
		});
	});
});

it('numbers copies with the first names that are free', () => {
	expect(npcNames('Ganger', [], 2)).toEqual(['Ganger', 'Ganger 2']);
	expect(npcNames('Ganger 2', ['Ganger', 'Ganger 3'], 2)).toEqual(['Ganger 2', 'Ganger 4']);
	expect(npcNames('Unit 7', [], 2)).toEqual(['Unit 7', 'Unit 8']);
});
