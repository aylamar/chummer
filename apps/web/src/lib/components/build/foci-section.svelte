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
	</ul>
</section>
