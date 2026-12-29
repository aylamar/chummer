<!-- A number with minus and plus buttons, big enough to tap. -->
<script lang="ts">
	import { blocked, forget } from '../ui/blocked.svelte.ts';

	let {
		label,
		value,
		min = 0,
		max = 99,
		onchange
	}: {
		label: string;
		value: number;
		min?: number;
		max?: number;
		onchange: (value: number) => void;
	} = $props();
</script>

{#snippet step(verb: string, sign: string, to: number, reason: string | false)}
	<button
		type="button"
		class="size-9 rounded-md border text-lg leading-none hover:bg-accent aria-disabled:cursor-not-allowed aria-disabled:opacity-40"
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
	<span class="w-7 text-center font-semibold tabular-nums" aria-live="polite">{value}</span>
	{@render step('Raise', '+', value + 1, value >= max && `${max} is the highest`)}
</div>
