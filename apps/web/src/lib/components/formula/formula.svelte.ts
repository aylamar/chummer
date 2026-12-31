// SPDX-License-Identifier: GPL-3.0-or-later
// Shows how a number is worked out, in a small pop-up: on hover, on keyboard focus and, for a number
// that does nothing else when pressed, on a tap. The pop-up itself, formula-hint.svelte, is in the
// root layout.
import type { Formula, PoolPart } from '@chummer/engine';
import { formatExact, nuyen } from '#lib/rules/numbers.ts';
import { partName } from '../attribute-names.ts';
import { createAttachmentKey, type Attachment } from 'svelte/attachments';

interface Shown {
	/** What the number is, such as "Armor". */
	title: string;
	formulas: Formula[];
	anchor: HTMLElement;
}

/** A piece of a line about something, such as "AP -1", with how its number adds up if known. */
export interface Detail {
	label: string;
	value: string | number;
	formula?: Formula;
}

class Hint {
	shown = $state.raw<Shown | null>(null);
	/** Takes it away; with an anchor, only if it is about that one. */
	hide = (anchor?: HTMLElement) => {
		if (!anchor || this.shown?.anchor === anchor) this.shown = null;
	};
}
export const formulaHint = new Hint();

/** A line's number: a plus from the second line on, so that the lines read as a sum. */
export const signed = (value: number, i: number) =>
	`${value > 0 && i > 0 ? '+' : ''}${formatExact(value)}`;

/** The formulas in one sentence, for screen readers. */
export const spoken = (formulas: Formula[]) =>
	formulas
		.map(
			(f) =>
				`${f.label ? `${f.label}: ` : ''}${
					f.parts.map((p) => `${partName(p.label)} ${p.value}`).join(', ') || 'nothing'
				}. Total ${f.total}.`
		)
		.join(' ');

/** A formula in nuyen: its total as a price. */
export const priced = (f: Formula | undefined): Formula[] =>
	f ? [{ ...f, total: typeof f.total === 'number' ? nuyen(f.total) : f.total }] : [];

/** A pool's lines as a formula. */
export const poolFormula = (parts: PoolPart[] | undefined, total: number | string): Formula[] =>
	parts?.length ? [{ parts, total }] : [];

/** Takes the pop-up away with its number. */
const forget: Attachment<HTMLElement> = (anchor) => () => formulaHint.hide(anchor);

/**
 * For any element, `{...explained(title, formulas)}`: shows the formulas on hover, and on keyboard
 * focus if it can have it. A press keeps doing what it did.
 */
export function explained(title: string, formulas: Formula[] | undefined) {
	if (!formulas?.some((f) => f.parts.length)) return {};
	const show = (e: Event) =>
		(formulaHint.shown = { title, formulas, anchor: e.currentTarget as HTMLElement });
	const hide = (e: Event) => formulaHint.hide(e.currentTarget as HTMLElement);
	return {
		onpointerenter: (e: PointerEvent) => void (e.pointerType === 'mouse' && show(e)),
		onpointerleave: (e: PointerEvent) => void (e.pointerType === 'mouse' && hide(e)),
		onfocus: (e: Event) =>
			void ((e.currentTarget as HTMLElement).matches(':focus-visible') && show(e)),
		onblur: hide,
		[FORGET]: forget
	};
}
/** One key, so that spreading it again replaces the attachment. */
const FORGET = createAttachmentKey();

/** The same for a button that has nothing else to do: a press shows them too. */
export function explains(title: string, formulas: Formula[]) {
	return {
		...explained(title, formulas),
		'aria-description': spoken(formulas),
		onclick: (e: Event) =>
			void (formulaHint.shown = { title, formulas, anchor: e.currentTarget as HTMLElement })
	};
}
