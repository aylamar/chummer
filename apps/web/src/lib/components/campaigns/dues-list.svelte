<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- A character's day-job pay and lifestyles: what falls due, and until when the rest is paid. -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { mediumDate, monthName } from '#lib/campaign-dates.ts';
	import type { Dues, LifestyleDue } from '#lib/rules/dues.ts';

	let { dues, edit }: { dues: Dues; edit?: Snippet<[LifestyleDue]> } = $props();
	const nuyen = (n: number) => `${n.toLocaleString('en-US')}¥`;
	const times = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;
</script>

<ul class="max-w-xl space-y-2">
	{#if dues.pay}
		{@const { months, from, monthly, total } = dues.pay}
		<li>
			<div class="flex justify-between gap-4 font-medium">
				<span>Pay</span><span class="tabular-nums">+{nuyen(total)}</span>
			</div>
			<p class="text-xs text-muted-foreground">
				{from}, {months.length > 3
					? `${months.length} months of ${nuyen(monthly)}`
					: months.map(monthName).join(', ')}
			</p>
		</li>
	{/if}
	{#each dues.lifestyles as l (l.id)}
		<li>
			<div class="flex justify-between gap-4" class:font-medium={l.due}>
				<span class="wrap-anywhere">{l.name}</span>
				{#if l.due}<span class="tabular-nums">−{nuyen(l.due * l.cost)}</span>{/if}
			</div>
			<p class="text-xs text-muted-foreground">
				{#if l.purchased}
					Owned, so nothing is due.
				{:else if !l.cost}
					Costs nothing.
				{:else if l.due}
					{times(l.due, l.unit)} at {nuyen(l.cost)}, paid until {mediumDate(l.next)} after that.
				{:else}
					Paid until {mediumDate(l.paidUntil)}.
				{/if}
			</p>
			{#if l.affordable < l.due}
				<p class="text-xs font-medium text-destructive">
					{l.affordable
						? `Enough nuyen for ${times(l.affordable, l.unit)} only.`
						: 'Not enough nuyen.'}
				</p>
			{/if}
			{#if !l.purchased && l.cost}{@render edit?.(l)}{/if}
		</li>
	{/each}
	{#if !dues.pay && !dues.lifestyles.length}
		<li class="text-muted-foreground">No day job and no lifestyle.</li>
	{/if}
</ul>
