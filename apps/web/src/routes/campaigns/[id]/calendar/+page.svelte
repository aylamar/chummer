<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!--
	The campaign's calendar: events on its days, and notes without a date. The GM moves the date and
	writes both; players see the date and what is shared with them. A click opens the details. A month laid out for a computer, and a list on phones.
-->
<script lang="ts">
	import { onMount } from 'svelte';
	import { enhance } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import ChevronLeftIcon from '@lucide/svelte/icons/chevron-left';
	import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
	import LockIcon from '@lucide/svelte/icons/lock';
	import PencilIcon from '@lucide/svelte/icons/pencil';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import UsersIcon from '@lucide/svelte/icons/users';
	import {
		addMonths,
		clock,
		dayOfMonth,
		eventDuring,
		eventTime,
		longDate,
		mediumDate,
		monthName,
		monthOf,
		monthWeeks,
		UNITS
	} from '#lib/campaign-dates.ts';
	import CampaignNav from '#lib/components/campaigns/campaign-nav.svelte';
	import EntryForm from '#lib/components/campaigns/entry-form.svelte';
	import { FormState } from '#lib/components/form-state.svelte.ts';
	import { watchChanges } from '#lib/components/live.ts';
	import Section from '#lib/components/sheet/section.svelte';
	import { Alert, Button, Input, Sheet } from '#lib/components/ui/index.ts';
	import type { CampaignEvent, CampaignNote } from '#lib/server/campaign-calendar.ts';
	import { cn } from '#lib/utils.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const c = $derived(data.calendar);
	const weeks = $derived(monthWeeks(c.month));
	const on = (day: string) => c.events.filter((e) => eventDuring(e, day));
	const inMonth = $derived(
		c.events.filter((e) => eventDuring(e, `${c.month}-01`, `${c.month}-31`))
	);
	const move = (months: number) => `?month=${monthOf(addMonths(`${c.month}-01`, months))}`;
	const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

	onMount(() =>
		watchChanges({
			url: () => `/api/campaigns/${c.id}/calendar`,
			shown: () => c.stamp,
			refresh: refreshAll
		})
	);

	type Entry = CampaignEvent | CampaignNote;
	/** The event or note whose details are open. It follows changes, and closes if it goes away. */
	let openedId = $state('');
	const opened = $derived<Entry | undefined>(
		[...c.events, ...c.upcoming, ...c.notes].find((e) => e.id === openedId)
	);
	/** What the GM is writing or changing, in the same panel. */
	let draft = $state.raw<Entry | null>(null);
	const write = (date: string | null) => {
		const blank = { id: '', title: '', body: '', shared: false, endDate: null, time: null };
		draft = date ? { ...blank, date } : { ...blank, date: null };
	};
	const close = () => {
		openedId = '';
		draft = null;
	};
	const panelTitle = $derived.by(() => {
		if (!draft) return opened?.title ?? '';
		return `${draft.id ? 'Change' : 'New'} ${draft.date ? 'event' : 'note'}`;
	});

	let picking = $state(false);
	const sending = new FormState({ pageShowsRefusal: true, end: () => (picking = false) });
</script>

<svelte:head><title>Calendar · {c.name} · Chummer Web</title></svelte:head>

