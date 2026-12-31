<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- Formulas line by line, each with its total under it. -->
<script lang="ts">
	import type { Formula } from '@chummer/engine';
	import { partName } from '../attribute-names.ts';
	import { signed } from './formula.svelte.ts';

	let { formulas }: { formulas: Formula[] } = $props();
</script>

<div class="space-y-2">
	{#each formulas as f, n (n)}
		<div>
			<ul class="space-y-0.5 text-muted-foreground">
				{#each f.parts as p, i (i)}
					<li class="flex justify-between gap-4">
						<span class="min-w-0 wrap-anywhere">{partName(p.label)}</span>
						<span class="tabular-nums">{signed(p.value, i)}</span>
					</li>
				{/each}
			</ul>
			<p class="mt-1 flex justify-between gap-4 border-t pt-1 font-semibold">
				<span>{f.label ?? 'Total'}</span><span class="tabular-nums">{f.total}</span>
			</p>
		</div>
	{/each}
</div>
