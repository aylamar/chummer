<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!--
	Damage, Edge and the wound modifier in one line under the tabs, where the screen has no room for
	the condition beside every tab. Opens the damage boxes.
-->
<script lang="ts">
	import type { Sheet } from '@chummer/engine';
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import { Sheet as Panel } from '#lib/components/ui/index.ts';
	import ConditionSection from './condition-section.svelte';

	let {
		sheet,
		editable = false,
		campaignId = undefined
	}: { sheet: Sheet; editable?: boolean; campaignId?: string } = $props();
	const d = $derived(sheet.derived);
	const edge = $derived(sheet.attributes.find((a) => a.abbrev === 'EDG')?.totalValue ?? 0);
	/** What tests lose to wounds and sustaining together. */
	const lost = $derived(d.woundModifier + sheet.sustainingPenalty);
	const parts = $derived([
		`Physical ${sheet.condition.physical}/${d.physicalCM}`,
		...(d.stunCM ? [`Stun ${sheet.condition.stun}/${d.stunCM}`] : []),
		...(edge ? [`Edge ${Math.max(0, edge - sheet.condition.edge)}/${edge}`] : [])
	]);
	let open = $state(false);
</script>

<button
	type="button"
	class="-mx-1 flex min-h-8 w-full items-center gap-1 rounded-md px-1 text-left text-xs text-muted-foreground tabular-nums hover:bg-accent xl:hidden"
	aria-haspopup="dialog"
	data-testid="status-line"
	onclick={() => (open = true)}
>
	<span class="min-w-0 flex-1">
		{parts.join(' · ')}
		{#if lost}<span class="font-semibold text-destructive">· {lost} dice</span>{/if}
	</span>
	<ChevronDownIcon class="size-4 shrink-0" aria-hidden="true" />
</button>

<Panel bind:open title="Damage and Edge">
	<ConditionSection {sheet} {editable} {campaignId} />
</Panel>
