<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- A dice pool in running text: a button that opens the roller where there is one. -->
<script lang="ts">
	import type { Formula } from '@chummer/engine';
	import ExplainedValue from '../formula/explained-value.svelte';
	import { explained, poolFormula } from '../formula/formula.svelte.ts';
	import { getDiceRoller, type RollRequest } from './dice-context.ts';

	let {
		roll,
		text = String(roll.dice),
		formulas = undefined
	}: {
		roll: RollRequest;
		text?: string;
		/** How it adds up; the roller shows it too. */
		formulas?: Formula[];
	} = $props();
	const open = getDiceRoller();
	const shown = $derived(formulas ?? poolFormula(roll.parts, roll.dice));
	const request = $derived<RollRequest>(
		roll.initiative === undefined
			? { parts: shown[0]?.parts, ...roll }
			: { formulas: shown, ...roll }
	);
</script>

{#if open && roll.dice > 0}
	<button
		type="button"
		class="-mx-1 -my-1 rounded px-1 py-1 font-medium underline decoration-dotted underline-offset-4 hover:bg-accent"
		aria-label="Roll {roll.label}: {text}"
		{...explained(roll.label, shown)}
		onclick={() => open(request)}
	>
		{text}
	</button>
{:else}
	<ExplainedValue title={roll.label} value={text} formulas={shown} />
{/if}
