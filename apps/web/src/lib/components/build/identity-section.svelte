<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- Identity details and the character's notes, saved as each field loses focus. -->
<script lang="ts">
	import type { IdentityField } from '@chummer/engine';
	import { Input, Label } from '#lib/components/ui/index.ts';
	import type { Editor } from './editor.svelte.ts';

	let { editor }: { editor: Editor } = $props();
	const SHORT: [IdentityField, string][] = [
		['alias', 'Alias'],
		['playerName', 'Player'],
		['sex', 'Sex'],
		['age', 'Age'],
		['height', 'Height'],
		['weight', 'Weight'],
		['eyes', 'Eyes'],
		['hair', 'Hair'],
		['skin', 'Skin']
	];
	const LONG: [IdentityField, string][] = [
		['concept', 'Concept'],
		['description', 'Description'],
		['background', 'Background'],
		['notes', 'Notes'],
		['gameNotes', 'Game notes']
	];
	const value = (f: IdentityField) => editor.doc.identity[f] ?? '';
	function save(field: IdentityField, e: Event) {
		const v = (e.currentTarget as HTMLInputElement | HTMLTextAreaElement).value;
		if (v !== value(field)) void editor.send([{ type: 'setIdentity', field, value: v }]);
	}
</script>

<section class="space-y-3" data-testid="identity">
	<h3 class="font-semibold">Identity and notes</h3>
	<div class="grid grid-cols-2 gap-3 sm:grid-cols-3">
		{#each SHORT as [field, label] (field)}
			<div class="space-y-1">
				<Label for="id-{field}">{label}</Label>
				<Input id="id-{field}" value={value(field)} onchange={(e: Event) => save(field, e)} />
			</div>
		{/each}
	</div>
	{#each LONG as [field, label] (field)}
		<div class="space-y-1">
			<Label for="id-{field}">{label}</Label>
			<textarea
				id="id-{field}"
				class="min-h-20 w-full rounded-md border bg-background px-3 py-2 text-sm"
				value={value(field)}
				onchange={(e: Event) => save(field, e)}></textarea>
		</div>
	{/each}
</section>
