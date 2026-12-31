// SPDX-License-Identifier: GPL-3.0-or-later
// The GM screen: what a GM needs of every character in a campaign during play, on one page.
import { and, asc, eq, ne } from 'drizzle-orm';
import {
	gremlinsRating,
	parseCharacter,
	runsBabyMonitor,
	type Formula,
	type Formulas,
	type Sheet,
	type TestPenalty
} from '@chummer/engine';
import { sheetAttack, typedAttack, type Attack } from '#lib/rules/attack.ts';
import { npcNumbers, type NpcStats } from '#lib/rules/npc-stats.ts';
import { situational } from '#lib/rules/quality-penalties.ts';
import { campaignFor } from './campaign-access.ts';
import {
	combatStamp,
	combatView,
	fightNumbers,
	type CombatView,
	type FightNumbers
} from './campaign-combat.ts';
import { gmTasks } from './campaign-time.ts';
import { logBroken, type Viewer } from './characters.ts';
import * as schema from './db/schema.ts';
import type { PackStorage } from './rules/storage.ts';
import { edgeOf, rulesFor, sheetFor } from './sheets.ts';
import { seesHidden } from './spoilers.ts';
import type { AppDb } from './users.ts';

const { campaignCharacters: members, characters } = schema;

export interface GmCharacter {
	id: string;
	name: string;
	metatype: string;
	player: string | null;
	portrait: boolean;
	career: boolean;
	/** Whether its ruleset still exists; without one most numbers are missing. */
	hasRuleset: boolean;
	/** Nuyen missing for lifestyles, and karma for training that is done. */
	shortNuyen: number;
	shortKarma: number;
	/** Boxes filled, how many there are, and for physical damage the overflow after them. */
	physical: { filled: number; boxes: number; overflow: number };
	stun: { filled: number; boxes: number };
	edge: { spent: number; total: number };
	/** The Overwatch Score, for one who can act in the Matrix. Null when the viewer should not see it. */
	overwatch: number | null;
	/** Dice lost to wounds and to sustaining, already taken off the pools. */
	wounds: number;
	sustaining: number;
	/** Dice lost on some tests only, such as in withdrawal; also taken off. */
	penalties: TestPenalty[];
	armor: number;
	/** Such as "9 + 1d6". */
	initiative: string;
	/** For those who can project. */
	astral: string | null;
	/** The same ones in the same order for everyone; null for what the ruleset lacks. */
	pools: { name: string; dice: number | null; formulas?: Formula[] }[];
	/** How the numbers above are worked out. */
	formulas: Pick<Formulas, 'initiative' | 'astralInitiative' | 'armor'>;
	/** What it can attack with: weapons the GM typed, and those on the sheet with equipped ones first. */
	typedWeapons: Attack[];
	weapons: Attack[];
	/** The rating of the Gremlins quality, which the dice roller counts. */
	gremlins: number;
	/** Those that can cost dice, which the dice roller offers. */
	qualities: ReturnType<typeof situational>;
	/** What the initiative tracker needs. */
	fight: FightNumbers;
}

/** One of the GM's own, which players do not know of unless it is shown to them. */
export interface GmNpc extends GmCharacter {
	/** Whether players see its name and portrait. */
	shown: boolean;
	/** The numbers the GM typed for it. */
	stats: NpcStats | null;
}

export interface GmScreen {
	id: string;
	name: string;
	/** The day it is in the campaign. */
	today: string;
	/** Requests to join waiting for an answer. */
	waiting: number;
	/** Characters with pay, costs or training that nobody has dealt with yet. */
	dues: number;
	stamp: string;
	/** The players' characters. */
	characters: GmCharacter[];
	npcs: GmNpc[];
	/** Those whose numbers could not be worked out. They do not stop the others from showing. */
	broken: { id: string; name: string; npc: boolean }[];
	/**
	 * Whether NPCs and the fight are left out, for an admin who has not asked for spoilers. Nothing
	 * then says whether there are any.
	 */
	spoilerFree: boolean;
	/** The fight that is on. */
	combat: CombatView | null;
}

