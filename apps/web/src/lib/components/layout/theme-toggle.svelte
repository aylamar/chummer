<!--
	Theme switch: follows the system by default; a tap cycles System, Light and Dark. The choice is
	kept in localStorage and applied before the first paint by the script in app.html.
-->
<script lang="ts">
	import MonitorIcon from '@lucide/svelte/icons/monitor';
	import MoonIcon from '@lucide/svelte/icons/moon';
	import SunIcon from '@lucide/svelte/icons/sun';
	import { onMount } from 'svelte';

	let { showLabel = false }: { showLabel?: boolean } = $props();

	type Theme = 'system' | 'light' | 'dark';
	const ORDER: Theme[] = ['system', 'light', 'dark'];
	const LABEL: Record<Theme, string> = { system: 'System', light: 'Light', dark: 'Dark' };
	let theme = $state<Theme>('system');

	onMount(() => {
		let saved: string | null = null;
		try {
			saved = localStorage.getItem('theme');
		} catch {
			// No storage: follow the system.
		}
		if (saved === 'light' || saved === 'dark') theme = saved;
	});

	function next() {
		theme = ORDER[(ORDER.indexOf(theme) + 1) % ORDER.length]!;
		try {
			localStorage.setItem('theme', theme);
		} catch {
			// Private mode: the choice lasts for this page only.
		}
		const apply = (window as unknown as { __applyTheme?: () => void }).__applyTheme;
		if (apply) apply();
		else
			document.documentElement.classList.toggle(
				'dark',
				theme === 'dark' ||
					(theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches)
			);
	}
</script>

<button
	type="button"
	class={[
		'inline-flex h-10 min-w-10 items-center justify-center gap-2 rounded-md text-muted-foreground hover:bg-accent hover:text-accent-foreground',
		showLabel && 'border px-3 text-sm'
	]}
	onclick={next}
	aria-label="Theme: {LABEL[theme]}. Switch theme"
	title="Theme: {LABEL[theme]}"
	data-testid="theme-toggle"
>
	{#if theme === 'light'}
		<SunIcon class="size-5" aria-hidden="true" />
	{:else if theme === 'dark'}
		<MoonIcon class="size-5" aria-hidden="true" />
	{:else}
		<MonitorIcon class="size-5" aria-hidden="true" />
	{/if}
	{#if showLabel}{LABEL[theme]}{/if}
</button>
