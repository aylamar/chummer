<script lang="ts">
	import SheetView from '#lib/components/sheet/sheet-view.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const c = $derived(data.character);
	const s = $derived(data.sheet);
</script>

<svelte:head>
	<title>{c.name} · Chummer Web</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<div class="space-y-4">
	<div>
		<p class="text-sm text-muted-foreground">Shared character, read only</p>
		<h1 class="mt-1 text-2xl font-semibold" data-testid="character-name">{c.name}</h1>
		<p class="text-muted-foreground">
			{s.metatype}{s.metavariant ? ` (${s.metavariant})` : ''} · {c.career ? 'Career' : 'Creation'}
			· {c.buildMethod}
		</p>
	</div>
	<SheetView sheet={s} />
</div>
