// SPDX-License-Identifier: GPL-3.0-or-later

/** A day in the reader's own language, such as "Dec 29, 2026". */
export const shortDate = (d: Date): string =>
	d.toLocaleDateString(undefined, { dateStyle: 'medium' });

/** The same with the time of day. */
export const shortDateTime = (d: Date): string =>
	d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
