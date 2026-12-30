import type { Session } from 'better-auth';
import type { AppUser } from '#lib/server/guards.ts';
import type { Theme } from '#lib/theme.ts';

// See https://svelte.dev/docs/kit/types#app.d.ts
declare global {
	interface Window {
		/** Set by the script in app.html; the root layout calls it once the app has started. */
		__appStarted?: () => void;
		/** Also from app.html: shows the theme that counts now (theme.ts). */
		__applyTheme?: () => void;
	}
	namespace App {
		interface Locals {
			user?: AppUser;
			session?: Session;
			/** The theme saved with the account, for the page's <html>. Set by the root layout. */
			theme?: Theme | null;
		}
		interface PageState {
			/** The history entry of an open sheet, which Back closes. */
			panel?: boolean;
		}
	}
}

export {};
