<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- The GM screen: every character in the campaign at a glance, kept up to date by itself. -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { refreshAll } from '$app/navigation';
	import AwardForm from '#lib/components/campaigns/award-form.svelte';
	import CombatTracker from '#lib/components/campaigns/combat-tracker.svelte';
	import GmTable from '#lib/components/campaigns/gm-table.svelte';
	import NpcList from '#lib/components/campaigns/npc-list.svelte';
	import TurnOrder from '#lib/components/campaigns/turn-order.svelte';
	import { longDate } from '#lib/campaign-dates.ts';
	import { watchChanges } from '#lib/components/live.ts';
	import { Alert, Button, Card, Sheet } from '#lib/components/ui/index.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const s = $derived(data.screen);
	/** Those out of creation, who have a log. */
	const earners = $derived(s.characters.filter((c) => c.career));
	let awarding = $state(false);
	/** A panel about NPCs is open, which shows what went wrong itself. */
	let npcPanel = $state(false);
	onMount(() =>
		watchChanges({
			url: () => `/api/campaigns/${s.id}/version`,
			shown: () => s.stamp,
			refresh: refreshAll
		})
	);
</script>

<svelte:head><title>GM screen · {s.name} · Chummer Web</title></svelte:head>

<div class="space-y-4">
	<div>
		<a href="/campaigns/{s.id}" class="text-sm text-muted-foreground hover:underline">
			← {s.name}
		</a>
		<div class="mt-1 flex flex-wrap items-baseline justify-between gap-x-6">
			<h1 class="text-2xl font-semibold">GM screen</h1>
			<p class="flex gap-4 text-sm">
				<a class="underline underline-offset-2" href="/campaigns/{s.id}/calendar">
					{longDate(s.today)}
				</a>
				<a class="underline underline-offset-2" href="/campaigns/{s.id}/time">Downtime</a>
			</p>
		</div>
		<div class="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
			<p class="text-sm text-muted-foreground">
				Click a name to open the full sheet. This page and your players' sheets update by
				themselves.
			</p>
			{#if earners.length}
				<Button size="sm" onclick={() => (awarding = true)}>Give karma and nuyen</Button>
			{/if}
		</div>
	</div>
	{#if form && 'message' in form && !awarding && !npcPanel}<Alert>{form.message}</Alert>{/if}
	{#if form && 'done' in form}<Alert variant="success">{form.done}</Alert>{/if}
	{#if s.waiting}
		<p class="text-sm">
			<a class="underline underline-offset-2" href="/campaigns/{s.id}">
				{s.waiting === 1 ? '1 character is' : `${s.waiting} characters are`} waiting to join
			</a>
		</p>
	{/if}

	{#if s.dues}
		<p class="text-sm">
			<a class="underline underline-offset-2" href="/campaigns/{s.id}/time">
				{s.dues === 1 ? '1 character needs' : `${s.dues} characters need`} pay, costs or training settled
			</a>
		</p>
	{/if}

	{#if data.turns}
		<section class="space-y-2" aria-label="Turn order">
			<TurnOrder campaignId={s.id} turns={data.turns} />
			<div class="flex flex-wrap items-center gap-x-4 gap-y-2" data-testid="tracker-switch">
				<Button size="sm" variant="outline" href="?tracker=full" data-sveltekit-noscroll>
					Show the full tracker
				</Button>
				<p class="text-sm text-muted-foreground">
					As an admin you see fights the way players do. The full tracker includes hidden NPCs.
				</p>
			</div>
		</section>
	{:else}
		<CombatTracker combat={s.combat} characters={s.characters} npcs={s.npcs} />
		{#if !data.isGm}
			<Button size="sm" variant="outline" href="/campaigns/{s.id}/gm" data-sveltekit-noscroll>
				Back to the players’ view
			</Button>
		{/if}
	{/if}

	{#if s.characters.length}
		<GmTable campaignId={s.id} characters={s.characters} label="Character" />
		<p class="text-xs text-muted-foreground">
			Dice pools are the full number of dice to roll. What wounds and sustaining take off is already
			included.
		</p>
	{/if}
	{#if !s.characters.length}
		<Card class="space-y-3 text-sm">
			<p class="text-muted-foreground">Characters show here once they join the campaign.</p>
			<Button size="sm" variant="outline" href="/campaigns/{s.id}">Get the invite link</Button>
		</Card>
	{/if}

	<NpcList campaignId={s.id} npcs={s.npcs} options={data.npcOptions} bind:open={npcPanel} />
</div>

<Sheet bind:open={awarding} title="Give karma and nuyen">
	<AwardForm characters={earners} ondone={() => (awarding = false)} />
</Sheet>
