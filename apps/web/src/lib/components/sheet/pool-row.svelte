<!-- A named value with its dice pool; tap to see how the pool adds up. -->
<script lang="ts">
	import type { PoolPart } from '@chummer/engine';
	import type { Snippet } from 'svelte';
	import { getDiceRoller } from './dice-context.ts';

	let {
		name,
		pool,
		breakdown = [],
		detail = undefined,
		children = undefined
	}: {
		name: string;
		pool: number | string;
		breakdown?: PoolPart[];
		detail?: string;
		children?: Snippet;
	} = $props();
	const roll = getDiceRoller();
</script>

<details class="group border-b last:border-b-0">
	<summary class="flex cursor-pointer list-none items-center gap-3 py-2">
		<span class="min-w-0 flex-1">
			<span class="block truncate font-medium">{name}</span>
			{#if detail}<span class="block truncate text-xs text-muted-foreground">{detail}</span>{/if}
		</span>
		<span
			class="flex size-9 shrink-0 items-center justify-center rounded-md bg-muted text-base font-semibold tabular-nums"
			aria-label="Dice pool {pool}"
		>
			{pool}
		</span>
	</summary>
	<div class="pb-3 text-sm">
		{#if breakdown.length}
			<ul class="space-y-0.5 text-muted-foreground">
				{#each breakdown as part, i (i)}
					<li class="flex justify-between">
						<span>{part.label}</span><span class="tabular-nums">
							{part.value > 0 && i > 0 ? '+' : ''}{part.value}
						</span>
					</li>
				{/each}
			</ul>
		{/if}
		{@render children?.()}
		{#if roll && typeof pool === 'number' && pool > 0}
			<button
				type="button"
				class="mt-2 rounded-md border px-3 py-1.5 text-sm font-medium hover:bg-accent"
				onclick={() => roll({ dice: pool, label: name })}
			>
				Roll {pool} dice
			</button>
		{/if}
	</div>
</details>
