<script lang="ts">
	import type { Sheet } from '@chummer/engine';
	import Section from './section.svelte';

	let { sheet }: { sheet: Sheet } = $props();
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
	const texts = $derived(
		(
			[
				['Concept', sheet.notes.concept],
				['Description', sheet.notes.description],
				['Background', sheet.notes.background],
				['Notes', sheet.notes.notes],
				['Game notes', sheet.notes.gameNotes]
			] as const
		).filter(([, v]) => v.trim())
	);
</script>

<div class="grid gap-4 md:grid-cols-2">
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

	{#each texts as [k, v] (k)}
		<Section title={k}>
			<p class="text-sm whitespace-pre-line">{v}</p>
		</Section>
	{/each}

	{#if !facts.length && !texts.length}
		<p class="text-sm text-muted-foreground">No notes or personal details yet.</p>
	{/if}
</div>
