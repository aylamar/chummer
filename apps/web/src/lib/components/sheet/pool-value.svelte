<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- A dice pool in running text: a button that opens the roller where there is one. -->
<script lang="ts">
	import { getDiceRoller, type RollRequest } from './dice-context.ts';

	let { roll, text = String(roll.dice) }: { roll: RollRequest; text?: string } = $props();
	const open = getDiceRoller();
</script>

{#if open && roll.dice > 0}
	<button
		type="button"
		class="-my-1 rounded px-1 py-1 font-medium underline decoration-dotted underline-offset-4 hover:bg-accent"
		aria-label="Roll {roll.label}: {text}"
		onclick={() => open(roll)}
	>
		{text}
	</button>
{:else}
	{text}
{/if}
