// SPDX-License-Identifier: GPL-3.0-or-later

/** Why something cannot be paid for: "Needs 7 more karma". Nothing when it can. */
export const needsKarma = (cost: number, have = 0): string | undefined =>
	cost > have ? `Needs ${cost - have} more karma` : undefined;
