<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!--
	The Overwatch Score: raised by the target's hits against illegal actions and by 2d6 every 15
	minutes, until Grid Overwatch finds the character or they reboot (SR5 p. 231). Quick taps add up.
-->
<script lang="ts">
	import { enhance } from '$app/forms';
	import { CONVERGENCE, OVERWATCH_MAX, sumDice } from '@chummer/engine';
	import { Button } from '#lib/components/ui/index.ts';
	import { d6 } from '#lib/rules/d6.ts';
	import { cn } from '#lib/utils.ts';
	import NotSaved from './not-saved.svelte';
	import { Taps } from './taps.svelte.ts';

	let { score, editable = false }: { score: number; editable?: boolean } = $props();
	const taps = new Taps(() => score);
	const shown = $derived(taps.shown);
	const converged = $derived(shown >= CONVERGENCE);
	let rolled = $state('');

	/** Set what the button submits, just before the form does. */
	function rollTime(e: MouseEvent & { currentTarget: EventTarget }) {
		const { total, dice } = sumDice(2, d6);
		(e.currentTarget as HTMLButtonElement).value = String(Math.min(OVERWATCH_MAX, shown + total));
		rolled = `Rolled ${dice.join(' + ')}: ${total} more.`;
	}
</script>

{#snippet step(sign: string, name: string, to: number, blocked: string | false)}
	<Button
		type="submit"
		size="icon"
		variant="outline"
		name="value"
		value={to}
		aria-label={name}
		{blocked}
		onclick={() => (rolled = '')}
	>
		{sign}
	</Button>
{/snippet}

<form method="POST" action="?/damage" class="space-y-3" use:enhance={taps.submit}>
	<input type="hidden" name="track" value="overwatch" />
	<input type="hidden" name="from" value={shown} />
	<div class="flex flex-wrap items-center gap-2">
		{#if editable}
			{@render step('−', 'Lower the Overwatch Score', shown - 1, shown <= 0 && 'The score is 0')}
		{/if}
		<p class="min-w-20 text-center" aria-live="polite">
			<span
				class={cn('text-2xl font-semibold tabular-nums', converged && 'text-destructive')}
				data-testid="overwatch-score"
			>
				{shown}
			</span>
			<span class="text-sm text-muted-foreground">of {CONVERGENCE}</span>
		</p>
		{#if editable}
			{@render step(
				'+',
				'Raise the Overwatch Score',
				shown + 1,
				shown >= OVERWATCH_MAX && 'The score is at its highest'
			)}
			<Button
				type="submit"
				size="sm"
				variant="outline"
				name="value"
				value={shown}
				blocked={shown >= OVERWATCH_MAX && 'The score is at its highest'}
				onclick={rollTime}
			>
				15 minutes: +2d6
			</Button>
			{#if shown > 0}
				<Button
					type="submit"
					size="sm"
					variant="ghost"
					name="value"
					value="0"
					onclick={() => (rolled = '')}
				>
					Reset
				</Button>
			{/if}
		{/if}
	</div>
	{#if rolled}<p class="text-sm" data-testid="overwatch-roll">{rolled}</p>{/if}
	{#if converged}
		<p class="rounded-md bg-destructive/10 px-3 py-2 text-sm font-medium text-destructive">
			Convergence: Grid Overwatch has found you.
		</p>
	{/if}
	<p class="text-xs text-muted-foreground">
		Add the target's hits each time you take an action marked OS. Rebooting your device resets the
		score.
	</p>
	<NotSaved value={taps.failed} />
</form>
