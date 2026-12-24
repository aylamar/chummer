// SPDX-License-Identifier: GPL-3.0-or-later
// Descriptions people write for records of the rules data: what the browser and server share.
import type { RecordRef } from '@chummer/engine';

export interface Description {
	text: string;
	/** Sent back on saving, so nobody overwrites text they have not seen. */
	version: number;
	/** Who wrote it last; left out on shared sheets. */
	by?: string;
}

export const MAX_DESCRIPTION = 4000;

/** The key of a record in a map of descriptions. */
export const recordKey = (r: RecordRef): string => `${r.file}|${r.id.toLowerCase()}`;
