<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- The question of confirm.svelte.ts, over the page and any open sheet. -->
<script lang="ts">
	import { AlertDialog } from 'bits-ui';
	import { untrack } from 'svelte';
	import Button from './button.svelte';
	import Field from './field.svelte';
	import { answer, asked } from './confirm.svelte.ts';
	import { panels } from './open-panels.ts';

	const q = $derived(asked.question);

	let cancel: HTMLElement | undefined;
	let typed = $state<number | string | null>(1);
	const count = $derived(q?.count ? Number(typed) : 1);
	const wrong = $derived(
		!!q?.count &&
			(!Number.isInteger(count) || count < 1 || count > q.count.max) &&
			`Type a number from 1 to ${q.count.max}`
	);

	// The phone's Back button answers no.
	$effect(() => {
		if (!q) return;
		typed = 1;
		return untrack(() => panels.opened(() => void answer(false)));
	});
</script>

<AlertDialog.Root bind:open={() => !!q, (open) => open || void answer(false)}>
	<AlertDialog.Portal>
		<AlertDialog.Overlay class="fixed inset-0 z-60 bg-black/60" />
		<AlertDialog.Content
			onOpenAutoFocus={(e) => {
				e.preventDefault();
				cancel?.focus();
			}}
			class="fixed top-1/2 left-1/2 z-70 max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 space-y-4 overflow-y-auto rounded-xl border bg-card p-4 text-card-foreground shadow-lg"
		>
			<div class="space-y-2">
				<AlertDialog.Title class="text-lg font-semibold break-words">{q?.title}</AlertDialog.Title>
				{#if q?.text}
					<AlertDialog.Description class="text-sm break-words text-muted-foreground">
						{q.text}
					</AlertDialog.Description>
				{/if}
			</div>
			{#if q?.count && q.count.max > 1}
				<Field
					label={q.count.label}
					name="count"
					id="confirm-count"
					class="w-28"
					type="number"
					inputmode="numeric"
					min="1"
					max={q.count.max}
					step="1"
					bind:value={typed}
				/>
			{/if}
			<!-- Cancel has the focus, so that Enter does no harm. -->
			<div class="flex flex-wrap justify-end gap-2">
				<Button
					variant="outline"
					onclick={() => void answer(false)}
					{@attach (node: HTMLElement) => void (cancel = node)}
				>
					Cancel
				</Button>
				<Button
					variant={q?.destructive === false ? 'default' : 'destructive'}
					blocked={wrong}
					onclick={() => void answer(true, count)}
				>
					{q?.action}
				</Button>
			</div>
		</AlertDialog.Content>
	</AlertDialog.Portal>
</AlertDialog.Root>
