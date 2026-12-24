<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!--
	A compact list row that opens to show its details and controls. `actions` stay in view beside
	the row; the contents are only built while the row is open, which keeps long lists light.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
	import { cn } from '#lib/utils.ts';

	let {
		title,
		subtitle = '',
		muted = false,
		open = $bindable(false),
		badge = undefined,
		actions = undefined,
		children,
		class: className = '',
		...rest
	}: {
		title: string;
		subtitle?: string;
		/** For things out of use, such as unequipped armor. */
		muted?: boolean;
		open?: boolean;
		badge?: Snippet;
		actions?: Snippet;
		children: Snippet;
		class?: string;
		[data: `data-${string}`]: string | undefined;
	} = $props();
</script>

<li class={className} {...rest}>
	<div class="flex items-center gap-2">
		<button
			type="button"
			class="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-md py-1.5 text-left hover:bg-accent/60"
			aria-expanded={open}
			onclick={() => (open = !open)}
		>
			<ChevronRightIcon
				class={cn(
					'size-4 shrink-0 text-muted-foreground transition-transform',
					open && 'rotate-90'
				)}
				aria-hidden="true"
			/>
			<span class="min-w-0 flex-1">
				<span class={cn('block font-medium wrap-anywhere', muted && 'text-muted-foreground')}>
					{title}
					{@render badge?.()}
				</span>
				{#if subtitle}
					<span class="block truncate text-xs text-muted-foreground tabular-nums">{subtitle}</span>
				{/if}
			</span>
		</button>
		{@render actions?.()}
	</div>
	{#if open}
		<div class="space-y-3 pt-1 pb-4 pl-6">{@render children()}</div>
	{/if}
</li>