{#snippet chip(n: CampaignEvent, day: string)}
	<button
		type="button"
		class={cn(
			'flex w-full items-start gap-1 rounded px-1.5 py-1 text-left text-xs hover:bg-accent',
			n.shared ? 'bg-primary/10' : 'border border-dashed'
		)}
		onclick={() => (openedId = n.id)}
	>
		{#if !n.shared}<LockIcon class="mt-0.5 size-3 shrink-0" aria-label="Private" />{/if}
		<span class="line-clamp-2 min-w-0 wrap-anywhere">
			{#if n.time && n.date === day}
				<span class="text-muted-foreground tabular-nums">{clock(n.time)}</span>
			{/if}
			{n.title}
		</span>
	</button>
{/snippet}

{#snippet row(n: Entry)}
	<li>
		<button
			type="button"
			class="-mx-2 w-[calc(100%+1rem)] rounded-md px-2 py-2 text-left text-sm hover:bg-accent"
			onclick={() => (openedId = n.id)}
		>
			<span class="flex items-center gap-1.5 font-medium">
				{#if !n.shared}<LockIcon class="size-3.5 shrink-0" aria-label="Private" />{/if}
				<span class="min-w-0 wrap-anywhere">{n.title}</span>
			</span>
			{#if n.date}
				<span class="block text-xs text-muted-foreground">{eventTime(n)}</span>
			{:else if n.body}
				<span class="line-clamp-2 text-xs text-muted-foreground">{n.body}</span>
			{/if}
		</button>
	</li>
{/snippet}

<div class="space-y-4">
	<div>
		<a href="/campaigns/{c.id}" class="text-sm text-muted-foreground hover:underline">
			← {c.name}
		</a>
		<h1 class="mt-1 text-2xl font-semibold">Calendar</h1>
	</div>
	<CampaignNav id={c.id} manages={c.manages} />
	{#if sending.problem || form?.message}<Alert>{sending.problem || form?.message}</Alert>{/if}
	{#if c.spoilerFree}
		<p class="text-sm text-muted-foreground" data-testid="spoiler-free">
			You are not the GM, so private events and notes are left out, also any you add. As an admin
			you can change that on <a class="underline underline-offset-2" href="/account">
				your account
			</a>.
		</p>
	{/if}

	<div class="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4">
		<div>
			<p class="text-xs text-muted-foreground">Today in the campaign</p>
			<p class="text-lg font-semibold" data-testid="campaign-date">{longDate(c.today)}</p>
		</div>
		{#if c.manages}
			<div class="flex flex-wrap items-end gap-2">
				{#if picking}
					<form
						method="POST"
						action="?/today"
						class="flex flex-wrap items-end gap-2"
						use:enhance={sending.submit}
					>
						<Input
							type="date"
							name="date"
							aria-label="Today in the campaign"
							class="h-9 w-44"
							min={c.start}
							max="8999-12-31"
							value={c.today}
							required
						/>
						<Button size="sm" type="submit">Set date</Button>
						<Button size="sm" variant="ghost" type="button" onclick={() => (picking = false)}>
							Cancel
						</Button>
					</form>
				{:else}
					<form method="POST" action="?/advance" class="flex gap-2" use:enhance={sending.submit}>
						{#each UNITS as unit (unit)}
							<Button size="sm" variant="outline" type="submit" name="unit" value={unit}>
								Next {unit}
							</Button>
						{/each}
					</form>
					<Button size="sm" variant="ghost" type="button" onclick={() => (picking = true)}>
						Pick a date
					</Button>
				{/if}
			</div>
		{/if}
	</div>

	<div class="grid gap-4 xl:grid-cols-[minmax(0,1fr)_18rem] xl:items-start">
		<section class="space-y-3" aria-labelledby="month">
			<div class="flex flex-wrap items-center gap-2">
				<Button size="sm" variant="outline" href={move(-1)} aria-label="Previous month">
					<ChevronLeftIcon class="size-4" />
				</Button>
				<Button size="sm" variant="outline" href={move(1)} aria-label="Next month">
					<ChevronRightIcon class="size-4" />
				</Button>
				<h2 id="month" class="text-lg font-semibold">{monthName(c.month)}</h2>
				{#if c.month !== monthOf(c.today)}
					<Button size="sm" variant="ghost" href="/campaigns/{c.id}/calendar">Today</Button>
				{/if}
				{#if c.manages}
					<Button size="sm" type="button" class="ml-auto" onclick={() => write(c.today)}>
						<PlusIcon class="size-4" /> Add an event
					</Button>
				{/if}
			</div>

			<div class="hidden overflow-hidden rounded-xl border bg-card md:block">
				<table class="w-full table-fixed border-collapse text-sm" data-testid="month">
					<thead>
						<tr class="border-b">
							{#each DAYS as d (d)}
								<th scope="col" class="px-2 py-1.5 text-left text-xs font-medium">
									<abbr title={d} class="no-underline">{d.slice(0, 3)}</abbr>
								</th>
							{/each}
						</tr>
					</thead>
					<tbody>
						{#each weeks as week (week[0])}
							<tr class="border-b last:border-b-0">
								{#each week as day (day)}
									{@const outside = monthOf(day) !== c.month}
									{@const today = day === c.today}
									<td
										class={cn(
											'group h-28 border-r p-1.5 align-top last:border-r-0',
											(outside || day < c.start) && 'bg-muted/50',
											today && 'bg-primary/5 outline-2 -outline-offset-2 outline-primary'
										)}
										aria-current={today ? 'date' : undefined}
									>
										<div class="mb-1 flex h-6 items-center justify-between">
											<time
												datetime={day}
												class={cn(
													'px-1 text-xs tabular-nums',
													outside && 'text-muted-foreground',
													today && 'font-bold text-primary'
												)}
											>
												{dayOfMonth(day)}{today ? ' · Today' : ''}
											</time>
											{#if c.manages}
												<button
													type="button"
													class="grid size-6 place-items-center rounded text-muted-foreground opacity-0 group-hover:opacity-100 hover:bg-accent focus-visible:opacity-100"
													aria-label="Add an event on {mediumDate(day)}"
													onclick={() => write(day)}
												>
													<PlusIcon class="size-4" />
												</button>
											{/if}
										</div>
										<div class="space-y-1">
											{#each on(day) as n (n.id)}{@render chip(n, day)}{/each}
										</div>
									</td>
								{/each}
							</tr>
						{/each}
					</tbody>
				</table>
			</div>

			<ul class="divide-y rounded-xl border bg-card px-4 py-1 md:hidden" data-testid="month-list">
				{#each inMonth as n (n.id)}
					{@render row(n)}
				{:else}
					<li class="py-3 text-sm text-muted-foreground">Nothing this month.</li>
				{/each}
			</ul>
		</section>

		<div class="grid gap-4 md:grid-cols-2 xl:grid-cols-1">
			<Section title="Coming up">
				<ul class="divide-y" data-testid="upcoming">
					{#each c.upcoming as n (n.id)}
						{@render row(n)}
					{:else}
						<li class="text-sm text-muted-foreground">Nothing planned.</li>
					{/each}
				</ul>
			</Section>
			<Section title="About the campaign">
				<ul class="divide-y" data-testid="undated">
					{#each c.notes as n (n.id)}
						{@render row(n)}
					{:else}
						<li class="text-sm text-muted-foreground">
							{c.manages
								? 'Notes without a date, such as people, places and house rules.'
								: 'The GM has not shared anything yet.'}
						</li>
					{/each}
				</ul>
				{#if c.manages}
					<Button
						size="sm"
						variant="outline"
						type="button"
						class="mt-3"
						onclick={() => write(null)}
					>
						Add one
					</Button>
				{/if}
			</Section>
		</div>
	</div>
</div>

<Sheet
	open={!!draft || !!opened}
	onOpenChange={(o) => !o && close()}
	title={panelTitle}
	description={!draft && opened?.date ? eventTime(opened, longDate) : undefined}
>
	{#if draft}
		<EntryForm entry={draft} ondone={close} />
	{:else if opened}
		<div class="space-y-4 text-sm">
			{#if c.manages}
				<p class="flex items-center gap-1.5 text-muted-foreground" data-testid="sharing">
					{#if opened.shared}
						<UsersIcon class="size-4 shrink-0" /> Shared with players
					{:else}
						<LockIcon class="size-4 shrink-0" /> Private
					{/if}
				</p>
			{/if}
			<p class="wrap-anywhere whitespace-pre-line" data-testid="details">
				{opened.body || 'No further details.'}
			</p>
			{#if c.manages}
				<Button size="sm" variant="outline" type="button" onclick={() => (draft = opened)}>
					<PencilIcon class="size-4" />
					{opened.date ? 'Change event' : 'Change note'}
				</Button>
			{/if}
		</div>
	{/if}
</Sheet>
