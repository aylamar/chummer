<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- A page reference such as "SR5 168". It opens the reader's own PDF where one is linked. -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import BookOpenIcon from '@lucide/svelte/icons/book-open';
	import { library, pageNumber } from '#lib/books/library.svelte.ts';

	let {
		source,
		page,
		children
	}: { source: string | undefined; page: string | undefined; children: Snippet } = $props();

	const at = $derived(pageNumber(page));
</script>

{#if source && at !== undefined && library.books[source]}
	<button
		type="button"
		class="rounded-sm text-left underline decoration-muted-foreground/50 decoration-dotted underline-offset-4 hover:decoration-current"
		aria-haspopup="dialog"
		title="Open your PDF at this page"
		onclick={() => library.open(source, at)}
	>
		{@render children()}<BookOpenIcon
			class="ml-1 inline size-3.5 align-[-0.15em]"
			aria-hidden="true"
		/>
	</button>
{:else}
	{@render children()}
{/if}
