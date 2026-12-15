<!-- A number with minus and plus buttons, big enough to tap. -->
<script lang="ts">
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

<div class="inline-flex items-center gap-1" role="group" aria-label={label}>
	<button
		type="button"
		class="size-9 rounded-md border text-lg leading-none hover:bg-accent disabled:opacity-40"
		aria-label="Lower {label}"
		disabled={value <= min}
		onclick={() => onchange(value - 1)}
	>
		−
	</button>
	<span class="w-7 text-center font-semibold tabular-nums" aria-live="polite">{value}</span>
	<button
		type="button"
		class="size-9 rounded-md border text-lg leading-none hover:bg-accent disabled:opacity-40"
		aria-label="Raise {label}"
		disabled={value >= max}
		onclick={() => onchange(value + 1)}
	>
		+
	</button>
</div>
