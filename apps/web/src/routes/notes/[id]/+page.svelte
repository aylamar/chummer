<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<script lang="ts">
	import { refreshAll } from '$app/navigation';
	import NoteEditor from '#lib/components/notes/note-editor.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head><title>{data.note.title} · Chummer Web</title></svelte:head>

{#key data.note.id}
	<NoteEditor note={data.note} onrenamed={() => void refreshAll()} />
{/key}
