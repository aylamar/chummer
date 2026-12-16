<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!--
	Link a contact or spirit to another of the user's characters, like Chummer's linked character
	files (ContactControl and SpiritControl, "Link to Character").
-->
<script lang="ts">
	import type { Editor } from './editor.svelte.ts';

	let {
		editor,
		label,
		value,
		onchange
	}: {
		editor: Editor;
		label: string;
		value: string | undefined;
		onchange: (id: string | null) => void;
	} = $props();
	const missing = $derived(!!value && !editor.linkableCharacters.some((c) => c.id === value));
</script>

<span class="flex items-center gap-2 text-xs text-muted-foreground">
	<select
		class="h-8 max-w-48 rounded-md border bg-background px-2 text-xs"
		aria-label="{label} linked character"
		value={value ?? ''}
		onchange={(e) => onchange(e.currentTarget.value || null)}
	>
		<option value="">No linked character</option>
		{#if missing}<option {value}>Linked character</option>{/if}
		{#each editor.linkableCharacters as c (c.id)}<option value={c.id}>{c.name}</option>{/each}
	</select>
	{#if value}
		<a class="text-primary hover:underline" href="/characters/{value}">Open</a>
	{/if}
</span>
