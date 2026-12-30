<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- A calculated number: hovering over it, or a tap on a phone, shows how it is worked out. -->
<script lang="ts">
	import type { Formula } from '@chummer/engine';
	import { cn } from '#lib/utils.ts';
	import { explains } from './formula.svelte.ts';

	let {
		title,
		value,
		formulas = [],
		class: className = ''
	}: {
		/** What the number is, such as "Armor". */
		title: string;
		value: number | string;
		/** Without any, the number is plain text. */
		formulas?: Formula[];
		class?: string;
	} = $props();
</script>

{#if formulas.some((f) => f.parts.length)}
	<!-- Dashed and grey, to tell it from the dice pools, which roll. -->
	<button
		type="button"
		class={cn(
			'-mx-1 -my-1 cursor-help rounded px-1 py-1 underline decoration-muted-foreground/50 decoration-dashed underline-offset-4 hover:bg-accent',
			className
		)}
		aria-label="Explain {title}: {value}"
		{...explains(title, formulas)}
	>
		{value}
	</button>
{:else}
	{value}
{/if}
