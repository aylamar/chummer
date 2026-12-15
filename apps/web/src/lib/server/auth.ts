// SPDX-License-Identifier: GPL-3.0-or-later
import { ORIGIN, BETTER_AUTH_SECRET } from '$app/env/private';
import { sveltekitCookies } from 'better-auth/svelte-kit';
import { getRequestEvent } from '$app/server';
import { db } from '#lib/server/db/index.ts';
import { createAuth } from './auth-config.ts';

export const auth = createAuth(db, {
	baseURL: ORIGIN,
	secret: BETTER_AUTH_SECRET,
	plugins: [sveltekitCookies(getRequestEvent)] // must stay the last plugin
});
