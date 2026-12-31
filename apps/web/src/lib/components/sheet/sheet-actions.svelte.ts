// SPDX-License-Identifier: GPL-3.0-or-later
// Things done in play straight from the sheet: fire, reload, sustain. They are the editor's own
// commands, sent one at a time, and can be undone like any edit.
import { getContext, setContext } from 'svelte';
import type { AnyCommand, Character, Sheet, SheetVehicle } from '@chummer/engine';
import { describeChange, type Moment } from '#lib/rules/describe-change.ts';

const KEY = Symbol('sheet-actions');

/** The character's own texts, written on the sheet's Notes tab. */
export type StoryField = Exclude<keyof Sheet['notes'], 'notes' | 'gameNotes'>;

export class SheetActions {
	busy = $state(false);
	notice = $state<{ text: string; undo: boolean } | null>(null);

	/** Vehicle damage tapped but not saved yet, by vehicle and monitor. */
	private damage = $state<Record<string, number>>({});
	private savingDamage = false;
	private running: Promise<boolean> | undefined;

	/** Texts being written, by field: they outlive the tab they are written on. */
	drafts = $state<Partial<Record<StoryField, string>>>({});

	constructor(
		private readonly options: {
			characterId: () => string;
			version: () => number;
			sheet: () => Sheet;
			/** Load the sheet again; resolves when the page shows it. */
			refresh: () => Promise<void>;
		}
	) {}

	/** Resolves to whether the change was saved. */
	send(command: AnyCommand): Promise<boolean> {
		// The sheet lists its items with the same ids and names as the character document, which is
		// all the description of these commands looks at.
		const shown: Moment = { doc: this.options.sheet() as unknown as Character };
		return this.post({ commands: [command] }, () => ({
			text: describeChange([command], shown, shown),
			undo: true
		}));
	}

	/** Boxes filled on a vehicle's monitor, with what was tapped a moment ago. */
	vehicleDamage(vehicle: SheetVehicle, track: 'physical' | 'matrix'): number {
		return (
			this.damage[`${track}:${vehicle.id}`] ??
			(track === 'physical' ? vehicle.physicalCMFilled : vehicle.matrixCMFilled)
		);
	}

	/**
	 * Fill boxes on a vehicle's monitor. Quick taps are shown at once. Those made while one is being
	 * saved are saved together after it.
	 */
	async setVehicleDamage(id: string, track: 'physical' | 'matrix', boxes: number): Promise<void> {
		this.damage[`${track}:${id}`] = boxes;
		if (this.savingDamage) return;
		this.savingDamage = true;
		try {
			for (let key; (key = Object.keys(this.damage)[0]);) {
				while (this.busy) await this.running;
				const value = this.damage[key];
				const at = key.indexOf(':');
				const command = {
					type: 'setVehicleDamage',
					id: key.slice(at + 1),
					[key.slice(0, at)]: value
				} as const;
				// What could not be saved is not shown as if it were.
				if (!(await this.send(command))) this.damage = {};
				else if (this.damage[key] === value) delete this.damage[key];
			}
		} finally {
			this.savingDamage = false;
		}
	}

	undo(): Promise<boolean> {
		return this.post({ commands: [], undo: true }, () => ({ text: 'Undone.', undo: false }));
	}

	private post(...args: Parameters<SheetActions['save']>): Promise<boolean> {
		if (this.busy) return Promise.resolve(false);
		return (this.running = this.save(...args));
	}

	private async save(
		body: { commands: AnyCommand[]; undo?: boolean },
		done: () => { text: string; undo: boolean }
	): Promise<boolean> {
		this.busy = true;
		this.notice = null;
		const post = () =>
			fetch(`/api/characters/${this.options.characterId()}/edit`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ version: this.options.version(), ...body })
			});
		try {
			let res = await post();
			// A damage box tapped a moment ago also counts as a change. An undo must not follow it.
			if (res.status === 409 && !body.undo) {
				await this.options.refresh();
				res = await post();
			}
			const answer = (await res.json()) as { message?: string };
			await this.options.refresh();
			this.notice = res.ok
				? done()
				: { text: answer.message ?? 'The change could not be saved.', undo: false };
			return res.ok;
		} catch {
			this.notice = { text: 'The server could not be reached. Try again.', undo: false };
			return false;
		} finally {
			this.busy = false;
		}
	}
}

export const setSheetActions = (actions: () => SheetActions | undefined) =>
	setContext(KEY, actions);
/** Undefined where the sheet is read-only. */
export const getSheetActions = () => getContext<(() => SheetActions | undefined) | undefined>(KEY);
