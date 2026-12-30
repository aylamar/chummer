<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- What the character ordered and does not have yet. It is paid for; arrived things are put on the character here. -->
<script lang="ts">
	import { mediumDate } from '#lib/campaign-dates.ts';
	import { Button, DisclosureRow, Input } from '#lib/components/ui/index.ts';
	import { deliveriesOf } from '#lib/rules/deliveries.ts';
	import type { Editor } from '../build/editor.svelte.ts';

	let {
		editor,
		today
	}: {
		editor: Editor;
		/** The day it is in the campaign; empty outside one. */
		today: string;
	} = $props();
	const orders = $derived(
		deliveriesOf(editor.doc, today).toSorted((a, b) => a.arrives.localeCompare(b.arrives))
	);
	let opened = $state<Record<string, boolean>>({});
</script>

{#if orders.length}
	<section class="space-y-1" aria-labelledby="orders-heading">
		<h3 id="orders-heading" class="font-semibold">
			On order <span class="font-normal text-muted-foreground">({orders.length})</span>
		</h3>
		<ul class="divide-y" data-testid="orders">
			{#each orders as o (o.id)}
				<DisclosureRow
					title={o.name}
					subtitle="{o.arrived ? 'Arrived on' : 'Arrives on'} {mediumDate(o.arrives)}"
					bind:open={() => opened[o.id] ?? false, (v) => (opened[o.id] = v)}
				>
					{#snippet actions()}
						{#if o.arrived}
							<Button
								size="sm"
								aria-label="Receive {o.name}"
								disabled={editor.busy}
								onclick={() => void editor.send([{ type: 'receiveOrder', id: o.id }])}
							>
								Receive
							</Button>
						{/if}
					{/snippet}
					{#if o.parts.length}<p class="text-sm">With {o.parts.join(', ')}.</p>{/if}
					<label class="flex items-center gap-2 text-sm">
						<span class="text-muted-foreground">Arrives</span>
						<Input
							type="date"
							class="h-9 w-44"
							aria-label="Day {o.name} arrives"
							max="8999-12-31"
							value={o.arrives}
							onchange={(e: Event) => {
								const input = e.currentTarget as HTMLInputElement;
								void editor
									.send([{ type: 'updateOrder', id: o.id, arrives: input.value }])
									.then((ok) => ok || (input.value = o.arrives));
							}}
						/>
					</label>
					<div class="flex flex-wrap gap-2">
						{#if !o.arrived}
							<Button
								size="sm"
								variant="outline"
								aria-label="Receive now: {o.name}"
								disabled={editor.busy}
								onclick={() => void editor.send([{ type: 'receiveOrder', id: o.id }])}
							>
								Receive now
							</Button>
						{/if}
						<Button
							size="sm"
							variant="ghost"
							aria-label="Cancel order: {o.name}"
							disabled={editor.busy}
							onclick={() => void editor.send([{ type: 'cancelOrder', id: o.id }])}
						>
							Cancel order
						</Button>
					</div>
				</DisclosureRow>
			{/each}
		</ul>
	</section>
{/if}
