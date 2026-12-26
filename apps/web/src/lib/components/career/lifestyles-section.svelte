<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- The character's lifestyles in play: buy one, or pay another month. -->
<script lang="ts">
	import { Button } from '#lib/components/ui/index.ts';
	import type { Editor } from '../build/editor.svelte.ts';

	let { editor, onbuy }: { editor: Editor; onbuy: () => void } = $props();
	const nuyen = (n: number) => `${n.toLocaleString('en-US')}¥`;
</script>

<section class="space-y-1" aria-labelledby="career-lifestyles-heading">
	<div class="flex items-center justify-between gap-2">
		<h3 id="career-lifestyles-heading" class="font-semibold">
			Lifestyles
			<span class="font-normal text-muted-foreground">({editor.sheet.lifestyles.length})</span>
		</h3>
		<Button size="sm" variant="outline" type="button" onclick={onbuy}>Buy lifestyle</Button>
	</div>
	<ul class="divide-y text-sm" data-testid="career-lifestyles">
		{#each editor.sheet.lifestyles as l (l.id)}
			<li class="flex items-center justify-between gap-2 py-2">
				<span class="min-w-0 flex-1">
					<span class="block font-medium">{l.name}</span>
					<span class="block text-xs text-muted-foreground">
						{l.months}
						{l.months === 1 ? 'month' : 'months'}, {nuyen(l.cost)} a month
					</span>
				</span>
				<Button
					size="sm"
					variant="outline"
					type="button"
					aria-label="Pay a month of {l.name}"
					disabled={l.cost > (editor.career?.balances.nuyen ?? 0) || editor.busy}
					onclick={() => void editor.send([{ type: 'payLifestyle', id: l.id }])}
				>
					Pay a month
				</Button>
			</li>
		{:else}
			<li class="py-2 text-muted-foreground">None.</li>
		{/each}
	</ul>
</section>
