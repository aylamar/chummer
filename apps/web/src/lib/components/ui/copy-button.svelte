<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- Copies a text, and says so only once it is copied. If it cannot be, shows the text selected. -->
<script lang="ts">
	import { copyText } from '#lib/copy-text.ts';
	import Button from './button.svelte';
	import Textarea from './textarea.svelte';

	let {
		text,
		label = 'Copy',
		size = 'sm'
	}: { text: string; label?: string; size?: 'sm' | 'default' } = $props();
	/** The text that was copied, or could not be. Another text is neither. */
	let tried = $state<{ text: string; ok: boolean } | null>(null);
	const now = $derived(tried?.text === text ? tried : null);
</script>

<Button
	{size}
	variant="outline"
	onclick={async (e: MouseEvent) => {
		const button = e.currentTarget as HTMLElement;
		tried = { text, ok: await copyText(text, button) };
	}}
>
	<span aria-live="polite">{now?.ok ? 'Copied' : label}</span>
</Button>
{#if now && !now.ok}
	<div class="basis-full space-y-1 text-sm">
		<p role="alert">This browser did not allow copying. Copy it from here:</p>
		<Textarea
			readonly
			rows={text.includes('\n') ? 6 : 2}
			aria-label="Text to copy"
			value={text}
			{@attach (field: HTMLTextAreaElement) => {
				field.focus();
				field.select();
			}}
		/>
	</div>
{/if}
