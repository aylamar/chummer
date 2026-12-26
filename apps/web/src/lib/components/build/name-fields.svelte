<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- Name and alias side by side, saying which of them the character goes by in the app. -->
<script lang="ts">
	import { Input, Label } from '#lib/components/ui/index.ts';
	import type { Editor } from './editor.svelte.ts';

	let { editor }: { editor: Editor } = $props();
	const identity = $derived(editor.doc.identity);
	const FIELDS = [
		['name', 'Name'],
		['alias', 'Alias']
	] as const;
	// The same choice as Chummer's character roster: the alias, if there is one.
	const shown = $derived(identity.alias.trim() || identity.name.trim());
</script>

<div class="space-y-1.5">
	<div class="grid grid-cols-2 gap-3">
		{#each FIELDS as [field, label] (field)}
			<div class="space-y-2">
				<Label for="char-{field}">{label}</Label>
				<Input
					id="char-{field}"
					value={identity[field]}
					onchange={(e: Event) => {
						const value = (e.currentTarget as HTMLInputElement).value;
						if (value !== identity[field])
							void editor.send([{ type: 'setIdentity', field, value }]);
					}}
				/>
			</div>
		{/each}
	</div>
	<p class="text-xs text-muted-foreground" data-testid="shown-name">
		{#if shown}
			Lists and the sheet show “{shown}”, the {identity.alias.trim() ? 'alias' : 'name'}.
		{:else}
			Lists and the sheet show the alias, or the name when there is none.
		{/if}
	</p>
</div>
