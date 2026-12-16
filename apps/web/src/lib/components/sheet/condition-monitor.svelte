<!--
	A condition monitor: one box per point of damage. The owner taps a box to fill up to it, or the
	last filled box to clear it. Works without JavaScript: each box is a submit button.
-->
<script lang="ts">
	import { enhance } from '$app/forms';
	import { cn } from '#lib/utils.ts';

	let {
		label,
		track,
		boxes,
		overflow = 0,
		filled,
		threshold = 3,
		offset = 0,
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
		editable?: boolean;
	} = $props();

	let pending = $state<number | null>(null);
	const shown = $derived(pending ?? filled);
	const total = $derived(boxes + overflow);
	const marker = (n: number) =>
		n > offset && n <= boxes && (n - offset) % threshold === 0
			? `-${(n - offset) / threshold}`
			: '';
</script>

<div class="space-y-1">
	<div class="flex items-baseline justify-between text-sm">
		<span class="font-medium">{label}</span>
		<span class="text-muted-foreground" data-testid="{track}-filled">{shown} / {boxes}</span>
	</div>
	<form
		method="POST"
		action="?/damage"
		class="grid grid-cols-6 gap-1 sm:grid-cols-9"
		use:enhance={({ formData }) => {
			pending = Number(formData.get('value'));
			return async ({ update }) => {
				await update({ reset: false, invalidateAll: true });
				pending = null;
			};
		}}
	>
		<input type="hidden" name="track" value={track} />
		{#each Array.from({ length: total }, (_, i) => i + 1) as n (n)}
			{@const on = n <= shown}
			{@const isOverflow = n > boxes}
			{#if editable}
				<button
					type="submit"
					name="value"
					value={n === shown ? n - 1 : n}
					aria-label="{label} box {n}{!on && marker(n) ? ` ${marker(n)}` : ''}{on
						? ', filled'
						: ''}"
					aria-pressed={on}
					class={cn(
						'relative flex h-10 items-center justify-center rounded-md border text-xs transition-colors',
						on
							? 'border-destructive bg-destructive text-background'
							: 'bg-background hover:bg-accent',
						isOverflow && !on && 'border-dashed'
					)}
				>
					{on ? '✕' : marker(n)}
				</button>
			{:else}
				<div
					role="img"
					aria-label="{label} box {n}{!on && marker(n) ? ` ${marker(n)}` : ''}{on
						? ', filled'
						: ''}"
					class={cn(
						'flex h-10 items-center justify-center rounded-md border text-xs',
						on ? 'border-destructive bg-destructive text-background' : 'bg-background',
						isOverflow && !on && 'border-dashed'
					)}
				>
					{on ? '✕' : marker(n)}
				</div>
			{/if}
		{/each}
	</form>
</div>
