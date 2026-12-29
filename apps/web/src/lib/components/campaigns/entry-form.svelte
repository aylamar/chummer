<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- Writing or changing an event on the campaign's calendar, or a note without a date. -->
<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import type { CampaignEvent, CampaignNote, Person } from '#lib/server/campaign-calendar.ts';
	import { Alert, Button, Field, Label, Textarea } from '#lib/components/ui/index.ts';
	import DeleteEntry from './delete-entry.svelte';
	import { FormState } from '#lib/components/form-state.svelte.ts';

	let {
		entry,
		people,
		forGm,
		ondone
	}: {
		/** What to change, or what a new one starts with, with an empty id. */
		entry: CampaignEvent | CampaignNote;
		/** Who it can be shared with. */
		people: Person[];
		/** Whether it is the GM's rather than a player's. */
		forGm: boolean;
		/** It was saved or deleted. */
		ondone: () => void;
	} = $props();
	const kind = untrack(() => (entry.date ? 'event' : 'note'));
	// What is typed stays when the calendar updates by itself.
	let v = $state(
		untrack(() => ({
			...entry,
			date: entry.date ?? '',
			endDate: entry.endDate ?? '',
			time: entry.time ?? '',
			sharedWith: [...entry.sharedWith]
		}))
	);
	const sending = new FormState({ done: () => ondone() });
	const SHARING = untrack(() => [
		['private', 'Only me', forGm ? 'Players do not see it.' : 'The GM does not see it either.'],
		['all', 'Everyone in the campaign', 'They see it right away, also when its day is to come.'],
		['some', 'Specific people', forGm ? 'Pick the players.' : 'Pick players or the GM.']
	]);
	const days = { type: 'date', min: '1000-01-01', max: '8999-12-31' } as const;
</script>

<form method="POST" action="?/{kind}" class="space-y-4" use:enhance={sending.submit}>
	{#if sending.problem}<Alert>{sending.problem}</Alert>{/if}
	<input type="hidden" name="id" value={v.id} />
	<Field label="Title" name="title" bind:value={v.title} maxlength={120} required />
	{#if kind === 'event'}
		<div class="grid gap-4 sm:grid-cols-2">
			<Field label="Date" name="date" {...days} bind:value={v.date} required />
			<Field
				label="Last day"
				name="endDate"
				{...days}
				min={v.date || days.min}
				bind:value={v.endDate}
				hint="Only if it takes several days."
			/>
			<Field
				label="Time"
				name="time"
				type="time"
				bind:value={v.time}
				hint="Leave it empty for all day."
			/>
		</div>
	{:else if v.id}
		<Field
			label="Date"
			name="date"
			{...days}
			bind:value={v.date}
			hint="Pick one to turn this note into an event on the calendar."
		/>
	{/if}
	<div class="space-y-1.5">
		<Label for="entry-body">{kind === 'event' ? 'Details' : 'Note'}</Label>
		<Textarea id="entry-body" name="body" rows={10} maxlength={5000} bind:value={v.body} />
	</div>
	<fieldset class="space-y-3 rounded-md border p-3 text-sm">
		<legend class="px-1 font-medium">Who sees it</legend>
		{#each SHARING as [value, label, hint] (value)}
			<label class="flex items-start gap-3">
				<input type="radio" name="sharing" {value} class="mt-0.5" bind:group={v.sharing} />
				<span>
					<span class="block">{label}</span>
					<span class="block text-xs text-muted-foreground">{hint}</span>
				</span>
			</label>
		{/each}
		{#if v.sharing === 'some'}
			<ul class="space-y-2 pl-7" data-testid="people">
				{#each people as p (p.id)}
					<li>
						<label class="flex items-start gap-3">
							<input
								type="checkbox"
								name="with"
								value={p.id}
								class="mt-0.5"
								bind:group={v.sharedWith}
							/>
							<span class="min-w-0 wrap-anywhere">{p.name}</span>
						</label>
					</li>
				{:else}
					<li class="text-muted-foreground">Nobody else is in the campaign yet.</li>
				{/each}
			</ul>
		{/if}
	</fieldset>
	<Button type="submit" disabled={sending.busy}>{v.id ? 'Save' : 'Add'} {kind}</Button>
</form>
{#if v.id}
	<div class="mt-6 border-t pt-4"><DeleteEntry id={v.id} {kind} {ondone} /></div>
{/if}
