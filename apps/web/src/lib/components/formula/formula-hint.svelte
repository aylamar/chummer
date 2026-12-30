<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- The pop-up of formula.svelte.ts, beside the number it is about. -->
<script lang="ts">
	import PopUp from '#lib/components/ui/pop-up.svelte';
	import FormulaLines from './formula-lines.svelte';
	import { formulaHint } from './formula.svelte.ts';
</script>

{#if formulaHint.shown}
	{#key formulaHint.shown}
		<PopUp
			anchor={formulaHint.shown.anchor}
			onhide={() => formulaHint.hide()}
			testid="formula"
			class="max-w-72 min-w-44 border bg-card text-card-foreground"
		>
			<p class="mb-1 font-semibold">{formulaHint.shown.title}</p>
			<FormulaLines formulas={formulaHint.shown.formulas} />
		</PopUp>
	{/key}
{/if}
