<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!--
	Pay, lifestyle costs and training, for the GM: with a later day in the address, what moving there would do;
	otherwise what still waits for the players to confirm. Laid out for a computer.
-->
<script lang="ts">
	import { nuyen } from '#lib/rules/numbers.ts';
	import { onMount } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { enhance } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import { addDays, longDate, mediumDate } from '#lib/campaign-dates.ts';
	import AwardsList from '#lib/components/campaigns/awards-list.svelte';
	import CampaignNav from '#lib/components/campaigns/campaign-nav.svelte';
	import DuesList from '#lib/components/campaigns/dues-list.svelte';
	import FinishedList from '#lib/components/campaigns/finished-list.svelte';
	import TrainingList from '#lib/components/campaigns/training-list.svelte';
	import { FormState } from '#lib/components/form-state.svelte.ts';
	import { watchChanges } from '#lib/components/live.ts';
	import {
		Alert,
		Button,
		Card,
		Field,
		Input,
		Label,
		Select,
		confirmFirst
	} from '#lib/components/ui/index.ts';
	import { anyDue, canSettle, FAME, JOBS, type LifestyleDue } from '#lib/rules/dues.ts';
	import type { TimeRow } from '#lib/server/campaign-time.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const t = $derived(data.time);
	const ahead = $derived(t.to > t.today);
	/** Characters the GM leaves out of the time that passes. */
	const leftOut = new SvelteSet<string>();
	const short = $derived(t.characters.filter((x) => x.waiting?.dues.short && !leftOut.has(x.id)));
	const learnable = (x: TimeRow) => !!x.waiting?.finished.some((f) => !f.problem);
	const pending = (x: TimeRow) =>
		!!x.waiting && (!!x.waiting.awards.length || anyDue(x.waiting.dues) || learnable(x));
	const waiting = $derived(t.characters.filter(pending));
	const why = {
		creation: 'Still in creation',
		ruleset: 'Its ruleset was deleted',
		broken: 'Something on it cannot be worked out'
	};

	onMount(() =>
		watchChanges({
			url: () => `/api/campaigns/${t.id}/version`,
			shown: () => data.stamp,
			refresh: refreshAll
		})
	);
	const sending = new FormState({ pageShowsRefusal: true });
</script>

<svelte:head><title>Downtime · {t.name} · Chummer Web</title></svelte:head>

