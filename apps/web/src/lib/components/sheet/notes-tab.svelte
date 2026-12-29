<!--
	The player's notes, personal details and the character's story. The story is written in place,
	saved when the box loses focus, like in the editor. A text that could not be saved stays in its
	box, also after a look at another tab.
-->
<script lang="ts">
	import type { Sheet } from '@chummer/engine';
	import CharacterNotes from '#lib/components/notes/character-notes.svelte';
	import { Button, Textarea } from '#lib/components/ui/index.ts';
	import type { NoteItem } from '#lib/notes.ts';
	import Section from './section.svelte';
	import { getSheetActions, type StoryField } from './sheet-actions.svelte.ts';

	let {
		sheet,
		notes = undefined
	}: { sheet: Sheet; notes?: { characterId: string; items: NoteItem[] } } = $props();
	const getActions = getSheetActions();
	const actions = $derived(getActions?.());
	const id = $derived(sheet.identity);
	const facts = $derived(
		(
			[
				['Player', id.playerName],
				['Sex', id.sex],
				['Age', id.age],
				['Height', id.height],
				['Weight', id.weight],
				['Eyes', id.eyes],
				['Hair', id.hair],
				['Skin', id.skin]
			] as const
		).filter(([, v]) => v)
	);
	const STORY: [StoryField, string][] = [
		['concept', 'Concept'],
		['description', 'Description'],
		['background', 'Background']
	];
	const drafts = $derived(actions?.drafts ?? {});
	const shown = ([f]: [StoryField, string]) => !!sheet.notes[f].trim() || drafts[f] !== undefined;
	const story = $derived(STORY.filter(shown));
	const missing = $derived(actions ? STORY.filter((t) => !shown(t)) : []);

	const edit = (f: StoryField) => (drafts[f] = sheet.notes[f]);
	/** Put the caret at the end of the text, ready to add to it. */
	function focusEnd(box: HTMLTextAreaElement) {
		box.focus();
		box.setSelectionRange(box.value.length, box.value.length);
	}
	async function save(f: StoryField) {
		const value = drafts[f];
		if (value === undefined || !actions) return;
		if (value !== sheet.notes[f]) {
			const ok = await actions.send({ type: 'setIdentity', field: f, value });
			// Kept when it was not saved, or when more was typed in the meantime.
			if (!ok || drafts[f] !== value) return;
		}
		delete drafts[f];
	}
</script>

<div class="grid gap-4 md:grid-cols-2">
	{#if notes}<CharacterNotes {...notes} />{/if}

	{#if facts.length}
		<Section title="Personal details">
			<dl class="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
				{#each facts as [k, v] (k)}
					<dt class="text-muted-foreground">{k}</dt>
					<dd class="text-right">{v}</dd>
				{/each}
			</dl>
		</Section>
	{/if}

	{#each story as [field, label] (field)}
		<Section title={label}>
			<div class="space-y-2">
				{#if drafts[field] !== undefined}
					<Textarea
						class="field-sizing-content min-h-32"
						aria-label={label}
						bind:value={drafts[field]}
						onchange={() => void save(field)}
						{@attach focusEnd}
					/>
					<Button size="sm" type="button" disabled={actions?.busy} onclick={() => void save(field)}>
						Save
					</Button>
				{:else}
					<p class="text-sm whitespace-pre-line">{sheet.notes[field]}</p>
					{#if actions}
						<Button
							size="sm"
							variant="outline"
							type="button"
							aria-label="Edit {label.toLowerCase()}"
							onclick={() => edit(field)}
						>
							Edit
						</Button>
					{/if}
				{/if}
			</div>
		</Section>
	{/each}

	{#if missing.length}
		<div class="flex flex-wrap items-start gap-2">
			{#each missing as [field, label] (field)}
				<Button size="sm" variant="outline" type="button" onclick={() => edit(field)}>
					Add {label.toLowerCase()}
				</Button>
			{/each}
		</div>
	{/if}

	{#if !actions && !notes && !facts.length && !story.length}
		<p class="text-sm text-muted-foreground">No personal details yet.</p>
	{/if}
</div>
