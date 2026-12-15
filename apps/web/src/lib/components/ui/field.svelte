<script lang="ts">
	import type { HTMLInputAttributes } from 'svelte/elements';
	import Input from './input.svelte';
	import Label from './label.svelte';

	type Props = Omit<HTMLInputAttributes, 'value'> & {
		label: string;
		name: string;
		value?: string | number | null;
		hint?: string;
	};
	let { label, name, id = name, hint = undefined, value = $bindable(), ...rest }: Props = $props();
</script>

<div class="space-y-1.5">
	<Label for={id}>{label}</Label>
	<Input {id} {name} bind:value {...rest} />
	{#if hint}<p class="text-xs text-muted-foreground">{hint}</p>{/if}
</div>
