<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- The GM writing or changing a contact of the campaign. -->
<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { FormState } from '#lib/components/form-state.svelte.ts';
	import { Alert, Button, Field, Label, Textarea } from '#lib/components/ui/index.ts';
	import type { CampaignContact } from '#lib/server/campaign-contacts.ts';

	let {
		contact,
		ondone
	}: {
		/** What to change; none for a new one. */
		contact?: CampaignContact;
		/** It was saved. */
		ondone: () => void;
	} = $props();
	const blank = { id: '', name: '', role: '', location: '', connection: 1, group: false };
	// What is typed stays when the page updates by itself.
	let v = $state(
		untrack(() => ({ ...blank, about: '', gmNotes: '', shown: true, ...$state.snapshot(contact) }))
	);
	const sending = new FormState({ done: () => ondone() });
</script>

<form method="POST" action="?/save" class="space-y-4" use:enhance={sending.submit}>
	{#if sending.problem}<Alert>{sending.problem}</Alert>{/if}
	<input type="hidden" name="id" value={v.id} />
	<Field label="Name" name="name" bind:value={v.name} maxlength={200} required />
	<div class="grid gap-4 sm:grid-cols-2">
		<Field label="Role" name="role" bind:value={v.role} maxlength={200} placeholder="e.g. Fixer" />
		<Field label="Location" name="location" bind:value={v.location} maxlength={200} />
		<Field
			label="Connection"
			name="connection"
			type="number"
			min={1}
			max={12}
			bind:value={v.connection}
			required
		/>
	</div>
	<label class="flex min-h-9 items-center gap-2 text-sm">
		<input type="checkbox" name="group" bind:checked={v.group} />
		A group, not one person
	</label>
	<div class="space-y-1.5">
		<Label for="contact-about">What players see</Label>
		<Textarea id="contact-about" name="about" rows={6} maxlength={5000} bind:value={v.about} />
	</div>
	<div class="space-y-1.5">
		<Label for="contact-gm-notes">Your notes</Label>
		<Textarea
			id="contact-gm-notes"
			name="gmNotes"
			rows={4}
			maxlength={5000}
			bind:value={v.gmNotes}
		/>
		<p class="text-xs text-muted-foreground">Players never see these.</p>
	</div>
	<label class="flex items-start gap-3 text-sm">
		<input type="checkbox" name="shown" class="mt-0.5" bind:checked={v.shown} />
		<span>
			<span class="block">Show to every player</span>
			<span class="block text-xs text-muted-foreground">
				Without this, only players who have the contact on a sheet see it.
			</span>
		</span>
	</label>
	<Button type="submit" disabled={sending.busy}>{v.id ? 'Save contact' : 'Add contact'}</Button>
</form>
