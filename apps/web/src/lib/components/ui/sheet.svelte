<!--
	Full-screen sheet on phones, side panel on desktop. Built on the Bits UI Dialog primitive;
	used for item pickers (see the plan, "Mobile layout").
-->
<script lang="ts">
	import { Dialog } from 'bits-ui';
	import { untrack, type Snippet } from 'svelte';
	import XIcon from '@lucide/svelte/icons/x';
	import { panels } from './open-panels.ts';

	let {
		open = $bindable(false),
		title,
		description = undefined,
		onOpenChange = undefined,
		children
	}: {
		open?: boolean;
		title: string;
		description?: string | Snippet;
		onOpenChange?: (open: boolean) => void;
		children?: Snippet;
	} = $props();

	// The phone's Back button closes the sheet rather than leaving the page under it.
	$effect(() => {
		if (!open) return;
		return untrack(() =>
			panels.opened(() => {
				open = false;
				onOpenChange?.(false);
			})
		);
	});
</script>

<Dialog.Root bind:open {onOpenChange}>
	<Dialog.Portal>
		<Dialog.Overlay class="fixed inset-0 z-40 bg-black/60" />
		<Dialog.Content
			class="fixed inset-0 z-50 flex flex-col bg-background md:inset-y-0 md:right-0 md:left-auto md:w-[28rem] md:border-l lg:w-[36rem]"
		>
			<header class="flex items-center gap-2 border-b p-4">
				<div class="flex-1">
					<Dialog.Title class="text-lg font-semibold">{title}</Dialog.Title>
					{#if description}
						<Dialog.Description class="text-sm text-muted-foreground">
							{#if typeof description === 'string'}{description}{:else}{@render description()}{/if}
						</Dialog.Description>
					{/if}
				</div>
				<Dialog.Close class="rounded-md p-2 hover:bg-accent" aria-label="Close">
					<XIcon class="size-5" />
				</Dialog.Close>
			</header>
			<div class="flex-1 overflow-y-auto p-4">{@render children?.()}</div>
		</Dialog.Content>
	</Dialog.Portal>
</Dialog.Root>
