<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- Limits and initiative: on the overview, and beside every tab on wide screens. -->
<script lang="ts">
	import type { Formula, Sheet } from '@chummer/engine';
	import ExplainedValue from '../formula/explained-value.svelte';
	import PoolValue from './pool-value.svelte';
	import Section from './section.svelte';

	let { sheet, class: className = '' }: { sheet: Sheet; class?: string } = $props();
	const d = $derived(sheet.derived);
	const f = $derived(sheet.formulas);
</script>

{#snippet init(label: string, value: number, dice: number, formulas?: Formula[])}
	<PoolValue roll={{ dice, label, initiative: value }} text="{value} + {dice}d6" {formulas} />
{/snippet}

<Section title="Limits and initiative" class={className}>
	<dl class="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
		<dt class="text-muted-foreground">Physical limit</dt>
		<dd class="text-right tabular-nums">
			<ExplainedValue title="Physical limit" value={d.limitPhysical} formulas={f.limitPhysical} />
		</dd>
		<dt class="text-muted-foreground">Mental limit</dt>
		<dd class="text-right tabular-nums">
			<ExplainedValue title="Mental limit" value={d.limitMental} formulas={f.limitMental} />
		</dd>
		<dt class="text-muted-foreground">Social limit</dt>
		<dd class="text-right tabular-nums">
			<ExplainedValue title="Social limit" value={d.limitSocial} formulas={f.limitSocial} />
		</dd>
		{#if sheet.magic && sheet.magic.kind !== 'Technomancer'}
			<dt class="text-muted-foreground">Astral limit</dt>
			<dd class="text-right tabular-nums">
				<ExplainedValue title="Astral limit" value={d.limitAstral} formulas={f.limitAstral} />
			</dd>
		{/if}
		<dt class="text-muted-foreground">Initiative</dt>
		<dd class="text-right tabular-nums">
			{@render init('Initiative', d.initiativeValue, d.initiativeDice, f.initiative)}
		</dd>
		{#if sheet.magic && sheet.magic.kind !== 'Technomancer' && sheet.magic.kind !== 'Adept'}
			<dt class="text-muted-foreground">Astral</dt>
			<dd class="text-right tabular-nums">
				{@render init(
					'Astral initiative',
					d.astralInitiativeValue,
					d.astralInitiativeDice,
					f.astralInitiative
				)}
			</dd>
		{/if}
		<dt class="text-muted-foreground">Matrix (AR)</dt>
		<dd class="text-right tabular-nums">
			{@render init(
				'Matrix initiative (AR)',
				d.matrixInitiativeValue,
				d.matrixInitiativeDice,
				f.matrixInitiative
			)}
		</dd>
		<dt class="text-muted-foreground">Matrix (cold sim)</dt>
		<dd class="text-right tabular-nums">
			{@render init(
				'Matrix initiative (cold sim)',
				d.matrixInitiativeColdValue,
				d.matrixInitiativeColdDice,
				f.matrixInitiativeCold
			)}
		</dd>
		<dt class="text-muted-foreground">Matrix (hot sim)</dt>
		<dd class="text-right tabular-nums">
			{@render init(
				'Matrix initiative (hot sim)',
				d.matrixInitiativeHotValue,
				d.matrixInitiativeHotDice,
				f.matrixInitiativeHot
			)}
		</dd>
	</dl>
</Section>
