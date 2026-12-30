<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!--
	Commlinks, decks and the living persona in play: the active device, deck attribute swaps,
	overclocking and matrix damage. Port of the matrix controls on Chummer's career gear tab.
-->
<script lang="ts">
	import {
		MATRIX_ATTRIBUTES,
		MATRIX_ATTRIBUTE_NAMES,
		type MatrixAttribute,
		type MatrixDevice
	} from '@chummer/engine';
	import { Button, DisclosureRow, Select, type FieldEvent } from '#lib/components/ui/index.ts';
	import ExplainedValue from '../formula/explained-value.svelte';
	import Stepper from '../build/stepper.svelte';
	import type { Editor } from '../build/editor.svelte.ts';

	let { editor, devices }: { editor: Editor; devices: MatrixDevice[] } = $props();
	const sheet = $derived(editor.sheet);
	const send = (cmd: Parameters<Editor['send']>[0][number]) => void editor.send([cmd]);
	let swapA = $state<Record<string, MatrixAttribute>>({});
	let swapB = $state<Record<string, MatrixAttribute>>({});
	let opened = $state<Record<string, boolean>>({});
	const stats = (d: MatrixDevice) => {
		const f = d.formulas;
		return [
			{ label: 'DR', value: d.deviceRating, formulas: f.deviceRating },
			{ label: 'Attack', value: d.attack, formulas: f.attack },
			{ label: 'Sleaze', value: d.sleaze, formulas: f.sleaze },
			{ label: 'DP', value: d.dataProcessing, formulas: f.dataProcessing },
			{ label: 'Firewall', value: d.firewall, formulas: f.firewall },
			{ label: 'Programs', value: `${d.programs}/${d.programLimit}`, formulas: f.programLimit }
		];
	};
	const summary = (d: MatrixDevice) =>
		`DR ${d.deviceRating} · A ${d.attack} · S ${d.sleaze} · DP ${d.dataProcessing} · F ${d.firewall} · Matrix damage ${d.matrixCMFilled}/${d.matrixCM}`;
</script>

