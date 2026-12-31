// SPDX-License-Identifier: GPL-3.0-or-later
// What passing time in a campaign does to a character's nuyen: day-job pay each month, then the
// lifestyles whose paid time has run out. Chummer has neither; the rates are this app's own, and the
// GM can change them.
import type { RulesIndex } from '@chummer/data';
import {
	balances,
	collectImprovements,
	lifestyleIncrement,
	lifestyleMonthlyCost,
	lifestylePurchased,
	type Character
} from '@chummer/engine';
import {
	addUnits,
	daysBetween,
	FIRST,
	isDate,
	LAST,
	monthOf,
	monthsEnded,
	type Unit
} from '#lib/campaign-dates.ts';

/** Nuyen a month by hours a week, and what each level of fame multiplies it by. */
export interface PayRates {
	jobs: Record<(typeof JOBS)[number], number>;
	fame: Record<(typeof FAME)[number], number>;
}
export const JOBS = ['10', '20', '40'] as const;
export const FAME = ['Local', 'National', 'Megacorporate', 'Global'] as const;
export const DEFAULT_PAY: PayRates = {
	jobs: { '10': 1000, '20': 2500, '40': 5000 },
	fame: { Local: 2, National: 4, Megacorporate: 6, Global: 10 }
};

/** Until when a lifestyle was paid when this many months were paid on the character. */
export interface PaidUntil {
	until: string;
	months: number;
}

/** What the campaign keeps about a character's time. */
export interface TimeState {
	/** The day up to which time has been counted. */
	settled: string | null;
	/** Months, as YYYY-MM, whose pay waits to be confirmed. */
	owedPay: string[];
	/** By lifestyle id. One that is not in it was paid from today on. */
	lifestyles: Record<string, PaidUntil>;
}

type Lifestyle = Character['lifestyles'][number];

export interface LifestyleDue {
	id: string;
	name: string;
	unit: Unit;
	/** Nuyen for one unit. */
	cost: number;
	/** Bought for good. */
	purchased: boolean;
	/** The first day that is not paid. */
	paidUntil: string;
	/** Units to pay to be paid past today, and how many of them there is nuyen for. */
	due: number;
	affordable: number;
	/** The first day that is not paid once all that is due has been. */
	next: string;
}

export interface Dues {
	/** The pay waiting, if any. */
	pay: { months: string[]; monthly: number; from: string; total: number } | null;
	/** What a day job brings in a month; 0 without one. */
	monthly: number;
	lifestyles: LifestyleDue[];
	/** Nuyen now, and after the pay and every lifestyle there is enough for. */
	balance: number;
	after: number;
	/** Nuyen missing for the rest. */
	short: number;
}

const cents = (n: number) => Math.round(n * 100) / 100;

/** A month's pay for a character's day jobs, and the qualities it comes from. */
export function monthlyPay(doc: Character, rates: PayRates): { amount: number; from: string } {
	const has = (name: string) => doc.qualities.some((q) => q.name === name);
	const jobs = JOBS.filter((h) => has(`Day Job (${h} hrs)`));
	// The fame qualities exclude each other. Should there be several, the best one counts.
	const fame = FAME.filter((f) => has(`Fame: ${f}`)).toSorted(
		(a, b) => rates.fame[b] - rates.fame[a]
	)[0];
	const amount = jobs.reduce((n, h) => n + rates.jobs[h], 0) * (fame ? rates.fame[fame] : 1);
	return {
		amount: cents(amount),
		from: [...jobs.map((h) => `Day Job (${h} hrs)`), ...(fame ? [`Fame: ${fame}`] : [])].join(', ')
	};
}

/** More days than there are in the calendar. */
const FAR = 3_000_000;

/**
 * addUnits, but never outside the calendar: a character can have any number of months on it. One
 * paid for longer is paid until the last day there is.
 */
function move(date: string, unit: Unit, n: number): string {
	const to = addUnits(date, unit, Math.max(-FAR, Math.min(FAR, Math.trunc(n) || 0)));
	return isDate(to) ? to : n < 0 ? FIRST : LAST;
}

const monthNumber = (date: string) => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7));

/** How many more units have to be paid from `until` on for a day to be covered. */
function unitsDue(until: string, unit: Unit, day: string): number {
	if (unit !== 'month')
		return Math.max(0, Math.floor(daysBetween(until, day) / (unit === 'week' ? 7 : 1)) + 1);
	let n = Math.max(0, monthNumber(day) - monthNumber(until));
	while (addUnits(until, unit, n) <= day) n++;
	return n;
}

