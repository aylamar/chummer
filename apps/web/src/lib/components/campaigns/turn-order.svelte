<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!--
	The turn order as players see it, kept up to date by itself. The campaign's page shows all of it;
	a character's sheet has only a line with whose go it is.
-->
<script lang="ts">
	import { onMount } from 'svelte';
	import { refreshAll } from '$app/navigation';
	import { watchChanges } from '#lib/components/live.ts';
	import type { Turns } from '#lib/server/campaign-turns.ts';

	let {
		campaignId,
		turns,
		note,
		characterId,
		busy
	}: {
		campaignId: string;
		turns: Turns;
		/** Shown below the order. */
		note?: string;
		/** On this character's sheet: a single line. */
		characterId?: string;
		/** Something is being saved, so do not load the page again now. */
		busy?: () => boolean;
	} = $props();
	onMount(() =>
		watchChanges({
			url: () => `/api/campaigns/${campaignId}/turns`,
			shown: () => turns.stamp,
			refresh: refreshAll,
			busy
		})
	);
	const order = $derived(turns.order);
	const acting = $derived(order?.fighters.find((f) => f.acting));
	const title = $derived(
		order ? `Combat turn ${order.turn}${order.pass ? `, pass ${order.pass}` : ''}` : ''
	);
	const status = $derived.by(() => {
		if (!order) return '';
		const now =
			order.pass === 0
				? 'Rolling initiative'
				: !acting
					? 'Nobody is acting'
					: characterId && acting.characterId === characterId
						? 'It’s your turn'
						: acting.mine
							? `Your turn: ${acting.name}`
							: `${acting.name} is acting`;
		return order.next ? `${now} · Next: ${order.next}` : now;
	});
</script>

{#if order && characterId}
	<div
		class={[
			'flex items-center justify-between gap-3 rounded-xl border px-3 py-2 text-sm',
			acting?.characterId === characterId ? 'bg-accent' : 'bg-card'
		]}
		data-testid="turn-line"
	>
		<div class="min-w-0">
			<p class="text-xs text-muted-foreground">{title}</p>
			<p class="font-medium wrap-anywhere" aria-live="polite">{status}</p>
		</div>
		<a class="shrink-0 underline underline-offset-2" href="/campaigns/{campaignId}">Turn order</a>
	</div>
{:else if order}
	<section
		class="overflow-hidden rounded-xl border bg-card"
		aria-labelledby="turns-title"
		data-testid="turn-order"
	>
		<header class="border-b p-3">
			<h2 id="turns-title" class="font-semibold">{title}</h2>
			<p class="text-sm wrap-anywhere text-muted-foreground" aria-live="polite">{status}</p>
		</header>
		<ol class="divide-y">
			{#each order.fighters as f (f.id)}
				{@const state = [
					f.acting ? 'Acting now' : f.acted ? 'Has acted' : '',
					f.seized ? 'Seized the initiative' : '',
					f.down ? 'Down' : ''
				].filter(Boolean)}
				<li
					class={['flex items-center gap-3 p-3', f.acting && 'bg-accent']}
					aria-current={f.acting ? 'step' : undefined}
					data-testid="turn"
				>
					{#if f.portrait}
						<img
							src="/campaigns/{campaignId}/portraits/{f.characterId}"
							alt=""
							class="size-10 shrink-0 rounded-md border object-cover"
						/>
					{:else}
						<span
							class="grid size-10 shrink-0 place-items-center rounded-md border bg-muted font-semibold text-muted-foreground"
							aria-hidden="true"
						>
							{[...f.name][0]?.toUpperCase() ?? '?'}
						</span>
					{/if}
					<span class="min-w-0 flex-1">
						<span
							class={[
								'block font-medium wrap-anywhere',
								(f.down || f.acted) && !f.acting && 'text-muted-foreground'
							]}
						>
							{f.name}{#if f.mine}&nbsp;<span class="text-xs font-normal">(you)</span>{/if}
						</span>
						{#if state.length}
							<span class="block text-xs text-muted-foreground">{state.join(' · ')}</span>
						{/if}
					</span>
					{#if f.player}
						<span class="text-xl font-semibold tabular-nums">
							<span class="sr-only">Score</span>
							{f.score ?? '–'}
						</span>
					{/if}
				</li>
			{/each}
		</ol>
		{#if note}<p class="border-t p-3 text-xs text-muted-foreground">{note}</p>{/if}
	</section>
{/if}
