<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!--
	The career calendar: a week of game time per entry, latest first, with notes. Port of the
	Calendar tab of Chummer's career screen (CalendarWeek and SelectCalendarStart).
-->
<script lang="ts">
	import { calendarWeeks } from '@chummer/engine';
	import { Button, DisclosureRow, Input } from '#lib/components/ui/index.ts';
	import type { Editor } from '../build/editor.svelte.ts';

	let { editor }: { editor: Editor } = $props();
	const weeks = $derived(calendarWeeks(editor.doc));
	const send = (cmd: Parameters<Editor['send']>[0][number]) => editor.send([cmd]);
	let year = $state(2080);
	let week = $state(1);
	let moving = $state(false);
	// The current week starts open; earlier ones show the first line of their notes.
	let opened = $state<Record<string, boolean>>({});
</script>

<section class="space-y-3" data-testid="calendar" aria-labelledby="calendar-heading">
	<div class="flex flex-wrap items-center justify-between gap-2">
		<h2 id="calendar-heading" class="text-sm font-semibold">Calendar</h2>
		{#if weeks.length}
			<div class="flex gap-2">
				<Button size="sm" type="button" onclick={() => void send({ type: 'addCalendarWeek' })}>
					Add a week
				</Button>
				<Button size="sm" variant="outline" type="button" onclick={() => (moving = !moving)}>
					Change start
				</Button>
			</div>
		{/if}
	</div>
	{#if !weeks.length || moving}
		<form
			class="flex flex-wrap items-end gap-2 text-sm"
			onsubmit={async (e) => {
				e.preventDefault();
				const ok = await send(
					weeks.length
						? { type: 'changeCalendarStart', year: Number(year), week: Number(week) }
						: { type: 'addCalendarWeek', year: Number(year), week: Number(week) }
				);
				if (ok) moving = false;
			}}
		>
			<label class="space-y-1">
				<span class="block text-xs text-muted-foreground">Year</span>
				<Input class="w-24" type="number" min="1" bind:value={year} aria-label="Start year" />
			</label>
			<label class="space-y-1">
				<span class="block text-xs text-muted-foreground">Week</span>
				<Input
					class="w-20"
					type="number"
					min="1"
					max="53"
					bind:value={week}
					aria-label="Start week"
				/>
			</label>
			<Button size="sm" type="submit">
				{weeks.length ? 'Move the calendar' : 'Start the calendar'}
			</Button>
		</form>
	{/if}
	<ul class="divide-y">
		{#each weeks as w, i (w.id)}
			<DisclosureRow
				title="{w.year}, week {w.week}"
				subtitle={w.notes.trim().split('\n')[0]}
				data-testid="calendar-week"
				bind:open={() => opened[w.id] ?? i === 0, (v) => (opened[w.id] = v)}
			>
				{#snippet actions()}
					<Button
						size="sm"
						variant="ghost"
						type="button"
						aria-label="Remove {w.year}, week {w.week}"
						onclick={() => void send({ type: 'removeCalendarWeek', id: w.id })}
					>
						Remove
					</Button>
				{/snippet}
				<textarea
					aria-label="Notes for {w.year}, week {w.week}"
					class="min-h-16 w-full rounded-md border bg-background px-3 py-2 text-sm"
					value={w.notes}
					onchange={(e) =>
						void send({ type: 'updateCalendarWeek', id: w.id, notes: e.currentTarget.value })}
				></textarea>
			</DisclosureRow>
		{/each}
	</ul>
</section>
