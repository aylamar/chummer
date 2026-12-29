<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- What went wrong, inside the app's frame, with a way on. -->
<script lang="ts">
	import { page } from '$app/state';
	import { Button, Card } from '#lib/components/ui/index.ts';

	const missing = $derived(page.status === 404);
	const message = $derived(page.error?.message ?? '');
	const title = $derived(
		// SvelteKit's own words for an address without a page.
		missing
			? message && message !== 'Not Found'
				? message
				: 'Page not found'
			: 'That did not work'
	);
</script>

<svelte:head><title>{title} · Chummer Web</title></svelte:head>

<Card class="mx-auto max-w-lg space-y-4">
	<h1 class="text-2xl font-semibold">{title}</h1>
	<p class="text-muted-foreground">
		{#if missing}
			It may have been deleted or moved, or you may not have access to it. Check the address, or
			start from one of these.
		{:else}
			{message || 'Something went wrong on the server.'} (Error {page.status})
		{/if}
	</p>
	<div class="flex flex-wrap gap-2">
		{#if page.data.user}
			<Button href="/characters">Characters</Button>
			<Button variant="outline" href="/campaigns">Campaigns</Button>
		{:else}
			<Button href="/">Home</Button>
			<Button variant="outline" href="/login">Log in</Button>
		{/if}
	</div>
</Card>
