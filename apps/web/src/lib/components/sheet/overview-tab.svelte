<script lang="ts">
	import type { Sheet } from '@chummer/engine';
	import AttributeBlock from './attribute-block.svelte';
	import ConditionSection from './condition-section.svelte';
	import LimitsSection from './limits-section.svelte';
	import PoolValue from './pool-value.svelte';
	import Section from './section.svelte';

	let { sheet, editable = false }: { sheet: Sheet; editable?: boolean } = $props();
	const d = $derived(sheet.derived);
</script>

<!--
	Two columns on tablets. On wide screens the right column is the same rail the other tabs show, so
	it stays put when the tab changes. Elsewhere what changes in play comes first. The
	flexible middle row lets the columns differ in height.
-->
<div
	class="grid gap-4 md:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_20rem] xl:grid-rows-[auto_1fr_auto] xl:gap-x-6"
>
	<ConditionSection {sheet} {editable} class="xl:col-start-2 xl:row-span-2 xl:row-start-1" />

	<LimitsSection {sheet} class="xl:col-start-2 xl:row-start-3" />

	<Section title="Attributes" class="xl:col-start-1 xl:row-start-1">
		<AttributeBlock {sheet} />
	</Section>

	<Section title="Other values" class="xl:col-start-1 xl:row-span-2 xl:row-start-2">
		<dl
			class="grid grid-cols-2 gap-x-4 gap-y-1 text-sm xl:grid-cols-[1fr_auto_1fr_auto_1fr_auto] xl:gap-y-2.5 xl:[&>dd:not(:nth-child(6n))]:mr-6"
		>
			<dt class="text-muted-foreground">Armor</dt>
			<dd class="text-right tabular-nums">{d.armor}</dd>
			<dt class="text-muted-foreground">Composure</dt>
			<dd class="text-right tabular-nums">
				<PoolValue roll={{ dice: d.composure, label: 'Composure' }} />
			</dd>
			<dt class="text-muted-foreground">Judge intentions</dt>
			<dd class="text-right tabular-nums">
				<PoolValue roll={{ dice: d.judgeIntentions, label: 'Judge intentions' }} />
			</dd>
			<dt class="text-muted-foreground">Memory</dt>
			<dd class="text-right tabular-nums">
				<PoolValue roll={{ dice: d.memory, label: 'Memory' }} />
			</dd>
			<dt class="text-muted-foreground">Lift and carry</dt>
			<dd class="text-right tabular-nums">
				<PoolValue roll={{ dice: d.liftAndCarry, label: 'Lift and carry' }} />
			</dd>
			<dt class="text-muted-foreground">Dodge</dt>
			<dd class="text-right tabular-nums">
				<PoolValue roll={{ dice: d.dodge, label: 'Dodge' }} />
			</dd>
			<dt class="text-muted-foreground">Damage resistance</dt>
			<dd class="text-right tabular-nums">
				<PoolValue
					roll={{
						dice: d.damageResistance,
						label: 'Damage resistance',
						note: "Body and armor. Take the attack's AP off the dice first."
					}}
				/>
			</dd>
			<dt class="text-muted-foreground">Movement</dt>
			<dd class="text-right tabular-nums">
				{d.movement.ground.walk}/{d.movement.ground.run} m
			</dd>
			<dt class="text-muted-foreground">Street cred</dt>
			<dd class="text-right tabular-nums">{sheet.streetCred}</dd>
			<dt class="text-muted-foreground">Notoriety</dt>
			<dd class="text-right tabular-nums">{sheet.notoriety}</dd>
			<dt class="text-muted-foreground">Public awareness</dt>
			<dd class="text-right tabular-nums">{sheet.publicAwareness}</dd>
		</dl>
	</Section>
</div>
