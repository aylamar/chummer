// SPDX-License-Identifier: GPL-3.0-or-later
import { render } from 'svelte/server';
import { expect, it } from 'vitest';
import type { RulesetPreview } from '#lib/server/change-ruleset.ts';
import RulesetChanges from './ruleset-changes.svelte';

const nothing: RulesetPreview = {
	ruleset: { id: 'r', name: 'Core only' },
	settings: null,
	unmatched: [],
	found: [],
	offBooks: [],
	totals: [],
	pools: [],
	problems: [],
	blocking: []
};
/** The text on the page, with table cells and list items set apart. */
const text = (changes: Partial<RulesetPreview>) =>
	render(RulesetChanges, { props: { preview: { ...nothing, ...changes }, current: 'Old rules' } })
		.body.replace(/<!--.*?-->/g, '')
		.replace(/<[^>]+>/g, '|')
		.replace(/\s+/g, ' ')
		.replace(/(\| ?)+/g, '|');

it('says so when nothing changes', () => {
	expect(text({})).toContain('Nothing on the sheet changes.');
	expect(text({ blocking: ['x'] })).not.toContain('Nothing on the sheet changes.');
	expect(text({ problems: ['x'] })).not.toContain('Nothing on the sheet changes.');
});

it('shows each total now and after the change', () => {
	const page = text({
		totals: [
			{ label: 'Nuyen', from: 12500, to: 9000.5 },
			{ label: 'Physical limit', from: 6, to: 5 }
		],
		pools: [{ label: 'Pistols', from: 12, to: 10 }]
	});
	expect(page).toContain('|Total|Now|After|');
	expect(page).toContain('|Nuyen|12,500|9,000.5|');
	expect(page).toContain('|Physical limit|6|5|');
	expect(page).toContain('1 skill dice pool change');
	expect(page).toContain('|Pistols|12|10|');
	expect(page).not.toContain('Nothing on the sheet changes.');
});

it('lists the items, settings and problems', () => {
	const item = { kind: 'gear', name: 'Medkit', source: 'SR5' };
	const page = text({
		settings: { from: 'Standard', to: 'Street level' },
		found: [item],
		unmatched: [item, { kind: 'gear', name: 'House item' }],
		offBooks: [{ book: 'R&G', items: ['Ares Alpha', 'Katana'] }],
		problems: ['Too much karma'],
		blocking: ['Magic is too high']
	} as Partial<RulesetPreview>);
	expect(page).toMatch(/Street level instead of Standard/);
	expect(page).toMatch(/Now in the ruleset \(1\).*Old rules has no rules data.*Gear: Medkit/);
	expect(page).toMatch(/Not in Core only \(2\).*Medkit \(SR5\).*House item\|/);
	expect(page).toMatch(/R&amp;G \(2 items\): Ares Alpha, Katana/);
	expect(page).toMatch(/New in the build check\|Too much karma/);
	expect(page).toMatch(/other edits will not save:\|Magic is too high/);
});