/** A lifestyle is paid from `day` on when nothing says otherwise. */
const fresh = (l: Pick<Lifestyle, 'months'>, unit: Unit, day: string): PaidUntil => ({
	until: move(day, unit, l.months),
	months: l.months
});

/** The first day a lifestyle is not paid. What was paid since it was last counted moves it on. */
export function paidUntil(
	l: Pick<Lifestyle, 'id' | 'months'>,
	unit: Unit,
	state: Pick<TimeState, 'lifestyles'>,
	today: string
): string {
	const kept = state.lifestyles[l.id];
	// Dates past the end of the calendar were kept before there was a limit.
	const paid = kept && isDate(kept.until) ? kept : fresh(l, unit, today);
	return move(paid.until, unit, l.months - paid.months);
}

function costsOf(doc: Character, rules: RulesIndex): (l: Lifestyle) => number {
	// As the payLifestyle command works it out.
	const { improvements } = collectImprovements(doc, rules);
	return (l) => cents(lifestyleMonthlyCost(doc, l, rules, improvements));
}

/** What waits to be confirmed for a character on a day. */
export function duesOf(
	doc: Character,
	rules: RulesIndex,
	state: Omit<TimeState, 'settled'>,
	today: string,
	rates: PayRates
): Dues {
	const { amount: monthly, from } = monthlyPay(doc, rates);
	const months = monthly ? state.owedPay : [];
	const pay = months.length
		? { months, monthly, from, total: cents(monthly * months.length) }
		: null;
	const balance = balances(doc).nuyen;
	let left = cents(balance + (pay?.total ?? 0));
	let short = 0;
	const cost = costsOf(doc, rules);
	const lifestyles = doc.lifestyles.map((l) => {
		const unit = lifestyleIncrement(l, rules);
		const each = cost(l);
		const purchased = lifestylePurchased(l, rules);
		const until = paidUntil(l, unit, state, today);
		const due = purchased || !each ? 0 : unitsDue(until, unit, today);
		const affordable = due ? Math.max(0, Math.min(due, Math.floor(left / each + 1e-9))) : 0;
		left = cents(left - affordable * each);
		short += (due - affordable) * each;
		return {
			id: l.id,
			name: l.name,
			unit,
			cost: each,
			purchased,
			paidUntil: until,
			due,
			affordable,
			next: move(until, unit, due)
		};
	});
	return {
		pay,
		monthly,
		lifestyles,
		balance,
		after: left,
		short: cents(Math.max(0, short - left))
	};
}

/** Whether there is something to confirm. What there is no nuyen for has to wait for the GM. */
export const canSettle = (d: Dues) => !!d.pay || d.lifestyles.some((l) => l.affordable > 0);
export const anyDue = (d: Dues) => !!d.pay || d.lifestyles.some((l) => l.due > 0);

/** Different when other amounts would be booked than the ones that were shown. */
export const duesStamp = (d: Dues) =>
	[
		d.pay ? `${d.pay.months.join('+')}*${d.pay.monthly}` : '',
		...d.lifestyles.map((l) => `${l.id}:${l.affordable}/${l.due}*${l.cost}`)
	].join('|');

/**
 * Count the time between two days for a character. One that is left out gets no pay for it and owes
 * none of the lifestyle costs that fall due in it.
 */
export function countTime(
	doc: Character,
	rules: RulesIndex,
	state: TimeState,
	from: string,
	to: string,
	rates: PayRates,
	leftOut = false
): TimeState {
	// After the date was set back, the days that were counted before do not count again.
	const start = state.settled && state.settled > from ? state.settled : from;
	const paid = monthlyPay(doc, rates).amount > 0;
	const months = leftOut || !paid ? [] : monthsEnded(start, to);
	const cost = costsOf(doc, rules);
	const lifestyles = doc.lifestyles.map((l): [string, PaidUntil] => {
		const unit = lifestyleIncrement(l, rules);
		const until = paidUntil(l, unit, state, from);
		// What costs nothing never falls behind.
		const skipped = !cost(l)
			? unitsDue(until, unit, to)
			: leftOut
				? Math.max(0, unitsDue(until, unit, to) - unitsDue(until, unit, start))
				: 0;
		return [l.id, { until: move(until, unit, skipped), months: l.months }];
	});
	return {
		settled: start > to ? start : to,
		// Pay that was never confirmed goes when the job does.
		owedPay: paid ? [...state.owedPay, ...months] : [],
		lifestyles: Object.fromEntries(lifestyles)
	};
}

