// SPDX-License-Identifier: GPL-3.0-or-later
// Karma and nuyen from the GM that a character lost by going back to an earlier version, and that
// its player can take again.
import { expenseDate, type CareerCommand, type Character } from '@chummer/engine';
import { nuyen } from './numbers.ts';

/** Longest text saying what an award is for, in characters. */
export const MAX_REASON = 200;

export interface WaitingAward {
	id: string;
	reason: string;
	/** The in-game day it was given. */
	date: string;
	karma: number;
	nuyen: number;
}

/** The log entries of an award. */
export const awardEntries = (a: Omit<WaitingAward, 'id'>) =>
	(
		[
			['Karma', a.karma],
			['Nuyen', a.nuyen]
		] as const
	)
		.filter(([, amount]) => amount)
		.map(([kind, amount]) => ({ kind, amount, reason: a.reason, date: a.date }));

export const awardCommands = (a: Omit<WaitingAward, 'id'>): CareerCommand[] =>
	awardEntries(a).map((e) => ({ type: 'addExpense', ...e }));

/** The character with the awards in its log, to work out what can be paid with them. */
export const withAwards = (doc: Character, awards: readonly WaitingAward[]): Character =>
	awards.length
		? {
				...doc,
				expenses: [
					...doc.expenses,
					...awards.flatMap(awardEntries).map(({ kind, amount, reason, date }) => ({
						date: expenseDate(date)!,
						amount,
						reason,
						type: kind,
						refund: false
					}))
				]
			}
		: doc;

/** "5 karma and 8,000¥". */
export const awardText = (a: Pick<WaitingAward, 'karma' | 'nuyen'>) =>
	[...(a.karma ? [`${a.karma} karma`] : []), ...(a.nuyen ? [nuyen(a.nuyen)] : [])].join(' and ');
