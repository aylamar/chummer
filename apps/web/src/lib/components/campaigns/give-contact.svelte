<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- Putting a contact of the campaign on a character's sheet, with that character's loyalty. -->
<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { FormState } from '#lib/components/form-state.svelte.ts';
	import { Alert, Button, Field, Label, Select } from '#lib/components/ui/index.ts';

	let {
		contactId,
		characters,
		picked = ''
	}: {
		contactId: string;
		/** Those who do not have it yet. */
		characters: { id: string; name: string }[];
		/** The one to start with. */
		picked?: string;
	} = $props();
	let characterId = $state(untrack(() => picked));
	let loyalty = $state<number | null>(1);
	const known = $derived(characters.find((c) => c.id === characterId) ?? characters[0]);
	const sending = new FormState();
</script>

<form
	method="POST"
	action="?/give"
	class="space-y-3 rounded-md border p-3"
	aria-labelledby="give-title"
	use:enhance={sending.submit}
>
	<h3 id="give-title" class="font-medium">Add to a sheet</h3>
	{#if sending.problem}<Alert>{sending.problem}</Alert>{/if}
	<input type="hidden" name="id" value={contactId} />
	<div class="grid gap-3 sm:grid-cols-2">
		<div class="space-y-1.5">
			<Label for="give-character">Character</Label>
			<Select
				class="w-full"
				id="give-character"
				name="characterId"
				bind:value={() => known.id, (v) => (characterId = v)}
			>
				{#each characters as c (c.id)}<option value={c.id}>{c.name}</option>{/each}
			</Select>
		</div>
		<Field
			label="Loyalty"
			name="loyalty"
			type="number"
			min={1}
			max={6}
			bind:value={loyalty}
			required
		/>
	</div>
	<Button type="submit" size="sm" disabled={sending.busy}>Add to the sheet</Button>
</form>
