<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!--
	A long item list folded into smart groups: one row for each group, with the names of what is in
	it. Short lists are shown as they are.
-->
<script lang="ts" generics="T extends Groupable & { id: string }">
	import type { Snippet } from 'svelte';
	import { DisclosureRow } from '#lib/components/ui/index.ts';
	import { groupBy } from './group-by.svelte.ts';
	import { groupItems, type Groupable, type GroupKind } from './item-groups.ts';

	let {
		kind,
		items,
		searching = false,
		startOpen = false,
		children
	}: {
		kind: GroupKind;
		items: T[];
		/** Items are search results: open every group so the matches show. */
		searching?: boolean;
		/** Show the groups open, for lists that are needed at a glance. */
		startOpen?: boolean;
		/** Renders the items of one group. */
		children: Snippet<[T[]]>;
	} = $props();

	const groups = $derived(groupItems(kind, items, groupBy.mode));
	// Searching opens groups without changing which ones were open before.
	let opened = $state<Record<string, boolean>>({});
	const key = (id: string) => `${groupBy.mode}:${searching}:${id}`;
</script>

<ul class="divide-y" data-testid="groups-{kind}">
	{#each groups as g (`${groupBy.mode}:${g.id}`)}
		{@const open = opened[key(g.id)] ?? (searching || startOpen)}
		<DisclosureRow
			title="{g.title} ({g.items.length})"
			subtitle={open ? '' : [...new Set(g.items.map((it) => it.name))].join(' · ')}
			bind:open={() => open, (v) => (opened[key(g.id)] = v)}
		>
			{@render children(g.items)}
		</DisclosureRow>
	{/each}
</ul>
