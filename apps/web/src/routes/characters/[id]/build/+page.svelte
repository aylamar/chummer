<script lang="ts">
	import { page } from '$app/state';
	import { Button } from '#lib/components/ui/index.ts';
	import BuildEditor from '#lib/components/build/build-editor.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head><title>Build {data.state.doc.identity.name} · Chummer Web</title></svelte:head>

<div class="space-y-4">
	<div class="flex items-center justify-between gap-3">
		<h1 class="truncate text-2xl font-semibold">
			{data.state.doc.identity.alias || data.state.doc.identity.name || 'New runner'}
		</h1>
		<Button size="sm" variant="outline" href="/characters/{data.state.id}">View sheet</Button>
	</div>
	{#key data.state.id}
		<BuildEditor initial={data.state} startTab={page.url.searchParams.get('tab')} />
	{/key}
</div>
