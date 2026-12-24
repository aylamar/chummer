<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- An item's name that opens what the item does. Plain text where nothing is known about it. -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { getItemInfo } from './item-info.ts';

	let { id, children }: { id: string; children: Snippet } = $props();
	const ctx = getItemInfo();
</script>

{#if ctx?.get(id)}
	<button
		type="button"
		class="rounded-sm text-left underline decoration-muted-foreground/50 decoration-dotted underline-offset-4 hover:decoration-current"
		aria-haspopup="dialog"
		onclick={() => ctx.open(id)}
	>
		{@render children()}
	</button>
{:else}
	{@render children()}
{/if}
