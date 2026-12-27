// SPDX-License-Identifier: GPL-3.0-or-later
// Route access rules. Every route is private unless listed here as public.
import { error, redirect } from '@sveltejs/kit';
import type { User } from 'better-auth';

export type AppUser = User & {
	role?: string | null;
	username?: string | null;
	displayUsername?: string | null;
	banned?: boolean | null;
};

const publicPrefixes = ['/login', '/signup', '/setup', '/healthz', '/share', '/about'];

export function isPublicPath(pathname: string): boolean {
	if (pathname === '/') return true;
	return publicPrefixes.some((p) => pathname === p || pathname.startsWith(p + '/'));
}

export const isAdmin = (user: AppUser | undefined | null) => user?.role === 'admin';

/**
 * Decide what to do with a request: undefined to continue, or a redirect/error to throw.
 * Pure, so it can be unit tested.
 */
export function guard(
	pathname: string,
	user: AppUser | undefined
): { redirect: string } | { status: 403 } | undefined {
	if (isPublicPath(pathname)) return undefined;
	if (!user) return { redirect: `/login?next=${encodeURIComponent(pathname)}` };
	if ((pathname === '/admin' || pathname.startsWith('/admin/')) && !isAdmin(user))
		return { status: 403 };
	return undefined;
}

/** Apply guard() inside a request. */
export function enforce(pathname: string, user: AppUser | undefined): void {
	const r = guard(pathname, user);
	if (!r) return;
	if ('redirect' in r) redirect(303, r.redirect);
	error(r.status, 'Admins only');
}

/**
 * Whether a request that changes something comes from another site. SvelteKit checks this for form
 * posts only; the JSON routes need it too. Tools that send no Origin header are not browsers.
 */
export function crossSite(
	method: string,
	origin: string | null,
	site: string,
	secFetchSite?: string | null
): boolean {
	if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return false;
	// Browsers that send Sec-Fetch-Site say where the request came from: allow only a same-origin
	// request, or a user-initiated one ("none", e.g. a typed address). "same-site" (another
	// subdomain) and "cross-site" are refused even if an Origin header is missing or forged.
	if (secFetchSite && secFetchSite !== 'same-origin' && secFetchSite !== 'none') return true;
	return origin !== null && origin !== new URL(site).origin;
}

/** A safe local redirect target from a ?next= parameter. */
export function safeNext(next: string | null | undefined, fallback = '/characters'): string {
	if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\'))
		return fallback;
	// Browsers drop tabs and line breaks from addresses, so "/<tab>/evil.example" leaves the site.
	if (/\p{Cc}/u.test(next)) return fallback;
	return next;
}

export function requireUser(user: AppUser | undefined): AppUser {
	if (!user) redirect(303, '/login');
	return user;
}

export function requireAdmin(user: AppUser | undefined): AppUser {
	const u = requireUser(user);
	if (!isAdmin(u)) error(403, 'Admins only');
	return u;
}
