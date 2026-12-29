<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- Writing or changing an event on the campaign's calendar, or a note without a date. -->
<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import type { CampaignEvent, CampaignNote } from '#lib/server/campaign-calendar.ts';
	import { Alert, Button, Field, Label, Textarea, confirmFirst } from '#lib/components/ui/index.ts';
	import { FormState } from '#lib/components/form-state.svelte.ts';

	let {
		entry,
		ondone
	}: {
		/** What to change, or what a new one starts with, with an empty id. */
		entry: CampaignEvent | CampaignNote;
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
			time: entry.time ?? ''
		}))
	);
	const sending = new FormState({ done: () => ondone() });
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
	<label class="flex items-start gap-3 rounded-md border p-3 text-sm">
		<input type="checkbox" name="shared" class="mt-0.5" bind:checked={v.shared} />
		<span>
			<span class="block font-medium">Share with players</span>
			<span class="block text-muted-foreground">
				They see it right away{kind === 'event' ? ', also when its day is still to come' : ''}.
				Otherwise only you and admins see it.
			</span>
		</span>
	</label>
	<Button type="submit" disabled={sending.busy}>{v.id ? 'Save' : 'Add'} {kind}</Button>
</form>
{#if v.id}
	<form method="POST" action="?/delete" class="mt-6 border-t pt-4" use:enhance={sending.submit}>
		<input type="hidden" name="id" value={v.id} />
		<Button
			type="submit"
			variant="destructive"
			disabled={sending.busy}
			{...confirmFirst({
				title: `Delete this ${kind}?`,
				text: 'This cannot be undone.',
				action: `Delete ${kind}`
			})}
		>
			Delete {kind}
		</Button>
	</form>
{/if}
