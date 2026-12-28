<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- Writing or changing one of the GM's notes. -->
<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import type { CampaignNote } from '#lib/server/campaign-calendar.ts';
	import { Alert, Button, Field, Input, Label } from '#lib/components/ui/index.ts';
	import { NOT_SAVED } from '../keep-page.ts';

	let {
		note,
		ondone
	}: {
		/** The note to change, or what a new one starts with, without an id. */
		note: Omit<CampaignNote, 'id'> & { id?: string };
		/** It was saved or deleted. */
		ondone: () => void;
	} = $props();
	// What is typed stays when the calendar updates by itself.
	let v = $state(untrack(() => ({ ...note, date: note.date ?? '' })));
	let busy = $state(false);
	let problem = $state('');
	const send = () => {
		busy = true;
		problem = '';
		return async ({
			result,
			update
		}: {
			result: { type: string; data?: Record<string, unknown> };
			update: (o: { reset: boolean; navigate: boolean }) => Promise<void>;
		}) => {
			if (result.type === 'success') {
				await update({ reset: false, navigate: false });
				ondone();
			} else problem = (result.data?.message as string | undefined) ?? NOT_SAVED;
			busy = false;
		};
	};
</script>

<form method="POST" action="?/note" class="space-y-4" use:enhance={send}>
	{#if problem}<Alert>{problem}</Alert>{/if}
	<input type="hidden" name="noteId" value={v.id ?? ''} />
	<Field label="Title" name="title" bind:value={v.title} maxlength={120} required />
	<div class="space-y-1.5">
		<Label for="note-date">Date</Label>
		<Input
			id="note-date"
			name="date"
			type="date"
			min="1000-01-01"
			max="8999-12-31"
			class="w-48"
			bind:value={v.date}
		/>
		<p class="text-xs text-muted-foreground">
			Any in-game day, past or future. Leave it empty for a note about the campaign in general.
		</p>
	</div>
	<div class="space-y-1.5">
		<Label for="note-body">Note</Label>
		<textarea
			id="note-body"
			name="body"
			rows="10"
			maxlength="5000"
			class="w-full rounded-md border bg-background px-3 py-2 text-sm"
			bind:value={v.body}></textarea>
	</div>
	<label class="flex items-start gap-3 rounded-md border p-3 text-sm">
		<input type="checkbox" name="shared" class="mt-0.5" bind:checked={v.shared} />
		<span>
			<span class="block font-medium">Share with players</span>
			<span class="block text-muted-foreground">
				They see it right away, also when its day is still to come. Otherwise only you and admins
				see it.
			</span>
		</span>
	</label>
	<Button type="submit" disabled={busy}>{v.id ? 'Save note' : 'Add note'}</Button>
</form>
{#if v.id}
	<form method="POST" action="?/deleteNote" class="mt-6 border-t pt-4" use:enhance={send}>
		<input type="hidden" name="noteId" value={v.id} />
		<Button
			type="submit"
			variant="destructive"
			disabled={busy}
			onclick={(e: MouseEvent) => {
				if (!confirm('Delete this note?')) e.preventDefault();
			}}
		>
			Delete note
		</Button>
	</form>
{/if}
