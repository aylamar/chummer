<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- The GM screen: every character in the campaign at a glance, kept up to date by itself. -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { enhance } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import AwardForm from '#lib/components/campaigns/award-form.svelte';
	import CampaignNav from '#lib/components/campaigns/campaign-nav.svelte';
	import CombatTracker from '#lib/components/campaigns/combat-tracker.svelte';
	import GmTable from '#lib/components/campaigns/gm-table.svelte';
	import NpcList from '#lib/components/campaigns/npc-list.svelte';
	import TurnOrder from '#lib/components/campaigns/turn-order.svelte';
	import type { RollRequest } from '#lib/components/sheet/dice-context.ts';
	import { withQualities } from '#lib/rules/quality-penalties.ts';
	import DiceRoller from '#lib/components/sheet/dice-roller.svelte';
	import { spendEdge } from '#lib/components/sheet/spend-edge.ts';
	import { attackRequest, type Attack } from '#lib/rules/attack.ts';
	import type { GmCharacter } from '#lib/server/gm-screen.ts';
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
	let rolling = $state(false);
	/** Kept as it was when tapped, so that an update of the page does not clear a roll. */
	let request = $state.raw<RollRequest>({ dice: 1, label: '' });
	let attackerId = $state('');
	const attacker = $derived([...s.characters, ...s.npcs].find((c) => c.id === attackerId));
	const attack = (c: GmCharacter, a: Attack) => {
		attackerId = c.id;
		request = withQualities({ ...attackRequest(a), label: `${c.name}: ${a.name}` }, c.qualities);
		rolling = true;
	};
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
			<p class="text-sm text-muted-foreground">{longDate(s.today)}</p>
		</div>
	</div>
	<CampaignNav id={s.id} manages />
	<div class="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
		<p class="text-sm text-muted-foreground">
			Choose a name to open the full sheet. This page and your players' sheets update by themselves.
		</p>
		{#if earners.length}
			<Button size="sm" onclick={() => (awarding = true)}>Give karma and nuyen</Button>
		{/if}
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

	{#each s.broken as c (c.id)}
		<Alert>
			<p>
				{c.name} cannot be shown, because something on the character cannot be worked out. The server
				log says what.
			</p>
			{#if c.npc}
				<form method="POST" action="?/npcRemove" class="mt-2" use:enhance>
					<input type="hidden" name="characterId" value={c.id} />
					<input type="hidden" name="keep" value="yes" />
					<Button size="sm" variant="outline" type="submit">Move to the GM’s characters</Button>
				</form>
			{:else}
				<p>
					You can remove it on the
					<a class="underline underline-offset-2" href="/campaigns/{s.id}">campaign page</a>.
				</p>
			{/if}
		</Alert>
	{/each}

	{#if data.turns}
		<TurnOrder campaignId={s.id} turns={data.turns} />
	{:else}
		<CombatTracker combat={s.combat} characters={s.characters} npcs={s.npcs} />
	{/if}

	{#if s.characters.length}
		<GmTable campaignId={s.id} characters={s.characters} label="Character" onattack={attack} />
		<p class="text-xs text-muted-foreground">
			Dice pools are the full number of dice to roll. What wounds, sustaining and addictions take
			off is already included.
		</p>
	{/if}
	{#if !s.characters.length && !s.broken.some((c) => !c.npc)}
		<Card class="space-y-3 text-sm">
			<p class="text-muted-foreground">Characters show here once they join the campaign.</p>
			<Button size="sm" variant="outline" href="/campaigns/{s.id}">Get the invite link</Button>
		</Card>
	{/if}

	{#if s.spoilerFree}
		<p class="text-sm text-muted-foreground" data-testid="spoiler-free">
			You are not the GM, so NPCs are left out and fights show the way players see them. As an admin
			you can change that on <a class="underline underline-offset-2" href="/account">
				your account
			</a>.
		</p>
	{:else}
		<NpcList
			campaignId={s.id}
			npcs={s.npcs}
			options={data.npcOptions}
			onattack={attack}
			bind:open={npcPanel}
		/>
	{/if}
</div>

<Sheet bind:open={awarding} title="Give karma and nuyen">
	<AwardForm characters={earners} ondone={() => (awarding = false)} />
</Sheet>

<DiceRoller
	bind:open={rolling}
	{request}
	gremlins={attacker?.gremlins}
	edge={attacker?.edge.total}
	edgeLeft={attacker && Math.max(0, attacker.edge.total - attacker.edge.spent)}
	onspendedge={async () => !!attacker && spendEdge(attacker.edge.spent, attacker.id)}
/>
