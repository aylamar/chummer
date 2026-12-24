<script lang="ts">
	import type { Sheet } from '@chummer/engine';
	import { cn } from '#lib/utils.ts';
	import AttributeBlock from './attribute-block.svelte';
	import ConditionMonitor from './condition-monitor.svelte';
	import EdgeTracker from './edge-tracker.svelte';
	import Section from './section.svelte';

	let {
		sheet,
		editable = false,
		editBase = undefined
	}: { sheet: Sheet; editable?: boolean; editBase?: string } = $props();
	const d = $derived(sheet.derived);
	const init = (value: number, dice: number) => `${value} + ${dice}d6`;
	const edge = $derived(sheet.attributes.find((a) => a.abbrev === 'EDG'));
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

<div class="grid gap-4 md:grid-cols-2">
	<Section title="Attributes">
		<AttributeBlock {sheet} />
	</Section>

	<Section title="Condition">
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

	<Section title="Limits and initiative">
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

	<Section title="Other values">
		<dl class="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
			<dt class="text-muted-foreground">Armor</dt>
			<dd class="text-right tabular-nums">{d.armor}</dd>
			<dt class="text-muted-foreground">Composure</dt>
			<dd class="text-right tabular-nums">{d.composure}</dd>
			<dt class="text-muted-foreground">Judge intentions</dt>
			<dd class="text-right tabular-nums">{d.judgeIntentions}</dd>
			<dt class="text-muted-foreground">Memory</dt>
			<dd class="text-right tabular-nums">{d.memory}</dd>
			<dt class="text-muted-foreground">Lift and carry</dt>
			<dd class="text-right tabular-nums">{d.liftAndCarry}</dd>
			<dt class="text-muted-foreground">Dodge</dt>
			<dd class="text-right tabular-nums">{d.dodge}</dd>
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
