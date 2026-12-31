<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- Where a grenade or rocket lands when it does not hit the spot. -->
<script lang="ts">
	import { Button, Input, Select } from '#lib/components/ui/index.ts';
	import { d6 } from '#lib/rules/d6.ts';
	import { SCATTER, scatter, scatterWay } from '#lib/rules/play.ts';

	let kind = $state(0);
	let hits = $state<number | null>(null);
	let landed = $state.raw<ReturnType<typeof scatter> | null>(null);
</script>

<div class="space-y-3 text-sm" data-testid="scatter">
	<p class="text-muted-foreground">
		Where a grenade, rocket, missile or area spell lands when the attack has fewer than 3 hits. With
		a motion sensor the hits do not count: leave them at 0.
	</p>
	<div class="grid grid-cols-2 gap-3">
		<label class="space-y-1">
			<span class="block text-xs text-muted-foreground">What it is</span>
			<Select class="w-full" bind:value={kind}>
				{#each SCATTER as s, i (s.name)}<option value={i}>{s.name} ({s.dice}d6)</option>{/each}
			</Select>
		</label>
		<label class="space-y-1">
			<span class="block text-xs text-muted-foreground">Hits of the attack</span>
			<Input type="number" min="0" placeholder="0" bind:value={hits} />
		</label>
	</div>
	<Button
		type="button"
		variant="outline"
		onclick={() => (landed = scatter(SCATTER[kind].dice, hits ?? 0, d6))}
	>
		Roll scatter
	</Button>
	{#if landed}
		<p class="font-medium" aria-live="polite" data-testid="landed">
			{landed.metres
				? `It lands ${landed.metres} m away, ${scatterWay(landed.direction)}.`
				: 'It lands on the spot.'}
		</p>
	{/if}
</div>
