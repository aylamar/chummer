// SPDX-License-Identifier: GPL-3.0-or-later
// A note as it changes: server-sent events (NoteEvent), starting with the whole note. `?client=` is
// the number of the reader's copy.
import { error } from '@sveltejs/kit';
import type { NoteEvent } from '#lib/notes.ts';
import { auth } from '#lib/server/auth.ts';
import { db } from '#lib/server/db/index.ts';
import { noteAccess } from '#lib/server/note-shares.ts';
import { listen, peersOf } from '#lib/server/note-live.ts';
import { getNote } from '#lib/server/notes.ts';
import type { RequestHandler } from './$types';

/** How often to look whether the reader is still there, logged in and allowed to read. */
const CHECK_MS = 20_000;

export const GET: RequestHandler = async ({ params, locals, url, request }) => {
	const me = locals.user;
	if (!me) error(401, 'Sign in first');
	const client = Number(url.searchParams.get('client'));
	if (!Number.isSafeInteger(client) || client < 0) error(400, 'Say which copy this is.');
	const first = await noteAccess(db, me, params.id);
	if (!first) error(404, 'Note not found');

	const text = new TextEncoder();
	let end = () => {};
	const body = new ReadableStream<Uint8Array>({
		start(stream) {
			let access = first.access;
			let ended = false;
			const write = (s: string) => {
				if (ended) return;
				// Someone who does not take what is sent would have it pile up here.
				if ((stream.desiredSize ?? 0) < -8 * 1024 * 1024) end();
				else stream.enqueue(text.encode(s));
			};
			const send = (event: NoteEvent) => write(`data: ${JSON.stringify(event)}\n\n`);
			async function sync() {
				const note = await getNote(db, me!, params.id);
				if (!note) {
					send({ type: 'closed' });
					end();
					return;
				}
				access = note.access;
				send({
					type: 'sync',
					state: note.state,
					access,
					peers: peersOf(params.id, client)
				});
			}
			async function recheck() {
				try {
					const now = await noteAccess(db, me!, params.id);
					if (now?.access !== access) await sync();
				} catch {
					// The database is away: the browser connects again.
					end();
				}
			}
			const timer = setInterval(() => {
				write(': still here\n\n');
				void auth.api
					.getSession({ headers: request.headers })
					.then((session) => (session ? recheck() : end()))
					.catch(() => end());
			}, CHECK_MS);
			// Listening comes before reading, so that no change falls between the two.
			const leave = listen({
				noteId: params.id,
				userId: me.id,
				peer: { client, name: me.username ?? me.name, cursor: null },
				send,
				recheck: () => void recheck(),
				close: () => end()
			});
			end = () => {
				if (ended) return;
				ended = true;
				clearInterval(timer);
				leave();
				try {
					stream.close();
				} catch {
					// The reader closed it already.
				}
			};
			request.signal.addEventListener('abort', () => end());
			sync().catch(() => end());
		},
		cancel: () => end()
	});
	return new Response(body, {
		headers: {
			'content-type': 'text/event-stream',
			// Proxies must pass each event on at once: no compressing, and no collecting in nginx.
			'cache-control': 'no-cache, no-transform',
			'x-accel-buffering': 'no'
		}
	});
};
