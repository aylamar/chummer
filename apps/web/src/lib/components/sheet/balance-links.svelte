<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- Karma and nuyen left, under the character's name. They open their logs for who may edit. -->
<script lang="ts">
	import type { Sheet } from '@chummer/engine';

	let { sheet, editBase = undefined }: { sheet: Sheet; editBase?: string } = $props();
	const items = $derived([
		{ log: 'karma', label: 'Karma', value: sheet.karma.toLocaleString('en-US') },
		{ log: 'nuyen', label: 'Nuyen', value: `${sheet.nuyen.toLocaleString('en-US')}¥` }
	]);
</script>

<p class="flex flex-wrap gap-x-4" data-testid="sheet-balances">
	{#each items as i (i.log)}
		<svelte:element
			this={editBase ? 'a' : 'span'}
			href={editBase ? `${editBase}/career?tab=${i.log}` : undefined}
			title={editBase ? `Open the ${i.log} log` : undefined}
			class="py-1"
		>
			<span class="text-sm text-muted-foreground">{i.label}</span>
			<span
				class={[
					'font-semibold tabular-nums',
					editBase && 'underline decoration-dotted underline-offset-4'
				]}
			>
				{i.value}
			</span>
		</svelte:element>
	{/each}
</p>
