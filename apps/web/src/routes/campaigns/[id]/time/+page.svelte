<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!--
	Pay and lifestyle costs, for the GM: with a later day in the address, what moving there would do;
	otherwise what still waits for the players to confirm. Laid out for a computer.
-->
<script lang="ts">
	import { onMount } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { enhance } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import { addDays, longDate, mediumDate } from '#lib/campaign-dates.ts';
	import DuesList from '#lib/components/campaigns/dues-list.svelte';
	import { keepPage, NOT_SAVED } from '#lib/components/keep-page.ts';
	import { watchChanges } from '#lib/components/live.ts';
	import { Alert, Button, Card, Field, Input } from '#lib/components/ui/index.ts';
	import { anyDue, canSettle, FAME, JOBS, type LifestyleDue } from '#lib/rules/dues.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const t = $derived(data.time);
	const ahead = $derived(t.to > t.today);
	/** Characters the GM leaves out of the time that passes. */
	const leftOut = new SvelteSet<string>();
	const short = $derived(t.characters.filter((x) => x.dues?.short && !leftOut.has(x.id)));
	const waiting = $derived(t.characters.filter((x) => x.dues && anyDue(x.dues)));
	const why = { creation: 'Still in creation', ruleset: 'Its ruleset was deleted' };

	onMount(() =>
		watchChanges({
			url: () => `/api/campaigns/${t.id}/version`,
			shown: () => data.stamp,
			refresh: refreshAll
		})
	);
	let problem = $state('');
	const save = keepPage({
		start: () => (problem = ''),
		onerror: () => (problem = NOT_SAVED),
		reset: false
	});
	const nuyen = (n: number) => `${n.toLocaleString('en-US')}¥`;
</script>

<svelte:head><title>Pay and lifestyles · {t.name} · Chummer Web</title></svelte:head>

