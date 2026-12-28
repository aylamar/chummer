<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- Karma and nuyen from the GM that going back to an earlier version took away. -->
<script lang="ts">
	import { mediumDate } from '#lib/campaign-dates.ts';
	import { awardText, type WaitingAward } from '#lib/rules/awards.ts';

	let { awards }: { awards: WaitingAward[] } = $props();
</script>

<ul class="max-w-xl space-y-2" data-testid="awards">
	{#each awards as a (a.id)}
		<li>
			<div class="flex justify-between gap-4 font-medium">
				<span class="wrap-anywhere">{a.reason}</span>
				<span class="shrink-0 tabular-nums">+{awardText(a)}</span>
			</div>
			<p class="text-xs text-muted-foreground">From the GM on {mediumDate(a.date)}</p>
		</li>
	{/each}
</ul>
