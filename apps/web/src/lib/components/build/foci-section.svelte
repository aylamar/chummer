<!-- Foci: gear of the Foci category, bonded for karma (Force x the focus type's multiplier). In
     career mode bonding is logged as a karma expense. -->
<script lang="ts">
	import type { Gear } from '@chummer/engine';
	import { Button } from '#lib/components/ui/index.ts';
	import type { Editor } from './editor.svelte.ts';

	let { editor }: { editor: Editor } = $props();
	const foci = $derived.by(() => {
		const out: Gear[] = [];
		const walk = (list: readonly Gear[]) => {
			for (const g of list) {
				if (g.category === 'Foci') out.push(g);
				walk(g.children);
			}
		};
		walk(editor.doc.gear);
		return out;
	});
	const bonded = (id: string) => editor.doc.foci.some((f) => f.gearId === id);
	// Port of cmdCreateStackedFocus_Click: unbonded foci in the gear list can be stacked.
	const stackable = $derived(
		editor.doc.gear.filter(
			(g) => (g.category === 'Foci' || g.category === 'Metamagic Foci') && !bonded(g.id)
		)
	);
	let toStack = $state<string[]>([]);
	const stackName = (gearId: string) =>
		editor.doc.gear.find((g) => g.id === gearId)?.name ?? 'Stacked focus';
</script>

<section class="space-y-2" data-testid="foci">
	<h3 class="font-semibold">Foci</h3>
	<ul class="divide-y">
		{#each foci as g (g.id)}
			<li class="flex items-center justify-between gap-2 py-2">
				<span class="min-w-0 flex-1">
					<span class="block font-medium">{g.name}</span>
					<span class="block text-xs text-muted-foreground">
						Force {g.rating}{bonded(g.id) ? ', bonded' : ''}
					</span>
				</span>
				<Button
					size="sm"
					variant="outline"
					type="button"
					aria-label="{bonded(g.id) ? 'Unbond' : 'Bond'} {g.name}"
					onclick={() =>
						void editor.send([
							bonded(g.id)
								? { type: 'unbondFocus', gearId: g.id }
								: { type: 'bondFocus', gearId: g.id }
						])}
				>
					{bonded(g.id) ? 'Unbond' : 'Bond'}
				</Button>
			</li>
		{:else}
			<li class="py-2 text-sm text-muted-foreground">
				Buy foci on the Gear tab, then bond them here.
			</li>
		{/each}
		{#each editor.doc.stackedFoci as s (s.id)}
			<li class="flex items-center justify-between gap-2 py-2" data-testid="stacked-focus">
				<span class="min-w-0 flex-1">
					<span class="block font-medium">{stackName(s.gearId)}</span>
					<span class="block text-xs text-muted-foreground">
						Force {s.gear.reduce((n, g) => n + g.rating, 0)}{s.bonded ? ', bonded' : ''}
					</span>
				</span>
				<Button
					size="sm"
					variant="outline"
					type="button"
					aria-label="{s.bonded ? 'Unbond' : 'Bond'} {stackName(s.gearId)}"
					onclick={() =>
						void editor.send([
							s.bonded
								? { type: 'unbondStackedFocus', id: s.id }
								: { type: 'bondStackedFocus', id: s.id }
						])}
				>
					{s.bonded ? 'Unbond' : 'Bond'}
				</Button>
			</li>
		{/each}
	</ul>
	{#if stackable.length >= 2}
		<div class="space-y-2 rounded-lg border p-3 text-sm" data-testid="stack-foci">
			<p class="text-xs text-muted-foreground">
				Stack two or more unbonded foci (combined Force up to 6) to bond them as one.
			</p>
			<div class="flex flex-wrap gap-x-4 gap-y-1">
				{#each stackable as g (g.id)}
					<label class="flex items-center gap-2">
						<input type="checkbox" bind:group={toStack} value={g.id} />
						{g.name}
						{g.rating}
					</label>
				{/each}
			</div>
			<Button
				size="sm"
				type="button"
				blocked={toStack.length < 2 && 'Choose two or more foci first'}
				disabled={editor.busy}
				onclick={async () => {
					if (await editor.send([{ type: 'createStackedFocus', gearIds: toStack }])) toStack = [];
				}}
			>
				Stack foci
			</Button>
		</div>
	{/if}
</section>
