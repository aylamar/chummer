// SPDX-License-Identifier: GPL-3.0-or-later
// Client state of the character builder: sends edit commands to the server, which applies and
// checks them, and keeps the returned document, sheet and build check.
import type { AnyCommand, ItemPrompt } from '@chummer/engine';
import { describeChange } from '#lib/rules/describe-change.ts';
import { isTrainable, type TrainingCommand } from '#lib/rules/training.ts';
import type { EditResult } from '#lib/server/edit.ts';

/** A record from the picker API. */
export interface PickedRecord {
	id: string;
	name: string;
	category: string;
	source: string;
	page: string;
	/** In nuyen, over its ratings. */
	price?: string;
	points?: string;
	/** Karma at creation. */
	karma?: string;
	/** Karma to learn it, for a character in play. */
	cost?: number;
	avail?: string;
	/** The numbers to compare by, e.g. a weapon's damage and accuracy. */
	stats?: string;
	/** What the item does, from its bonuses. */
	effects?: string;
	/** The description people on this server wrote for it. */
	description?: string;
	prompts?: { label: string; options: string[] }[];
	/** What the item's bonus asks for when it is added. */
	prompt?: ItemPrompt;
	/** Unmet requirements: the character may not take it. */
	unmet?: string[];
}

/** What the server answers when the editor opens and after every change. */
export type EditorState = EditResult;

/** Ends creation with the starting nuyen dice result. */
export interface FinishOptions {
	lifestyleId?: string;
	roll: number;
	/** Leave creation although the build check found problems. */
	ignoreProblems?: boolean;
}

export class Editor {
	id: string;
	version = $state() as EditorState['version'];
	doc = $state() as EditorState['doc'];
	sheet = $state() as EditorState['sheet'];
	build = $state() as EditorState['build'];
	career = $state() as EditorState['career'];
	startingNuyen = $state() as EditorState['startingNuyen'];
	spiritOptions = $state() as EditorState['spiritOptions'];
	wareGrades = $state() as EditorState['wareGrades'];
	skillGroupOptions = $state() as EditorState['skillGroupOptions'];
	drugOptions = $state() as EditorState['drugOptions'];
	settings = $state() as EditorState['settings'];
	gameplayOptions = $state() as EditorState['gameplayOptions'];
	priorityOptions = $state() as EditorState['priorityOptions'];
	linkableCharacters = $state() as EditorState['linkableCharacters'];
	campaign = $state() as EditorState['campaign'];
	busy = $state(false);
	/** Purchase options for the next item bought in the builder (black market, stolen). */
	purchase = $state({ discounted: false, stolen: false });
	error = $state('');
	problems = $state<string[]>([]);
	conflict = $state(false);
	/** What the latest change did, to say so and offer to undo it. */
	notice = $state<{ text: string; undo: boolean } | null>(null);
	/** Something was saved since the page opened. */
	saved = $state(false);
	/** Offers to train for an advancement instead of buying it at once; resolves true if either is done. */
	trainer = $state.raw<((command: TrainingCommand) => Promise<boolean>) | null>(null);
	private queue: Promise<unknown> = Promise.resolve();

	constructor(initial: EditorState) {
		this.id = initial.id;
		this.take(initial);
	}

	/** Show everything as the server has it. */
	private take(state: EditorState) {
		this.version = state.version;
		this.doc = state.doc;
		this.sheet = state.sheet;
		this.build = state.build;
		this.career = state.career;
		this.startingNuyen = state.startingNuyen;
		this.spiritOptions = state.spiritOptions;
		this.wareGrades = state.wareGrades;
		this.skillGroupOptions = state.skillGroupOptions;
		this.drugOptions = state.drugOptions;
		this.settings = state.settings;
		this.gameplayOptions = state.gameplayOptions;
		this.priorityOptions = state.priorityOptions;
		this.linkableCharacters = state.linkableCharacters;
		this.campaign = state.campaign;
	}

	/** Take over what was saved elsewhere, such as by the GM, once the edits under way are done. */
	adopt(state: EditorState): Promise<void> {
		const run = () => {
			if (state.version <= this.version) return;
			this.take(state);
			if (this.conflict) {
				this.conflict = false;
				this.error =
					'Someone else changed this character first, so your change was not saved. You now see the latest version.';
			}
			// Undo takes back the latest change, which is now someone else's.
			this.notice = { text: 'Changed elsewhere. You now see the latest version.', undo: false };
		};
		const next = this.queue.then(run);
		this.queue = next;
		return next;
	}

	/** Send commands; resolves true when saved. Calls are queued so versions stay in order. */
	send(commands: AnyCommand[], finish?: FinishOptions): Promise<boolean> {
		const [first] = commands;
		if (this.trainer && commands.length === 1 && isTrainable(first)) return this.trainer(first);
		return this.buy(commands, finish);
	}

	/** Whether an advancement can be started now. Training can start before all the karma is there. */
	canStart(karma: number): boolean {
		return !!this.trainer || karma <= (this.career?.balances.karma ?? 0);
	}

	/** Send commands as they are, without offering to train. */
	buy(commands: AnyCommand[], finish?: FinishOptions): Promise<boolean> {
		return this.post(commands, { finish });
	}

	/** Take back the latest change. */
	undo(): Promise<boolean> {
		return this.post([], { undo: true });
	}

	private post(
		commands: AnyCommand[],
		opts: { finish?: FinishOptions; undo?: boolean }
	): Promise<boolean> {
		const run = async () => {
			const before = { doc: this.doc, balances: this.career?.balances };
			this.busy = true;
			this.error = '';
			this.problems = [];
			this.notice = null;
			try {
				const res = await fetch(`/api/characters/${this.id}/edit`, {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify({ version: this.version, commands, ...opts })
				});
				if (!res.ok) {
					const refusal = (await res.json()) as { message?: string; problems?: string[] };
					this.error = refusal.message ?? 'The change could not be saved.';
					this.problems = refusal.problems ?? [];
					this.conflict = res.status === 409;
					return false;
				}
				const state = (await res.json()) as EditorState;
				this.take(state);
				this.saved = true;
				this.notice = opts.undo
					? { text: 'Undone.', undo: false }
					: {
							text: describeChange(commands, before, {
								doc: state.doc,
								balances: state.career?.balances
							}),
							undo: !opts.finish
						};
				return true;
			} catch {
				this.error = 'The server could not be reached. Check your connection and try again.';
				return false;
			} finally {
				this.busy = false;
			}
		};
		const next = this.queue.then(run, run);
		this.queue = next;
		return next;
	}
}
