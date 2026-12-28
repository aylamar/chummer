<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- The GM screen: every character in the campaign at a glance, kept up to date by itself. -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { refreshAll } from '$app/navigation';
	import AwardForm from '#lib/components/campaigns/award-form.svelte';
	import CombatTracker from '#lib/components/campaigns/combat-tracker.svelte';
	import TapCounter from '#lib/components/campaigns/tap-counter.svelte';
	import { longDate } from '#lib/campaign-dates.ts';
	import { watchChanges } from '#lib/components/live.ts';
	import { Alert, Button, Card, Sheet } from '#lib/components/ui/index.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const s = $derived(data.screen);
	/** Those out of creation, who have a log. */
	const earners = $derived(s.characters.filter((c) => c.career));
	let awarding = $state(false);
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
	{#if form && 'message' in form && !awarding}<Alert>{form.message}</Alert>{/if}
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

	<CombatTracker combat={s.combat} characters={s.characters} />

	{#if s.characters.length}
		<!-- Laid out for a computer. On a phone the table scrolls sideways. -->
		<div class="overflow-x-auto rounded-xl border bg-card">
			<table class="w-full text-sm" data-testid="gm-screen">
				<thead class="border-b text-left text-xs text-muted-foreground">
					<tr>
						<td colspan="6"></td>
						<th
							scope="colgroup"
							colspan={s.characters[0].pools.length}
							class="border-b border-l bg-muted/50 px-2 py-1 text-center font-semibold"
						>
							Dice pools
						</th>
					</tr>
					<tr class="[&>th]:px-2 [&>th]:py-2 [&>th]:align-bottom [&>th]:font-medium">
						<th scope="col">Character</th>
						<th scope="col" class="text-center">Physical</th>
						<th scope="col" class="text-center">Stun</th>
						<th scope="col" class="text-center">Edge left</th>
						<th scope="col" class="text-right">Initiative</th>
						<th scope="col" class="text-right">Armor</th>
						{#each s.characters[0].pools as p, i (p.name)}
							<th scope="col" class={['text-right', i === 0 && 'border-l']}>{p.name}</th>
						{/each}
					</tr>
				</thead>
				<tbody class="divide-y">
					{#each s.characters as c (c.id)}
						<tr class="[&>*]:px-2 [&>*]:py-3">
							<th scope="row" class="min-w-44 text-left font-normal">
								<div class="flex items-center gap-2">
									{#if c.portrait}
										<img
											src="/campaigns/{s.id}/portraits/{c.id}"
											alt=""
											class="size-10 shrink-0 rounded-md border object-cover"
											loading="lazy"
										/>
									{/if}
									<div class="min-w-0">
										<a
											class="font-semibold wrap-anywhere hover:underline"
											href="/characters/{c.id}"
										>
											{c.name}
										</a>
										<p class="text-xs text-muted-foreground">
											{[c.metatype, c.player, c.career ? '' : 'in creation']
												.filter(Boolean)
												.join(' · ')}
										</p>
										{#if c.wounds || c.sustaining}
											<p class="text-xs font-medium text-destructive" data-testid="penalties">
												{[
													...(c.wounds ? [`${c.wounds} from wounds`] : []),
													...(c.sustaining ? [`${c.sustaining} from sustaining`] : [])
												].join(', ')}
											</p>
										{/if}
										{#if c.shortNuyen || c.shortKarma}
											<p class="text-xs font-medium text-destructive" data-testid="short">
												{[
													...(c.shortNuyen
														? [`${c.shortNuyen.toLocaleString('en-US')}¥ short for lifestyles`]
														: []),
													...(c.shortKarma ? [`${c.shortKarma} karma short for training`] : [])
												].join(', ')}
											</p>
										{/if}
										{#if !c.hasRuleset}
											<p class="text-xs text-destructive">
												Its ruleset was deleted, so most numbers are missing.
											</p>
										{/if}
									</div>
								</div>
							</th>
							<td>
								<TapCounter
									character={c}
									track="physical"
									value={c.physical.filled}
									of={c.physical.boxes}
									max={c.physical.boxes + c.physical.overflow}
								/>
							</td>
							<td>
								{#if c.stun.boxes}
									<TapCounter character={c} track="stun" value={c.stun.filled} of={c.stun.boxes} />
								{/if}
							</td>
							<td>
								{#if c.edge.total}
									<TapCounter character={c} track="edge" value={c.edge.spent} of={c.edge.total} />
								{/if}
							</td>
							<td class="text-right whitespace-nowrap tabular-nums">
								{c.initiative}
								{#if c.astral}
									<span class="block text-xs text-muted-foreground">{c.astral} astral</span>
								{/if}
							</td>
							<td class="text-right font-medium tabular-nums">{c.armor}</td>
							{#each c.pools as p, i (p.name)}
								<td class={['text-right font-medium tabular-nums', i === 0 && 'border-l']}>
									{p.dice ?? '–'}
								</td>
							{/each}
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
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
</div>

<Sheet bind:open={awarding} title="Give karma and nuyen">
	<AwardForm characters={earners} ondone={() => (awarding = false)} />
</Sheet>
