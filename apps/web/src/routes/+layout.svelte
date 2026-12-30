<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { page } from '$app/state';
	import './layout.css';
	import favicon from '#lib/assets/favicon.svg';
	import AppShell from '#lib/components/layout/app-shell.svelte';
	import BlockedHint from '#lib/components/ui/blocked-hint.svelte';
	import FormulaHint from '#lib/components/formula/formula-hint.svelte';
	import ConfirmDialog from '#lib/components/ui/confirm-dialog.svelte';
	import { panels } from '#lib/components/ui/open-panels.ts';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();

	// Presses the button that was tapped before the app started (see app.html).
	onMount(() => window.__appStarted?.());

	// Back leaves the entry an open sheet added, which closes the sheet.
	$effect(() => {
		void page.state.panel;
		untrack(() => panels.moved());
	});
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
	<title>Chummer Web</title>
</svelte:head>

<AppShell user={data.user}>
	{@render children()}
</AppShell>
<ConfirmDialog />
<BlockedHint />
<FormulaHint />
