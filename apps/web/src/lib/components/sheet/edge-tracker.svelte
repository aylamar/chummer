<!--
	Edge points: one box per point of Edge. Spent points are filled; tap a box to spend up to it, or
	the last spent box to get that point back. Works without JavaScript.
-->
<script lang="ts">
	import { enhance } from '$app/forms';
	import { cn } from '#lib/utils.ts';
	import { keepPage } from '../keep-page.ts';
	import NotSaved from './not-saved.svelte';

	let {
		edge,
		spent,
		editable = false
	}: { edge: number; spent: number; editable?: boolean } = $props();

	let pending = $state<number | null>(null);
	/** What was tapped when it could not be saved. */
	let failed = $state<number | null>(null);
	const submit = keepPage({
		start: (data) => {
			failed = null;
			pending = Number(data.get('value'));
		},
		onerror: () => (failed = pending),
		end: () => (pending = null),
		reset: false
	});
	const shown = $derived(Math.min(pending ?? spent, edge));
	const boxes = $derived(Array.from({ length: Math.max(0, edge) }, (_, i) => i + 1));
</script>

<div class="space-y-2">
	<div class="flex items-baseline justify-between gap-2">
		<span class="font-medium">Edge</span>
		<span class="text-sm text-muted-foreground tabular-nums" data-testid="edge-left">
			{edge - shown} of {edge} left
		</span>
	</div>
	<form method="POST" action="?/damage" class="flex flex-wrap gap-1" use:enhance={submit}>
		<input type="hidden" name="track" value="edge" />
		{#each boxes as n (n)}
			{@const used = n <= shown}
			{#if editable}
				<button
					type="submit"
					name="value"
					value={n === shown ? n - 1 : n}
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
		<NotSaved value={failed} />
	</form>
</div>
