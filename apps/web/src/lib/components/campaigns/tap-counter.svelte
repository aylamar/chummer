<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!--
	Damage taken, Edge left or the Overwatch Score of one character on the GM screen, changed a point at a time. Quick taps
	add up, also with those the player makes on their sheet. Works without JavaScript.
-->
<script lang="ts">
	import { enhance } from '$app/forms';
	import { cn } from '#lib/utils.ts';
	import { blocked, forget } from '../ui/blocked.svelte.ts';
	import NotSaved from '../sheet/not-saved.svelte';
	import { usesOwnDice } from '../sheet/own-dice.ts';
	import OverwatchOwn from '../sheet/overwatch-own.svelte';
	import { rollOverwatch } from '../sheet/overwatch-roll.ts';
	import { Taps } from '../sheet/taps.svelte.ts';

	let {
		character,
		track,
		value,
		of,
		max = of
	}: {
		character: { id: string; name: string };
		track: 'physical' | 'stun' | 'edge' | 'overwatch';
		/** Boxes filled or Edge spent. */
		value: number;
		of: number;
		/** The most it can reach, with overflow. */
		max?: number;
	} = $props();
	let rolled = $state('');
	const taps = new Taps(() => value);
	const used = $derived(Math.min(taps.shown, max));
	/** Edge shows what is left, so minus spends a point. */
	const edge = $derived(track === 'edge');
	const buttons = $derived(
		edge
			? [
					{ sign: '−', name: 'Spend Edge', to: used + 1 },
					{ sign: '+', name: 'Regain Edge', to: used - 1 }
				]
			: track === 'overwatch'
				? [
						{ sign: '−', name: 'Lower the Overwatch Score', to: used - 1 },
						{ sign: '+', name: 'Raise the Overwatch Score', to: used + 1 }
					]
				: [
						{ sign: '−', name: `Heal ${track}`, to: used - 1 },
						{ sign: '+', name: `Add ${track} damage`, to: used + 1 }
					]
	);
</script>

{#snippet step(b: { sign: string; name: string; to: number })}
	{@const reason =
		b.to < 0
			? edge
				? 'No Edge has been spent'
				: track === 'overwatch'
					? 'The score is 0'
					: 'No damage to heal'
			: b.to > max
				? edge
					? 'No Edge left'
					: track === 'overwatch'
						? 'The score is at its highest'
						: 'The track is full'
				: undefined}
	<button
		type="submit"
		name="value"
		value={b.to}
		aria-label="{b.name}, {character.name}"
		class="size-8 shrink-0 rounded-md border text-base leading-none hover:bg-accent aria-disabled:cursor-not-allowed aria-disabled:opacity-40"
		{...reason ? blocked(reason) : { title: b.name }}
		{@attach reason ? forget : undefined}
	>
		{b.sign}
	</button>
{/snippet}

<form
	method="POST"
	action="?/damage"
	class="mx-auto w-32"
	data-testid="{track}-counter"
	use:enhance={taps.submit}
>
	<input type="hidden" name="characterId" value={character.id} />
	<input type="hidden" name="track" value={track} />
	<input type="hidden" name="from" value={used} />
	<div class="flex items-center justify-between">
		{@render step(buttons[0])}
		<span
			class={cn(
				'font-semibold whitespace-nowrap tabular-nums',
				!edge && used >= of && 'text-destructive'
			)}
			aria-live="polite"
		>
			{edge ? of - used : used} / {of}
		</span>
		{@render step(buttons[1])}
	</div>
	{#if track === 'overwatch' && usesOwnDice()}
		<div class="mt-1"><OverwatchOwn score={used} of={character.name} /></div>
	{:else if track === 'overwatch'}
		<button
			type="submit"
			name="value"
			value={used}
			aria-label="15 min: +2d6, {character.name}"
			title="15 minutes pass in the Matrix"
			class="mt-1 h-7 w-full rounded-md border text-xs hover:bg-accent"
			onclick={(e) => (rolled = rollOverwatch(e, used))}
		>
			15 min: +2d6
		</button>
		{#if rolled}<p class="mt-1 text-xs text-muted-foreground" aria-live="polite">{rolled}</p>{/if}
	{/if}
	<NotSaved value={taps.failed} />
</form>
