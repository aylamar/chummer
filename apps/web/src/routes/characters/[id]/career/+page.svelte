<script lang="ts">
	import { page } from '$app/state';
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
		startTab={page.url.searchParams.get('tab')}
		openedFrom={page.url.searchParams.get('from')}
	/>
{/key}