/**
 * The date was set from one day to another without time passing. Each lifestyle is paid for as many
 * days more as before, and as much of it is due. Without the character, only the days move.
 *
 * Pay is not here: it comes when a month of the calendar ends, whichever day it was set to.
 */
export function shiftDues(
	doc: Character | null,
	rules: RulesIndex,
	state: TimeState,
	from: string,
	to: string
): Pick<TimeState, 'settled' | 'lifestyles'> {
	const on = (day: string, days = daysBetween(from, to)) => move(day, 'day', days);
	const settled = state.settled && on(state.settled);
	if (!doc)
		return {
			settled,
			lifestyles: Object.fromEntries(
				Object.entries(state.lifestyles).map(([id, l]) => [id, { ...l, until: on(l.until) }])
			)
		};
	const lifestyles = doc.lifestyles.map((l): [string, PaidUntil] => {
		const unit = lifestyleIncrement(l, rules);
		const paid = paidUntil(l, unit, state, from);
		const due = unitsDue(paid, unit, from);
		let until = move(on(move(paid, unit, due)), unit, -due);
		// Months differ in length, and moving by days alone would make another one due, or one fewer.
		while (unitsDue(until, unit, to) > due) until = on(until, 1);
		while (unitsDue(until, unit, to) < due && until > FIRST) until = on(until, -1);
		return [l.id, { until, months: l.months }];
	});
	return { settled, lifestyles: Object.fromEntries(lifestyles) };
}

/** A lifestyle's paid time corrected: `date` is the first day that is not paid. */
export const dueFrom = (l: Lifestyle, state: TimeState, date: string): TimeState => ({
	...state,
	lifestyles: { ...state.lifestyles, [l.id]: { until: date, months: l.months } }
});

/** Drop everything that is waiting, as if it had been settled outside the app. */
export const dropDues = (doc: Character, state: TimeState, dues: Dues): TimeState => ({
	...state,
	owedPay: [],
	lifestyles: {
		...state.lifestyles,
		...Object.fromEntries(
			dues.lifestyles
				.filter((d) => d.due)
				.map((d) => [
					d.id,
					{ until: d.next, months: doc.lifestyles.find((l) => l.id === d.id)!.months }
				])
		)
	}
});

/** Pay or a lifestyle, and when it comes round again. */
export interface UpcomingDue {
	/** The lifestyle's id; 'pay' for the day job. */
	id: string;
	kind: 'pay' | 'lifestyle';
	/** The lifestyle, or the qualities that the pay comes from. */
	name: string;
	/** Nuyen for one unit. */
	amount: number;
	unit: Unit;
	/** The next day it falls due, after today. */
	next: string;
	/** How many units already wait to be confirmed. */
	waiting: number;
}

/** What day jobs will pay and lifestyles will cost, if what is due by then is paid. */
export function upcomingDues(
	doc: Character,
	rules: RulesIndex,
	state: TimeState,
	today: string,
	rates: PayRates
): UpcomingDue[] {
	const { pay, monthly, lifestyles } = duesOf(doc, rules, state, today, rates);
	// Months counted before the date was set back do not pay again.
	const counted = state.settled && state.settled > today ? state.settled : today;
	return [
		...(monthly
			? [
					{
						id: 'pay',
						kind: 'pay' as const,
						name: monthlyPay(doc, rates).from,
						amount: monthly,
						unit: 'month' as const,
						// A month pays once the next one begins.
						next: move(`${monthOf(counted)}-01`, 'month', 1),
						waiting: pay?.months.length ?? 0
					}
				]
			: []),
		...lifestyles
			.filter((l) => l.cost && !l.purchased)
			.map((l) => ({
				id: l.id,
				kind: 'lifestyle' as const,
				name: l.name,
				amount: l.cost,
				unit: l.unit,
				next: l.next,
				waiting: l.due
			}))
	];
}

/** The days from one to another on which it falls due. Of something paid by the day only the first. */
export function dueDays(d: Pick<UpcomingDue, 'next' | 'unit'>, from: string, to: string): string[] {
	const days: string[] = [];
	for (let n = 0, day = d.next; day <= to && day < LAST; day = move(d.next, d.unit, ++n)) {
		if (day >= from) days.push(day);
		if (d.unit === 'day') break;
	}
	return days;
}
