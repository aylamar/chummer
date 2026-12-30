<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- Healing or Insomnia on the campaign's calendar: what the rules ask, and how the tests went. -->
<script lang="ts">
	import LockIcon from '@lucide/svelte/icons/lock';
	import { enhance } from '$app/forms';
	import { addDays, longDate, mediumDate } from '#lib/campaign-dates.ts';
	import { FormState } from '#lib/components/form-state.svelte.ts';
	import { Alert, Button, Input, Label, Select } from '#lib/components/ui/index.ts';
	import { SLEEP_THRESHOLD, type HealingAhead } from '#lib/rules/recovery.ts';
	import type { CalendarRecovery } from '#lib/server/campaign-calendar.ts';

	let {
		recovery: r,
		today,
		forGm
	}: { recovery: CalendarRecovery; today: string; forGm: boolean } = $props();
	const sending = new FormState({ reset: true, done: () => (glitch = 'none') });
	let glitch = $state('none');
	const boxes = (n: number, kind: string) => `${n} ${n === 1 ? 'box' : 'boxes'} of ${kind} damage`;
	const latest = $derived(r.kind === 'insomnia' ? r.nights.toReversed().slice(0, 7) : []);
	const last = $derived(latest[0]);
</script>

{#snippet target(op?: string)}
	<input type="hidden" name="characterId" value={r.characterId} />
	{#if op}<input type="hidden" name="op" value={op} />{/if}
{/snippet}

{#snippet roll(h: HealingAhead, op: 'physical' | 'stun')}
	<form
		method="POST"
		action="?/recovery"
		class="flex flex-wrap items-end gap-2"
		use:enhance={sending.submit}
	>
		{@render target(op)}
		<input type="hidden" name="stamp" value={h.stamp} />
		<div class="flex flex-col gap-1.5">
			<Label for="heal-glitch">How it went</Label>
			<Select id="heal-glitch" name="glitch" class="w-40" bind:value={glitch}>
				<option value="none">No glitch</option>
				<option value="glitch">Glitch</option>
				<option value="critical">Critical glitch</option>
			</Select>
		</div>
		<div class="flex flex-col gap-1.5">
			{#if glitch === 'critical'}
				<Label for="heal-extra">Boxes added (1D3)</Label>
				<Input id="heal-extra" name="extra" type="number" min="1" max="3" class="w-32" required />
			{:else}
				<Label for="heal-hits">Hits</Label>
				<Input id="heal-hits" name="hits" type="number" min="0" max="99" class="w-24" required />
			{/if}
		</div>
		<Button type="submit" disabled={sending.busy}>Record test</Button>
	</form>
{/snippet}

<div class="space-y-4 text-sm" data-testid="recovery-details">
	{#if sending.problem}<Alert>{sending.problem}</Alert>{/if}
	<p class="flex items-start gap-1.5 text-muted-foreground">
		<LockIcon class="mt-0.5 size-4 shrink-0" />
		{forGm ? 'Only you and the player see this.' : 'Only you and the GM see this.'}
	</p>
	{#if r.kind === 'healing'}
		<p class="wrap-anywhere">
			{r.character} has {[
				...(r.stun ? [boxes(r.stun, 'Stun')] : []),
				...(r.physical ? [boxes(r.physical, 'Physical')] : [])
			].join(' and ')}.
		</p>
		<div class="rounded-md bg-muted px-3 py-2" data-testid="healed">
			{#if r.healed}
				<p class="font-medium">
					{r.since ? 'Healed' : 'With rest from today, healed'} around {longDate(r.healed)}
				</p>
				<p class="text-xs text-muted-foreground">
					An estimate from average rolls without glitches. It moves with each test you record.
				</p>
			{:else}
				<p class="font-medium">Rest alone will not heal this.</p>
			{/if}
		</div>
		{#each r.less as p, i (i)}
			<p class="wrap-anywhere" data-testid="healing-less">
				{-p.value}
				{p.value === -1 ? 'die is' : 'dice are'} already taken off each healing test: {p.label}.
			</p>
		{/each}
		{#if !r.since}
			<p>
				Healing takes rest: an hour for each test against Stun damage, and a full day for each test
				against Physical damage.
			</p>
			<form method="POST" action="?/recovery" use:enhance={sending.submit}>
				{@render target('rest')}
				<Button type="submit" disabled={sending.busy}>Start resting</Button>
			</form>
		{:else}
			<p>Resting since {mediumDate(r.since)}.</p>
			{#if r.stun}
				{#if r.sleepless}
					<p class="font-medium">
						They slept badly, so no Stun damage heals until {mediumDate(addDays(today, 1))}.
					</p>
				{:else if r.dice.stun > 0}
					{#if r.sleepFirst}
						<p class="font-medium">
							Make the Insomnia test for tonight first. It is on the calendar under Healing and
							sleep.
						</p>
					{/if}
					<p>
						Roll Body + Willpower, now {r.dice.stun} dice, for every {r.hours === 1
							? 'hour'
							: `${r.hours} hours, as they slept badly,`} of rest. Each hit heals a box, and each test
						has one die less than the one before.
					</p>
					{@render roll(r, 'stun')}
				{:else}
					<p>There are no dice left against Stun damage today.</p>
				{/if}
				{#if r.physical}
					<p class="text-muted-foreground">Physical damage heals once the Stun damage is gone.</p>
				{/if}
			{:else if r.next}
				<p class={[r.waiting && 'font-medium']}>
					{r.waiting ? 'A healing test is due since' : 'The next healing test is on'}
					{longDate(r.next)}{r.tests > 1 ? `. ${r.tests} days of rest have no test yet` : ''}.
				</p>
				<p>
					Roll twice the Body, {r.dice.physical} dice, for each day of rest. Each hit heals a box. A glitch
					makes that day's healing take two days.
				</p>
				{#if r.waiting}{@render roll(r, 'physical')}{/if}
				<details class="text-xs">
					<summary class="cursor-pointer text-muted-foreground">Change the date</summary>
					<form
						method="POST"
						action="?/recovery"
						class="mt-2 flex flex-wrap items-center gap-2"
						use:enhance={sending.submit}
					>
						{@render target('date')}
						<Input
							type="date"
							name="date"
							class="h-9 w-44"
							aria-label="Day of the next healing test"
							max="8999-12-31"
							value={r.next}
							required
						/>
						<Button size="sm" variant="outline" type="submit" disabled={sending.busy}>Save</Button>
					</form>
				</details>
			{/if}
			<form method="POST" action="?/recovery" use:enhance={sending.submit}>
				{@render target('stop')}
				<Button size="sm" variant="outline" type="submit" disabled={sending.busy}>
					Stop resting
				</Button>
			</form>
		{/if}
		<p class="text-xs text-muted-foreground">
			Add the dice that a medic's care gives, and take off those that withdrawal costs. First aid
			and magic heal at once: change the boxes on the sheet for those.
		</p>
	{:else}
		<p class="wrap-anywhere">
			{r.character} has Insomnia ({r.level}). Before a night's rest, roll Intuition + Willpower,
			{r.dice} dice, against a threshold of {SLEEP_THRESHOLD}. That works about
			{Math.round(r.chance * 100)}% of the time.
		</p>
		<ul class="list-disc space-y-1 pl-5">
			<li>Passed: they rest as anyone does and get 1 point of Edge back.</li>
			<li>
				Failed: no Edge comes back for up to 24 hours, and {r.level === 'Full'
					? 'no Stun damage heals until the next night'
					: 'each test against Stun damage takes 2 hours instead of 1'}.
			</li>
		</ul>
		<p class={[r.waiting && 'font-medium']}>
			{#if !r.next}
				No Stun damage and no spent Edge, so nothing depends on it now.
			{:else if r.waiting}
				Tonight matters: {[
					...(r.stun ? [boxes(r.stun, 'Stun')] : []),
					...(r.edge ? [`${r.edge} Edge spent`] : [])
				].join(' and ')}.
			{:else if last && !last.slept}
				No Edge comes back before {mediumDate(r.next)}.
			{:else}
				The next night to roll for is {mediumDate(r.next)}.
			{/if}
		</p>
		<form method="POST" action="?/recovery" class="space-y-3" use:enhance={sending.submit}>
			{@render target()}
			<div class="flex flex-col gap-1.5">
				<Label for="night">Night of</Label>
				<Input id="night" type="date" name="date" class="w-44" max={today} value={today} required />
			</div>
			<div class="flex flex-wrap gap-2">
				<Button type="submit" name="op" value="slept" disabled={sending.busy}>Slept well</Button>
				<Button type="submit" name="op" value="awake" variant="outline" disabled={sending.busy}>
					Slept badly
				</Button>
			</div>
		</form>
		{#if latest.length}
			<div>
				<h3 class="font-medium">Latest nights</h3>
				<ul class="divide-y" data-testid="nights">
					{#each latest as n (n.date)}
						<li class="flex items-center justify-between gap-2 py-1">
							<span>{mediumDate(n.date)}: slept {n.slept ? 'well' : 'badly'}</span>
							<form method="POST" action="?/recovery" use:enhance={sending.submit}>
								{@render target('forget')}
								<input type="hidden" name="date" value={n.date} />
								<Button
									size="sm"
									variant="ghost"
									type="submit"
									disabled={sending.busy}
									aria-label="Remove the night of {mediumDate(n.date)}"
								>
									Remove
								</Button>
							</form>
						</li>
					{/each}
				</ul>
				<p class="text-xs text-muted-foreground">
					Removing a night does not take back the Edge it gave. Change that on the sheet.
				</p>
			</div>
		{/if}
	{/if}
	<Button size="sm" variant="outline" href="/characters/{r.characterId}">Open {r.character}</Button>
</div>
