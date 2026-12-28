<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!--
	The campaign's calendar and notes. The GM moves the date and writes notes; players see the date
	and the notes shared with them. A month laid out for a computer, and a list on phones.
-->
<script lang="ts">
	import { onMount } from 'svelte';
	import { enhance } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import ChevronLeftIcon from '@lucide/svelte/icons/chevron-left';
	import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
	import LockIcon from '@lucide/svelte/icons/lock';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import {
		addMonths,
		dayOfMonth,
		longDate,
		mediumDate,
		monthName,
		monthOf,
		monthWeeks,
		UNITS
	} from '#lib/campaign-dates.ts';
	import NoteForm from '#lib/components/campaigns/note-form.svelte';
	import { keepPage, NOT_SAVED } from '#lib/components/keep-page.ts';
	import { watchChanges } from '#lib/components/live.ts';
	import Section from '#lib/components/sheet/section.svelte';
	import { Alert, Button, Input, Sheet } from '#lib/components/ui/index.ts';
	import type { CampaignNote } from '#lib/server/campaign-calendar.ts';
	import { cn } from '#lib/utils.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const c = $derived(data.calendar);
	const weeks = $derived(monthWeeks(c.month));
	const on = (day: string) => c.dated.filter((n) => n.date === day);
	const inMonth = $derived(c.dated.filter((n) => monthOf(n.date!) === c.month));
	const move = (months: number) => `?month=${monthOf(addMonths(`${c.month}-01`, months))}`;
	const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

	onMount(() =>
		watchChanges({
			url: () => `/api/campaigns/${c.id}/calendar`,
			shown: () => c.stamp,
			refresh: refreshAll
		})
	);

	/** The note open in the side panel; the GM's is a form. */
	let opened = $state.raw<(Omit<CampaignNote, 'id'> & { id?: string }) | null>(null);
	const write = (date: string | null) => (opened = { date, title: '', body: '', shared: false });

	let picking = $state(false);
	let problem = $state('');
	const save = keepPage({
		start: () => (problem = ''),
		onerror: () => (problem = NOT_SAVED),
		end: () => (picking = false),
		reset: false
	});
</script>

<svelte:head><title>Calendar · {c.name} · Chummer Web</title></svelte:head>

{#snippet chip(n: CampaignNote)}
	<button
		type="button"
		class={cn(
			'flex w-full items-center gap-1 rounded px-1.5 py-1 text-left text-xs hover:bg-accent',
			n.shared ? 'bg-primary/10' : 'border border-dashed'
		)}
		onclick={() => (opened = n)}
	>
		{#if !n.shared}<LockIcon class="size-3 shrink-0" aria-label="Private" />{/if}
		<span class="min-w-0 truncate">{n.title}</span>
	</button>
{/snippet}

{#snippet row(n: CampaignNote)}
	<li>
		<button
			type="button"
			class="-mx-2 w-[calc(100%+1rem)] rounded-md px-2 py-2 text-left text-sm hover:bg-accent"
			onclick={() => (opened = n)}
		>
			<span class="flex items-center gap-1.5 font-medium">
				{#if !n.shared}<LockIcon class="size-3.5 shrink-0" aria-label="Private" />{/if}
				<span class="min-w-0 wrap-anywhere">{n.title}</span>
			</span>
			{#if n.date}
				<span class="block text-xs text-muted-foreground">{mediumDate(n.date)}</span>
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
		<h1 class="mt-1 text-2xl font-semibold">Calendar and notes</h1>
	</div>
	{#if problem || form?.message}<Alert>{problem || form?.message}</Alert>{/if}
	{#if c.spoilerFree}
		<p class="text-sm text-muted-foreground" data-testid="spoiler-free">
			You are not the GM, so private notes are left out, also any you add. As an admin you can
			change that on <a class="underline underline-offset-2" href="/account">your account</a>.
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
						use:enhance={save}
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
					<form method="POST" action="?/advance" class="flex gap-2" use:enhance={save}>
						{#each UNITS as unit (unit)}
							<Button size="sm" variant="outline" type="submit" name="unit" value={unit}>
								Next {unit}
							</Button>
						{/each}
					</form>
					<Button size="sm" variant="ghost" type="button" onclick={() => (picking = true)}>
						Pick a date
					</Button>
					<Button size="sm" variant="ghost" href="/campaigns/{c.id}/time">Downtime</Button>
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
						<PlusIcon class="size-4" /> Add a note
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
													aria-label="Add a note on {mediumDate(day)}"
													onclick={() => write(day)}
												>
													<PlusIcon class="size-4" />
												</button>
											{/if}
										</div>
										<div class="space-y-1">
											{#each on(day) as n (n.id)}{@render chip(n)}{/each}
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
					{#each c.undated as n (n.id)}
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
	open={!!opened}
	onOpenChange={(o) => !o && (opened = null)}
	title={!c.manages ? (opened?.title ?? '') : opened?.id ? 'Change note' : 'New note'}
	description={!c.manages && opened?.date ? longDate(opened.date) : undefined}
>
	{#if opened && c.manages}
		{#key opened}
			<NoteForm note={opened} ondone={() => (opened = null)} />
		{/key}
	{:else if opened}
		<p class="text-sm wrap-anywhere whitespace-pre-line" data-testid="note">
			{opened.body || 'There is nothing more to this note.'}
		</p>
	{/if}
</Sheet>
