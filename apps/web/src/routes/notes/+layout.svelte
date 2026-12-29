<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- The list beside the open note; on a phone, one or the other. -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { goto, refreshAll } from '$app/navigation';
	import { page } from '$app/state';
	import { watchChanges } from '#lib/components/live.ts';
	import NoteList from '#lib/components/notes/note-list.svelte';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();
	const current = $derived(page.params.id);
	const atList = $derived(page.url.pathname === '/notes');

	// Someone may share a note, or take one back, while the list is open.
	onMount(() =>
		watchChanges({
			url: () => '/api/notes/version',
			shown: () => data.stamp,
			refresh: refreshAll
		})
	);

	// The open note was put in the trash, with its folder or by itself.
	const there = $derived(
		[...data.notes.loose, ...data.notes.folders.flatMap((f) => f.notes)].some(
			(n) => n.id === current
		)
	);
	let was = '';
	$effect(() => {
		if (current && there) was = current;
		else if (current && was === current) void goto('/notes', { replaceState: true });
	});
</script>

<div class="lg:grid lg:grid-cols-[20rem_minmax(0,1fr)] lg:items-start lg:gap-8">
	<div class={['min-w-0', !atList && 'max-lg:hidden']}>
		<h1 class="mb-3 text-2xl font-semibold">Notes</h1>
		<NoteList {...data.notes} {current} />
	</div>
	<div class={['min-w-0', atList && 'max-lg:hidden']}>
		{#if !atList}
			<a
				href="/notes"
				class="mb-2 inline-block text-sm text-muted-foreground hover:underline lg:hidden"
			>
				← Notes
			</a>
		{/if}
		{@render children()}
	</div>
</div>
