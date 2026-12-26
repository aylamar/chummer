// SPDX-License-Identifier: GPL-3.0-or-later
// Request body limits per route. BODY_SIZE_LIMIT has to allow rules data uploads, so on its own it
// would let anyone, signed in or not, make the server hold bodies of that size in memory.
import { isAdmin, type AppUser } from './guards.ts';

const KB = 1024;
const MB = 1024 * KB;

/** Forms anyone can post: login, sign-up and setup. */
export const ANONYMOUS_BODY_BYTES = 64 * KB;
/** Edits, forms and a portrait (5 MB). */
export const USER_BODY_BYTES = 6 * MB;
/** A character import, which can hold several files. */
export const IMPORT_BODY_BYTES = 40 * MB;

/** The largest body a request may have, in bytes. */
export function bodyLimit(pathname: string, user: AppUser | undefined): number {
	if (!user) return ANONYMOUS_BODY_BYTES;
	// Rules data: only the server-wide BODY_SIZE_LIMIT applies.
	if (pathname === '/admin/data' && isAdmin(user)) return Infinity;
	if (pathname === '/characters') return IMPORT_BODY_BYTES;
	return USER_BODY_BYTES;
}

/**
 * The error status for a request whose body is too large (413) or has no stated length (411), or
 * undefined when it may go on. Node makes sure a body is no longer than its Content-Length.
 */
export function refuseBody(headers: Headers, limit: number): 411 | 413 | undefined {
	const length = headers.get('content-length');
	if (length === null)
		return headers.has('transfer-encoding') && limit !== Infinity ? 411 : undefined;
	return Number(length) <= limit ? undefined : 413;
}
