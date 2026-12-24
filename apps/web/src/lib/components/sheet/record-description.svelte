<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!--
	The description people on this server wrote for a record, with a form to write it. Key this
	component by the record, so a draft never carries over to another one.
-->
<script lang="ts">
	import type { RecordRef } from '@chummer/engine';
	import { Alert, Button } from '#lib/components/ui/index.ts';
	import { MAX_DESCRIPTION, type Description } from '#lib/rules/descriptions.ts';

	let {
		record,
		name,
		description,
		editable = false,
		onsaved
	}: {
		record: RecordRef;
		name: string;
		description: Description | undefined;
		editable?: boolean;
		onsaved: (d: Description | undefined) => void;
	} = $props();

	const uid = $props.id();
	let editing = $state(false);
	let draft = $state('');
	/** The text the draft started from. */
	let startedFrom = $state<Description>();
	let saving = $state(false);
	let message = $state('');

	function edit() {
		draft = description?.text ?? '';
		startedFrom = description;
		message = '';
		editing = true;
	}
	async function save(e: SubmitEvent) {
		e.preventDefault();
		saving = true;
		message = '';
		try {
			const res = await fetch('/api/descriptions', {
				method: 'PUT',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ ...record, name, text: draft, version: startedFrom?.version ?? 0 })
			});
			const body = (await res.json().catch(() => ({}))) as {
				description?: Description | null;
				message?: string;
				current?: Description | null;
			};
			if (res.ok) {
				onsaved(body.description ?? undefined);
				editing = false;
			} else if (res.status === 409) {
				// Show what is there now above the draft; saving again replaces it knowingly.
				startedFrom = body.current ?? undefined;
				onsaved(startedFrom);
				message = `${body.message} Their text is shown above. Save again to replace it with yours.`;
			} else message = body.message ?? 'That could not be saved.';
		} catch {
			message = 'That could not be saved. Check your connection.';
		}
		saving = false;
	}
</script>

<section class="space-y-2 border-t pt-3 text-sm" aria-label="Description">
	<div class="flex min-h-8 items-center justify-between gap-2">
		<h3 class="font-medium">Description</h3>
		{#if editable && !editing && description}
			<Button size="sm" variant="outline" onclick={edit}>Edit</Button>
		{/if}
	</div>
	{#if description && (!editing || message)}
		<p class="wrap-break-word whitespace-pre-line" data-testid="description">{description.text}</p>
		{#if description.by}
			<p class="text-xs text-muted-foreground">Last edited by {description.by}</p>
		{/if}
	{/if}
	{#if editing}
		<form class="space-y-2" onsubmit={save}>
			{#if message}<Alert variant="error">{message}</Alert>{/if}
			<label class="sr-only" for="{uid}-text">Description of {name}</label>
			<!-- 16px on phones, or iOS zooms in on focus. -->
			<textarea
				id="{uid}-text"
				rows="6"
				maxlength={MAX_DESCRIPTION}
				class="w-full rounded-md border border-input bg-background p-2 text-base md:text-sm"
				placeholder="What it does, in your own words"
				bind:value={draft}></textarea>
			<p class="text-xs text-muted-foreground">
				Everyone on this server sees this, and so does anyone with a share link to a character that
				has it.{description ? ' Clear the text to remove it.' : ''}
			</p>
			<div class="flex gap-2">
				<Button type="submit" disabled={saving || (!draft.trim() && !startedFrom)}>
					{saving ? 'Saving…' : 'Save'}
				</Button>
				<Button variant="ghost" onclick={() => (editing = false)}>Cancel</Button>
			</div>
		</form>
	{:else if !description}
		{#if editable}
			<Button variant="outline" onclick={edit}>Write a description</Button>
		{:else}
			<p class="text-muted-foreground">Nobody has written one yet.</p>
		{/if}
	{/if}
</section>
