<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- Identity details and the character's notes, saved as each field loses focus. -->
<script lang="ts">
	import type { IdentityField } from '@chummer/engine';
	import { Button, Label } from '#lib/components/ui/index.ts';
	import type { Editor } from './editor.svelte.ts';
	import NameFields from './name-fields.svelte';
	import SavedField from './saved-field.svelte';

	let {
		editor,
		names = true
	}: {
		editor: Editor;
		/** Name and alias too; the builder has them at the top. */
		names?: boolean;
	} = $props();
	const SHORT: [IdentityField, string][] = [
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
	const save = (field: IdentityField, text: string) =>
		void editor.send([{ type: 'setIdentity', field, value: text }]);

	// The story builder writes a background from the life modules.
	const hasModules = $derived(editor.doc.qualities.some((q) => q.type === 'LifeModule'));
	let story = $state('');
	let writing = $state(false);
	async function writeStory() {
		writing = true;
		try {
			const res = await fetch(`/api/characters/${editor.id}/story`, { method: 'POST' });
			story = res.ok ? ((await res.json()) as { story: string }).story : '';
		} finally {
			writing = false;
		}
	}
</script>

<section class="space-y-3" data-testid="identity">
	<h3 class="font-semibold">Identity and notes</h3>
	{#if names}<NameFields {editor} />{/if}
	<div class="grid grid-cols-2 gap-3 sm:grid-cols-3">
		{#each SHORT as [field, label] (field)}
			<div class="space-y-1">
				<Label for="id-{field}">{label}</Label>
				<SavedField id="id-{field}" value={value(field)} onsave={(v: string) => save(field, v)} />
			</div>
		{/each}
	</div>
	{#each LONG as [field, label] (field)}
		<div class="space-y-1">
			<Label for="id-{field}">{label}</Label>
			<SavedField
				multiline
				id="id-{field}"
				value={value(field)}
				onsave={(v: string) => save(field, v)}
			/>
			{#if field === 'background' && hasModules}
				<div class="space-y-2" data-testid="story-builder">
					<Button size="sm" variant="outline" type="button" disabled={writing} onclick={writeStory}>
						{story ? 'Write another story' : 'Write a story from the life modules'}
					</Button>
					{#if story}
						<p class="rounded-md border bg-muted/40 p-3 text-sm whitespace-pre-line">{story}</p>
						<Button
							size="sm"
							type="button"
							onclick={async () => {
								await editor.send([{ type: 'setIdentity', field: 'background', value: story }]);
								story = '';
							}}
						>
							Use as background
						</Button>
					{/if}
				</div>
			{/if}
		</div>
	{/each}
</section>
