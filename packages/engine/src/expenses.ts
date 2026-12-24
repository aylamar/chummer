// SPDX-License-Identifier: GPL-3.0-or-later
// The karma and nuyen logs. Ports Chummer/Backend/Uniques/Expenses.cs (ExpenseLogEntry) and the
// log lists of CharacterCareer.cs: RepopulateKarmaExpenseList and RepopulateNuyenExpenseList.
import { standardRound } from '@chummer/expr';
import type { Character } from './character.ts';

export type Expense = Character['expenses'][number];

export interface ExpenseRow extends Expense {
	/** Position in the document's expenses, which edit and undo commands name. */
	index: number;
	/** What was left after this entry. */
	balance: number;
}

const cents = (n: number) => Math.round(n * 100) / 100;
const time = (e: Expense) => Date.parse(e.date) || 0;

/**
 * One kind's entries from oldest to newest, each with the balance after it.
 * CHUMMER: entries are ordered by date as in Chummer, but entries of the same moment keep the order
 * they were made in; ExpenseLogEntry.CompareTo would order them by reason.
 */
export function expenseLog(doc: Pick<Character, 'expenses'>, type: Expense['type']): ExpenseRow[] {
	let balance = 0;
	return doc.expenses
		.map((e, index) => ({ ...e, index }))
		.filter((e) => e.type === type)
		.sort((a, b) => time(a) - time(b) || a.index - b.index)
		.map((e) => ({ ...e, balance: (balance = cents(balance + e.amount)) }));
}

/**
 * The date of a new entry: now, or the newest entry's when that is later.
 * CHUMMER: Chummer always uses today's date, which files a new entry under everything else in a log
 * kept in in-game dates such as 2079.
 */
export function nextExpenseDate(doc: Pick<Character, 'expenses'>, now: string): string {
	let newest = now;
	for (const e of doc.expenses) if (Date.parse(e.date) > Date.parse(newest)) newest = e.date;
	return newest;
}

/** Port of Character.CareerKarma and Character.CareerNuyen: gains that are not refunds. */
export function earned(doc: Pick<Character, 'expenses'>, type: Expense['type']): number {
	let total = 0;
	for (const e of doc.expenses)
		if (e.type === type && (e.amount > 0 || e.forceCareerVisible) && !e.refund)
			total += type === 'Karma' ? standardRound(e.amount) : e.amount;
	return cents(total);
}

/** Entries added by hand, whose amount may be changed later. */
export const isManualExpense = (e: Expense): boolean =>
	e.undo?.kind === 'ManualAdd' || e.undo?.kind === 'ManualSubtract';

/**
 * A typed date as Chummer saves it (sortable, no time zone), or undefined when it is not a date.
 */
export function expenseDate(date: unknown): string | undefined {
	const m =
		typeof date === 'string'
			? /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2})(:\d{2})?)?$/.exec(date)
			: null;
	const text = m ? `${m[1]}T${m[2] ?? '00:00'}${m[3] ?? ':00'}` : '';
	const utc = Date.parse(`${text}Z`);
	// Date.parse rolls 30 February over to March, so compare what it read.
	const valid = !Number.isNaN(utc) && new Date(utc).toISOString().slice(0, 19) === text;
	return valid ? text : undefined;
}
