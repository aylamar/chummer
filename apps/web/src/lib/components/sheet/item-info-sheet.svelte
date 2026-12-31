<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- What one item of the character does, and what is fitted to it. -->
<script lang="ts">
	import type { ItemInfo } from '@chummer/engine';
	import BookRef from '#lib/components/books/book-ref.svelte';
	import { Sheet } from '#lib/components/ui/index.ts';
	import { recordKey, type Description } from '#lib/rules/descriptions.ts';
	import RecordDescription from './record-description.svelte';
	import RecordDetails from './record-details.svelte';

	let {
		openId = $bindable(),
		info,
		descriptions,
		editable = false,
		onsaved
	}: {
		/** The open item, or undefined when the sheet is closed. */
		openId: string | undefined;
		info: Record<string, ItemInfo>;
		descriptions: Record<string, Description>;
		editable?: boolean;
		onsaved: (key: string, d: Description | undefined) => void;
	} = $props();

	const item = $derived(openId ? info[openId] : undefined);
	const where = $derived(
		[item?.book, item?.page && `page ${item.page}`].filter(Boolean).join(', ')
	);
	const empty = $derived(
		!!item && !item.effects.length && !item.stats.length && !item.texts.length
	);
	const parts = $derived(
		(item?.parts ?? []).flatMap((id) => (info[id] ? [{ id, ...info[id] }] : []))
	);
	const key = $derived(item?.record && recordKey(item.record));
</script>

{#snippet place()}
	<BookRef source={item?.source} page={item?.page}>{where}</BookRef>
{/snippet}

<Sheet
	open={!!item}
	title={item?.name ?? ''}
	description={where ? place : undefined}
	onOpenChange={(o: boolean) => {
		if (!o) openId = undefined;
	}}
>
	{#if item}
		<div class="space-y-4" data-testid="item-info">
			{#if empty}
				<p class="text-sm text-muted-foreground">
					Chummer's data doesn't say what this does.{where ? ` The rules are in ${where}.` : ''}
				</p>
			{:else}
				<RecordDetails info={item} />
			{/if}
			{#if item.record && key}
				{#key openId}
					<RecordDescription
						record={item.record}
						name={item.name}
						description={descriptions[key]}
						{editable}
						onsaved={(d: Description | undefined) => onsaved(key, d)}
					/>
				{/key}
			{/if}
			{#if parts.length}
				<section class="space-y-1 border-t pt-3 text-sm" aria-label="Fitted to it">
					<h3 class="font-medium">Fitted to it</h3>
					<ul class="divide-y">
						{#each parts as p (p.id)}
							<li>
								<button
									type="button"
									class="-mx-2 w-[calc(100%+1rem)] rounded-md px-2 py-2 text-left hover:bg-accent"
									onclick={() => (openId = p.id)}
								>
									<span class="block">{p.name}</span>
									{#if p.effects.length}
										<span class="block text-xs text-muted-foreground">{p.effects.join('. ')}</span>
									{/if}
								</button>
							</li>
						{/each}
					</ul>
				</section>
			{/if}
		</div>
	{/if}
</Sheet>
