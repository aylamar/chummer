// SPDX-License-Identifier: GPL-3.0-or-later
// Application tables. Better Auth tables live in auth.schema.ts.
import {
	boolean,
	customType,
	date,
	index,
	integer,
	jsonb,
	pgTable,
	primaryKey,
	serial,
	text,
	timestamp,
	uniqueIndex,
	type AnyPgColumn
} from 'drizzle-orm/pg-core';
import type { AddictionState } from '../../rules/addictions.ts';
import type { WaitingAward } from '../../rules/awards.ts';
import type { CombatUndo, Mode, Seen } from '../../rules/initiative.ts';
import type { NpcStats } from '../../rules/npc-stats.ts';
import type { RecoveryState } from '../../rules/recovery.ts';
import type { Raise, TrainingItem } from '../../rules/training.ts';
import { user } from './auth.schema';
import type { Choices } from '../../settings.ts';
import type { Theme } from '../../theme.ts';

/** Small key/value store for instance-wide settings, such as first-run state. */
export const appSettings = pgTable('app_settings', {
	key: text('key').primaryKey(),
	value: jsonb('value').notNull(),
	updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
});

/** Sign-up invitations, used when REGISTRATION=invite. */
export const invites = pgTable('invites', {
	token: text('token').primaryKey(),
	createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
	note: text('note'),
	createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
	expiresAt: timestamp('expires_at', { withTimezone: true }),
	usedBy: text('used_by').references(() => user.id, { onDelete: 'set null' }),
	usedAt: timestamp('used_at', { withTimezone: true })
});

/** Admin actions, imports and other events worth keeping a record of. */
export const auditLog = pgTable(
	'audit_log',
	{
		id: serial('id').primaryKey(),
		at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
		actorId: text('actor_id').references(() => user.id, { onDelete: 'set null' }),
		action: text('action').notNull(),
		targetType: text('target_type'),
		targetId: text('target_id'),
		details: jsonb('details')
	},
	(t) => [index('audit_log_at_idx').on(t.at)]
);

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => 'bytea' });

/** Uploaded rules data: Chummer's base data/ folder or a custom data folder. */
export const dataPacks = pgTable('data_packs', {
	id: text('id').primaryKey(),
	/** 'base' or 'custom'. */
	kind: text('kind').notNull(),
	name: text('name').notNull(),
	manifestGuid: text('manifest_guid'),
	version: text('version'),
	description: text('description'),
	authors: jsonb('authors').$type<string[]>().notNull().default([]),
	/** SHA-256 of the pack's files, to spot duplicate uploads. */
	hash: text('hash').notNull(),
	fileCount: integer('file_count').notNull(),
	/** Folder under DATA_DIR holding the raw files. */
	path: text('path').notNull(),
	uploadedBy: text('uploaded_by').references(() => user.id, { onDelete: 'set null' }),
	uploadedAt: timestamp('uploaded_at', { withTimezone: true }).notNull().defaultNow()
});

/** A base pack plus ordered custom packs, books and options that characters are built with. */
export const rulesets = pgTable('rulesets', {
	id: text('id').primaryKey(),
	name: text('name').notNull(),
	description: text('description'),
	basePackId: text('base_pack_id')
		.notNull()
		.references(() => dataPacks.id, { onDelete: 'restrict' }),
	customPackIds: jsonb('custom_pack_ids').$type<string[]>().notNull().default([]),
	/** Book codes; empty means every book. */
	enabledBooks: jsonb('enabled_books').$type<string[]>().notNull().default([]),
	options: jsonb('options').$type<Record<string, unknown>>().notNull().default({}),
	defaultBuildMethod: text('default_build_method').notNull().default('Priority'),
	isDefault: boolean('is_default').notNull().default(false),
	/** Hash of the last successful compile, pointing at compiled_rulesets. */
	compiledHash: text('compiled_hash'),
	createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
	updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
});

/** Compiled bundles, keyed by a hash of everything that went into them. */
export const compiledRulesets = pgTable('compiled_rulesets', {
	hash: text('hash').primaryKey(),
	/** Gzipped JSON RulesBundle, served as-is. */
	bundleGz: bytea('bundle_gz').notNull(),
	bundleBytes: integer('bundle_bytes').notNull(),
	report: jsonb('report').notNull(),
	createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
});

