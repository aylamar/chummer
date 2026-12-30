<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!--
	The campaign's calendar: events on its days, what the characters train, are paid, have to pay,
	crave and recover from, and the GM's notes without a date. Apart from the in-game days, when the group meets
	to play. The GM moves the date; everyone makes events and picks who sees them. A click opens the
	details. A month laid out for a computer, and a list on phones.
-->
<script lang="ts">
	import { onMount } from 'svelte';
	import { enhance } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import BanknoteIcon from '@lucide/svelte/icons/banknote';
	import BedIcon from '@lucide/svelte/icons/bed';
	import ChevronLeftIcon from '@lucide/svelte/icons/chevron-left';
	import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
	import DumbbellIcon from '@lucide/svelte/icons/dumbbell';
	import HouseIcon from '@lucide/svelte/icons/house';
	import LockIcon from '@lucide/svelte/icons/lock';
	import MoonIcon from '@lucide/svelte/icons/moon';
	import PencilIcon from '@lucide/svelte/icons/pencil';
	import PillIcon from '@lucide/svelte/icons/pill';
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
		UNITS,
		weekdays
	} from '#lib/campaign-dates.ts';
	import AddictionDetails from '#lib/components/campaigns/addiction-details.svelte';
	import CampaignNav from '#lib/components/campaigns/campaign-nav.svelte';
	import DeleteEntry from '#lib/components/campaigns/delete-entry.svelte';
	import EntryForm from '#lib/components/campaigns/entry-form.svelte';
	import RecoveryDetails from '#lib/components/campaigns/recovery-details.svelte';
	import SessionForm from '#lib/components/campaigns/session-form.svelte';
	import SessionWhen from '#lib/components/campaigns/session-when.svelte';
	import { FormState } from '#lib/components/form-state.svelte.ts';
	import { watchChanges } from '#lib/components/live.ts';
	import Section from '#lib/components/sheet/section.svelte';
	import { Alert, Button, Input, Sheet } from '#lib/components/ui/index.ts';
	import type {
		CalendarAddiction,
		CalendarDue,
		CalendarRecovery,
		CalendarTraining,
		CampaignEvent,
		CampaignNote
	} from '#lib/server/campaign-calendar.ts';
	import type { CampaignSession } from '#lib/server/campaign-sessions.ts';
	import { nuyen } from '#lib/rules/numbers.ts';
	import { weekLater } from '#lib/session-time.ts';
	import { cn } from '#lib/utils.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const c = $derived(data.calendar);
	const weeks = $derived(monthWeeks(c.month, c.weekStart));
	const on = (day: string) => c.events.filter((e) => eventDuring(e, day));
	/** A due on one of its days. */
	const dueDay = (due: CalendarDue, date: string) => ({
		id: `${dueKey(due)}:${date}`,
		due,
		date
	});
	const dueKey = (d: CalendarDue) => `${d.characterId}:${d.id}`;
	const duesOn = (day: string) => c.dues.filter((d) => d.days.includes(day));
	/** A craving or an Addiction test on one of its days. */
	const addictionDay = (addiction: CalendarAddiction, date: string) => ({
		id: `${addictionKey(addiction)}:${date}`,
		addiction,
		date
	});
	const addictionKey = (a: CalendarAddiction) => `${a.characterId}:${a.kind}:${a.id}`;
	const addictionsOn = (day: string) => c.addictions.filter((a) => a.days.includes(day));
	/** A test, a night or the end of healing on its day. */
	const recoveryDay = (
		recovery: CalendarRecovery,
		{ date, text }: { date: string; text: string }
	) => ({
		id: `${recoveryKey(recovery)}:${date}:${text}`,
		recovery,
		date,
		text
	});
	const recoveryKey = (r: CalendarRecovery) => `${r.characterId}:${r.kind}`;
	const recoveryOn = (day: string) =>
		c.recovery.flatMap((r) => r.days.filter((d) => d.date === day).map((d) => recoveryDay(r, d)));
	/** Everything in the month in order, for phones. */
	const inMonth = $derived(
		[
			...c.events.filter((e) => eventDuring(e, `${c.month}-01`, `${c.month}-31`)),
			...c.training.filter((t) => t.end && monthOf(t.end) === c.month),
			...c.dues.flatMap((d) =>
				d.days.filter((day) => monthOf(day) === c.month).map((day) => dueDay(d, day))
			),
			...c.addictions.flatMap((a) =>
				a.days.filter((day) => monthOf(day) === c.month).map((day) => addictionDay(a, day))
			),
			...c.recovery.flatMap((r) =>
				r.days.filter((d) => monthOf(d.date) === c.month).map((d) => recoveryDay(r, d))
			)
		].sort((a, b) => dayOf(a).localeCompare(dayOf(b)))
	);
	const dayOf = (
		x:
			| CampaignEvent
			| CalendarTraining
			| ReturnType<typeof dueDay>
			| ReturnType<typeof addictionDay>
			| ReturnType<typeof recoveryDay>
	) => ('character' in x ? x.end! : x.date);
	const move = (months: number) => `?month=${monthOf(addMonths(`${c.month}-01`, months))}`;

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
	/** The training whose details are open. */
	let trainingId = $state('');
	const trained = $derived(c.training.find((t) => t.id === trainingId));
	const doneOn = (day: string) => c.training.filter((t) => t.end === day);
	const progress = (t: CalendarTraining) =>
		t.days === null ? '' : `${t.done} of ${t.days} ${t.days === 1 ? 'day' : 'days'}`;
	const trainingState = (t: CalendarTraining) => {
		if (t.end) return `Done on ${mediumDate(t.end)}`;
		if (t.days === null) return 'The GM sets how long it takes.';
		if (t.done >= t.days) return 'Done';
		return t.paused ? 'Paused' : 'Not going on';
	};
	/** The pay or lifestyle whose details are open. */
	let openDue = $state('');
	const due = $derived(c.dues.find((d) => dueKey(d) === openDue));
	const dueName = (d: CalendarDue) => (d.kind === 'pay' ? 'Pay' : d.name);
	const dueAmount = (d: CalendarDue) => `${d.kind === 'pay' ? '+' : '-'}${nuyen(d.amount)}`;
	const waiting = (d: CalendarDue) =>
		`${d.waiting} ${d.unit}${d.waiting === 1 ? '' : 's'} to be confirmed`;
	/** The craving or Addiction test whose details are open. */
	let openAddiction = $state('');
	const addiction = $derived(c.addictions.find((a) => addictionKey(a) === openAddiction));
	const addictionName = (a: CalendarAddiction) =>
		a.kind === 'drug' ? `${a.name} Addiction test` : `${a.substance || 'Addiction'} craving`;
	const addictionState = (a: CalendarAddiction) => {
		if (a.kind === 'craving' && a.withdrawal)
			return `In withdrawal since ${mediumDate(a.withdrawal)}`;
		return a.waiting ? `Due since ${mediumDate(a.next)}` : mediumDate(a.next);
	};
	/** The healing or Insomnia whose details are open. */
	let openRecovery = $state('');
	const recovery = $derived(c.recovery.find((r) => recoveryKey(r) === openRecovery));
	const recoveryName = (r: CalendarRecovery) => (r.kind === 'healing' ? 'Healing' : 'Insomnia');
	const recoveryState = (r: CalendarRecovery) => {
		if (r.kind === 'insomnia') {
			const last = r.nights.at(-1);
			if (r.waiting) return 'Test for tonight';
			return last
				? `Slept ${last.slept ? 'well' : 'badly'} on ${mediumDate(last.date)}`
				: 'Nothing to recover from';
		}
		const well = r.healed ? `about ${mediumDate(r.healed)}` : '';
		if (r.waiting) {
			const due = r.next ? `Healing test due since ${mediumDate(r.next)}` : 'Tests to make today';
			return well ? `${due}. Healed ${well}` : due;
		}
		if (r.since) return well ? `Healed ${well}` : 'Rest alone will not heal it';
		return well ? `Not resting. Healed ${well} with rest from today` : 'Not resting';
	};
	const names = $derived(new Map(c.people.map((p) => [p.id, p.name])));
	/** Who sees an entry, for whoever can change it. */
	const sharing = (e: Entry) => {
		if (e.sharing === 'private') return 'Private';
		if (e.sharing === 'all') return 'Shared with everyone in the campaign';
		const known = e.sharedWith.flatMap((id) => names.get(id) ?? []);
		return `Shared with ${known.join(', ') || 'nobody who is still here'}`;
	};
	/** What the viewer is writing or changing, in the same panel. */
	let draft = $state.raw<Entry | null>(null);
	const write = (date: string | null) => {
		const blank = {
			...{ id: '', title: '', body: '', endDate: null, time: null },
			...{ by: '', mine: true, sharing: 'private' as const, sharedWith: [] }
		};
		draft = date ? { ...blank, date } : { ...blank, date: null };
	};
	/** The session night that the GM plans or changes. */
	let session = $state.raw<CampaignSession | null>(null);
	/** Many groups meet weekly, so a new one starts out a week after the last. */
	const planSession = () => {
		const last = c.sessions.at(-1);
		const startsAt = last ? weekLater(last.startsAt).toISOString() : '';
		session = { id: '', startsAt, details: last?.details ?? '' };
	};
	const close = () => {
		session = null;
		openedId = '';
		trainingId = '';
		openDue = '';
		openAddiction = '';
		openRecovery = '';
		draft = null;
	};
	const panelTitle = $derived.by(() => {
		if (session) return session.id ? 'Change session' : 'New session';
		if (!draft)
			return (
				(opened?.title ??
					trained?.name ??
					(due ? dueName(due) : addiction ? addictionName(addiction) : '')) ||
				(recovery ? recoveryName(recovery) : '')
			);
		return `${draft.id ? 'Change' : 'New'} ${draft.date ? 'event' : 'note'}`;
	});

	/** When the event is, or whose training, pay, craving or healing it is. */
	const panelDescription = $derived.by(() => {
		if (session || draft) return undefined;
		if (opened) return opened.date ? eventTime(opened, longDate) : undefined;
		return (trained ?? due ?? addiction ?? recovery)?.character;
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
			n.sharing === 'private' ? 'border border-dashed' : 'bg-primary/10'
		)}
		onclick={() => (openedId = n.id)}
	>
		{#if n.sharing === 'private'}<LockIcon
				class="mt-0.5 size-3 shrink-0"
				aria-label="Private"
			/>{/if}
		<span class="line-clamp-2 min-w-0 wrap-anywhere">
			{#if n.time && n.date === day}
				<span class="text-muted-foreground tabular-nums">{clock(n.time)}</span>
			{/if}
			{n.title}
		</span>
	</button>
{/snippet}

{#snippet trainingChip(t: CalendarTraining)}
	<button
		type="button"
		class="flex w-full items-start gap-1 rounded bg-muted px-1.5 py-1 text-left text-xs hover:bg-accent"
		onclick={() => (trainingId = t.id)}
	>
		<DumbbellIcon class="mt-0.5 size-3 shrink-0" aria-label="Training done" />
		<span class="line-clamp-2 min-w-0 wrap-anywhere">{t.character}: {t.name}</span>
	</button>
{/snippet}

{#snippet trainingRow(t: CalendarTraining)}
	<li>
		<button
			type="button"
			class="-mx-2 w-[calc(100%+1rem)] rounded-md px-2 py-2 text-left text-sm hover:bg-accent"
			onclick={() => (trainingId = t.id)}
		>
			<span class="flex items-center gap-1.5 font-medium">
				<DumbbellIcon class="size-3.5 shrink-0" aria-label="Training" />
				<span class="min-w-0 wrap-anywhere">{t.character}: {t.name}</span>
			</span>
			<span class="block text-xs text-muted-foreground">{trainingState(t)}</span>
		</button>
	</li>
{/snippet}

{#snippet dueIcon(d: CalendarDue, size: string)}
	{#if d.kind === 'pay'}
		<BanknoteIcon class={cn('shrink-0', size)} aria-label="Pay" />
	{:else}
		<HouseIcon class={cn('shrink-0', size)} aria-label="Lifestyle due" />
	{/if}
{/snippet}

{#snippet dueChip(d: CalendarDue)}
	<button
		type="button"
		class="flex w-full items-start gap-1 rounded bg-muted px-1.5 py-1 text-left text-xs hover:bg-accent"
		onclick={() => (openDue = dueKey(d))}
	>
		{@render dueIcon(d, 'mt-0.5 size-3')}
		<span class="line-clamp-2 min-w-0 wrap-anywhere">{d.character}: {dueName(d)}</span>
	</button>
{/snippet}

{#snippet dueRow(d: CalendarDue, text: string)}
	<li>
		<button
			type="button"
			class="-mx-2 w-[calc(100%+1rem)] rounded-md px-2 py-2 text-left text-sm hover:bg-accent"
			onclick={() => (openDue = dueKey(d))}
		>
			<span class="flex items-center gap-1.5 font-medium">
				{@render dueIcon(d, 'size-3.5')}
				<span class="min-w-0 wrap-anywhere">{d.character}: {dueName(d)}</span>
			</span>
			<span class="block text-xs text-muted-foreground">{dueAmount(d)}, {text}</span>
		</button>
	</li>
{/snippet}

{#snippet addictionChip(a: CalendarAddiction)}
	<button
		type="button"
		class="flex w-full items-start gap-1 rounded bg-muted px-1.5 py-1 text-left text-xs hover:bg-accent"
		onclick={() => (openAddiction = addictionKey(a))}
	>
		<PillIcon class="mt-0.5 size-3 shrink-0" aria-label="Addiction" />
		<span class="line-clamp-2 min-w-0 wrap-anywhere">{a.character}: {addictionName(a)}</span>
	</button>
{/snippet}

{#snippet addictionRow(a: CalendarAddiction, text: string)}
	<li>
		<button
			type="button"
			class="-mx-2 w-[calc(100%+1rem)] rounded-md px-2 py-2 text-left text-sm hover:bg-accent"
			onclick={() => (openAddiction = addictionKey(a))}
		>
			<span class="flex items-center gap-1.5 font-medium">
				<PillIcon class="size-3.5 shrink-0" aria-label="Addiction" />
				<span class="min-w-0 wrap-anywhere">{a.character}: {addictionName(a)}</span>
			</span>
			<span class="block text-xs text-muted-foreground">{text}</span>
		</button>
	</li>
{/snippet}

{#snippet recoveryIcon(r: CalendarRecovery, size: string)}
	{#if r.kind === 'healing'}
		<BedIcon class={cn('shrink-0', size)} aria-label="Healing" />
	{:else}
		<MoonIcon class={cn('shrink-0', size)} aria-label="Insomnia" />
	{/if}
{/snippet}

{#snippet recoveryChip(r: CalendarRecovery, text: string)}
	<button
		type="button"
		class="flex w-full items-start gap-1 rounded bg-muted px-1.5 py-1 text-left text-xs hover:bg-accent"
		onclick={() => (openRecovery = recoveryKey(r))}
	>
		{@render recoveryIcon(r, 'mt-0.5 size-3')}
		<span class="line-clamp-2 min-w-0 wrap-anywhere">{r.character}: {text}</span>
	</button>
{/snippet}

{#snippet recoveryRow(r: CalendarRecovery, name: string, text: string)}
	<li>
		<button
			type="button"
			class="-mx-2 w-[calc(100%+1rem)] rounded-md px-2 py-2 text-left text-sm hover:bg-accent"
			onclick={() => (openRecovery = recoveryKey(r))}
		>
			<span class="flex items-center gap-1.5 font-medium">
				{@render recoveryIcon(r, 'size-3.5')}
				<span class="min-w-0 wrap-anywhere">{r.character}: {name}</span>
			</span>
			<span class="block text-xs text-muted-foreground">{text}</span>
		</button>
	</li>
{/snippet}

{#snippet row(n: Entry)}
	<li>
		<button
			type="button"
			class="-mx-2 w-[calc(100%+1rem)] rounded-md px-2 py-2 text-left text-sm hover:bg-accent"
			onclick={() => (openedId = n.id)}
		>
			<span class="flex items-center gap-1.5 font-medium">
				{#if n.sharing === 'private'}<LockIcon
						class="size-3.5 shrink-0"
						aria-label="Private"
					/>{/if}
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
			You are not the GM, so the GM's private events and notes are left out{c.forGm
				? ', also any you add'
				: ''}. As an admin you can change that on
			<a class="underline underline-offset-2" href="/account">your account</a>.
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

	<section
		class="rounded-xl border border-dashed bg-card p-4"
		aria-labelledby="sessions-heading"
		data-testid="sessions"
	>
		<div class="flex flex-wrap items-center justify-between gap-3">
			<div>
				<h2 id="sessions-heading" class="font-semibold">Session nights</h2>
				<p class="text-xs text-muted-foreground">
					When you meet in real life, in your own time zone.
				</p>
			</div>
			{#if c.manages}
				<Button size="sm" variant="outline" type="button" onclick={planSession}>
					<PlusIcon class="size-4" /> Add session
				</Button>
			{/if}
		</div>
		<ul class="mt-3 grid gap-x-6 gap-y-3 text-sm md:grid-cols-2 xl:grid-cols-3">
			{#each c.sessions as s (s.id)}
				<li class="flex items-start justify-between gap-2">
					<div class="min-w-0">
						<SessionWhen at={s.startsAt} />
						{#if s.details}
							<p class="mt-1 wrap-anywhere whitespace-pre-line">{s.details}</p>
						{/if}
					</div>
					{#if c.manages}
						<Button
							size="sm"
							variant="ghost"
							type="button"
							aria-label="Change session"
							onclick={() => (session = s)}
						>
							<PencilIcon class="size-4" />
						</Button>
					{/if}
				</li>
			{:else}
				<li class="text-muted-foreground">None planned.</li>
			{/each}
		</ul>
	</section>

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
				<Button size="sm" type="button" class="ml-auto" onclick={() => write(c.today)}>
					<PlusIcon class="size-4" /> Add event
				</Button>
			</div>

			<div class="hidden overflow-hidden rounded-xl border bg-card md:block">
				<table class="w-full table-fixed border-collapse text-sm" data-testid="month">
					<thead>
						<tr class="border-b">
							{#each weekdays(c.weekStart) as d (d)}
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
											<button
												type="button"
												class="grid size-6 place-items-center rounded text-muted-foreground opacity-0 group-hover:opacity-100 hover:bg-accent focus-visible:opacity-100"
												aria-label="Add event on {mediumDate(day)}"
												onclick={() => write(day)}
											>
												<PlusIcon class="size-4" />
											</button>
										</div>
										<div class="space-y-1">
											{#each on(day) as n (n.id)}{@render chip(n, day)}{/each}
											{#each doneOn(day) as t (t.id)}{@render trainingChip(t)}{/each}
											{#each duesOn(day) as d (dueKey(d))}{@render dueChip(d)}{/each}
											{#each addictionsOn(day) as a (addictionKey(a))}{@render addictionChip(
													a
												)}{/each}
											{#each recoveryOn(day) as x (x.id)}{@render recoveryChip(
													x.recovery,
													x.text
												)}{/each}
										</div>
									</td>
								{/each}
							</tr>
						{/each}
					</tbody>
				</table>
			</div>

			<ul class="divide-y rounded-xl border bg-card px-4 py-1 md:hidden" data-testid="month-list">
				{#each inMonth as x (x.id)}
					{#if 'due' in x}{@render dueRow(x.due, mediumDate(x.date))}
					{:else if 'addiction' in x}{@render addictionRow(x.addiction, mediumDate(x.date))}
					{:else if 'recovery' in x}{@render recoveryRow(x.recovery, x.text, mediumDate(x.date))}
					{:else if 'character' in x}{@render trainingRow(x)}{:else}{@render row(x)}{/if}
				{:else}
					<li class="py-3 text-sm text-muted-foreground">Nothing this month.</li>
				{/each}
			</ul>
		</section>

		<div class="grid gap-4 md:grid-cols-2 xl:grid-cols-1">
			<!-- On a phone the list of the month above already has what is in it. -->
			<div class={[c.upcoming.every((n) => monthOf(n.date) === c.month) && 'max-md:hidden']}>
				<Section title="Coming up">
					<ul class="divide-y" data-testid="upcoming">
						{#each c.upcoming as n (n.id)}
							{@render row(n)}
						{:else}
							<li class="text-sm text-muted-foreground">Nothing planned.</li>
						{/each}
					</ul>
				</Section>
			</div>
			<Section title="Training">
				<ul class="divide-y" data-testid="calendar-training">
					{#each c.training as t (t.id)}
						{@render trainingRow(t)}
					{:else}
						<li class="text-sm text-muted-foreground">Nobody is training.</li>
					{/each}
				</ul>
			</Section>
			{#if c.dues.length}
				<Section title="Pay and lifestyles">
					<ul class="divide-y" data-testid="calendar-dues">
						{#each c.dues as d (dueKey(d))}
							{@render dueRow(d, d.waiting ? waiting(d) : mediumDate(d.next))}
						{/each}
					</ul>
				</Section>
			{/if}
			{#if c.addictions.length}
				<Section title="Addictions" id="addictions" class="scroll-mt-20">
					<ul class="divide-y" data-testid="calendar-addictions">
						{#each c.addictions as a (addictionKey(a))}
							{@render addictionRow(a, addictionState(a))}
						{/each}
					</ul>
				</Section>
			{/if}
			{#if c.recovery.length}
				<Section title="Healing and sleep" id="recovery" class="scroll-mt-20">
					<ul class="divide-y" data-testid="calendar-recovery">
						{#each c.recovery as r (recoveryKey(r))}
							{@render recoveryRow(r, recoveryName(r), recoveryState(r))}
						{/each}
					</ul>
				</Section>
			{/if}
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
						Add note
					</Button>
				{/if}
			</Section>
		</div>
	</div>
</div>

<Sheet
	open={!!session || !!draft || !!opened || !!trained || !!due || !!addiction || !!recovery}
	onOpenChange={(o) => !o && close()}
	title={panelTitle}
	description={panelDescription}
>
	{#if session}
		<div class="space-y-6">
			<SessionForm {session} ondone={close} />
			{#if session.id}
				<div class="border-t pt-4">
					<DeleteEntry id={session.id} kind="session" ondone={close} />
				</div>
			{/if}
		</div>
	{:else if draft}
		<EntryForm entry={draft} people={c.people} forGm={c.forGm} ondone={close} />
	{:else if opened}
		<div class="space-y-4 text-sm">
			<p class="flex items-start gap-1.5 text-muted-foreground" data-testid="sharing">
				{#if opened.sharing === 'private'}
					<LockIcon class="mt-0.5 size-4 shrink-0" />
				{:else}
					<UsersIcon class="mt-0.5 size-4 shrink-0" />
				{/if}
				<span class="min-w-0 wrap-anywhere">
					{opened.mine ? sharing(opened) : `Shared by ${opened.by}`}
				</span>
			</p>
			<p class="wrap-anywhere whitespace-pre-line" data-testid="details">
				{opened.body || 'No further details.'}
			</p>
			{#if opened.mine || c.manages}
				<div class="flex flex-wrap gap-2 border-t pt-4">
					{#if opened.mine}
						<Button size="sm" variant="outline" type="button" onclick={() => (draft = opened)}>
							<PencilIcon class="size-4" />
							{opened.date ? 'Change event' : 'Change note'}
						</Button>
					{/if}
					<DeleteEntry id={opened.id} kind={opened.date ? 'event' : 'note'} ondone={close} />
				</div>
			{/if}
		</div>
	{:else if trained}
		<div class="space-y-4 text-sm" data-testid="training-details">
			<p class="wrap-anywhere">{trained.character} is training this.</p>
			<p>{trainingState(trained)}{trained.days ? `. ${progress(trained)} so far.` : ''}</p>
			{#if trained.end}
				<p class="text-muted-foreground">
					The day moves if the training is paused, reordered or given another time.
				</p>
			{/if}
		</div>
	{:else if due}
		<div class="space-y-4 text-sm" data-testid="due-details">
			<p class="flex items-start gap-1.5 text-muted-foreground">
				<LockIcon class="mt-0.5 size-4 shrink-0" />
				{c.forGm ? 'Only you and the player see this.' : 'Only you and the GM see this.'}
			</p>
			<p class="wrap-anywhere">
				{due.character}
				{due.kind === 'pay' ? `is paid for ${due.name}` : 'pays for this lifestyle'}:
				{nuyen(due.amount)} a {due.unit}.
			</p>
			<p>Next on {longDate(due.next)}.</p>
			{#if due.waiting}
				<p class="font-medium">{waiting(due)}.</p>
			{/if}
			<Button size="sm" variant="outline" href="/characters/{due.characterId}">
				Open {due.character}
			</Button>
		</div>
	{:else if addiction}
		<AddictionDetails {addiction} forGm={c.forGm} />
	{:else if recovery}
		<!-- What is typed for one character must not stay for another. -->
		{#key openRecovery}
			<RecoveryDetails
				{recovery}
				today={c.today}
				forGm={c.forGm}
				oninsomnia={() => (openRecovery = `${recovery.characterId}:insomnia`)}
			/>
		{/key}
	{/if}
</Sheet>
