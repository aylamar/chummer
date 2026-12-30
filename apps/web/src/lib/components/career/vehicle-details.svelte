<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- A vehicle or drone in play: its stats with mods, damage on both monitors, and autosofts. -->
<script lang="ts">
	import type { SheetVehicle } from '@chummer/engine';
	import ExplainedValue from '../formula/explained-value.svelte';
	import Stepper from '../build/stepper.svelte';
	import type { Editor } from '../build/editor.svelte.ts';

	let { editor, vehicle: v }: { editor: Editor; vehicle: SheetVehicle } = $props();
	const f = $derived(v.formulas);
	const stats = $derived([
		{ label: 'Handl.', title: 'Handling', value: v.handling, formulas: f.handling },
		{ label: 'Speed', title: 'Speed', value: v.speed, formulas: f.speed },
		{ label: 'Accel', title: 'Acceleration', value: v.accel, formulas: f.accel },
		{ label: 'Body', title: 'Body', value: v.body, formulas: f.body },
		{ label: 'Armor', title: 'Armor', value: v.armor, formulas: f.armor },
		{ label: 'Pilot', title: 'Pilot', value: v.pilot, formulas: f.pilot },
		{ label: 'Sensor', title: 'Sensor', value: v.sensor, formulas: f.sensor },
		{ label: 'Seats', title: 'Seats', value: v.seats || '0', formulas: f.seats }
	]);
	const send = (cmd: Parameters<Editor['send']>[0][number]) => void editor.send([cmd]);
</script>

<dl class="grid grid-cols-4 gap-2 text-center text-sm sm:grid-cols-8">
	{#each stats as s (s.label)}
		<div class="rounded-md bg-muted/50 py-1">
			<dt class="text-xs text-muted-foreground">{s.label}</dt>
			<dd class="font-semibold tabular-nums">
				<ExplainedValue title="{v.name}: {s.title}" value={s.value} formulas={s.formulas} />
			</dd>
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
			<ExplainedValue
				title="{v.name}: Damage"
				value="{v.physicalCMFilled}/{v.physicalCM}"
				formulas={f.physicalCM}
			/>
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
		<span class="tabular-nums">
			<ExplainedValue
				title="{v.name}: Matrix damage"
				value="{v.matrixCMFilled}/{v.matrixCM}"
				formulas={f.matrixCM}
			/>
		</span>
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
