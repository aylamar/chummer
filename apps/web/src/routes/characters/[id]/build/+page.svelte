<script lang="ts">
	import { page } from '$app/state';
	import BuildEditor from '#lib/components/build/build-editor.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head><title>Build {data.state.doc.identity.name} · Chummer Web</title></svelte:head>

{#key data.state.id}
	<BuildEditor
		initial={data.state}
		timeStamp={data.timeStamp}
		startTab={page.url.searchParams.get('tab')}
		openedFrom={page.url.searchParams.get('from')}
	/>
{/key}
