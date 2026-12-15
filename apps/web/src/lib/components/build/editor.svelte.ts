// SPDX-License-Identifier: GPL-3.0-or-later
// Client state of the character builder: sends edit commands to the server, which applies and
// checks them, and keeps the returned document, sheet and build check.
import type { AnyCommand, BuildCheck, Character, Sheet, UpgradeCosts } from '@chummer/engine';

/** A record from the picker API. */
export interface PickedRecord {
	id: string;
	name: string;
	category: string;
	source: string;
	page: string;
	cost?: string;
	karma?: string;
	avail?: string;
	rating?: string;
}

export interface EditorState {
	id: string;
	version: number;
	doc: Character;
	sheet: Sheet;
	build: BuildCheck | null;
	career: {
		balances: { karma: number; nuyen: number; karmaEarned: number };
		costs: UpgradeCosts;
	} | null;
}

export class Editor {
	id: string;
	version = $state(0);
	doc = $state() as Character;
	sheet = $state() as Sheet;
	build = $state<BuildCheck | null>(null);
	career = $state<EditorState['career']>(null);
	busy = $state(false);
	error = $state('');
	problems = $state<string[]>([]);
	conflict = $state(false);
	private queue: Promise<unknown> = Promise.resolve();

	constructor(initial: EditorState) {
		this.id = initial.id;
		this.version = initial.version;
		this.doc = initial.doc;
		this.sheet = initial.sheet;
		this.build = initial.build;
		this.career = initial.career;
	}

	/** Send commands; resolves true when saved. Calls are queued so versions stay in order. */
	send(commands: AnyCommand[], finish = false): Promise<boolean> {
		const run = async () => {
			this.busy = true;
			this.error = '';
			this.problems = [];
			try {
				const res = await fetch(`/api/characters/${this.id}/edit`, {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify({ version: this.version, commands, finish })
				});
				const body = (await res.json()) as {
					message?: string;
					problems?: string[];
				} & Partial<EditorState>;
				if (!res.ok) {
					this.error = body.message ?? 'The change could not be saved.';
					this.problems = body.problems ?? [];
					this.conflict = res.status === 409;
					return false;
				}
				this.version = body.version!;
				this.doc = body.doc!;
				this.sheet = body.sheet!;
				this.build = body.build ?? null;
				this.career = body.career ?? null;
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
