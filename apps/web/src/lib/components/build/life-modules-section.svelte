<!-- Life module build: pick modules stage by stage. Each module is kept as a LifeModule quality. -->
<script lang="ts">
	import { Button, Sheet } from '#lib/components/ui/index.ts';
	import type { Editor, PickedRecord } from './editor.svelte.ts';
	import RecordPicker from './record-picker.svelte';

	let { editor }: { editor: Editor } = $props();
	// The stages of lifemodules.xml, in order.
	const STAGES = ['Nationality', 'Formative Years', 'Teen Years', 'Further Education', 'Real Life'];
	let stage = $state<string | undefined>();
	let open = $state(false);
	// A picked module that asks for choices, and the answers so far.
	let asking = $state<PickedRecord | null>(null);
	let answers = $state<string[]>([]);
	function picked(r: PickedRecord) {
		if (!r.prompts?.length) {
			void editor.send([{ type: 'addLifeModule', id: r.id }]);
			return;
		}
		asking = r;
		answers = r.prompts.map((p) => p.options[0] ?? '');
	}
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
	onpick={picked}
/>

<Sheet
	open={!!asking}
	onOpenChange={(o) => !o && (asking = null)}
	title="Choices for {asking?.name ?? ''}"
>
	{#if asking}
		<form
			class="space-y-3"
			onsubmit={(e) => {
				e.preventDefault();
				void editor.send([{ type: 'addLifeModule', id: asking!.id, choice: answers.join(', ') }]);
				asking = null;
			}}
		>
			{#each asking.prompts ?? [] as p, i (i)}
				<label class="flex items-center justify-between gap-2 text-sm">
					<span>{p.label} {i + 1}</span>
					<select bind:value={answers[i]} class="h-10 rounded-md border bg-background px-2">
						{#each p.options as o (o)}<option value={o}>{o}</option>{/each}
					</select>
				</label>
			{/each}
			<Button type="submit" class="w-full">Add {asking.name}</Button>
		</form>
	{/if}
</Sheet>