/**
 * Characters. The document stores choices only; the engine recomputes every total. The columns
 * beside it are copies for listing and searching.
 */
export const characters = pgTable(
	'characters',
	{
		id: text('id').primaryKey(),
		ownerId: text('owner_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		rulesetId: text('ruleset_id').references(() => rulesets.id, { onDelete: 'set null' }),
		name: text('name').notNull(),
		metatype: text('metatype').notNull(),
		buildMethod: text('build_method').notNull(),
		career: boolean('career').notNull().default(false),
		/** The owner's labels for sorting the roster, e.g. "Seattle campaign". */
		tags: jsonb('tags').$type<string[]>().notNull().default([]),
		doc: jsonb('doc').notNull(),
		/** For an NPC: numbers the GM typed, which count instead of the sheet's. */
		npcStats: jsonb('npc_stats').$type<NpcStats>(),
		/**
		 * How close Grid Overwatch is to finding it in the Matrix. Kept out of `doc`, whose history,
		 * exports and editors would tell the player what only the GM should know (see overwatch.ts).
		 */
		overwatch: integer('overwatch').notNull().default(0),
		schemaVersion: integer('schema_version').notNull(),
		/** Raised on every save, for optimistic locking. */
		version: integer('version').notNull().default(1),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		index('characters_owner_idx').on(t.ownerId),
		index('characters_updated_idx').on(t.updatedAt)
	]
);

/**
 * The history of a character: one row for each save, with the whole document as that save left it,
 * so that any row can be restored without the others.
 */
export const characterVersions = pgTable(
	'character_versions',
	{
		id: serial('id').primaryKey(),
		characterId: text('character_id')
			.notNull()
			.references(() => characters.id, { onDelete: 'cascade' }),
		/** characters.version as of this save. Numbers may be missing, but never go back. */
		version: integer('version').notNull(),
		savedAt: timestamp('saved_at', { withTimezone: true }).notNull().defaultNow(),
		actorId: text('actor_id').references(() => user.id, { onDelete: 'set null' }),
		/** A VersionKind of history.ts. */
		kind: text('kind').notNull(),
		/** What the save did, e.g. "Raised Agility for 20 karma." */
		summary: text('summary').notNull(),
		/** For a restore: when the version it went back to was saved. */
		restoredFrom: timestamp('restored_from', { withTimezone: true }),
		/** The document's item links belong to a ruleset, so a restore puts back both. */
		rulesetId: text('ruleset_id').references(() => rulesets.id, { onDelete: 'set null' }),
		/** Gzipped JSON of the document. */
		docGz: bytea('doc_gz').notNull()
	},
	(t) => [uniqueIndex('character_versions_version_idx').on(t.characterId, t.version)]
);

/** The original file of an imported character and its import report, kept for a future exporter. */
export const characterImports = pgTable('character_imports', {
	id: text('id').primaryKey(),
	characterId: text('character_id')
		.notNull()
		.references(() => characters.id, { onDelete: 'cascade' }),
	fileName: text('file_name').notNull(),
	file: bytea('file').notNull(),
	appVersion: text('app_version'),
	report: jsonb('report').notNull(),
	/** Improvements Chummer saved, kept as the record of truth until the engine covers every bonus. */
	savedImprovements: jsonb('saved_improvements').notNull(),
	importedAt: timestamp('imported_at', { withTimezone: true }).notNull().defaultNow()
});

/** Portraits (Chummer's mugshots): images of a character, one of them the main one. */
export const characterPortraits = pgTable(
	'character_portraits',
	{
		id: text('id').primaryKey(),
		characterId: text('character_id')
			.notNull()
			.references(() => characters.id, { onDelete: 'cascade' }),
		/** Order among the character's portraits, from 0. */
		position: integer('position').notNull(),
		main: boolean('main').notNull().default(false),
		/** image/png, image/jpeg, image/gif or image/webp, from the file's own bytes. */
		mime: text('mime').notNull(),
		data: bytea('data').notNull(),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [index('character_portraits_character_idx').on(t.characterId)]
);

/**
 * Read-only share links. Anyone with the token can view the sheet without logging in; the owner
 * revokes a link by deleting it.
 */
export const characterShares = pgTable(
	'character_shares',
	{
		id: text('id').primaryKey(),
		characterId: text('character_id')
			.notNull()
			.references(() => characters.id, { onDelete: 'cascade' }),
		token: text('token').notNull().unique(),
		createdBy: text('created_by')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [index('character_shares_character_idx').on(t.characterId)]
);

/**
 * Descriptions people write for records of the rules data, shared by everyone on the server. They
 * belong to the record, not to a ruleset, so every ruleset with the record shows them.
 */
export const recordDescriptions = pgTable(
	'record_descriptions',
	{
		/** The data file, e.g. "bioware.xml": record ids alone repeat between files. */
		file: text('file').notNull(),
		/** The record's GUID in lower case. */
		recordId: text('record_id').notNull(),
		/** The record's name when it was described, for the audit log and later lists. */
		name: text('name').notNull(),
		text: text('text').notNull(),
		/** Raised on every save, for optimistic locking. */
		version: integer('version').notNull().default(1),
		updatedBy: text('updated_by').references(() => user.id, { onDelete: 'set null' }),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [primaryKey({ columns: [t.file, t.recordId] })]
);

/** A game that characters join. Its GM may open and edit every character in it. */
export const campaigns = pgTable(
	'campaigns',
	{
		id: text('id').primaryKey(),
		gmId: text('gm_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		/** Shown to everyone who can see the campaign, before they join too. */
		description: text('description').notNull().default(''),
		/** 'public': listed for everyone with an account. 'private': only the invite link leads to it. */
		visibility: text('visibility').notNull().default('private'),
		/** The ruleset every character in the campaign has to use; null for any. */
		rulesetId: text('ruleset_id').references(() => rulesets.id, { onDelete: 'set null' }),
		/** Whoever has the link may join without asking. */
		inviteToken: text('invite_token').notNull().unique(),
		/** In-game days: when it starts, and which one it is now. */
		startDate: date('start_date', { mode: 'string' }).notNull().default('2077-05-01'),
		today: date('today', { mode: 'string' }).notNull().default('2077-05-01'),
		/** What day jobs pay and fame multiplies it by (PayRates); null for the usual rates. */
		pay: jsonb('pay'),
		/** Whether advancement takes time (TrainingMode): 'one' thing at once, 'several', or 'off'. */
		training: text('training').notNull().default('one'),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [index('campaigns_gm_idx').on(t.gmId)]
);

/** Characters in campaigns, requests to join, and the GM's NPCs. The key keeps a character to one at a time. */
export const campaignCharacters = pgTable(
	'campaign_characters',
	{
		characterId: text('character_id')
			.primaryKey()
			.references(() => characters.id, { onDelete: 'cascade' }),
		campaignId: text('campaign_id')
			.notNull()
			.references(() => campaigns.id, { onDelete: 'cascade' }),
		/**
		 * 'pending' until the GM lets it in, then 'member'. 'npc' is one of the GM's own, which players
		 * must not find out about: whatever asks for members leaves it out.
		 */
		status: text('status').notNull(),
		/** For an NPC: whether players see its name and portrait. */
		shown: boolean('shown').notNull().default(false),
		/** The locked ruleset the player agreed to switch to when they asked to join. */
		agreedRulesetId: text('agreed_ruleset_id'),
		/** The in-game day up to which passing time has been counted; null before the first time. */
		settled: date('settled', { mode: 'string' }),
		/** Months, as YYYY-MM, whose day-job pay waits to be confirmed. */
		owedPay: jsonb('owed_pay').$type<string[]>().notNull().default([]),
		/** By lifestyle id: until when it was paid, at how many months paid on the character. */
		lifestyles: jsonb('lifestyles')
			.$type<Record<string, { until: string; months: number }>>()
			.notNull()
			.default({}),
		/** What the character is training, in the order it is worked on. */
		training: jsonb('training').$type<TrainingItem[]>().notNull().default([]),
		/** Days to come, as YYYY-MM-DD, on which the character does not train. */
		busy: jsonb('busy').$type<string[]>().notNull().default([]),
		/** What it began to raise in the current downtime, for the limits on that. */
		raised: jsonb('raised').$type<Raise[]>().notNull().default([]),
		/** Karma and nuyen from the GM that a restore took back, waiting to be confirmed again. */
		awards: jsonb('awards').$type<WaitingAward[]>().notNull().default([]),
		/** Its cravings and the drugs it takes, by in-game day (rules/addictions.ts). */
		addictions: jsonb('addictions')
			.$type<AddictionState>()
			.notNull()
			.default({ cravings: {}, drugs: [] }),
		/** The rest it takes to heal, and how it slept with Insomnia (rules/recovery.ts). */
		recovery: jsonb('recovery')
			.$type<RecoveryState>()
			.notNull()
			.default({ rest: null, care: null, nights: [] }),
		/** Counts changes to the columns above, for pages that watch for changes. */
		revision: integer('revision').notNull().default(0),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [index('campaign_characters_campaign_idx').on(t.campaignId)]
);

/**
 * What a campaign booked on a character in one save, and when an earlier version was restored. With
 * both it is known what a restore took back (campaign-catchup.ts). Gone when the character leaves.
 */
export const campaignBookings = pgTable(
	'campaign_bookings',
	{
		characterId: text('character_id')
			.notNull()
			.references(() => campaignCharacters.characterId, { onDelete: 'cascade' }),
		/** The character's version that the save made. */
		version: integer('version').notNull(),
		/** The version that was put back, when the save restored one. */
		restored: integer('restored'),
		/** Months, as YYYY-MM, whose day-job pay was booked. */
		pay: jsonb('pay').$type<string[]>().notNull(),
		training: jsonb('training').$type<TrainingItem[]>().notNull(),
		awards: jsonb('awards').$type<WaitingAward[]>().notNull()
	},
	(t) => [primaryKey({ columns: [t.characterId, t.version] })]
);

/**
 * The events that the GM and players put on a campaign's calendar, and the GM's notes about the
 * campaign in general, which have no date.
 */
export const campaignNotes = pgTable(
	'campaign_notes',
	{
		id: text('id').primaryKey(),
		campaignId: text('campaign_id')
			.notNull()
			.references(() => campaigns.id, { onDelete: 'cascade' }),
		/** The day of an event, or its first; null for a note about the campaign in general. */
		date: date('date', { mode: 'string' }),
		/** The last day of an event over several days; null for one day. */
		endDate: date('end_date', { mode: 'string' }),
		/** When an event starts, as HH:MM; null for all day. */
		time: text('time'),
		title: text('title').notNull(),
		body: text('body').notNull().default(''),
		/** Who made it. Someone who has left the campaign keeps it, but nobody sees it meanwhile. */
		ownerId: text('owner_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		/** Whether everyone in the campaign sees it. */
		shared: boolean('shared').notNull().default(false),
		/** Who else sees it: ids of characters, for their players, and 'gm'. */
		sharedWith: jsonb('shared_with').$type<string[]>().notNull().default([]),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [index('campaign_notes_campaign_idx').on(t.campaignId, t.date)]
);

/** When the group of a campaign meets to play, in the real world. */
export const campaignSessions = pgTable(
	'campaign_sessions',
	{
		id: text('id').primaryKey(),
		campaignId: text('campaign_id')
			.notNull()
			.references(() => campaigns.id, { onDelete: 'cascade' }),
		startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
		/** Such as where they meet. */
		details: text('details').notNull().default(''),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [index('campaign_sessions_campaign_idx').on(t.campaignId, t.startsAt)]
);

/**
 * People that the characters of a campaign may know, kept by its GM. Characters that have one on their
 * sheet hold a copy, with a loyalty of their own, which follows the changes here (campaign-contacts.ts).
 */
export const campaignContacts = pgTable(
	'campaign_contacts',
	{
		id: text('id').primaryKey(),
		campaignId: text('campaign_id')
			.notNull()
			.references(() => campaigns.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		role: text('role').notNull().default(''),
		location: text('location').notNull().default(''),
		connection: integer('connection').notNull().default(1),
		/** A group instead of one person. */
		isGroup: boolean('is_group').notNull().default(false),
		/** For the players. */
		about: text('about').notNull().default(''),
		/** For the GM alone. */
		gmNotes: text('gm_notes').notNull().default(''),
		/** Whether every player in the campaign sees it. Those who have it on their sheet always do. */
		shown: boolean('shown').notNull().default(true),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [index('campaign_contacts_campaign_idx').on(t.campaignId)]
);

/** A fight that the GM keeps the turn order of; a campaign has one at a time. Gone once it ends. */
export const campaignCombats = pgTable('campaign_combats', {
	id: text('id').primaryKey(),
	campaignId: text('campaign_id')
		.notNull()
		.unique()
		.references(() => campaigns.id, { onDelete: 'cascade' }),
	turn: integer('turn').notNull().default(1),
	/** The initiative pass; 0 while initiative is being rolled. */
	pass: integer('pass').notNull().default(0),
	/** The id of the fighter whose go it is. It may be gone. */
	acting: text('acting'),
	/**
	 * The latest moment that players could see, for while a fighter they do not know of acts. Null
	 * before the first.
	 */
	seen: jsonb('seen').$type<Seen>(),
	/** What the latest steps changed, to go back. */
	undo: jsonb('undo').$type<CombatUndo[]>().notNull().default([]),
	/** Counts changes to the fight, for pages that watch for changes. */
	revision: integer('revision').notNull().default(0),
	createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
});

/** Who is in a fight: a character of the campaign, or one with only a name and an initiative. */
export const campaignFighters = pgTable(
	'campaign_fighters',
	{
		id: text('id').primaryKey(),
		combatId: text('combat_id')
			.notNull()
			.references(() => campaignCombats.id, { onDelete: 'cascade' }),
		/** Out of the fight when it leaves the campaign. */
		characterId: text('character_id')
			.unique()
			.references(() => campaignCharacters.characterId, { onDelete: 'cascade' }),
		/** For those without a character: their name, initiative and initiative dice. */
		name: text('name'),
		value: integer('value').notNull().default(0),
		dice: integer('dice').notNull().default(1),
		/** Whether players see them. For an NPC of the campaign, `shown` there counts. */
		shown: boolean('shown').notNull().default(false),
		/** Which initiative they use (Mode). */
		mode: text('mode').$type<Mode>().notNull().default('physical'),
		/** Null until it is rolled for this turn. */
		score: integer('score'),
		/**
		 * The initiative on the sheet that the score was made with. What it has changed by since, such
		 * as from wounds, comes on top of the score. 0 until the first roll of the fight.
		 */
		base: integer('base').notNull().default(0),
		acted: boolean('acted').notNull().default(false),
		seized: boolean('seized').notNull().default(false),
		/** A random number that settles ties. */
		toss: integer('toss').notNull()
	},
	(t) => [index('campaign_fighters_combat_idx').on(t.combatId)]
);

/** The character and campaign opened last, by id, and the address of the last page. */
export interface Visited {
	character?: string;
	campaign?: string;
	page?: string;
}

/** What a user has set for themselves. Without a row, everything is at its default. */
export const userSettings = pgTable('user_settings', {
	userId: text('user_id')
		.primaryKey()
		.references(() => user.id, { onDelete: 'cascade' }),
	/** For an admin: see what other GMs hide from their players, instead of what players see. */
	spoilers: boolean('spoilers').notNull().default(false),
	/** One of THEMES (theme.ts). Null until chosen: each device then keeps its own theme. */
	theme: text('theme').$type<Theme>(),
	dice: text('dice').$type<Choices['dice']>().notNull().default('app'),
	weekStart: text('week_start').$type<Choices['weekStart']>().notNull().default('sunday'),
	start: text('start').$type<Choices['start']>().notNull().default('characters'),
	/** What was open last, for `start`. Kept only while that needs it. */
	visited: jsonb('visited').$type<Visited>().notNull().default({})
});

/**
 * Who a note, or every note in a folder, is shared with: everyone in a campaign, or one of them. It
 * counts while both the owner and the reader are in the campaign (note-shares.ts).
 */
export const noteShares = pgTable(
	'note_shares',
	{
		id: text('id').primaryKey(),
		/** Either a note or a folder. */
		noteId: text('note_id').references(() => notes.id, { onDelete: 'cascade' }),
		folderId: text('folder_id').references(() => noteFolders.id, { onDelete: 'cascade' }),
		campaignId: text('campaign_id')
			.notNull()
			.references(() => campaigns.id, { onDelete: 'cascade' }),
		/** Null for everyone in the campaign. */
		userId: text('user_id').references(() => user.id, { onDelete: 'cascade' }),
		/** Whether they may change the text. */
		canWrite: boolean('can_write').notNull().default(false),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		index('note_shares_note_idx').on(t.noteId),
		index('note_shares_folder_idx').on(t.folderId),
		index('note_shares_campaign_idx').on(t.campaignId)
	]
);

export * from './auth.schema';

/** A user's folders of notes. A character's folder outlives the character. */
export const noteFolders = pgTable(
	'note_folders',
	{
		id: text('id').primaryKey(),
		ownerId: text('owner_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		/** The character whose sheet shows the notes in it. */
		characterId: text('character_id')
			.unique()
			.references(() => characters.id, { onDelete: 'set null' }),
		/** The folder it is in, of the same owner. Null at the top. */
		parentId: text('parent_id').references((): AnyPgColumn => noteFolders.id, {
			onDelete: 'cascade'
		}),
		/** Its place among the folders beside it. */
		position: integer('position').notNull().default(0),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		index('note_folders_owner_idx').on(t.ownerId, t.position),
		index('note_folders_parent_idx').on(t.parentId)
	]
);

/** Notes, in Markdown. They belong to a user, and others see them only when they are shared. */
export const notes = pgTable(
	'notes',
	{
		id: text('id').primaryKey(),
		ownerId: text('owner_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		/** Null for a note in no folder. */
		folderId: text('folder_id').references(() => noteFolders.id, { onDelete: 'set null' }),
		/** With `chummer`: whose Notes ('notes') or Game Notes ('gameNotes') in a .chum5 file it is. */
		characterId: text('character_id').references(() => characters.id, { onDelete: 'set null' }),
		chummer: text('chummer'),
		title: text('title').notNull(),
		body: text('body').notNull().default(''),
		/**
		 * Title and body as the Yjs document that people edit together; the two columns are what it
		 * says. Null until the note is opened for the first time.
		 */
		state: bytea('state'),
		position: integer('position').notNull().default(0),
		/** Raised on every save, for optimistic locking. */
		version: integer('version').notNull().default(1),
		/** When it was put in the trash. */
		deletedAt: timestamp('deleted_at', { withTimezone: true }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		index('notes_owner_idx').on(t.ownerId),
		index('notes_folder_idx').on(t.folderId),
		index('notes_deleted_idx').on(t.deletedAt),
		uniqueIndex('notes_chummer_idx').on(t.characterId, t.chummer)
	]
);

/** The history of a note. Typing saves often, so saves close together share a row. */
export const noteVersions = pgTable(
	'note_versions',
	{
		id: text('id').primaryKey(),
		noteId: text('note_id')
			.notNull()
			.references(() => notes.id, { onDelete: 'cascade' }),
		actorId: text('actor_id').references(() => user.id, { onDelete: 'set null' }),
		/** Ids of the others who wrote during this entry. */
		alsoIds: jsonb('also_ids').$type<string[]>().notNull().default([]),
		title: text('title').notNull(),
		body: text('body').notNull(),
		/** The note's version as the latest save in this row left it. */
		version: integer('version').notNull(),
		/** Whether the next save may still join this row. */
		open: boolean('open').notNull().default(true),
		startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
		savedAt: timestamp('saved_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [uniqueIndex('note_versions_note_idx').on(t.noteId, t.version)]
);
