<script lang="ts">
	import type { Sheet } from '@chummer/engine';
	import AttributeBlock from './attribute-block.svelte';
	import ConditionSection from './condition-section.svelte';
	import LimitsSection from './limits-section.svelte';
	import PoolValue from './pool-value.svelte';
	import Section from './section.svelte';

	let {
		sheet,
		editable = false,
		editBase = undefined
	}: { sheet: Sheet; editable?: boolean; editBase?: string } = $props();
	const d = $derived(sheet.derived);
</script>

{#snippet logged(value: string, log: 'karma' | 'nuyen')}
	{#if editBase}
		<a
			class="text-primary underline underline-offset-2"
			href="{editBase}/career?tab={log}"
			aria-label="{value}, open the {log} log"
		>
			{value}
		</a>
	{:else}
		{value}
	{/if}
{/snippet}

<!--
	Two columns on tablets. On wide screens the right column is the same rail the other tabs show, so
	it stays put when the tab changes; the flexible middle row lets the columns differ in height.
-->
<div
	class="grid gap-4 md:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_20rem] xl:grid-rows-[auto_1fr_auto] xl:gap-x-6"
>
	<Section title="Attributes" class="xl:col-start-1 xl:row-start-1">
		<AttributeBlock {sheet} />
	</Section>

	<ConditionSection {sheet} {editable} class="xl:col-start-2 xl:row-span-2 xl:row-start-1" />

	<LimitsSection {sheet} class="xl:col-start-2 xl:row-start-3" />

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
			<dt class="text-muted-foreground">Movement</dt>
			<dd class="text-right tabular-nums">
				{d.movement.ground.walk}/{d.movement.ground.run} m
			</dd>
			{#if sheet.created}
				<dt class="text-muted-foreground">Karma</dt>
				<dd class="text-right tabular-nums">
					{@render logged(String(sheet.karma), 'karma')}
				</dd>
				<dt class="text-muted-foreground">Nuyen</dt>
				<dd class="text-right tabular-nums">
					{@render logged(`${sheet.nuyen.toLocaleString('en-US')}¥`, 'nuyen')}
				</dd>
			{/if}
			<dt class="text-muted-foreground">Street cred</dt>
			<dd class="text-right tabular-nums">{sheet.streetCred}</dd>
			<dt class="text-muted-foreground">Notoriety</dt>
			<dd class="text-right tabular-nums">{sheet.notoriety}</dd>
			<dt class="text-muted-foreground">Public awareness</dt>
			<dd class="text-right tabular-nums">{sheet.publicAwareness}</dd>
		</dl>
	</Section>
</div>
