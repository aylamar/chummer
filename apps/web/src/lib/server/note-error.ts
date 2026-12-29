// SPDX-License-Identifier: GPL-3.0-or-later

/** Why something could not be done with a note, in words for the reader. */
export class NoteError extends Error {
	constructor(
		message: string,
		readonly status: 400 | 403 | 404 = 400
	) {
		super(message);
	}
}
