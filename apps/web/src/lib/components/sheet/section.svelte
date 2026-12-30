<script lang="ts">
	import type { Snippet } from 'svelte';
	import { cn } from '#lib/utils.ts';
	import { Card } from '#lib/components/ui/index.ts';

	let {
		title,
		id = undefined,
		count = undefined,
		class: className = '',
		children
	}: {
		title: string;
		/** For links to it. */
		id?: string;
		count?: number;
		class?: string;
		children: Snippet;
	} = $props();
</script>

<section {id} class={cn('min-w-0 space-y-2', className)}>
	<h3
		class="text-sm font-semibold tracking-wide text-muted-foreground uppercase before:mr-2 before:inline-block before:h-3.5 before:w-1 before:rounded-full before:bg-primary before:align-[-0.15em]"
	>
		{title}{#if count !== undefined}<span class="ml-1 font-normal">({count})</span>{/if}
	</h3>
	<Card class="p-3 wrap-break-word">
		{@render children()}
	</Card>
</section>