<div class="space-y-4">
	<div>
		<a href="/campaigns/{t.id}/calendar" class="text-sm text-muted-foreground hover:underline">
			← Calendar and notes
		</a>
		<h1 class="mt-1 text-2xl font-semibold">
			{ahead ? `Move on to ${longDate(t.to)}` : 'Pay and lifestyles'}
		</h1>
		<p class="text-sm text-muted-foreground">
			{#if ahead}
				Nothing has happened yet. Today is still {longDate(t.today)}. Once you move the date, each
				player is asked to confirm, and you can do it for them.
			{:else}
				Today is {longDate(t.today)}. What waits here is not on the characters until the player
				confirms it or you apply it.
			{/if}
		</p>
	</div>
	{#if problem || form?.message}<Alert>{problem || form?.message}</Alert>{/if}
	{#if !problem && form && 'done' in form}<Alert variant="success">{form.done}</Alert>{/if}
	{#if short.length}
		<Alert>
			Not enough nuyen: {short.map((x) => `${x.name} is ${nuyen(x.dues!.short)} short`).join(', ')}.
			What they cannot pay keeps waiting until you decide what happens.
		</Alert>
	{/if}

	{#if t.characters.length}
		<!-- "relative" keeps the hidden heading inside, which would widen the page on a phone. -->
		<div class="relative overflow-x-auto rounded-xl border bg-card">
			<table class="w-full text-sm" data-testid="dues">
				<thead class="border-b text-left text-xs text-muted-foreground">
					<tr class="[&>th]:px-3 [&>th]:py-2 [&>th]:font-medium">
						{#if ahead}<th scope="col">Include</th>{/if}
						<th scope="col">Character</th>
						<th scope="col">Pay and lifestyles</th>
						<th scope="col" class="text-right">Nuyen</th>
						{#if !ahead}<th scope="col"><span class="sr-only">Actions</span></th>{/if}
					</tr>
				</thead>
				<tbody class="divide-y">
					{#each t.characters as x (x.id)}
						{@const out = ahead && leftOut.has(x.id)}
						<tr class="align-top [&>*]:px-3 [&>*]:py-3">
							{#if ahead}
								<td>
									{#if x.dues}
										<input type="hidden" name="shown" value={x.id} form="pass" />
										<input
											type="checkbox"
											name="include"
											value={x.id}
											form="pass"
											class="size-4"
											aria-label="Include {x.name}"
											checked={!out}
											onchange={(e) =>
												e.currentTarget.checked ? leftOut.delete(x.id) : leftOut.add(x.id)}
										/>
									{/if}
								</td>
							{/if}
							<th scope="row" class="min-w-40 text-left font-normal">
								<a class="font-semibold wrap-anywhere hover:underline" href="/characters/{x.id}">
									{x.name}
								</a>
								{#if x.player}<p class="text-xs text-muted-foreground">{x.player}</p>{/if}
							</th>
							<td class="min-w-80">
								{#if !x.dues}
									<p class="text-muted-foreground">
										{why[x.skipped!]}, so time does nothing for this character.
									</p>
								{:else if out}
									<p class="text-muted-foreground">
										Left out: no pay, and no lifestyle costs for this time.
									</p>
								{:else}
									<DuesList dues={x.dues}>
										{#snippet edit(l: LifestyleDue)}
											{#if !ahead}
												<details class="text-xs">
													<summary class="cursor-pointer text-muted-foreground">
														Change the date
													</summary>
													<form
														method="POST"
														action="?/until"
														class="mt-1 flex flex-wrap items-center gap-2"
														use:enhance={save}
													>
														<input type="hidden" name="characterId" value={x.id} />
														<input type="hidden" name="lifestyleId" value={l.id} />
														<Input
															type="date"
															name="date"
															class="h-8 w-40"
															aria-label="First day {l.name} is not paid"
															max={addDays('9000-01-01', -1)}
															value={l.paidUntil}
															required
														/>
														<Button size="sm" variant="outline" type="submit">Save</Button>
													</form>
												</details>
											{/if}
										{/snippet}
									</DuesList>
								{/if}
							</td>
							<td class="text-right whitespace-nowrap tabular-nums">
								{#if x.dues}
									{nuyen(x.dues.balance)}
									{#if !out && x.dues.after !== x.dues.balance}
										<span class="block text-xs text-muted-foreground">
											then {nuyen(x.dues.after)}
										</span>
									{/if}
								{/if}
							</td>
							{#if !ahead}
								<td class="text-right">
									{#if x.dues && anyDue(x.dues)}
										<div class="flex justify-end gap-2">
											{#if canSettle(x.dues)}
												<form method="POST" action="?/settle" use:enhance={save}>
													<input type="hidden" name="characterId" value={x.id} />
													<input type="hidden" name="stamp" value={x.stamp} />
													<Button size="sm" type="submit" aria-label="Apply for {x.name}">
														Apply
													</Button>
												</form>
											{/if}
											<form method="POST" action="?/waive" use:enhance={save}>
												<input type="hidden" name="characterId" value={x.id} />
												<Button
													size="sm"
													variant="outline"
													type="submit"
													aria-label="Clear for {x.name}"
													onclick={(e: MouseEvent) => {
														if (
															!confirm(
																`Clear what waits for ${x.name}? Nothing is paid or charged, and the lifestyles count as paid.`
															)
														)
															e.preventDefault();
													}}
												>
													Clear
												</Button>
											</form>
										</div>
									{/if}
								</td>
							{/if}
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{:else}
		<Card class="text-sm text-muted-foreground">
			Characters show here once they join the campaign.
		</Card>
	{/if}

	{#if ahead}
		<form id="pass" method="POST" action="?/pass" class="flex gap-2" use:enhance={save}>
			<input type="hidden" name="from" value={t.today} />
			<input type="hidden" name="to" value={t.to} />
			<Button type="submit">Move to {mediumDate(t.to)}</Button>
			<Button variant="ghost" href="/campaigns/{t.id}/calendar">Cancel</Button>
		</form>
	{:else}
		{#if t.characters.length && !waiting.length}
			<p class="text-sm text-muted-foreground">Nothing is waiting.</p>
		{/if}
		<details class="rounded-xl border bg-card p-4">
			<summary class="cursor-pointer font-semibold">Day job pay</summary>
			<form method="POST" action="?/pay" class="mt-4 space-y-4" use:enhance={save}>
				<fieldset>
					<legend class="mb-2 text-sm font-medium">Nuyen a month, by hours a week</legend>
					<div class="grid gap-3 sm:grid-cols-3 lg:max-w-2xl">
						{#each JOBS as h (h)}
							<Field
								label="Day Job ({h} hrs)"
								name="job{h}"
								type="number"
								min="0"
								step="any"
								required
								value={t.rates.jobs[h]}
							/>
						{/each}
					</div>
				</fieldset>
				<fieldset>
					<legend class="mb-2 text-sm font-medium">Fame multiplies it by</legend>
					<div class="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:max-w-2xl">
						{#each FAME as f (f)}
							<Field
								label={f}
								name="fame{f}"
								type="number"
								min="0"
								step="any"
								required
								value={t.rates.fame[f]}
							/>
						{/each}
					</div>
				</fieldset>
				<Button size="sm" type="submit">Save pay</Button>
			</form>
		</details>
	{/if}
</div>
