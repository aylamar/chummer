<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!--
	Damage taken or Edge left of one character on the GM screen, changed a point at a time. Quick taps
	add up, also with those the player makes on their sheet. Works without JavaScript.
-->
<script lang="ts">
	import { enhance } from '$app/forms';
	import { cn } from '#lib/utils.ts';
	import NotSaved from '../sheet/not-saved.svelte';
	import { Taps } from '../sheet/taps.svelte.ts';

	let {
		character,
		track,
		value,
		of,
		max = of
	}: {
		character: { id: string; name: string };
		track: 'physical' | 'stun' | 'edge';
		/** Boxes filled or Edge spent. */
		value: number;
		of: number;
		/** The most it can reach, with overflow. */
		max?: number;
	} = $props();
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
			: [
					{ sign: '−', name: `Heal ${track}`, to: used - 1 },
					{ sign: '+', name: `Add ${track} damage`, to: used + 1 }
				]
	);
</script>

{#snippet step(b: { sign: string; name: string; to: number })}
	<button
		type="submit"
		name="value"
		value={b.to}
		disabled={b.to < 0 || b.to > max}
		aria-label="{b.name}, {character.name}"
		title={b.name}
		class="size-8 shrink-0 rounded-md border text-base leading-none hover:bg-accent disabled:opacity-40"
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
	<NotSaved value={taps.failed} />
</form>
