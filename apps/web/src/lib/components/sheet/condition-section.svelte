<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- Damage, the wound modifier and Edge: on the overview, and beside every tab on wide screens. -->
<script lang="ts">
	import type { Sheet } from '@chummer/engine';
	import { cn } from '#lib/utils.ts';
	import ConditionMonitor from './condition-monitor.svelte';
	import EdgeTracker from './edge-tracker.svelte';
	import Section from './section.svelte';

	let {
		sheet,
		editable = false,
		class: className = ''
	}: { sheet: Sheet; editable?: boolean; class?: string } = $props();
	const d = $derived(sheet.derived);
	const edge = $derived(sheet.attributes.find((a) => a.abbrev === 'EDG'));
</script>

<Section title="Condition" class={className}>
	<div class="space-y-4">
		<div class="grid grid-cols-2 gap-4">
			<ConditionMonitor
				label="Physical"
				track="physical"
				boxes={d.physicalCM}
				overflow={d.cmOverflow}
				filled={sheet.condition.physical}
				threshold={d.cmThreshold}
				offset={d.physicalCMThresholdOffset}
				{editable}
			/>
			<ConditionMonitor
				label="Stun"
				track="stun"
				boxes={d.stunCM}
				filled={sheet.condition.stun}
				threshold={d.cmThreshold}
				offset={d.stunCMThresholdOffset}
				{editable}
			/>
		</div>
		<p
			class={cn(
				'rounded-md px-3 py-2 text-sm',
				d.woundModifier
					? 'bg-destructive/10 font-medium text-destructive'
					: 'bg-muted text-muted-foreground'
			)}
			data-testid="wound-modifier"
		>
			{d.woundModifier ? `Wound modifier ${d.woundModifier}` : 'No wound modifier'}
		</p>
		{#if edge}
			<EdgeTracker edge={edge.totalValue} spent={sheet.condition.edge ?? 0} {editable} />
		{/if}
	</div>
</Section>
