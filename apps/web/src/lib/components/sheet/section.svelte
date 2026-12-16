<script lang="ts">
	import type { Snippet } from 'svelte';
	import { Card } from '#lib/components/ui/index.ts';

	let {
		title,
		count = undefined,
		children
	}: { title: string; count?: number; children: Snippet } = $props();
</script>

<section class="space-y-2">
	<h3
		class="text-sm font-semibold tracking-wide text-muted-foreground uppercase before:mr-2 before:inline-block before:h-3.5 before:w-1 before:rounded-full before:bg-primary before:align-[-0.15em]"
	>
		{title}{#if count !== undefined}<span class="ml-1 font-normal">({count})</span>{/if}
	</h3>
	<Card class="p-3">
		{@render children()}
	</Card>
</section>
