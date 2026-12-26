// SPDX-License-Identifier: GPL-3.0-or-later
// Response headers that limit what a browser does with our pages. SvelteKit adds the
// Content-Security-Policy itself (see vite.config.ts), because it needs a nonce per page.

/** Headers for every response. HSTS only when the site's public address is https. */
export function securityHeaders(origin: string): Record<string, string> {
	return {
		'x-content-type-options': 'nosniff',
		'x-frame-options': 'DENY',
		// Invite and share links carry their secret in the address, so never pass it on.
		'referrer-policy': 'same-origin',
		'permissions-policy': 'camera=(), microphone=(), geolocation=()',
		...(origin.startsWith('https://') ? { 'strict-transport-security': 'max-age=31536000' } : {})
	};
}
