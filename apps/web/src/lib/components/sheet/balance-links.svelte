<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- Karma and nuyen left, under the character's name. They open their logs for who may edit. -->
<script lang="ts">
	import { formatNumber, nuyen } from '#lib/rules/numbers.ts';
	import type { Sheet } from '@chummer/engine';

	let { sheet, editBase = undefined }: { sheet: Sheet; editBase?: string } = $props();
	const items = $derived([
		{ log: 'karma', label: 'Karma', value: formatNumber(sheet.karma) },
		{ log: 'nuyen', label: 'Nuyen', value: nuyen(sheet.nuyen) }
	]);
	/** The open tab is only in the address, so Done can return to it from there. */
	function rememberTab(link: HTMLAnchorElement) {
		const url = new URL(link.href);
		url.searchParams.set('from', new URL(location.href).searchParams.get('tab') ?? 'overview');
		link.href = url.href;
	}
</script>

{#snippet balance(label: string, value: string, link: boolean)}
	<span class="text-sm text-muted-foreground">{label}</span>
	<span
		class={['font-semibold tabular-nums', link && 'underline decoration-dotted underline-offset-4']}
	>
		{value}
	</span>
{/snippet}

<p class="flex flex-wrap gap-x-4" data-testid="sheet-balances">
	{#each items as i (i.log)}
		{#if editBase}
			<a
				href="{editBase}/career?tab={i.log}"
				title="Open the {i.log} log"
				class="py-1"
				onclick={(e) => rememberTab(e.currentTarget)}
			>
				{@render balance(i.label, i.value, true)}
			</a>
		{:else}
			<span class="py-1">{@render balance(i.label, i.value, false)}</span>
		{/if}
	{/each}
</p>
