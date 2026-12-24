<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!--
	The totals an edit changes, beside the editors on wide screens, like the panel at the right of
	Chummer's own window. Hidden on phones and tablets, where the sheet is one tap away.
-->
<script lang="ts">
	import type { BuildCheck, Sheet } from '@chummer/engine';
	import { cn } from '#lib/utils.ts';
	import { ATTRIBUTE_NAMES } from './attribute-names.ts';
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
	const init = (value: number, dice: number) => `${value} + ${dice}d6`;
	const attributes = $derived([...sheet.attributes, ...sheet.specialAttributes]);
	const astral = $derived(sheet.magic && sheet.magic.kind !== 'Technomancer');
	const totals = $derived<[string, string | number][]>([
		['Essence', Number(sheet.essence.toFixed(2))],
		['Armor', d.armor],
		['Dodge', d.dodge],
		['Initiative', init(d.initiativeValue, d.initiativeDice)],
		['Physical boxes', d.physicalCM],
		['Stun boxes', d.stunCM],
		['Physical limit', d.limitPhysical],
		['Mental limit', d.limitMental],
		['Social limit', d.limitSocial],
		...(astral ? [['Astral limit', d.limitAstral] as [string, number]] : []),
		['Composure', d.composure],
		['Judge intentions', d.judgeIntentions],
		['Memory', d.memory]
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
						title={a.totalValue === a.value ? undefined : `${a.value} before augmentations`}
					>
						{a.totalValue}
					</dd>
				</div>
			{/each}
		</dl>
	</Section>
	<Section title="Totals">
		<dl class="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm">
			{#each totals as [name, value] (name)}
				<dt class="text-muted-foreground">{name}</dt>
				<dd class="text-right tabular-nums">{value}</dd>
			{/each}
		</dl>
	</Section>
</aside>
