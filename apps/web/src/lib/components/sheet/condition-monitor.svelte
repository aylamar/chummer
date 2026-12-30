<!--
	A condition monitor laid out like a paper sheet: one row per wound modifier step (CMThreshold
	boxes), with the modifier at the end of the row, and overflow rows below. The owner taps a box
	to fill up to it, or the last filled box to clear it. Works without JavaScript: each box is a
	submit button.
-->
<script lang="ts">
	import type { Formula } from '@chummer/engine';
	import { enhance } from '$app/forms';
	import { cn } from '#lib/utils.ts';
	import ExplainedValue from '../formula/explained-value.svelte';
	import NotSaved from './not-saved.svelte';
	import { Taps } from './taps.svelte.ts';

	let {
		label,
		track,
		boxes,
		overflow = 0,
		filled,
		threshold = 3,
		offset = 0,
		formulas = undefined,
		editable = false
	}: {
		label: string;
		track: 'physical' | 'stun';
		boxes: number;
		overflow?: number;
		filled: number;
		/** Boxes per wound modifier (CMThreshold). */
		threshold?: number;
		/** Boxes before the first wound modifier is lost (CMThresholdOffset). */
		offset?: number;
		/** How the number of boxes is worked out. */
		formulas?: Formula[];
		editable?: boolean;
	} = $props();

	const taps = new Taps(() => filled);
	const shown = $derived(taps.shown);
	const step = $derived(Math.max(1, threshold));

	interface Row {
		boxes: number[];
		/** The wound modifier reached when the row is full, e.g. "-1". */
		marker: string;
		overflow: boolean;
	}
	// Rows: the boxes before the offset, then one row per threshold, then overflow in rows of the
	// same width.
	const rows = $derived.by(() => {
		const out: Row[] = [];
		const range = (from: number, to: number) =>
			Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);
		let n = 1;
		if (offset > 0) {
			out.push({ boxes: range(1, Math.min(offset, boxes)), marker: '', overflow: false });
			n = offset + 1;
		}
		while (n <= boxes) {
			const end = Math.min(n + step - 1, boxes);
			const full = (end - offset) % step === 0;
			out.push({
				boxes: range(n, end),
				marker: full ? `-${(end - offset) / step}` : '',
				overflow: false
			});
			n = end + 1;
		}
		const last = boxes + overflow;
		while (n <= last) {
			const end = Math.min(n + step - 1, last);
			out.push({ boxes: range(n, end), marker: '', overflow: true });
			n = end + 1;
		}
		return out;
	});
	const width = $derived(Math.max(step, offset > 0 ? Math.min(offset, boxes) : 0));
	const wound = $derived(
		shown > offset ? -Math.floor((Math.min(shown, boxes) - offset) / step) : 0
	);
	const name = (n: number, on: boolean, marker: string) =>
		`${label} box ${n}${!on && marker ? ` ${marker}` : ''}${on ? ', filled' : ''}`;
</script>

<div class="space-y-2">
	<div class="flex items-baseline justify-between gap-2">
		<span class="font-medium">{label}</span>
		<span class="text-sm text-muted-foreground tabular-nums" data-testid="{track}-filled">
			{shown} / <ExplainedValue title="{label} boxes" value={boxes} {formulas} />
		</span>
	</div>
	<form method="POST" action="?/damage" class="space-y-1" use:enhance={taps.submit}>
		<input type="hidden" name="track" value={track} />
		<input type="hidden" name="from" value={shown} />
		{#each rows as row, r (r)}
			{#if row.overflow && !rows[r - 1]?.overflow}
				<p class="pt-1 text-xs text-muted-foreground">Overflow</p>
			{/if}
			<div class="flex items-center gap-1.5">
				<div
					class="grid gap-1"
					style="grid-template-columns: repeat({width}, minmax(0, {row.overflow ? 1.75 : 2.5}rem))"
				>
					{#each row.boxes as n, i (n)}
						{@const on = n <= shown}
						{@const marker = i === row.boxes.length - 1 ? row.marker : ''}
						{#if editable}
							<button
								type="submit"
								name="value"
								value={n === shown ? n - 1 : n}
								aria-label={name(n, on, marker)}
								aria-pressed={on}
								class={cn(
									row.overflow
										? 'flex aspect-square items-center justify-center rounded border text-[0.6rem] font-semibold transition-colors'
										: 'flex aspect-square items-center justify-center rounded-md border text-sm font-semibold transition-colors',
									on
										? track === 'stun'
											? 'border-secondary bg-secondary text-background'
											: 'border-destructive bg-destructive text-background'
										: 'bg-background hover:bg-accent',
									row.overflow && !on && 'border-dashed'
								)}
							>
								{on ? '✕' : ''}
							</button>
						{:else}
							<div
								role="img"
								aria-label={name(n, on, marker)}
								class={cn(
									row.overflow
										? 'flex aspect-square items-center justify-center rounded border text-[0.6rem] font-semibold'
										: 'flex aspect-square items-center justify-center rounded-md border text-sm font-semibold',
									on
										? track === 'stun'
											? 'border-secondary bg-secondary text-background'
											: 'border-destructive bg-destructive text-background'
										: 'bg-background',
									row.overflow && !on && 'border-dashed'
								)}
							>
								{on ? '✕' : ''}
							</div>
						{/if}
					{/each}
				</div>
				<span
					class={cn(
						'w-7 shrink-0 text-right text-xs tabular-nums',
						row.marker && row.boxes.at(-1)! <= shown
							? 'font-semibold text-destructive'
							: 'text-muted-foreground'
					)}
					aria-hidden="true"
				>
					{row.marker}
				</span>
			</div>
		{/each}
		{#if editable && shown > 0}
			<button
				type="submit"
				name="value"
				value="0"
				class="mt-1 text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
			>
				Heal all {label.toLowerCase()}
			</button>
		{/if}
		<NotSaved value={taps.failed} />
	</form>
	{#if wound}
		<p class="sr-only">{label} wound modifier {wound}</p>
	{/if}
</div>
