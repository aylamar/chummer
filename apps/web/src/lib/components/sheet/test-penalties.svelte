<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- Dice lost on some tests only, such as in withdrawal, and why. -->
<script lang="ts">
	import type { TestPenalty } from '@chummer/engine';
	import { cn } from '#lib/utils.ts';

	let { penalties, class: className }: { penalties: TestPenalty[]; class?: string } = $props();
</script>

<ul class={cn('font-medium text-destructive', className)} data-testid="test-penalties">
	{#each penalties as p, i (i)}
		<li class="wrap-anywhere">{p.value} on {p.kind} tests: {p.label}</li>
	{/each}
</ul>
