<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!--
	Orders something for delivery in a campaign: the player enters how the Availability Test went,
	and the day it arrives follows from the price. The day can be changed, as the GM has the last word.
-->
<script lang="ts">
	import { delivery } from '@chummer/engine';
	import { addDays, isDate, mediumDate } from '#lib/campaign-dates.ts';
	import { Button, Input } from '#lib/components/ui/index.ts';

	let {
		name,
		price,
		avail = '',
		pool = undefined,
		today,
		blocked = undefined,
		disabled = false,
		onorder
	}: {
		name: string;
		/** The price that its delivery time goes by. */
		price: number;
		avail?: string;
		/** The character's Negotiation dice. */
		pool?: number;
		/** The day it is in the campaign. */
		today: string;
		blocked?: string;
		disabled?: boolean;
		onorder: (arrives: string) => void;
	} = $props();
	const uid = $props.id();
	let hits = $state<number | null>(1);
	const plan = $derived(delivery(price, hits ?? 0));
	// Another price or result works the day out again.
	let arrives = $derived(addDays(today, plan.days));
	const days = (n: number) => (n === 0 ? 'the same day' : n === 1 ? '1 day' : `${n} days`);
</script>

<div class="space-y-3 rounded-md border p-3 text-sm" data-testid="order-form">
	<p>
		Availability Test: Negotiation + Charisma{pool === undefined ? '' : ` (${pool} dice)`} against
		{avail ? `Availability ${avail}` : 'its availability'}. A contact can make it for you.
	</p>
	<div class="flex items-center justify-between gap-2">
		<label for="{uid}-hits">
			<span class="font-medium">Net hits</span>
			<span class="block text-xs text-muted-foreground">0 for a tie</span>
		</label>
		<Input
			id="{uid}-hits"
			type="number"
			inputmode="numeric"
			class="w-24 text-right"
			min={0}
			max={50}
			step={1}
			bind:value={hits}
		/>
	</div>
	<div class="flex items-center justify-between gap-2">
		<label class="font-medium" for="{uid}-day">Arrives</label>
		<Input
			id="{uid}-day"
			type="date"
			class="w-44"
			min={today}
			max="8999-12-31"
			bind:value={arrives}
		/>
	</div>
	<p class="text-xs text-muted-foreground">
		Delivery normally takes {plan.normal} at this price. Net hits divide that, and a tie doubles it. If
		the test fails, do not order: try again {plan.retryDays
			? `after ${days(plan.retryDays)}`
			: 'later the same day'}.
	</p>
	<Button
		class="w-full"
		{blocked}
		disabled={disabled || !isDate(arrives)}
		onclick={() => onorder(arrives)}
	>
		Order {name}{isDate(arrives)
			? arrives === today
				? ' for today'
				: ` for ${mediumDate(arrives)}`
			: ''}
	</Button>
</div>
