<!-- The top of both editors: whose character it is, that changes are saved, and the way out. -->
<script lang="ts">
	import CheckIcon from '@lucide/svelte/icons/check';
	import { Button } from '#lib/components/ui/index.ts';
	import type { Editor } from './editor.svelte.ts';

	let { editor, fallback }: { editor: Editor; fallback: string } = $props();
	const identity = $derived(editor.doc.identity);
</script>

<div class="flex items-center gap-3">
	<h1 class="min-w-0 truncate text-2xl font-semibold">
		{identity.alias || identity.name || fallback}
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
	<Button size="sm" class="ml-auto" href="/characters/{editor.id}">Done</Button>
</div>
