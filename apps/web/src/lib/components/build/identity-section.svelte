<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- Identity details and the character's notes, saved as each field loses focus. -->
<script lang="ts">
	import type { IdentityField } from '@chummer/engine';
	import { Button, Input, Label } from '#lib/components/ui/index.ts';
	import type { Editor } from './editor.svelte.ts';
	import NameFields from './name-fields.svelte';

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
	function save(field: IdentityField, e: Event) {
		const v = (e.currentTarget as HTMLInputElement | HTMLTextAreaElement).value;
		if (v !== value(field)) void editor.send([{ type: 'setIdentity', field, value: v }]);
	}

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
