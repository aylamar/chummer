<!--
	A named value with its dice pool. The pool opens the dice roller; the rest of the row opens to
	show how the pool adds up.
-->
<script lang="ts">
	import type { PoolPart } from '@chummer/engine';
	import type { Snippet } from 'svelte';
	import ExplainedValue from '../formula/explained-value.svelte';
	import { explained, poolFormula, signed, type Detail } from '../formula/formula.svelte.ts';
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
		/** One line about it. Numbers in it can have a formula of their own. */
		detail?: string | Detail[];
		/** What the roller should know besides the pool and name, such as the limit. */
		roll?: Partial<RollRequest>;
		children?: Snippet;
	} = $props();
	const open = getDiceRoller();
	const details = $derived(typeof detail === 'string' ? [] : (detail ?? []));
	const formulas = $derived(poolFormula(breakdown, pool));
	const rollable = $derived(!!open && typeof pool === 'number' && pool > 0);
	const box =
		'flex h-10 min-w-10 shrink-0 items-center justify-center rounded-md px-1 text-base font-semibold tabular-nums';
</script>

<div class="relative border-b last:border-b-0">
	<details class="group">
		<summary class="flex cursor-pointer list-none items-center gap-3 py-2">
			<span class="min-w-0 flex-1">
				<span class="block truncate font-medium">{name}</span>
				{#if details.length}
					<span class="block truncate text-xs text-muted-foreground">
						{#each details as d, i (d.label)}
							{i ? ' · ' : ''}<span {...explained(`${name}: ${d.label}`, d.formula && [d.formula])}>
								{d.label}
								{d.value}
							</span>
						{/each}
					</span>
				{:else if detail}
					<span class="block truncate text-xs text-muted-foreground">{detail}</span>
				{/if}
			</span>
			{#if rollable}
				<!-- Room for the button below, which can't be inside the summary. -->
				<span class="{box} invisible" aria-hidden="true">{pool}</span>
			{:else}
				<span class="{box} bg-muted" aria-label="Dice pool {pool}" {...explained(name, formulas)}>
					{pool}
				</span>
			{/if}
		</summary>
		<div class="pb-3 text-sm">
			{#if breakdown.length}
				<ul class="space-y-0.5 text-muted-foreground">
					{#each breakdown as part, i (i)}
						<li class="flex justify-between">
							<span>{part.label}</span><span class="tabular-nums">
								{signed(part.value, i)}
							</span>
						</li>
					{/each}
				</ul>
			{/if}
			{#if details.some((d) => d.formula)}
				<!-- A summary cannot hold buttons, so the numbers to tap are in here. -->
				<ul class="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-muted-foreground tabular-nums">
					{#each details as d (d.label)}
						{#if d.formula}
							<li>
								{d.label}
								<ExplainedValue
									title="{name}: {d.label}"
									value={d.value}
									formulas={[d.formula]}
									class="text-foreground"
								/>
							</li>
						{/if}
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
			{...explained(name, formulas)}
			onclick={() =>
				open?.({
					dice: Number(pool),
					label: name,
					parts: breakdown.length ? breakdown : undefined,
					...roll
				})}
		>
			{pool}
		</button>
	{/if}
</div>
