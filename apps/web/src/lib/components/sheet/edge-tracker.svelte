<!--
	Edge points: one box per point of Edge, spent from the highest number down, so that the last one
	lit is what is left. Tap a box to spend it and those above it, or the last spent box to get that
	point back. Works without JavaScript, except for burning a point.
-->
<script lang="ts">
	import { enhance } from '$app/forms';
	import { confirmFirst } from '#lib/components/ui/index.ts';
	import { cn } from '#lib/utils.ts';
	import NotSaved from './not-saved.svelte';
	import { getSheetActions } from './sheet-actions.svelte.ts';
	import { Taps } from './taps.svelte.ts';

	let {
		edge,
		spent,
		editable = false,
		burnable = false
	}: {
		edge: number;
		spent: number;
		editable?: boolean;
		/** Whether a point can be lost for good, as in career mode. */
		burnable?: boolean;
	} = $props();

	const getActions = getSheetActions();
	const actions = $derived(getActions?.());

	const taps = new Taps(() => spent);
	const shown = $derived(Math.min(taps.shown, edge));
	const boxes = $derived(Array.from({ length: Math.max(0, edge) }, (_, i) => i + 1));
</script>

<div class="space-y-2">
	<div class="flex items-baseline justify-between gap-2">
		<span class="font-medium">Edge</span>
		<span class="text-sm text-muted-foreground tabular-nums" data-testid="edge-left">
			{edge - shown} of {edge} left
		</span>
	</div>
	<form method="POST" action="?/damage" class="flex flex-wrap gap-1" use:enhance={taps.submit}>
		<input type="hidden" name="track" value="edge" />
		<input type="hidden" name="from" value={shown} />
		{#each boxes as n (n)}
			{@const upTo = edge - n + 1}
			{@const used = upTo <= shown}
			{#if editable}
				<button
					type="submit"
					name="value"
					value={upTo === shown ? upTo - 1 : upTo}
					aria-label="Edge point {n}{used ? ', spent' : ''}"
					aria-pressed={used}
					class={cn(
						'grid size-9 place-items-center rounded-full border-2 text-xs font-semibold transition-colors',
						used
							? 'border-muted-foreground/40 bg-muted text-muted-foreground line-through'
							: 'border-highlight bg-highlight/15 text-highlight hover:bg-highlight/25'
					)}
				>
					{n}
				</button>
			{:else}
				<span
					role="img"
					aria-label="Edge point {n}{used ? ', spent' : ''}"
					class={cn(
						'grid size-9 place-items-center rounded-full border-2 text-xs font-semibold',
						used
							? 'border-muted-foreground/40 bg-muted text-muted-foreground line-through'
							: 'border-highlight bg-highlight/15 text-highlight'
					)}
				>
					{n}
				</span>
			{/if}
		{/each}
		{#if editable && shown > 0}
			<button
				type="submit"
				name="value"
				value="0"
				class="ml-1 self-center text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
			>
				Refresh
			</button>
		{/if}
		<NotSaved value={taps.failed} />
	</form>
	{#if editable && burnable && actions && edge > 0}
		<form
			onsubmit={(e) => {
				e.preventDefault();
				void actions.send({ type: 'burnEdge' });
			}}
		>
			<button
				type="submit"
				disabled={actions.busy}
				class="text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline disabled:opacity-50"
				{...confirmFirst({
					title: 'Burn a point of Edge?',
					text: `Edge goes from ${edge} to ${edge - 1} for good. Raising it again costs karma.`,
					action: 'Burn Edge'
				})}
			>
				Burn a point
			</button>
		</form>
	{/if}
</div>
