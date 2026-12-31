<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!--
	The Force of a spell or Level of a complex form, asked once: it sets the drain to resist, the
	limit of the cast and what is sustained.
-->
<script lang="ts">
	import { drainAt } from '@chummer/engine';
	import Stepper from '../build/stepper.svelte';
	import { Button } from '#lib/components/ui/index.ts';
	import { getDiceRoller } from './dice-context.ts';
	import type { SheetActions } from './sheet-actions.svelte.ts';

	let {
		actions,
		kind,
		id,
		name,
		dv,
		force = $bindable(),
		drams = $bindable(),
		magic,
		drainPool,
		sustainable
	}: {
		/** Left out where the sheet can't be changed. */
		actions?: SheetActions;
		kind: 'Spell' | 'ComplexForm';
		id: string;
		name: string;
		/** The drain or fading formula, such as "F-3". */
		dv: string;
		force: number;
		/** Reagents to spend, for a spell. */
		drams?: number;
		/** Magic or Resonance: casting above it makes the drain Physical. */
		magic: number;
		drainPool: number;
		sustainable: boolean;
	} = $props();
	const spell = $derived(kind === 'Spell');
	const strength = $derived(spell ? 'Force' : 'Level');
	const drain = $derived(spell ? 'drain' : 'fading');
	const value = $derived(drainAt(dv, force));
	const open = getDiceRoller();
	const damage = $derived(
		force > magic
			? `It is Physical when the hits on the ${spell ? 'cast' : 'threading'} exceed your ${spell ? 'Magic' : 'Resonance'} of ${magic}, otherwise Stun.`
			: 'It is Stun damage.'
	);
	const resist = () =>
		open?.({
			dice: drainPool,
			label: `Resist ${drain} from ${name}`,
			note:
				value === undefined ? damage : `Each hit takes 1 off the ${drain} of ${value}. ${damage}`,
			resist: value === undefined ? undefined : { what: drain, value }
		});
</script>

<div class="mt-2 space-y-2">
	<div class="flex flex-wrap items-center gap-x-4 gap-y-2">
		<div class="flex items-center gap-2">
			<span aria-hidden="true">{strength}</span>
			<Stepper
				label="{strength} of {name}"
				value={force}
				min={1}
				max={30}
				onchange={(v: number) => (force = v)}
			/>
		</div>
		{#if drams !== undefined}
			<div class="flex items-center gap-2">
				<span aria-hidden="true">Reagents</span>
				<Stepper
					label="Drams of reagents for {name}"
					value={drams}
					max={99}
					onchange={(v: number) => (drams = v)}
				/>
			</div>
		{/if}
		<span class="first-letter:uppercase" data-testid="drain-value">
			{drain}
			<b class="tabular-nums">{value ?? dv}</b>
		</span>
	</div>
	{#if drams}
		<p class="text-muted-foreground">
			{drams}
			{drams === 1 ? 'dram is' : 'drams are'} the limit in place of the Force.
		</p>
	{/if}
	<div class="flex flex-wrap gap-2">
		{#if open && drainPool > 0 && value !== 0}
			<Button size="sm" variant="outline" type="button" onclick={resist}>
				Resist {drain}<span class="sr-only"> from {name}</span>
			</Button>
		{/if}
		{#if actions && sustainable}
			<Button
				size="sm"
				variant="outline"
				type="button"
				aria-label="Sustain {name}"
				disabled={actions.busy}
				onclick={() => void actions.send({ type: 'sustain', kind, objectId: id, force })}
			>
				Sustain
			</Button>
		{/if}
	</div>
</div>
