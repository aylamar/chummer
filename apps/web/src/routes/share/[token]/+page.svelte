<script lang="ts">
	import Portrait from '#lib/components/portrait.svelte';
	import { page } from '$app/state';
	import BalanceLinks from '#lib/components/sheet/balance-links.svelte';
	import SheetView from '#lib/components/sheet/sheet-view.svelte';
	import { buildMethodLabel } from '#lib/build-methods.ts';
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
		{#if data.portrait}
			<Portrait
				name={c.name}
				src="{page.url.pathname}/portrait"
				alt="Portrait of {c.name}"
				class="mt-2 size-20 rounded-lg"
			/>
		{/if}
		<h1 class="mt-1 text-2xl font-semibold" data-testid="character-name">{c.name}</h1>
		<p class="text-muted-foreground">
			{s.metatype}{s.metavariant ? ` (${s.metavariant})` : ''} · {c.career ? 'Career' : 'Creation'}
			· {buildMethodLabel(c.buildMethod)}
		</p>
		{#if c.career}<BalanceLinks sheet={s} />{/if}
	</div>
	<SheetView sheet={s} info={data.info} descriptions={data.descriptions} />
</div>
