<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!--
	Commlinks, decks and the living persona in play: the active device, deck attribute swaps,
	overclocking and matrix damage. Port of the matrix controls on Chummer's career gear tab.
-->
<script lang="ts">
	import { MATRIX_ATTRIBUTES, MATRIX_ATTRIBUTE_NAMES, type MatrixAttribute } from '@chummer/engine';
	import { Button } from '#lib/components/ui/index.ts';
	import Stepper from '../build/stepper.svelte';
	import type { Editor } from '../build/editor.svelte.ts';

	let { editor }: { editor: Editor } = $props();
	const sheet = $derived(editor.sheet);
	const send = (cmd: Parameters<Editor['send']>[0][number]) => void editor.send([cmd]);
	let swapA = $state<Record<string, MatrixAttribute>>({});
	let swapB = $state<Record<string, MatrixAttribute>>({});
</script>

{#if sheet.matrixDevices.length}
	<section class="space-y-3" data-testid="matrix-devices" aria-labelledby="matrix-heading">
		<h2 id="matrix-heading" class="text-sm font-semibold">Matrix devices</h2>
		<ul class="space-y-3">
			{#each sheet.matrixDevices as d (d.id)}
				<li class="space-y-2 rounded-lg border p-3" data-testid="device-{d.id}">
					<div class="flex flex-wrap items-center justify-between gap-2">
						<p class="font-medium">
							{d.name}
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
						</p>
						<div class="flex gap-2">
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
					</div>
					<dl class="grid grid-cols-3 gap-2 text-center text-sm sm:grid-cols-6" data-testid="asdf">
						{#each [['DR', d.deviceRating], ['Attack', d.attack], ['Sleaze', d.sleaze], ['Data P.', d.dataProcessing], ['Firewall', d.firewall], ['Programs', `${d.programs}/${d.programLimit}`]] as [k, v] (k)}
							<div class="rounded-md bg-muted/50 py-1">
								<dt class="text-xs text-muted-foreground">{k}</dt>
								<dd class="font-semibold tabular-nums">{v}</dd>
							</div>
						{/each}
					</dl>
					{#if d.canSwap}
						<div class="flex flex-wrap items-center gap-2 text-sm">
							<span class="text-muted-foreground">Swap</span>
							<select
								aria-label="First attribute to swap on {d.name}"
								class="h-9 rounded-md border bg-background px-2"
								bind:value={() => swapA[d.id] ?? 'attack', (v) => (swapA[d.id] = v)}
							>
								{#each MATRIX_ATTRIBUTES as a (a)}<option value={a}>
										{MATRIX_ATTRIBUTE_NAMES[a]}
									</option>{/each}
							</select>
							<span class="text-muted-foreground">with</span>
							<select
								aria-label="Second attribute to swap on {d.name}"
								class="h-9 rounded-md border bg-background px-2"
								bind:value={() => swapB[d.id] ?? 'sleaze', (v) => (swapB[d.id] = v)}
							>
								{#each MATRIX_ATTRIBUTES as a (a)}<option value={a}>
										{MATRIX_ATTRIBUTE_NAMES[a]}
									</option>{/each}
							</select>
							<Button
								size="sm"
								variant="outline"
								type="button"
								aria-label="Swap attributes on {d.name}"
								disabled={editor.busy || (swapA[d.id] ?? 'attack') === (swapB[d.id] ?? 'sleaze')}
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
							<select
								class="h-9 rounded-md border bg-background px-2"
								value={d.overclocked ?? ''}
								onchange={(e) =>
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
							</select>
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
							{d.matrixCMFilled}/{d.matrixCM}
						</span>
					</div>
				</li>
			{/each}
		</ul>
	</section>
{/if}
