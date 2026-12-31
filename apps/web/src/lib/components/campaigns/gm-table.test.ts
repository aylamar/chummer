// SPDX-License-Identifier: GPL-3.0-or-later
import { render } from 'svelte/server';
import { expect, it } from 'vitest';
import type { GmCharacter } from '#lib/server/gm-screen.ts';
import GmTable from './gm-table.svelte';

const runner = {
	id: 'c1',
	name: 'Razor',
	metatype: 'Elf',
	player: 'dana',
	portrait: false,
	career: true,
	hasRuleset: true,
	shortNuyen: 0,
	shortKarma: 0,
	physical: { filled: 0, boxes: 10, overflow: 3 },
	stun: { filled: 0, boxes: 10 },
	edge: { spent: 0, total: 3 },
	overwatch: null,
	wounds: 0,
	sustaining: 0,
	penalties: [],
	armor: 12,
	initiative: '9 + 1d6',
	astral: null,
	pools: [
		{ name: 'Perception', dice: 9 },
		{ name: 'Sneaking', dice: null }
	],
	typedWeapons: [],
	weapons: [],
	formulas: {},
	gremlins: 0,
	qualities: [],
	fight: { modes: {}, down: false, edge: 3, reaction: 4, intuition: 5 }
} satisfies GmCharacter;
const page = (changes: Partial<GmCharacter>) =>
	render(GmTable, {
		props: {
			campaignId: 'k',
			label: 'Character',
			characters: [{ ...runner, ...changes }],
			onattack: () => {}
		}
	}).body;
const short = (changes: Partial<GmCharacter>) =>
	/data-testid="short">([^<]*)/.exec(page(changes))?.[1].trim();

it('says what a character is short of', () => {
	expect(short({})).toBeUndefined();
	expect(short({ shortNuyen: 12500 })).toBe('12,500¥ short for lifestyles');
	expect(short({ shortKarma: 7 })).toBe('7 karma short for training');
	expect(short({ shortNuyen: 500, shortKarma: 7 })).toBe(
		'500¥ short for lifestyles, 7 karma short for training'
	);
});

it('says when the ruleset of a character is gone', () => {
	expect(page({})).not.toContain('Its ruleset was deleted');
	expect(page({ hasRuleset: false })).toContain('Its ruleset was deleted');
});

it('explains the numbers that have a formula', () => {
	const armor = [{ parts: [{ label: 'Lined Coat', value: 12 }], total: 12 }];
	expect(page({})).not.toContain('Explain');
	expect(page({ formulas: { armor } })).toContain('aria-label="Explain Razor: Armor: 12"');
});
