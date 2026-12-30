<script lang="ts">
	import { inAddress } from '#lib/components/tab-memory.ts';
	import CareerView from '#lib/components/career/career-view.svelte';
	import { characterName } from '#lib/components/character-name.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head>
	<title>Career · {characterName(data.state.doc.identity)} · Chummer Web</title>
</svelte:head>

{#key data.state.id}
	<CareerView
		initial={data.state}
		time={data.time}
		startTab={inAddress('tab')}
		openedFrom={inAddress('from')}
	/>
{/key}
