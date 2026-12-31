// SPDX-License-Identifier: GPL-3.0-or-later
// Asks before a form is sent. The dialog itself, confirm-dialog.svelte, is in the root layout.
import { tick } from 'svelte';
import { panels } from './open-panels.ts';

export interface Question {
	/** The question, such as "Delete this note?". */
	title: string;
	/** What happens on yes. */
	text?: string;
	/** The button that goes ahead: a verb, not "OK". */
	action: string;
	/** Whether something is lost, which makes that button red. On unless turned off. */
	destructive?: boolean;
	/** Asks how many too, starting with one. */
	count?: { label: string; max: number };
}

export const asked = $state<{ question?: Question; yes?: (count: number) => void }>({});

/** Ask, and go ahead on yes with how many was answered (1 when that is not asked). */
export function ask(question: Question, yes: (count: number) => void) {
	asked.question = question;
	asked.yes = yes;
}

/**
 * For a submit button, `{...confirmFirst(question)}`: asks first, and sends the button's form on yes.
 * Nothing is asked without a question, for a button that only sometimes needs one.
 *
 * `data-asks` stops a press from sending the form before the app has started (see app.html).
 */
export function confirmFirst(question: Question | undefined) {
	return {
		'data-asks': question ? '' : undefined,
		onclick: (e: MouseEvent) => {
			if (!question) return;
			e.preventDefault();
			const button = e.currentTarget as HTMLButtonElement;
			ask(question, () => button.form?.requestSubmit(button));
		}
	};
}

/** Close the dialog, and go ahead on yes. */
export async function answer(yes: boolean, count = 1) {
	const go = asked.yes;
	asked.question = asked.yes = undefined;
	if (!yes) return;
	// Closing the dialog can go back in the history, which would cancel a form sent meanwhile.
	await tick();
	await panels.settled();
	go?.(count);
}
