<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- Says on a character's pages that something it ordered has arrived, with the way to its gear. -->
<script lang="ts">
	import { Button } from '#lib/components/ui/index.ts';

	let {
		names,
		href = undefined,
		onopen = undefined
	}: { names: string[]; href?: string; onopen?: () => void } = $props();
</script>

{#if names.length}
	<div
		class="flex flex-wrap items-center justify-between gap-2 rounded-md border border-primary/40 bg-primary/10 px-3 py-2 text-sm"
		data-testid="arrived-notice"
	>
		<span class="min-w-0 wrap-anywhere">
			{names.length === 1 ? `${names[0]} has` : `${names.length} orders have`} arrived.
		</span>
		<Button size="sm" variant="outline" {href} onclick={onopen}>
			Go to {names.length === 1 ? 'the order' : 'the orders'}
		</Button>
	</div>
{/if}
