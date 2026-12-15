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
	<Section title="Contacts" count={sheet.contacts.length}>
		<ul class="text-sm" data-testid="contacts">
			{#each sheet.contacts as c (c.id)}
				<li class="flex justify-between gap-2 border-b py-2 last:border-b-0">
					<span class="min-w-0">
						<span class="block font-medium">{c.name || 'Unnamed'}</span>
						<span class="block text-xs text-muted-foreground">
							{[
								c.role,
								c.location,
								c.type !== 'Contact' ? c.type : '',
								c.group ? 'Group' : '',
								c.family ? 'Family' : '',
								c.blackmail ? 'Blackmail' : ''
							]
								.filter(Boolean)
								.join(' · ')}
						</span>
					</span>
					<span class="shrink-0 text-muted-foreground tabular-nums">
						C{c.connection} / L{c.loyalty}
					</span>
				</li>
			{:else}
				<li class="text-muted-foreground">No contacts.</li>
			{/each}
		</ul>
	</Section>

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
</div>
