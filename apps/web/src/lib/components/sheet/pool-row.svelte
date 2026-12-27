<!--
	A named value with its dice pool. The pool opens the dice roller; the rest of the row opens to
	show how the pool adds up.
-->
<script lang="ts">
	import type { PoolPart } from '@chummer/engine';
	import type { Snippet } from 'svelte';
	import { getDiceRoller, type RollRequest } from './dice-context.ts';

	let {
		name,
		pool,
		breakdown = [],
		detail = undefined,
		roll = {},
		children = undefined
	}: {
		name: string;
		pool: number | string;
		breakdown?: PoolPart[];
		detail?: string;
		/** What the roller should know besides the pool and name, such as the limit. */
		roll?: Partial<RollRequest>;
		children?: Snippet;
	} = $props();
	const open = getDiceRoller();
	const rollable = $derived(!!open && typeof pool === 'number' && pool > 0);
	const box =
		'flex h-10 min-w-10 shrink-0 items-center justify-center rounded-md px-1 text-base font-semibold tabular-nums';
</script>

<div class="relative border-b last:border-b-0">
	<details class="group">
		<summary class="flex cursor-pointer list-none items-center gap-3 py-2">
			<span class="min-w-0 flex-1">
				<span class="block truncate font-medium">{name}</span>
				{#if detail}<span class="block truncate text-xs text-muted-foreground">{detail}</span>{/if}
			</span>
			{#if rollable}
				<!-- Room for the button below, which can't be inside the summary. -->
				<span class="{box} invisible" aria-hidden="true">{pool}</span>
			{:else}
				<span class="{box} bg-muted" aria-label="Dice pool {pool}">{pool}</span>
			{/if}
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
		</div>
	</details>
	{#if rollable}
		<button
			type="button"
			class="{box} absolute top-2 right-0 border border-primary/40 bg-primary/10 hover:bg-primary/20"
			aria-label="Roll {name}: {pool}"
			onclick={() => open?.({ dice: Number(pool), label: name, ...roll })}
		>
			{pool}
		</button>
	{/if}
</div>
