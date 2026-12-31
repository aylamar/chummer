<script lang="ts">
	import type { Sheet } from '@chummer/engine';
	import { defenseRequest, surpriseRequest } from '#lib/rules/play.ts';
	import AttributeBlock from './attribute-block.svelte';
	import ConditionSection from './condition-section.svelte';
	import ExplainedValue from '../formula/explained-value.svelte';
	import LimitsSection from './limits-section.svelte';
	import PoolValue from './pool-value.svelte';
	import Section from './section.svelte';

	let {
		sheet,
		editable = false,
		campaignId = undefined
	}: { sheet: Sheet; editable?: boolean; campaignId?: string } = $props();
	const d = $derived(sheet.derived);
	const f = $derived(sheet.formulas);
</script>

<!--
	Two columns on tablets. On wide screens the right column is the same rail the other tabs show, so
	it stays put when the tab changes. Elsewhere what changes in play comes first. The
	flexible middle row lets the columns differ in height.
-->
<div
	class="grid gap-4 md:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_20rem] xl:grid-rows-[auto_1fr_auto] xl:gap-x-6"
>
	<ConditionSection
		{sheet}
		{editable}
		{campaignId}
		class="xl:col-start-2 xl:row-span-2 xl:row-start-1"
	/>

	<LimitsSection {sheet} class="xl:col-start-2 xl:row-start-3" />

	<Section title="Attributes" class="xl:col-start-1 xl:row-start-1">
		<AttributeBlock {sheet} />
	</Section>

	<Section title="Other values" class="xl:col-start-1 xl:row-span-2 xl:row-start-2">
		<dl
			class="grid grid-cols-2 gap-x-4 gap-y-1 text-sm xl:grid-cols-[1fr_auto_1fr_auto_1fr_auto] xl:gap-y-2.5 xl:[&>dd:not(:nth-child(6n))]:mr-6"
		>
			<dt class="text-muted-foreground">Armor</dt>
			<dd class="text-right tabular-nums">
				<ExplainedValue title="Armor" value={d.armor} formulas={f.armor} />
			</dd>
			<dt class="text-muted-foreground">Composure</dt>
			<dd class="text-right tabular-nums">
				<PoolValue roll={{ dice: d.composure, label: 'Composure' }} formulas={f.composure} />
			</dd>
			<dt class="text-muted-foreground">Judge intentions</dt>
			<dd class="text-right tabular-nums">
				<PoolValue
					roll={{ dice: d.judgeIntentions, label: 'Judge intentions' }}
					formulas={f.judgeIntentions}
				/>
			</dd>
			<dt class="text-muted-foreground">Memory</dt>
			<dd class="text-right tabular-nums">
				<PoolValue roll={{ dice: d.memory, label: 'Memory' }} formulas={f.memory} />
			</dd>
			<dt class="text-muted-foreground">Lift and carry</dt>
			<dd class="text-right tabular-nums">
				<PoolValue
					roll={{ dice: d.liftAndCarry, label: 'Lift and carry' }}
					formulas={f.liftAndCarry}
				/>
			</dd>
			<dt class="text-muted-foreground">Dodge</dt>
			<dd class="text-right tabular-nums">
				<PoolValue
					roll={{ ...defenseRequest(sheet.defenses, 'ranged'), label: 'Dodge' }}
					formulas={f.dodge}
				/>
			</dd>
			<dt class="text-muted-foreground">Surprise</dt>
			<dd class="text-right tabular-nums">
				<PoolValue roll={surpriseRequest(sheet.defenses)} />
			</dd>
			<dt class="text-muted-foreground">Damage resistance</dt>
			<dd class="text-right tabular-nums">
				<PoolValue
					roll={{
						dice: d.damageResistance,
						label: 'Damage resistance',
						note: 'Body and armor, against the damage with the net hits of the attack added.',
						incoming: { armor: d.armor, knockdown: d.limitPhysical }
					}}
					formulas={f.damageResistance}
				/>
			</dd>
			<dt class="text-muted-foreground">Movement</dt>
			<dd class="text-right tabular-nums">
				<ExplainedValue
					title="Movement"
					value="{d.movement.ground.walk}/{d.movement.ground.run} m"
					formulas={f.movement}
				/>
			</dd>
			<dt class="text-muted-foreground">Street cred</dt>
			<dd class="text-right tabular-nums">
				<ExplainedValue title="Street cred" value={sheet.streetCred} formulas={f.streetCred} />
			</dd>
			<dt class="text-muted-foreground">Notoriety</dt>
			<dd class="text-right tabular-nums">
				<ExplainedValue title="Notoriety" value={sheet.notoriety} formulas={f.notoriety} />
			</dd>
			<dt class="text-muted-foreground">Public awareness</dt>
			<dd class="text-right tabular-nums">
				<ExplainedValue
					title="Public awareness"
					value={sheet.publicAwareness}
					formulas={f.publicAwareness}
				/>
			</dd>
			{#if sheet.astralReputation}
				<dt class="text-muted-foreground">Astral reputation</dt>
				<dd class="text-right tabular-nums">{sheet.astralReputation}</dd>
			{/if}
		</dl>
	</Section>
</div>
