import type { Session } from 'better-auth';
import type { AppUser } from '#lib/server/guards.ts';

// See https://svelte.dev/docs/kit/types#app.d.ts
declare global {
	namespace App {
		interface Locals {
			user?: AppUser;
			session?: Session;
		}
		interface PageState {
			/** The history entry of an open sheet, which Back closes. */
			panel?: boolean;
		}
	}
}

export {};
