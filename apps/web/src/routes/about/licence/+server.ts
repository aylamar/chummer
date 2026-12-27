// SPDX-License-Identifier: GPL-3.0-or-later
// The full licence text, from the repository's own LICENSE file.
import licence from '../../../../../../LICENSE?raw';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = () =>
	new Response(licence, { headers: { 'content-type': 'text/plain; charset=utf-8' } });
