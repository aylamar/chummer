<!-- The theme of the whole account. A choice shows at once and is saved without a button. -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { enhance } from '$app/forms';
	import MonitorIcon from '@lucide/svelte/icons/monitor';
	import MoonIcon from '@lucide/svelte/icons/moon';
	import SunIcon from '@lucide/svelte/icons/sun';
	import { applyAccountTheme, deviceTheme, rememberTheme, type Theme } from '#lib/theme.ts';

	let { saved }: { saved: Theme | null } = $props();

	const options = [
		{ value: 'system', label: 'Same as device', icon: MonitorIcon },
		{ value: 'light', label: 'Light', icon: SunIcon },
		{ value: 'dark', label: 'Dark', icon: MoonIcon }
	] as const;

	/** What this browser remembers, which counts until a theme is saved. */
	let device = $state<Theme>('system');
	onMount(() => {
		device = deviceTheme();
	});
	let status = $state('');
	const theme = $derived(saved ?? device);

	function choose(e: Event & { currentTarget: HTMLInputElement }, value: Theme) {
		// Remembered here too, so the login page looks the same after logging out.
		rememberTheme(value);
		applyAccountTheme(value);
		e.currentTarget.form?.requestSubmit();
	}
</script>

<form
	method="POST"
	action="?/settings"
	use:enhance={() => {
		status = '';
		return async ({ result, update }) => {
			await update({ reset: false });
			status = result.type === 'success' ? 'Saved' : 'Not saved. Try again.';
		};
	}}
>
	<div class="mb-3">
		<div class="flex items-baseline justify-between gap-2">
			<h3 id="theme-heading" class="font-semibold">Theme</h3>
			<span class="text-xs text-muted-foreground" aria-live="polite">{status}</span>
		</div>
		<p class="text-sm text-muted-foreground">Used on every device you log in on.</p>
	</div>
	<fieldset class="grid grid-cols-[1.6fr_1fr_1fr] gap-2" aria-labelledby="theme-heading">
		{#each options as o (o.value)}
			<label
				class="flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-md border px-2 text-sm whitespace-nowrap has-checked:border-primary has-checked:bg-accent has-checked:font-medium has-checked:text-accent-foreground has-focus-visible:ring-2 has-focus-visible:ring-ring"
			>
				<input
					type="radio"
					name="theme"
					value={o.value}
					checked={theme === o.value}
					onchange={(e) => choose(e, o.value)}
					class="sr-only"
				/>
				<o.icon class="size-4" aria-hidden="true" />
				{o.label}
			</label>
		{/each}
	</fieldset>
</form>
