// SPDX-License-Identifier: GPL-3.0-or-later
// How long ordered gear takes to arrive. Not a port: Chummer has no delivery times. The rules are
// those of "Buying gear" in the Shadowrun 5 core rulebook, checked against two community references:
// https://shreloaded.net/wiki/Player_Rules (section 3.4, Delivery Time: the table) and the
// "Black Market Goods" entry of https://www.reddit.com/r/EmeraldGrid/wiki/downtimerolls (net hits,
// ties and failures).
import { CommandError } from './commands.ts';

/** The highest price of each row, and its delivery time in hours. */
const DELIVERY_TIMES = [
	{ upTo: 100, hours: 6, name: '6 hours' },
	{ upTo: 1_000, hours: 24, name: '1 day' },
	{ upTo: 10_000, hours: 48, name: '2 days' },
	{ upTo: 100_000, hours: 7 * 24, name: '1 week' },
	{ upTo: Infinity, hours: 30 * 24, name: '1 month' }
];

export interface Delivery {
	/** The time in the table, such as "2 days". */
	normal: string;
	/** Days until it arrives; 0 for the same day. */
	days: number;
	/** Days to wait before trying again if the test fails: twice the time in the table. */
	retryDays: number;
}

/** The calendar has only days: less than one is the same day, and a part of a later one counts. */
const wholeDays = (hours: number) => (hours < 24 ? 0 : Math.ceil(hours / 24));

/**
 * When something at this price arrives. Net hits on the Availability Test divide the time; a tie (0)
 * doubles it.
 */
export function delivery(price: number, netHits: number): Delivery {
	const { hours, name } = DELIVERY_TIMES.find((t) => price <= t.upTo)!;
	const hits = Math.max(0, Math.trunc(netHits) || 0);
	return {
		normal: name,
		days: wholeDays(hits ? hours / hits : hours * 2),
		retryDays: wholeDays(hours * 2)
	};
}

/** A day that something arrives, refused if there is no such day. */
export function arrivalDay(text: unknown): string {
	const day = typeof text === 'string' && /^[1-8]\d{3}-\d\d-\d\d$/.test(text) ? text : '';
	const time = Date.parse(`${day}T00:00:00Z`);
	// Some engines read February 30 as March 2.
	if (Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== day)
		throw new CommandError('Pick the day it arrives.');
	return day;
}
