<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- Search and section chips above a long list. Chips scroll sideways on phones. -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import SearchIcon from '@lucide/svelte/icons/search';
	import { cn } from '#lib/utils.ts';
	import { edgeFade } from './edge-fade.ts';
	import Input from './input.svelte';

	let {
		query = $bindable(),
		label,
		chips = [],
		value = $bindable('all'),
		extra = undefined
	}: {
		query: string;
		/** What is searched, as the placeholder and the accessible name. */
		label: string;
		chips?: { id: string; label: string; count?: number }[];
		value?: string;
		extra?: Snippet;
	} = $props();
</script>

<div class="space-y-2" role="search">
	<div class="flex items-center gap-3">
		<div class="relative min-w-0 flex-1">
			<SearchIcon
				class="pointer-events-none absolute top-3 left-3 size-4 text-muted-foreground"
				aria-hidden="true"
			/>
			<Input
				type="search"
				class="peer pl-9"
				bind:value={query}
				placeholder={label}
				aria-label={label}
				aria-keyshortcuts="/"
			/>
			{#if !query}
				<kbd
					class="pointer-events-none absolute top-2.5 right-3 hidden rounded border bg-muted px-1.5 text-xs leading-5 text-muted-foreground peer-focus:hidden lg:block"
					aria-hidden="true"
				>
					/
				</kbd>
			{/if}
		</div>
		{@render extra?.()}
	</div>
	{#if chips.length}
		<div
			class="-mx-4 flex [scrollbar-width:none] gap-1.5 overflow-x-auto px-4 py-0.5 md:mx-0 md:flex-wrap md:px-0"
			role="group"
			aria-label="Show"
			{@attach edgeFade}
		>
			{#each chips as c (c.id)}
				{@const on = value === c.id}
				<button
					type="button"
					aria-pressed={on}
					class={cn(
						'h-9 shrink-0 rounded-full border px-3 text-sm whitespace-nowrap transition-colors',
						on
							? 'border-primary bg-accent font-medium text-accent-foreground'
							: 'text-muted-foreground hover:bg-accent hover:text-accent-foreground'
					)}
					onclick={() => (value = c.id)}
				>
					{c.count === undefined ? c.label : `${c.label} ${c.count}`}
				</button>
			{/each}
		</div>
	{/if}
</div>
