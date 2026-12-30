<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- Street cred, notoriety and public awareness: totals, with the player's own adjustments. -->
<script lang="ts">
	import ExplainedValue from '../formula/explained-value.svelte';
	import Stepper from '../build/stepper.svelte';
	import type { Editor } from '../build/editor.svelte.ts';

	let { editor }: { editor: Editor } = $props();
	const sheet = $derived(editor.sheet);
	const rows = $derived([
		{ key: 'streetCred', label: 'Street cred', total: sheet.streetCred },
		{ key: 'notoriety', label: 'Notoriety', total: sheet.notoriety },
		{ key: 'publicAwareness', label: 'Public awareness', total: sheet.publicAwareness }
	] as const);
</script>

<section class="space-y-2" data-testid="reputation">
	<h3 class="font-semibold">Reputation</h3>
	<p class="text-xs text-muted-foreground">
		Totals include karma earned and bonuses; the steppers are your own adjustments.
	</p>
	<ul class="divide-y">
		{#each rows as r (r.key)}
			<li class="flex flex-wrap items-center justify-between gap-2 py-1.5">
				<span>
					<span class="font-medium">{r.label}</span>
					<span class="ml-1 text-lg font-semibold tabular-nums" data-testid="rep-{r.key}">
						<ExplainedValue title={r.label} value={r.total} formulas={sheet.formulas[r.key]} />
					</span>
				</span>
				<Stepper
					label="{r.label} adjustment"
					value={sheet.reputation.manual[r.key]}
					min={-100}
					max={100}
					onchange={(v: number) => void editor.send([{ type: 'setReputation', [r.key]: v }])}
				/>
			</li>
		{/each}
		<li class="flex flex-wrap items-center justify-between gap-2 py-1.5">
			<span>
				<span class="font-medium">Burnt street cred</span>
				<span class="block text-xs text-muted-foreground">
					Lowers street cred, and notoriety by half as much.
				</span>
			</span>
			<Stepper
				label="Burnt street cred"
				value={sheet.reputation.burnt}
				max={100}
				onchange={(v: number) => void editor.send([{ type: 'setReputation', burntStreetCred: v }])}
			/>
		</li>
	</ul>
</section>
