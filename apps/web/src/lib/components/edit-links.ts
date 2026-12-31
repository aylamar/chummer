// SPDX-License-Identifier: GPL-3.0-or-later
// Links from the character sheet to the matching tab of the builder or the career page.

/** The editor tab for each sheet tab, as `?tab=` names it, and what the link is called. */
const TARGETS: Record<string, { build: string; career: string; label: string }> = {
	overview: { build: 'attributes', career: 'advance', label: 'Edit attributes' },
	actions: { build: 'skills', career: 'advance#skills', label: 'Edit skills' },
	skills: { build: 'skills', career: 'advance#skills', label: 'Edit skills' },
	magic: { build: 'magic', career: 'magic', label: 'Edit magic' },
	gear: { build: 'gear', career: 'gear', label: 'Edit gear' },
	matrix: { build: 'gear', career: 'gear', label: 'Edit gear' },
	contacts: { build: 'contacts', career: 'contacts', label: 'Edit contacts' },
	notes: { build: 'basics', career: 'profile', label: 'Edit profile' }
};

/** `from` names the sheet tab in the address, so that Done can return to it. */
export function editLink(base: string, created: boolean, sheetTab: string) {
	const t = TARGETS[sheetTab] ?? TARGETS.overview;
	const [tab, section] = (created ? t.career : t.build).split('#');
	return {
		href: `${base}/${created ? 'career' : 'build'}?tab=${tab}&from=${sheetTab}${section ? `#${section}` : ''}`,
		label: t.label
	};
}

/** The sheet tab that shows what each editor tab changes. The rest are on the overview. */
const SHEET_TABS: Record<string, string> = {
	skills: 'skills',
	qualities: 'skills',
	magic: 'magic',
	resonance: 'magic',
	gear: 'gear',
	contacts: 'contacts',
	profile: 'notes'
};

/** Where Done goes: the tab the editor was opened from, or the one for the editor's open tab. */
export function doneLink(base: string, from: string | null, editorTab: string) {
	const tab = from ?? SHEET_TABS[editorTab.toLowerCase()] ?? 'overview';
	return tab === 'overview' ? base : `${base}?tab=${encodeURIComponent(tab)}`;
}

/** The editor tab a `?tab=` value names, if the character has it. */
export function tabFrom(name: string | null, tabs: readonly string[]): string | undefined {
	// Buying moved from its own tab into Gear; old links still work.
	const want = name?.toLowerCase() === 'buy' ? 'gear' : name?.toLowerCase();
	return tabs.find(
		(t) => t.toLowerCase() === want || (want === 'magic' && t.toLowerCase() === 'resonance')
	);
}
