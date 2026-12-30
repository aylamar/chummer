<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- For a Creature of Comfort: whether it stays below the lifestyle it needs, and in which one. -->
<script lang="ts">
	import type { Comfort } from '@chummer/engine';
	import { Select } from '#lib/components/ui/index.ts';
	import { getSheetActions } from './sheet-actions.svelte.ts';

	let { comfort }: { comfort: Comfort } = $props();
	const getActions = getSheetActions();
	const actions = $derived(getActions?.());
	const stay = async (lifestyle: string | null) =>
		(await actions?.send({ type: 'stayAt', lifestyle })) ?? false;
</script>

{#if actions}
	<div class="space-y-2 text-sm" data-testid="comfort">
		<label class="flex min-h-9 items-center gap-2">
			<input
				type="checkbox"
				class="size-4 shrink-0"
				checked={comfort.stayingAt !== null}
				disabled={actions.busy}
				onchange={async (e) => {
					const box = e.currentTarget;
					if (!(await stay(box.checked ? comfort.likely : null)))
						box.checked = comfort.stayingAt !== null;
				}}
			/>
			<span>
				Staying below {comfort.needs} lifestyle
				<span class="block text-xs text-muted-foreground">Creature of Comfort</span>
			</span>
		</label>
		{#if comfort.stayingAt}
			<label class="flex items-center gap-2 pl-6">
				<span class="shrink-0 text-muted-foreground">Staying at</span>
				<Select
					class="min-w-0 flex-1"
					value={comfort.stayingAt}
					disabled={actions.busy}
					onchange={async (e: Event & { currentTarget: HTMLSelectElement }) => {
						const list = e.currentTarget;
						if (!(await stay(list.value))) list.value = comfort.stayingAt ?? comfort.likely;
					}}
				>
					{#each comfort.choices as c (c)}<option value={c}>{c}</option>{/each}
				</Select>
			</label>
		{/if}
	</div>
{/if}
