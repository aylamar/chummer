<!-- A number with minus and plus buttons, big enough to tap. -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { cn } from '#lib/utils.ts';
	import { blocked, forget } from '../ui/blocked.svelte.ts';

	let {
		label,
		value,
		min = 0,
		max = 99,
		compact = false,
		after = undefined,
		onchange
	}: {
		label: string;
		value: number;
		min?: number;
		max?: number;
		/** Small enough for a line of text. The buttons can be tapped some way around them. */
		compact?: boolean;
		/** Shown right after the value, such as what it is out of. */
		after?: Snippet;
		onchange: (value: number) => void;
	} = $props();
</script>

{#snippet step(verb: string, sign: string, to: number, reason: string | false)}
	<button
		type="button"
		class={cn(
			'rounded-md border leading-none hover:bg-accent aria-disabled:cursor-not-allowed aria-disabled:opacity-40',
			compact
				? 'relative size-7 text-sm text-muted-foreground before:absolute before:-inset-2 hover:text-foreground pointer-fine:size-5 pointer-fine:rounded pointer-fine:text-xs pointer-fine:before:-inset-1'
				: 'size-9 text-lg'
		)}
		aria-label="{verb} {label}"
		onclick={() => onchange(to)}
		{...reason ? blocked(reason) : {}}
		{@attach reason ? forget : undefined}
	>
		{sign}
	</button>
{/snippet}

<div class="inline-flex items-center gap-1" role="group" aria-label={label}>
	{@render step('Lower', '−', value - 1, value <= min && `${min} is the lowest`)}
	<span class={cn(compact && 'min-w-9 text-center tabular-nums')}>
		<span
			class={compact ? 'font-semibold' : 'inline-block w-7 text-center font-semibold tabular-nums'}
			aria-live="polite"
		>
			{value}
		</span>{@render after?.()}
	</span>
	{@render step('Raise', '+', value + 1, value >= max && `${max} is the highest`)}
</div>