/** The campaign, if the viewer is its GM or an admin. */
async function run(db: AppDb, viewer: Viewer, id: string) {
	const c = await campaignFor(db, viewer, id);
	return c?.manages ? c : undefined;
}

/** Who is on the screen: everyone in the campaign, or all but the NPCs. */
const listed = (id: string, all: boolean) =>
	and(eq(members.campaignId, id), all ? undefined : ne(members.status, 'npc'));

const stampOf = (
	today: string,
	combat: string,
	rows: {
		id: string;
		version: number;
		status: string;
		shown: boolean;
		revision: number;
		overwatch: number;
	}[]
) =>
	[
		today,
		combat,
		...rows
			.map((r) => [r.id, r.version, r.status, r.shown, r.revision, r.overwatch].join(':'))
			.sort()
	].join(' ');

/** Changes whenever the screen would, or what waits to be paid. Undefined for those who may not see it. */
export async function gmStamp(db: AppDb, viewer: Viewer, id: string): Promise<string | undefined> {
	const campaign = await run(db, viewer, id);
	if (!campaign) return undefined;
	const all = await seesHidden(db, viewer, campaign);
	const rows = await db
		.select({
			id: characters.id,
			version: characters.version,
			status: members.status,
			shown: members.shown,
			revision: members.revision,
			overwatch: characters.overwatch
		})
		.from(members)
		.innerJoin(characters, eq(characters.id, members.characterId))
		.where(listed(id, all));
	return stampOf(campaign.today, all ? await combatStamp(db, id) : '', rows);
}

/** Everything on the screen, or undefined for those who may not see it. */
export async function gmScreen(
	db: AppDb,
	storage: PackStorage,
	viewer: Viewer,
	id: string
): Promise<GmScreen | undefined> {
	const campaign = await run(db, viewer, id);
	if (!campaign) return undefined;
	const all = await seesHidden(db, viewer, campaign);
	const joined = await db
		.select({
			id: characters.id,
			version: characters.version,
			status: members.status,
			shown: members.shown,
			revision: members.revision,
			overwatch: characters.overwatch,
			owedPay: members.owedPay,
			lifestyles: members.lifestyles,
			settled: members.settled,
			training: members.training,
			busy: members.busy,
			awards: members.awards,
			player: schema.user.username,
			portraitId: schema.characterPortraits.id
		})
		.from(members)
		.innerJoin(characters, eq(characters.id, members.characterId))
		.leftJoin(schema.user, eq(schema.user.id, characters.ownerId))
		.leftJoin(
			schema.characterPortraits,
			and(
				eq(schema.characterPortraits.characterId, characters.id),
				eq(schema.characterPortraits.main, true)
			)
		)
		.where(listed(id, all))
		.orderBy(asc(characters.name), asc(characters.id));
	// Before the fight and the sheets are read, for the same reason as below.
	const fightStamp = all ? await combatStamp(db, id) : '';
	const list: GmCharacter[] = [];
	const npcs: GmNpc[] = [];
	const broken: (GmScreen['broken'][number] & { shown?: boolean })[] = [];
	let dues = 0;
	for (const m of joined) {
		if (m.status === 'pending') continue;
		const npc = m.status === 'npc';
		const [row] = await db.select().from(characters).where(eq(characters.id, m.id));
		if (!row) continue;
		// If it was saved since, the older stamp makes the page look again.
		const stats = row.npcStats;
		let numbers: ReturnType<typeof inPlay>;
		let overwatch: number | null = null;
		let short = { shortNuyen: 0, shortKarma: 0 };
		try {
			const sheet = await sheetFor(db, storage, row);
			numbers = inPlay(sheet, stats);
			if (sheet.matrix.persona && (all || runsBabyMonitor(parseCharacter(row.doc))))
				overwatch = row.overwatch;
			if (!npc && row.career && row.rulesetId) {
				const rules = await rulesFor(db, storage, row);
				const doc = parseCharacter(row.doc);
				const { waits, ...missing } = gmTasks(doc, rules, m, campaign);
				if (waits) dues++;
				short = missing;
			}
		} catch (e) {
			logBroken(row.id, e);
			broken.push({ id: row.id, name: row.name, npc, ...(npc ? { shown: m.shown } : {}) });
			continue;
		}
		const entry: GmCharacter = {
			id: row.id,
			name: row.name,
			metatype: stats?.quick ? 'Typed-in stats' : row.metatype,
			player: npc ? null : m.player,
			portrait: !!m.portraitId,
			// A quick one has nothing left to create.
			career: row.career || !!stats?.quick,
			hasRuleset: !!row.rulesetId,
			...short,
			overwatch,
			...numbers
		};
		if (npc) npcs.push({ ...entry, shown: m.shown, stats });
		else list.push(entry);
	}
	return {
		id: campaign.id,
		name: campaign.name,
		today: campaign.today,
		waiting: joined.filter((m) => m.status === 'pending').length,
		dues,
		stamp: stampOf(campaign.today, fightStamp, joined),
		characters: list,
		npcs,
		broken: broken.map(({ id, name, npc }) => ({ id, name, npc })),
		spoilerFree: !all,
		combat: all ? await combatView(db, id, [...list, ...npcs, ...broken]) : null
	};
}