<div class="space-y-4">
	<div>
		<a href="/campaigns/{t.id}" class="text-sm text-muted-foreground hover:underline">
			← {t.name}
		</a>
		<h1 class="mt-1 text-2xl font-semibold">
			{ahead ? `Move on to ${longDate(t.to)}` : 'Downtime'}
		</h1>
	</div>
	<CampaignNav id={t.id} manages />
	<p class="text-sm text-muted-foreground">
		{#if ahead}
			Nothing has happened yet. Today is still {longDate(t.today)}. Once you move the date, each
			player is asked to confirm, and you can do it for them.
		{:else}
			Today is {longDate(t.today)}. What waits here is not on the characters until the player
			confirms it or you apply it.
		{/if}
	</p>
	{#if sending.problem || form?.message}<Alert>{sending.problem || form?.message}</Alert>{/if}
	{#if !sending.problem && form && 'done' in form}<Alert variant="success">{form.done}</Alert>{/if}
	{#if short.length}
		<Alert>
			Not enough nuyen: {short
				.map((x) => `${x.name} is ${nuyen(x.waiting!.dues.short)} short`)
				.join(', ')}. What they cannot pay keeps waiting until you decide what happens.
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
						<th scope="col">What time brings</th>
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
									{#if x.waiting}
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
							<th scope="row" class="min-w-28 text-left font-normal sm:min-w-40">
								<a class="font-semibold wrap-anywhere hover:underline" href="/characters/{x.id}">
									{x.name}
								</a>
								{#if x.player}<p class="text-xs text-muted-foreground">{x.player}</p>{/if}
							</th>
							<td class="min-w-56 sm:min-w-80">
								{#if !x.waiting}
									<p class="text-muted-foreground">
										{why[x.skipped!]}, so time does nothing for this character.
									</p>
								{:else if out}
									<p class="text-muted-foreground">
										Left out: no pay, no lifestyle costs and no training for this time.
									</p>
								{:else}
									{#if x.waiting.awards.length}
										<div class="mb-3"><AwardsList awards={x.waiting.awards} /></div>
									{/if}
									<DuesList dues={x.waiting.dues}>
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
														use:enhance={sending.submit}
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
									{#if x.waiting.finished.length}
										<div class="mt-3">
											<FinishedList
												finished={x.waiting.finished}
												form={ahead ? undefined : `settle-${x.id}`}
											/>
										</div>
									{/if}
									{#if x.training.length || x.busy.length}
										<h2 class="mt-3 text-xs font-medium text-muted-foreground">Training</h2>
										<TrainingList
											characterId={x.id}
											training={x.training}
											finished={x.waiting.finished}
											busy={x.busy}
											mode={t.mode}
											manages
											karma={x.karma}
											readonly={ahead}
										/>
									{/if}
								{/if}
							</td>
							<td class="text-right whitespace-nowrap tabular-nums">
								{#if x.waiting}
									{@const { dues } = x.waiting}
									{nuyen(dues.balance)}
									{#if !out && dues.after !== dues.balance}
										<span class="block text-xs text-muted-foreground">
											then {nuyen(dues.after)}
										</span>
									{/if}
								{/if}
							</td>
							{#if !ahead}
								<td class="text-right">
									{#if x.waiting && pending(x)}
										<div class="flex justify-end gap-2">
											{#if x.waiting.awards.length || canSettle(x.waiting.dues) || learnable(x)}
												<form
													id="settle-{x.id}"
													method="POST"
													action="?/settle"
													use:enhance={sending.submit}
												>
													<input type="hidden" name="characterId" value={x.id} />
													<input type="hidden" name="stamp" value={x.waiting.stamp} />
													<Button size="sm" type="submit" aria-label="Apply for {x.name}">
														Apply
													</Button>
												</form>
											{/if}
											{#if x.waiting.awards.length || anyDue(x.waiting.dues)}
												<form method="POST" action="?/waive" use:enhance={sending.submit}>
													<input type="hidden" name="characterId" value={x.id} />
													<Button
														size="sm"
														variant="outline"
														type="submit"
														aria-label="Clear for {x.name}"
														{...confirmFirst({
															title: `Clear what waits for ${x.name}?`,
															text: 'Nothing is paid or charged, and the lifestyles count as paid.',
															action: 'Clear'
														})}
													>
														Clear
													</Button>
												</form>
											{/if}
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
		<form id="pass" method="POST" action="?/pass" class="flex gap-2" use:enhance={sending.submit}>
			<input type="hidden" name="from" value={t.today} />
			<input type="hidden" name="to" value={t.to} />
			<Button type="submit">Move to {mediumDate(t.to)}</Button>
			<Button variant="ghost" href="/campaigns/{t.id}/calendar">Cancel</Button>
		</form>
	{:else}
		{#if t.characters.length && !waiting.length}
			<p class="text-sm text-muted-foreground">Nothing is waiting.</p>
		{/if}
		{#if t.mode !== 'off' && t.characters.some((x) => x.waiting)}
			<details class="rounded-xl border bg-card p-4">
				<summary class="cursor-pointer font-semibold">Days without training</summary>
				<form
					method="POST"
					action="?/busy"
					class="mt-4 flex flex-wrap items-end gap-3"
					use:enhance={sending.submit}
				>
					<div class="space-y-1.5">
						<Label for="busy-who">Who</Label>
						<Select id="busy-who" name="characterId">
							<option value="">Everyone</option>
							{#each t.characters.filter((x) => x.waiting) as x (x.id)}
								<option value={x.id}>{x.name}</option>
							{/each}
						</Select>
					</div>
					<Field
						label="First day"
						name="from"
						type="date"
						min={addDays(t.today, 1)}
						value={addDays(t.today, 1)}
						required
					/>
					<Field label="Last day" name="to" type="date" min={addDays(t.today, 1)} />
					<Button type="submit" name="busy" value="yes">No training then</Button>
					<Button type="submit" name="busy" value="no" variant="outline">
						Train then after all
					</Button>
				</form>
				<p class="mt-2 text-xs text-muted-foreground">
					For example while they are on a job. Leave the last day empty for a single day.
				</p>
			</details>
			<details class="rounded-xl border bg-card p-4">
				<summary class="cursor-pointer font-semibold">New downtime</summary>
				<p class="mt-4 text-sm text-muted-foreground">
					Training in one downtime can raise an attribute by 2, a skill by 3 and a skill group by 1.
					A new downtime lets everyone raise them further. It also begins by itself after days
					without training.
				</p>
				<form method="POST" action="?/downtime" class="mt-3" use:enhance={sending.submit}>
					<Button type="submit" variant="outline">Start a new downtime</Button>
				</form>
			</details>
		{/if}
		<details class="rounded-xl border bg-card p-4">
			<summary class="cursor-pointer font-semibold">Day job pay</summary>
			<form method="POST" action="?/pay" class="mt-4 space-y-4" use:enhance={sending.submit}>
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
