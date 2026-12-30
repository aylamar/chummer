<!--
	Theme switch for visitors without an account: follows the system by default; a tap cycles System,
	Light and Dark. This browser remembers the choice. Signed in, it is on the account page
	(theme-setting.svelte).
-->
<script lang="ts">
	import MonitorIcon from '@lucide/svelte/icons/monitor';
	import MoonIcon from '@lucide/svelte/icons/moon';
	import SunIcon from '@lucide/svelte/icons/sun';
	import { onMount } from 'svelte';
	import { deviceTheme, rememberTheme, THEMES, type Theme } from '#lib/theme.ts';

	const LABEL: Record<Theme, string> = { system: 'System', light: 'Light', dark: 'Dark' };
	let theme = $state<Theme>('system');

	onMount(() => {
		theme = deviceTheme();
	});

	function next() {
		theme = THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length]!;
		rememberTheme(theme);
	}
</script>

<button
	type="button"
	class="inline-flex h-10 min-w-10 items-center justify-center gap-2 rounded-md text-muted-foreground hover:bg-accent hover:text-accent-foreground"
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
</button>
