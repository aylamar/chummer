<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- Vehicles and drones in play: their stats with mods, damage on both monitors, and autosofts. -->
<script lang="ts">
	import Stepper from '../build/stepper.svelte';
	import type { Editor } from '../build/editor.svelte.ts';

	let { editor }: { editor: Editor } = $props();
	const sheet = $derived(editor.sheet);
	const send = (cmd: Parameters<Editor['send']>[0][number]) => void editor.send([cmd]);
</script>

{#if sheet.vehicles.length}
	<section class="space-y-3" data-testid="vehicles" aria-labelledby="vehicles-heading">
		<h2 id="vehicles-heading" class="text-sm font-semibold">Vehicles and drones</h2>
		<ul class="space-y-3">
			{#each sheet.vehicles as v (v.id)}
				<li class="space-y-2 rounded-lg border p-3" data-testid="vehicle-{v.id}">
					<p class="font-medium">
						{v.name}
						<span class="text-xs text-muted-foreground">{v.category}</span>
					</p>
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
							<span class="text-muted-foreground">Matrix</span>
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
				</li>
			{/each}
		</ul>
	</section>
{/if}