{#if devices.length}
	<section class="space-y-1" data-testid="matrix-devices" aria-labelledby="matrix-heading">
		<h3 id="matrix-heading" class="font-semibold">
			Matrix devices <span class="font-normal text-muted-foreground">({devices.length})</span>
		</h3>
		<ul class="divide-y">
			{#each devices as d (d.id)}
				<DisclosureRow
					title={d.name}
					subtitle={summary(d)}
					data-testid="device-{d.id}"
					bind:open={() => opened[d.id] ?? false, (v) => (opened[d.id] = v)}
				>
					{#snippet badge()}
						{#if d.active}<span
								class="ml-1 rounded-full bg-primary/15 px-2 py-0.5 text-xs text-primary"
							>
								Active
							</span>{/if}
						{#if d.homeNode}<span
								class="ml-1 rounded-full bg-primary/15 px-2 py-0.5 text-xs text-primary"
							>
								Home node
							</span>{/if}
					{/snippet}
					{#if d.commlink || editor.doc.ai}
						<div class="flex flex-wrap gap-2">
							{#if d.commlink}
								<Button
									size="sm"
									variant={d.active ? 'ghost' : 'outline'}
									type="button"
									aria-label="{d.active ? 'Deactivate' : 'Use'} {d.name} for matrix initiative"
									disabled={editor.busy}
									onclick={() => send({ type: 'setActiveCommlink', id: d.id, active: !d.active })}
								>
									{d.active ? 'Deactivate' : 'Make active'}
								</Button>
							{/if}
							{#if editor.doc.ai}
								<Button
									size="sm"
									variant="outline"
									type="button"
									disabled={editor.busy}
									onclick={() => send({ type: 'setHomeNode', id: d.id, home: !d.homeNode })}
								>
									{d.homeNode ? 'Leave home node' : 'Make home node'}
								</Button>
							{/if}
						</div>
					{/if}
					<dl
						class="grid grid-cols-3 gap-2 text-center text-sm sm:grid-cols-6"
						data-testid="matrix-stats"
					>
						{#each stats(d) as s (s.label)}
							<div class="rounded-md bg-muted/50 py-1">
								<dt class="text-xs text-muted-foreground">{s.label}</dt>
								<dd class="font-semibold tabular-nums">
									<ExplainedValue
										title="{d.name}: {s.label}"
										value={s.value}
										formulas={s.formulas}
									/>
								</dd>
							</div>
						{/each}
					</dl>
					{#if d.canSwap}
						<div class="flex flex-wrap items-center gap-2 text-sm">
							<span class="text-muted-foreground">Swap</span>
							<Select
								aria-label="First attribute to swap on {d.name}"
								class="h-9"
								bind:value={() => swapA[d.id] ?? 'attack', (v) => (swapA[d.id] = v)}
							>
								{#each MATRIX_ATTRIBUTES as a (a)}<option value={a}>
										{MATRIX_ATTRIBUTE_NAMES[a]}
									</option>{/each}
							</Select>
							<span class="text-muted-foreground">with</span>
							<Select
								aria-label="Second attribute to swap on {d.name}"
								class="h-9"
								bind:value={() => swapB[d.id] ?? 'sleaze', (v) => (swapB[d.id] = v)}
							>
								{#each MATRIX_ATTRIBUTES as a (a)}<option value={a}>
										{MATRIX_ATTRIBUTE_NAMES[a]}
									</option>{/each}
							</Select>
							<Button
								size="sm"
								variant="outline"
								type="button"
								aria-label="Swap attributes on {d.name}"
								blocked={(swapA[d.id] ?? 'attack') === (swapB[d.id] ?? 'sleaze') &&
									'Choose two different attributes'}
								disabled={editor.busy}
								onclick={() =>
									send({
										type: 'swapMatrixAttributes',
										id: d.id,
										a: swapA[d.id] ?? 'attack',
										b: swapB[d.id] ?? 'sleaze'
									})}
							>
								Swap
							</Button>
						</div>
					{/if}
					{#if sheet.overclocker}
						<label class="flex items-center gap-2 text-sm">
							<span class="text-muted-foreground">Overclocked</span>
							<Select
								class="h-9"
								value={d.overclocked ?? ''}
								onchange={(e: FieldEvent<HTMLSelectElement>) =>
									send({
										type: 'setOverclocked',
										id: d.id,
										...(e.currentTarget.value
											? { attribute: e.currentTarget.value as MatrixAttribute }
											: {})
									})}
							>
								<option value="">None</option>
								{#each MATRIX_ATTRIBUTES as a (a)}<option value={a}>
										{MATRIX_ATTRIBUTE_NAMES[a]}
									</option>{/each}
							</Select>
						</label>
					{/if}
					<div class="flex flex-wrap items-center gap-3 text-sm">
						<span class="text-muted-foreground">Matrix damage</span>
						<Stepper
							label="Matrix damage on {d.name}"
							value={d.matrixCMFilled}
							max={d.matrixCM}
							onchange={(v: number) => send({ type: 'setMatrixDamage', id: d.id, filled: v })}
						/>
						<span class="flex flex-wrap gap-0.5" aria-hidden="true">
							{#each [...Array(d.matrixCM).keys()] as i (i)}
								<span
									class="size-3 rounded-sm border {i < d.matrixCMFilled
										? 'border-destructive bg-destructive'
										: ''}"
								></span>
							{/each}
						</span>
						<span class="tabular-nums" data-testid="matrix-cm">
							<ExplainedValue
								title="{d.name}: Matrix damage"
								value="{d.matrixCMFilled}/{d.matrixCM}"
								formulas={d.formulas.matrixCM}
							/>
						</span>
					</div>
				</DisclosureRow>
			{/each}
		</ul>
	</section>
{/if}