/** What of a sheet the GM screen shows. */
function inPlay(sheet: Sheet, stats: NpcStats | null) {
	const d = sheet.derived;
	const f = sheet.formulas;
	const fight = fightNumbers(sheet, stats);
	const { astral } = fight.modes;
	const perception = sheet.skills.find((s) => s.name === 'Perception');
	const known = stats?.quick ? npcNumbers(stats) : undefined;
	const penalties = { wounds: d.woundModifier, sustaining: sheet.sustainingPenalty };
	const willpower = stats?.quick
		? stats.attributes.WIL
		: sheet.attributes.find((a) => a.abbrev === 'WIL')?.totalValue;
	/** A quick NPC has only the pools that were typed or follow from its attributes. */
	const pool = (key: keyof NpcStats['numbers'], dice: number | null) =>
		known && known[key] === undefined ? null : dice;
	return {
		physical: {
			filled: sheet.condition.physical,
			boxes: d.physicalCM,
			overflow: d.cmOverflow
		},
		stun: { filled: sheet.condition.stun, boxes: d.stunCM },
		edge: { spent: sheet.condition.edge, total: edgeOf(sheet) },
		wounds: d.woundModifier,
		sustaining: sheet.sustainingPenalty,
		penalties: sheet.testPenalties,
		armor: d.armor,
		initiative: `${d.initiativeValue} + ${d.initiativeDice}d6`,
		astral: astral ? `${astral.value} + ${astral.dice}d6` : null,
		pools: [
			{ name: 'Dodge', dice: pool('dodge', d.dodge), formulas: f.dodge },
			{
				name: 'Damage resistance',
				dice: pool('damageResistance', d.damageResistance),
				formulas: f.damageResistance
			},
			{
				name: 'Perception',
				dice: pool('perception', perception ? Math.max(0, perception.pool) : null),
				formulas: perception && [{ parts: perception.breakdown, total: perception.pool }]
			},
			{ name: 'Composure', dice: pool('composure', d.composure), formulas: f.composure },
			{
				name: 'Judge intentions',
				dice: pool('judgeIntentions', d.judgeIntentions),
				formulas: f.judgeIntentions
			},
			{ name: 'Memory', dice: pool('memory', d.memory), formulas: f.memory }
		],
		formulas: {
			initiative: f.initiative,
			astralInitiative: f.astralInitiative,
			armor: f.armor
		},
		typedWeapons: (stats?.weapons ?? []).map((w) => typedAttack(w, penalties, willpower)),
		// The sheet behind a quick NPC is empty: its only weapon would be bare hands without dice.
		weapons: stats?.quick
			? []
			: [...sheet.weapons]
					.sort((a, b) => Number(b.equipped) - Number(a.equipped))
					.map((w) => sheetAttack(w, penalties, willpower)),
		gremlins: gremlinsRating(sheet),
		qualities: situational(sheet.qualities),
		fight
	};
}
