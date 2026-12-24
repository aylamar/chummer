<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- Limits and initiative: on the overview, and beside every tab on wide screens. -->
<script lang="ts">
	import type { Sheet } from '@chummer/engine';
	import Section from './section.svelte';

	let { sheet, class: className = '' }: { sheet: Sheet; class?: string } = $props();
	const d = $derived(sheet.derived);
	const init = (value: number, dice: number) => `${value} + ${dice}d6`;
</script>

<Section title="Limits and initiative" class={className}>
	<dl class="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
		<dt class="text-muted-foreground">Physical limit</dt>
		<dd class="text-right tabular-nums">{d.limitPhysical}</dd>
		<dt class="text-muted-foreground">Mental limit</dt>
		<dd class="text-right tabular-nums">{d.limitMental}</dd>
		<dt class="text-muted-foreground">Social limit</dt>
		<dd class="text-right tabular-nums">{d.limitSocial}</dd>
		{#if sheet.magic && sheet.magic.kind !== 'Technomancer'}
			<dt class="text-muted-foreground">Astral limit</dt>
			<dd class="text-right tabular-nums">{d.limitAstral}</dd>
		{/if}
		<dt class="text-muted-foreground">Initiative</dt>
		<dd class="text-right tabular-nums">{init(d.initiativeValue, d.initiativeDice)}</dd>
		{#if sheet.magic && sheet.magic.kind !== 'Technomancer' && sheet.magic.kind !== 'Adept'}
			<dt class="text-muted-foreground">Astral</dt>
			<dd class="text-right tabular-nums">
				{init(d.astralInitiativeValue, d.astralInitiativeDice)}
			</dd>
		{/if}
		<dt class="text-muted-foreground">Matrix (AR)</dt>
		<dd class="text-right tabular-nums">
			{init(d.matrixInitiativeValue, d.matrixInitiativeDice)}
		</dd>
		<dt class="text-muted-foreground">Matrix (cold sim)</dt>
		<dd class="text-right tabular-nums">
			{init(d.matrixInitiativeColdValue, d.matrixInitiativeColdDice)}
		</dd>
		<dt class="text-muted-foreground">Matrix (hot sim)</dt>
		<dd class="text-right tabular-nums">
			{init(d.matrixInitiativeHotValue, d.matrixInitiativeHotDice)}
		</dd>
	</dl>
</Section>
