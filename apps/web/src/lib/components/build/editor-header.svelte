<!-- The top of both editors: whose character it is, that changes are saved, and the way out. -->
<script lang="ts">
	import CheckIcon from '@lucide/svelte/icons/check';
	import { Button } from '#lib/components/ui/index.ts';
	import { characterName } from '../character-name.ts';
	import { doneLink } from '../edit-links.ts';
	import type { Editor } from './editor.svelte.ts';

	let {
		editor,
		fallback,
		tab,
		from
	}: {
		editor: Editor;
		fallback: string;
		/** The editor's open tab. */
		tab: string;
		/** The sheet tab the editor was opened from, until another editor tab is opened. */
		from: string | null;
	} = $props();
</script>

<div class="flex items-center gap-3">
	<h1 class="min-w-0 truncate text-2xl font-semibold">
		{characterName(editor.doc.identity, fallback)}
	</h1>
	<!-- The notice at the bottom speaks for screen readers, so this one stays silent. -->
	<span
		class="flex shrink-0 items-center gap-1 text-xs text-muted-foreground"
		data-testid="save-state"
	>
		{#if editor.busy}
			Saving…
		{:else if editor.error}
			Not saved
		{:else if editor.saved}
			<CheckIcon class="size-3.5" aria-hidden="true" /> Saved
		{:else}
			Saves as you go
		{/if}
	</span>
	<Button size="sm" class="ml-auto" href={doneLink(`/characters/${editor.id}`, from, tab)}>
		Done
	</Button>
</div>
