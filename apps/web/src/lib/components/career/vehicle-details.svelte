<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- A vehicle or drone in play: its stats with mods, damage on both monitors, and autosofts. -->
<script lang="ts">
	import type { SheetVehicle } from '@chummer/engine';
	import Stepper from '../build/stepper.svelte';
	import type { Editor } from '../build/editor.svelte.ts';

	let { editor, vehicle: v }: { editor: Editor; vehicle: SheetVehicle } = $props();
	const send = (cmd: Parameters<Editor['send']>[0][number]) => void editor.send([cmd]);
</script>

<dl class="grid grid-cols-4 gap-2 text-center text-sm sm:grid-cols-8">
	{#each [['Handl.', v.handling], ['Speed', v.speed], ['Accel', v.accel], ['Body', v.body], ['Armor', v.armor], ['Pilot', v.pilot], ['Sensor', v.sensor], ['Seats', v.seats || '0']] as [k, val] (k)}
		<div class="rounded-md bg-muted/50 py-1">
			<dt class="text-xs text-muted-foreground">{k}</dt>
			<dd class="font-semibold tabular-nums">{val}</dd>
		</div>
	{/each}
</dl>
<div class="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
	<span class="flex items-center gap-2">
		<span class="text-muted-foreground">Damage</span>
		<Stepper
			label="Damage on {v.name}"
			value={v.physicalCMFilled}
			max={v.physicalCM}
			onchange={(n: number) => send({ type: 'setVehicleDamage', id: v.id, physical: n })}
		/>
		<span class="tabular-nums" data-testid="vehicle-cm">
			{v.physicalCMFilled}/{v.physicalCM}
		</span>
	</span>
	<span class="flex items-center gap-2">
		<span class="text-muted-foreground">Matrix damage</span>
		<Stepper
			label="Matrix damage on {v.name}"
			value={v.matrixCMFilled}
			max={v.matrixCM}
			onchange={(n: number) => send({ type: 'setVehicleDamage', id: v.id, matrix: n })}
		/>
		<span class="tabular-nums">{v.matrixCMFilled}/{v.matrixCM}</span>
	</span>
</div>
{#if v.mods.length}
	<p class="text-xs text-muted-foreground">Mods: {v.mods.join(', ')}</p>
{/if}
{#if v.autosofts.length}
	<ul class="text-xs">
		{#each v.autosofts as a (a.name)}
			<li>{a.name} {a.rating}: pool {a.pool} (Pilot + rating)</li>
		{/each}
	</ul>
{/if}
