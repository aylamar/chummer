<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<script lang="ts">
	import type { Sheet } from '@chummer/engine';
	import Section from './section.svelte';

	let { sheet }: { sheet: Sheet } = $props();
</script>

<Section title="Contacts" count={sheet.contacts.length}>
	<ul class="text-sm" data-testid="contacts">
		{#each sheet.contacts as c (c.id)}
			<li class="border-b py-2 last:border-b-0">
				<div class="flex justify-between gap-2">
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
						<span class="block">Connection {c.connection}</span>
						<span class="block">Loyalty {c.loyalty}</span>
					</span>
				</div>
				{#if c.about}<p class="mt-1 whitespace-pre-line">{c.about}</p>{/if}
				{#if c.notes?.trim()}<p class="mt-1 whitespace-pre-line">{c.notes}</p>{/if}
			</li>
		{:else}
			<li class="text-muted-foreground">No contacts.</li>
		{/each}
	</ul>
</Section>
