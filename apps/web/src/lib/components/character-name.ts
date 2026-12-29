// SPDX-License-Identifier: GPL-3.0-or-later

/** What a character is called in lists, headings and titles: the alias, or the name without one. */
export const characterName = (
	identity: { alias: string; name: string },
	fallback = 'Unnamed character'
): string => identity.alias.trim() || identity.name.trim() || fallback;
