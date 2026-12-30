// SPDX-License-Identifier: GPL-3.0-or-later
// The account settings that are a choice from a list, and what they can be. To add one: a line here,
// a column of the same name in user_settings, its default in user-settings.ts, and a row on the
// account page.
import { THEMES } from './theme.ts';

export const SETTINGS = {
	theme: THEMES,
	/** Who rolls: the app, or the player, who types in what real dice show. */
	dice: ['app', 'own'],
	/** The first day of a week in calendars. */
	weekStart: ['sunday', 'monday', 'saturday'],
	/** The page after logging in (start-page.ts). */
	start: ['home', 'characters', 'character', 'campaign', 'gm', 'last']
} as const;

export type Choices = { [K in keyof typeof SETTINGS]: (typeof SETTINGS)[K][number] };

/** The settings among some form fields. Null when one has a value that is not on its list. */
export function readChoices(fields: Iterable<[string, unknown]>): Partial<Choices> | null {
	const out: Record<string, unknown> = {};
	for (const [name, value] of fields) {
		if (!Object.hasOwn(SETTINGS, name)) continue;
		if (!(SETTINGS[name as keyof Choices] as readonly unknown[]).includes(value)) return null;
		out[name] = value;
	}
	return out;
}

/** Start pages that depend on what was open last, so the app has to remember it. */
export const remembersPages = (start: Choices['start']) =>
	start === 'character' || start === 'campaign' || start === 'gm' || start === 'last';
