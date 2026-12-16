<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!--
	Advanced lifestyles: buy comforts, area and security points with lifestyle points (LP).
	Port of Chummer's advanced lifestyle form (frmSelectLifestyleAdvanced).
-->
<script lang="ts">
	import { LIFESTYLE_CATEGORIES, type SheetLifestyle } from '@chummer/engine';
	import type { Editor } from './editor.svelte.ts';
	import Stepper from './stepper.svelte';

	let { editor }: { editor: Editor } = $props();
	const lifestyles = $derived(editor.sheet.lifestyles);
	const send = (cmd: Parameters<Editor['send']>[0][number]) => void editor.send([cmd]);
	const LABEL = { comforts: 'Comforts', area: 'Neighborhood', security: 'Security' } as const;
	const set = (l: SheetLifestyle, change: Record<string, unknown>) =>
		send({ type: 'setLifestyle', id: l.id, ...change });
</script>

{#if lifestyles.length}
	<section
		class="space-y-3"
		data-testid="lifestyle-points"
		aria-labelledby="lifestyle-points-heading"
	>
		<h2 id="lifestyle-points-heading" class="text-sm font-semibold">Lifestyle points</h2>
		<ul class="space-y-3">
			{#each lifestyles as l (l.id)}
				<li class="space-y-2 rounded-lg border p-3 text-sm" data-testid="lifestyle-{l.name}">
					<div class="flex flex-wrap items-center gap-2">
						<span class="flex-1 font-medium">{l.name}</span>
						<label class="flex items-center gap-2 text-xs">
							<input
								type="checkbox"
								checked={l.styleType !== 'Standard'}
								onchange={(e) =>
									set(l, { styleType: e.currentTarget.checked ? 'Advanced' : 'Standard' })}
							/>
							Advanced
						</label>
					</div>
					{#if l.styleType !== 'Standard'}
						<p class="text-xs" data-testid="lifestyle-lp">
							<span class={l.points.totalLP < 0 ? 'text-destructive' : ''}>
								{l.points.totalLP} of {l.points.lp} LP left
							</span>
						</p>
						<div class="grid gap-2 sm:grid-cols-3">
							{#each LIFESTYLE_CATEGORIES as c (c)}
								{@const x = l.points.categories[c]}
								<div
									class="flex items-center justify-between gap-2 rounded-md bg-muted/50 px-2 py-1"
								>
									<span>
										{LABEL[c]}
										<span class="font-semibold tabular-nums">{x.total}</span>
										<span class="text-xs text-muted-foreground">/ {x.maximum}</span>
									</span>
									<Stepper
										label="{LABEL[c]} for {l.name}"
										value={x.points}
										min={0}
										max={Math.max(x.points, x.maximum - x.base - x.qualities)}
										onchange={(n: number) => set(l, { [c]: n })}
									/>
								</div>
							{/each}
						</div>
						{#if l.points.allowBonusLP}
							<div class="flex items-center gap-2">
								<span>Bonus LP</span>
								<Stepper
									label="Bonus LP for {l.name}"
									value={l.points.bonusLP}
									min={0}
									max={l.points.lp * 2}
									onchange={(n: number) => set(l, { bonusLP: n })}
								/>
							</div>
						{/if}
					{/if}
				</li>
			{/each}
		</ul>
	</section>
{/if}
