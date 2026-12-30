<script lang="ts">
	import { inAddress } from '#lib/components/tab-memory.ts';
	import BuildEditor from '#lib/components/build/build-editor.svelte';
	import { characterName } from '#lib/components/character-name.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head>
	<title>Build · {characterName(data.state.doc.identity)} · Chummer Web</title>
</svelte:head>

{#key data.state.id}
	<BuildEditor
		initial={data.state}
		timeStamp={data.timeStamp}
		startTab={inAddress('tab')}
		openedFrom={inAddress('from')}
	/>
{/key}
