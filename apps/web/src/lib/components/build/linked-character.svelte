<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!--
	Link a contact or spirit to another of the user's characters, like Chummer's linked character
	files (ContactControl and SpiritControl, "Link to Character").
-->
<script lang="ts">
	import type { Editor } from './editor.svelte.ts';
	import { Select, type FieldEvent } from '#lib/components/ui/index.ts';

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
	const missing = $derived(!!value && !editor.linkableCharacters?.some((c) => c.id === value));
</script>

{#if editor.linkableCharacters}
	<span class="flex items-center gap-2 text-xs text-muted-foreground">
		<Select
			class="h-9 max-w-48 md:h-8 md:text-xs"
			aria-label="{label} linked character"
			value={value ?? ''}
			onchange={(e: FieldEvent<HTMLSelectElement>) => onchange(e.currentTarget.value || null)}
		>
			<option value="">No linked character</option>
			{#if missing}<option {value}>Linked character</option>{/if}
			{#each editor.linkableCharacters as c (c.id)}<option value={c.id}>{c.name}</option>{/each}
		</Select>
		{#if value}
			<a class="text-primary hover:underline" href="/characters/{value}">Open</a>
		{/if}
	</span>
{:else if value}
	<span class="text-xs text-muted-foreground">Linked to another character of the player</span>
{/if}
