// SPDX-License-Identifier: GPL-3.0-or-later
// Links from the character sheet to the matching tab of the builder or the career page.

/** The editor tab for each sheet tab, as `?tab=` names it, and what the link is called. */
const TARGETS: Record<string, { build: string; career: string; label: string }> = {
	overview: { build: 'attributes', career: 'advance', label: 'Edit attributes' },
	skills: { build: 'skills', career: 'advance#skills', label: 'Edit skills' },
	magic: { build: 'magic', career: 'magic', label: 'Edit magic' },
	gear: { build: 'gear', career: 'gear', label: 'Edit gear' },
	contacts: { build: 'contacts', career: 'contacts', label: 'Edit contacts' },
	notes: { build: 'basics', career: 'profile', label: 'Edit profile and notes' }
};

export function editLink(base: string, created: boolean, sheetTab: string) {
	const t = TARGETS[sheetTab] ?? TARGETS.overview;
	return {
		href: created ? `${base}/career?tab=${t.career}` : `${base}/build?tab=${t.build}`,
		label: t.label
	};
}

/** The editor tab a `?tab=` value names, if the character has it. */
export function tabFrom(name: string | null, tabs: readonly string[]): string | undefined {
	// Buying moved from its own tab into Gear; old links still work.
	const want = name?.toLowerCase() === 'buy' ? 'gear' : name?.toLowerCase();
	return tabs.find(
		(t) => t.toLowerCase() === want || (want === 'magic' && t.toLowerCase() === 'resonance')
	);
}
