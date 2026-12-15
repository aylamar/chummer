<!-- Life module build: pick modules stage by stage. Each module is kept as a LifeModule quality. -->
<script lang="ts">
	import { Button } from '#lib/components/ui/index.ts';
	import type { Editor, PickedRecord } from './editor.svelte.ts';
	import RecordPicker from './record-picker.svelte';

	let { editor }: { editor: Editor } = $props();
	// The stages of lifemodules.xml, in order.
	const STAGES = ['Nationality', 'Formative Years', 'Teen Years', 'Further Education', 'Real Life'];
	let stage = $state<string | undefined>();
	let open = $state(false);
	const modules = $derived(editor.doc.qualities.filter((q) => q.type === 'LifeModule'));
	const added = (id: string) =>
		editor.doc.qualities.filter((q) => q.addedBy === id).map((q) => q.name);
</script>

<div class="space-y-5" data-testid="life-modules">
	{#each STAGES as s (s)}
		{@const here = modules.filter((m) => m.stage === s)}
		<section class="space-y-2">
			<div class="flex items-center justify-between gap-2">
				<h3 class="font-semibold">{s}</h3>
				<Button
					size="sm"
					variant="outline"
					type="button"
					aria-label="Add {s} module"
					onclick={() => {
						stage = s;
						open = true;
					}}
				>
					Add
				</Button>
			</div>
			<ul class="divide-y">
				{#each here as m (m.id)}
					{@const extra = added(m.id)}
					<li class="flex items-center justify-between gap-2 py-2">
						<span class="min-w-0 flex-1">
							<span class="block font-medium">{m.name}</span>
							{#if extra.length}
								<span class="block text-xs text-muted-foreground">With {extra.join(', ')}</span>
							{/if}
						</span>
						<Button
							size="sm"
							variant="ghost"
							type="button"
							aria-label="Remove {m.name}"
							onclick={() => void editor.send([{ type: 'removeItem', kind: 'quality', id: m.id }])}
						>
							Remove
						</Button>
					</li>
				{:else}
					<li class="py-2 text-sm text-muted-foreground">None yet.</li>
				{/each}
			</ul>
		</section>
	{/each}
</div>

<RecordPicker
	bind:open
	title="{stage ?? ''} module"
	characterId={editor.id}
	kind="lifeModule"
	category={stage}
	onpick={(r: PickedRecord) => void editor.send([{ type: 'addLifeModule', id: r.id }])}
/>
