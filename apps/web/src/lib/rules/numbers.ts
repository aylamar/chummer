// SPDX-License-Identifier: GPL-3.0-or-later
// How numbers and prices are written everywhere: "12,500" and "12,500.5¥". Always the same
// separators, as in the books, so that the server and every browser write the same text.

/** A number with thousands separators and at most two decimals. */
export const formatNumber = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });

/** The same with every decimal that counts, for the lines of a sum. */
export const formatExact = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 6 });

export const nuyen = (n: number) => `${formatNumber(n)}¥`;
