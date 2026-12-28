<script lang="ts">
	import { page } from '$app/state';
	import CareerView from '#lib/components/career/career-view.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head><title>Career · {data.state.doc.identity.name} · Chummer Web</title></svelte:head>

{#key data.state.id}
	<CareerView
		initial={data.state}
		campaignDate={data.campaignDate}
		startTab={page.url.searchParams.get('tab')}
		openedFrom={page.url.searchParams.get('from')}
	/>
{/key}
