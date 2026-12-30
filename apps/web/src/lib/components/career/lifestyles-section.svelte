<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- The character's lifestyles in play: buy one, or pay for more time. -->
<script lang="ts">
	import { nuyen } from '#lib/rules/numbers.ts';
	import { mediumDate } from '#lib/campaign-dates.ts';
	import { Button } from '#lib/components/ui/index.ts';
	import { paidUntil } from '#lib/rules/dues.ts';
	import type { CharacterTime } from '#lib/server/campaign-time.ts';
	import ExplainedValue from '../formula/explained-value.svelte';
	import { priced } from '../formula/formula.svelte.ts';
	import type { Editor } from '../build/editor.svelte.ts';

	let {
		editor,
		time = null,
		onbuy
	}: { editor: Editor; time?: CharacterTime | null; onbuy: () => void } = $props();
	const have = $derived(editor.career?.balances.nuyen ?? 0);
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
						{l.increment}{l.months === 1 ? '' : 's'},
						<ExplainedValue
							title="{l.name}: Cost"
							value={nuyen(l.cost)}
							formulas={priced(l.formula)}
						/> a {l.increment}
						{#if time && l.cost}
							· paid until {mediumDate(paidUntil(l, l.increment, time, time.today))}
						{/if}
					</span>
				</span>
				<Button
					size="sm"
					variant="outline"
					type="button"
					aria-label="Pay a {l.increment} of {l.name}"
					blocked={l.cost > have && `Needs ${nuyen(l.cost - have)} more`}
					disabled={editor.busy}
					onclick={() => void editor.send([{ type: 'payLifestyle', id: l.id }])}
				>
					Pay a {l.increment}
				</Button>
			</li>
		{:else}
			<li class="py-2 text-muted-foreground">None.</li>
		{/each}
	</ul>
</section>
