<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { afterNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import './layout.css';
	import favicon from '#lib/assets/favicon.svg';
	import AppShell from '#lib/components/layout/app-shell.svelte';
	import BookViewer from '#lib/components/books/book-viewer.svelte';
	import BlockedHint from '#lib/components/ui/blocked-hint.svelte';
	import FormulaHint from '#lib/components/formula/formula-hint.svelte';
	import ConfirmDialog from '#lib/components/ui/confirm-dialog.svelte';
	import { library } from '#lib/books/library.svelte.ts';
	import { panels } from '#lib/components/ui/open-panels.ts';
	import { applyAccountTheme } from '#lib/theme.ts';
	import { remembersPages } from '#lib/settings.ts';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();

	// Presses the button that was tapped before the app started (see app.html).
	onMount(() => window.__appStarted?.());

	// Page references open the PDFs linked in this browser.
	onMount(() => void library.load());

	// Logging in or out, or a change on another device, may bring another theme.
	$effect(() => applyAccountTheme(data.user?.settings.theme ?? null));

	// For a start page that goes back to what was open last.
	afterNavigate(({ to }) => {
		if (!to || page.error || !data.user || !remembersPages(data.user.settings.start)) return;
		void fetch('/api/visited', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ page: to.url.pathname + to.url.search }),
			keepalive: true
		}).catch(() => {}); // Only the start page depends on it.
	});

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
<BookViewer />
<ConfirmDialog />
<BlockedHint />
<FormulaHint />
