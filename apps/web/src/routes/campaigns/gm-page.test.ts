// SPDX-License-Identifier: GPL-3.0-or-later
// What the GM screen says about a character it cannot show, and what waits for the GM.
import { render } from 'svelte/server';
import { expect, it, vi } from 'vitest';
import type { GmScreen } from '#lib/server/gm-screen.ts';
import Page from './[id]/gm/+page.svelte';

vi.mock('$app/state', () => ({ page: { url: new URL('http://localhost/campaigns/k/gm') } }));

const screen = {
	id: 'k',
	name: 'Seattle',
	today: '2077-05-03',
	waiting: 0,
	dues: 0,
	stamp: '1',
	characters: [],
	npcs: [],
	broken: [],
	spoilerFree: false,
	combat: null
} satisfies GmScreen;
const text = (changes: Partial<GmScreen>) =>
	render(Page, {
		props: { data: { screen: { ...screen, ...changes }, turns: null }, form: null } as never
	}).body.replace(/<!--.*?-->/g, '');

it('names a character that cannot be shown, and says how to be rid of it', () => {
	const player = text({ broken: [{ id: 'c1', name: 'Razor', npc: false }] });
	expect(player).toMatch(/Razor cannot be shown/);
	expect(player).toMatch(/href="\/campaigns\/k"[^>]*>campaign page/);
	expect(player).not.toContain('?/npcRemove');

	const npc = text({ broken: [{ id: 'n1', name: 'Ganger', npc: true }] });
	expect(npc).toMatch(/Ganger cannot be shown/);
	expect(npc).toMatch(/action="\?\/npcRemove"[^]*name="characterId" value="n1"/);
});

it('links to requests to join and to pay that is due', () => {
	const quiet = text({});
	expect(quiet).not.toMatch(/waiting to join|settled/);
	expect(text({ waiting: 1 })).toMatch(/1 character is\s+waiting to join/);
	const busy = text({ waiting: 3, dues: 2 });
	expect(busy).toMatch(/3 characters are\s+waiting to join/);
	expect(busy).toMatch(/href="\/campaigns\/k\/time"[^>]*>\s*2 characters need/);
});
