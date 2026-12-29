<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<script lang="ts">
	import { refreshAll } from '$app/navigation';
	import NoteEditor from '#lib/components/notes/note-editor.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head><title>{data.note?.title ?? 'Note'} · Chummer Web</title></svelte:head>

{#if data.note}
	{#key data.note.id}
		<NoteEditor note={data.note} onrenamed={() => void refreshAll()} />
	{/key}
{:else}
	<p class="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
		This note is not here. It was deleted, or it is not shared with you any more.
	</p>
{/if}
