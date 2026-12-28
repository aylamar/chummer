// SPDX-License-Identifier: GPL-3.0-or-later
// What a campaign has booked on a character: day-job pay, finished training, and karma and nuyen
// from the GM. Restoring an earlier version of the character takes those back, so they then wait to
// be confirmed again. Lifestyles need no record: their paid months are on the character, so the ones
// that are taken back fall due by themselves.
import { and, desc, eq, sql } from 'drizzle-orm';
import type { WaitingAward } from '#lib/rules/awards.ts';
import type { TrainingItem } from '#lib/rules/training.ts';
import * as schema from './db/schema.ts';
import type { AppDb } from './users.ts';

const { campaignBookings: bookings, campaignCharacters: members } = schema;

export interface Booked {
	/** Months, as YYYY-MM, whose pay was booked. */
	pay?: string[];
	training?: TrainingItem[];
	awards?: WaitingAward[];
}

/** Keep what was booked on a character as it was saved as `version`, in the same transaction. */
export async function recordBooking(
	tx: AppDb,
	characterId: string,
	version: number,
	{ pay = [], training = [], awards = [] }: Booked
) {
	if (pay.length || training.length || awards.length)
		await tx.insert(bookings).values({ characterId, version, pay, training, awards });
}

type Row = typeof bookings.$inferSelect;

/**
 * What is booked on the character as it was in a version. Going back from it, a restore leads on to
 * the version that it put back, past everything in between. `rows` are newest first.
 */
function bookedIn(rows: readonly Row[], version: number) {
	const found: Row[] = [];
	let at = version;
	for (const r of rows) {
		if (r.version > at) continue;
		if (r.restored !== null) at = r.restored;
		found.push(r);
	}
	// In the order they were booked.
	found.reverse();
	return {
		pay: new Set(found.flatMap((r) => r.pay)),
		training: new Map(found.flatMap((r) => r.training).map((t) => [t.id, t])),
		awards: new Map(found.flatMap((r) => r.awards).map((a) => [a.id, a]))
	};
}

/**
 * An earlier version of the character was restored, in this transaction. What its campaign booked
 * after that version waits again, and what the version already has waits no longer.
 */
export async function bookAgain(
	tx: AppDb,
	characterId: string,
	o: {
		/** The versions before and after restoring, and the one that was put back. */
		before: number;
		after: number;
		restored: number;
	}
) {
	const [member] = await tx
		.select()
		.from(members)
		.where(and(eq(members.characterId, characterId), eq(members.status, 'member')))
		.for('update');
	if (!member) return;
	const rows = await tx
		.select()
		.from(bookings)
		.where(eq(bookings.characterId, characterId))
		.orderBy(desc(bookings.version));
	await tx.insert(bookings).values({
		characterId,
		version: o.after,
		restored: o.restored,
		pay: [],
		training: [],
		awards: []
	});
	const was = bookedIn(rows, o.before);
	const now = bookedIn(rows, o.restored);
	const lost = <T>(from: Map<string, T>, kept: Map<string, T>) =>
		[...from].filter(([id]) => !kept.has(id)).map(([, x]) => x);
	/** What comes back goes first, as it was booked first. The rest is what waited already. */
	const again = <T extends { id: string }>(back: T[], waiting: T[], has: Map<string, T>): T[] => [
		...back.filter((x) => !waiting.some((w) => w.id === x.id)),
		...waiting.filter((x) => !has.has(x.id))
	];
	const owed = [...was.pay].filter((m) => !now.pay.has(m));
	await tx
		.update(members)
		.set({
			owedPay: [...new Set([...owed, ...member.owedPay.filter((m) => !now.pay.has(m))])].toSorted(),
			training: again(
				lost(was.training, now.training).map((t) => ({ ...t, delayed: false })),
				member.training,
				now.training
			),
			awards: again(lost(was.awards, now.awards), member.awards, now.awards),
			revision: sql`${members.revision} + 1`
		})
		.where(eq(members.characterId, characterId));
}
