<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- The career Gear tab: search and section chips over everything the character owns. -->
<script lang="ts">
	import type { ListKind } from '@chummer/engine';
	import { FilterBar } from '#lib/components/ui/index.ts';
	import DrugsSection from '../build/drugs-section.svelte';
	import type { CharacterTime } from '#lib/server/campaign-time.ts';
	import type { Editor } from '../build/editor.svelte.ts';
	import LifestylePoints from '../build/lifestyle-points.svelte';
	import { matches } from '../search.ts';
	import { inventoryGroups } from './inventory.ts';
	import InventorySection from './inventory-section.svelte';
	import LifestylesSection from './lifestyles-section.svelte';
	import MatrixSection from './matrix-section.svelte';
	import OrdersSection from './orders-section.svelte';
	import WishlistSection from './wishlist-section.svelte';

	let {
		editor,
		time = null,
		onbuy
	}: {
		editor: Editor;
		time?: CharacterTime | null;
		onbuy: (kind: ListKind, parent?: { id: string; name: string }) => void;
	} = $props();
	const sheet = $derived(editor.sheet);
	let query = $state('');
	let picked = $state('all');
	const chips = $derived([
		{ id: 'all', label: 'All' },
		{ id: 'wishlist', label: 'Wishlist', count: editor.doc.wishlist.length || undefined },
		...inventoryGroups(editor.doc)
			.map((g) => ({ id: g.id, label: g.title, count: g.items.length }))
			.filter((c) => c.count),
		...[
			{ id: 'matrix', label: 'Matrix devices', count: sheet.matrixDevices.length },
			{ id: 'drugs', label: 'Drugs', count: sheet.drugs.length },
			{ id: 'lifestyles', label: 'Lifestyles', count: sheet.lifestyles.length }
		].filter((c) => c.count)
	]);
	// Selling the last item of a section takes its chip away: fall back to everything.
	const section = $derived(chips.some((c) => c.id === picked) ? picked : 'all');
	const searching = $derived(query.trim() !== '');
	// A search looks through everything, whichever section is picked.
	const show = (id: string) => (searching ? false : section === 'all' || section === id);
	const devices = $derived(sheet.matrixDevices.filter((d) => matches(query, d.name)));
</script>

<div class="space-y-6">
	<FilterBar
		bind:query
		label="Search gear"
		{chips}
		bind:value={
			() => (searching ? 'all' : section),
			(v) => {
				picked = v;
				query = '';
			}
		}
	/>
	{#if !searching}<OrdersSection {editor} today={time?.today ?? ''} />{/if}
	{#if !searching && section === 'wishlist'}
		<WishlistSection {editor} today={time?.today} />
	{:else if searching || section === 'all' || !['matrix', 'drugs', 'lifestyles'].includes(section)}
		<InventorySection {editor} {query} only={searching ? 'all' : section} {onbuy} />
	{/if}
	{#if show('matrix') || (searching && devices.length)}
		<MatrixSection {editor} {devices} />
	{/if}
	{#if show('drugs')}<DrugsSection {editor} />{/if}
	{#if show('lifestyles')}
		<LifestylesSection {editor} {time} onbuy={() => onbuy('lifestyle')} />
		<LifestylePoints {editor} />
	{/if}
</div>
