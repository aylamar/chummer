<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<script lang="ts">
	import type { Sheet } from '@chummer/engine';
	import Section from './section.svelte';

	let { sheet }: { sheet: Sheet } = $props();
</script>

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
