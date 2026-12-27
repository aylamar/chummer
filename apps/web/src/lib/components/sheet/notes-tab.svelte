<!--
	Notes and personal details. The owner writes notes in place, saved when the box loses focus, like
	in the editor. A note that could not be saved stays in its box, also after a look at another tab.
-->
<script lang="ts">
	import type { Sheet } from '@chummer/engine';
	import { Button } from '#lib/components/ui/index.ts';
	import Section from './section.svelte';
	import { getSheetActions } from './sheet-actions.svelte.ts';

	let { sheet }: { sheet: Sheet } = $props();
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
	type Field = keyof Sheet['notes'];
	/** Notes change every session, so they come before the texts written once. */
	const NOTES: [Field, string][] = [
		['notes', 'Notes'],
		['gameNotes', 'Game notes']
	];
	const STORY: [Field, string][] = [
		['concept', 'Concept'],
		['description', 'Description'],
		['background', 'Background']
	];
	const drafts = $derived(actions?.drafts ?? {});
	const shown = ([f]: [Field, string]) => !!sheet.notes[f].trim() || drafts[f] !== undefined;
	const notes = $derived(actions ? NOTES : NOTES.filter(shown));
	const story = $derived(STORY.filter(shown));
	const missing = $derived(actions ? STORY.filter((t) => !shown(t)) : []);

	const edit = (f: Field) => (drafts[f] = sheet.notes[f]);
	/** Put the caret at the end of the text, ready to add to it. */
	function focusEnd(box: HTMLTextAreaElement) {
		box.focus();
		box.setSelectionRange(box.value.length, box.value.length);
	}
	async function save(f: Field) {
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

{#snippet text([field, label]: [Field, string])}
	<Section title={label}>
		{#if drafts[field] !== undefined}
			<div class="space-y-2">
				<textarea
					class="field-sizing-content min-h-32 w-full rounded-md border bg-background px-3 py-2 text-base md:text-sm"
					aria-label={label}
					bind:value={drafts[field]}
					onchange={() => void save(field)}
					use:focusEnd></textarea>
				<Button size="sm" type="button" disabled={actions?.busy} onclick={() => void save(field)}>
					Save
				</Button>
			</div>
		{:else}
			<div class="space-y-2">
				{#if sheet.notes[field].trim()}
					<p class="text-sm whitespace-pre-line">{sheet.notes[field]}</p>
				{/if}
				{#if actions}
					<Button
						size="sm"
						variant="outline"
						type="button"
						aria-label="{sheet.notes[field].trim() ? 'Edit' : 'Write'} {label.toLowerCase()}"
						onclick={() => edit(field)}
					>
						{sheet.notes[field].trim() ? 'Edit' : 'Write'}
					</Button>
				{/if}
			</div>
		{/if}
	</Section>
{/snippet}

<div class="grid gap-4 md:grid-cols-2">
	{#each notes as t (t[0])}{@render text(t)}{/each}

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

	{#each story as t (t[0])}{@render text(t)}{/each}

	{#if missing.length}
		<div class="flex flex-wrap items-start gap-2">
			{#each missing as [field, label] (field)}
				<Button size="sm" variant="outline" type="button" onclick={() => edit(field)}>
					Add {label.toLowerCase()}
				</Button>
			{/each}
		</div>
	{/if}

	{#if !actions && !facts.length && !notes.length && !story.length}
		<p class="text-sm text-muted-foreground">No notes or personal details yet.</p>
	{/if}
</div>
