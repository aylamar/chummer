<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!--
	The totals an edit changes, beside the editors on wide screens, like the panel at the right of
	Chummer's own window. Hidden on phones and tablets, where the sheet is one tap away.
-->
<script lang="ts">
	import type { BuildCheck, Formula, Sheet } from '@chummer/engine';
	import { cn } from '#lib/utils.ts';
	import { ATTRIBUTE_NAMES } from './attribute-names.ts';
	import ExplainedValue from './formula/explained-value.svelte';
	import Section from './sheet/section.svelte';

	let {
		sheet,
		build = null,
		onfinish = undefined,
		class: className = ''
	}: {
		sheet: Sheet;
		/** In creation: what the build check found. */
		build?: BuildCheck | null;
		/** Opens the step that lists the problems. */
		onfinish?: () => void;
		class?: string;
	} = $props();
	const d = $derived(sheet.derived);
	const f = $derived(sheet.formulas);
	const init = (value: number, dice: number) => `${value} + ${dice}d6`;
	const attributes = $derived([...sheet.attributes, ...sheet.specialAttributes]);
	const astral = $derived(sheet.magic && sheet.magic.kind !== 'Technomancer');
	const totals = $derived<[string, string | number, Formula[]?][]>([
		['Essence', Number(sheet.essence.toFixed(2)), f.essence],
		['Armor', d.armor, f.armor],
		['Dodge', d.dodge, f.dodge],
		['Initiative', init(d.initiativeValue, d.initiativeDice), f.initiative],
		['Physical boxes', d.physicalCM, f.physicalCM],
		['Stun boxes', d.stunCM, f.stunCM],
		['Physical limit', d.limitPhysical, f.limitPhysical],
		['Mental limit', d.limitMental, f.limitMental],
		['Social limit', d.limitSocial, f.limitSocial],
		...(astral
			? [['Astral limit', d.limitAstral, f.limitAstral] as [string, number, Formula[]?]]
			: []),
		['Composure', d.composure, f.composure],
		['Judge intentions', d.judgeIntentions, f.judgeIntentions],
		['Memory', d.memory, f.memory]
	]);
	const SHOWN = 4;
</script>

<aside aria-label="Current totals" class={cn('space-y-4', className)} data-testid="live-totals">
	{#if build}
		<Section title="Build check">
			{#if build.problems.length}
				<ul class="space-y-1.5 text-sm">
					{#each build.problems.slice(0, SHOWN) as p, i (i)}
						<li class="border-l-2 border-destructive pl-2">{p}</li>
					{/each}
				</ul>
				{#if onfinish}
					<button
						type="button"
						class="mt-2 text-sm text-primary underline underline-offset-2"
						onclick={onfinish}
					>
						{build.problems.length > SHOWN
							? `See all ${build.problems.length} problems`
							: 'Go to Finish'}
					</button>
				{/if}
			{:else}
				<p class="text-sm text-success">The build is legal.</p>
			{/if}
		</Section>
	{/if}
	<Section title="Attributes">
		<dl class="grid grid-cols-4 gap-1.5 text-center">
			{#each attributes as a (a.abbrev)}
				<div class="rounded-md bg-muted/60 py-1">
					<dt class="text-[0.7rem] text-muted-foreground">
						<abbr title={ATTRIBUTE_NAMES[a.abbrev] ?? a.abbrev} class="no-underline">
							{a.abbrev === 'MAGAdept' ? 'MAG·A' : a.abbrev}
						</abbr>
					</dt>
					<dd
						class={cn('font-semibold tabular-nums', a.totalValue !== a.value && 'text-secondary')}
					>
						<ExplainedValue
							title={ATTRIBUTE_NAMES[a.abbrev] ?? a.abbrev}
							value={a.totalValue}
							formulas={a.formula && [a.formula]}
						/>
					</dd>
				</div>
			{/each}
		</dl>
	</Section>
	<Section title="Totals">
		<dl class="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm">
			{#each totals as [name, value, formulas] (name)}
				<dt class="text-muted-foreground">{name}</dt>
				<dd class="text-right tabular-nums">
					<ExplainedValue title={name} {value} {formulas} />
				</dd>
			{/each}
		</dl>
	</Section>
</aside>
