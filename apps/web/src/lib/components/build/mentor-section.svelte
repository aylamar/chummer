<!-- Mentor spirit (or paragon for technomancers): picked after taking the Mentor Spirit or Paragon
     quality, with the bonus choices the mentor offers. -->
<script lang="ts">
	import { Button, Sheet, Select } from '#lib/components/ui/index.ts';
	import type { Editor, PickedRecord } from './editor.svelte.ts';
	import MentorPowers from './mentor-powers.svelte';
	import RecordPicker from './record-picker.svelte';

	let { editor, paragon = false }: { editor: Editor; paragon?: boolean } = $props();
	const label = $derived(paragon ? 'Paragon' : 'Mentor spirit');
	const current = $derived(editor.doc.mentorSpirits[0]);
	const quality = $derived(paragon ? 'Paragon' : 'Mentor Spirit');
	const allowed = $derived(editor.doc.qualities.some((q) => q.name === quality));
	let open = $state(false);
	let asking = $state<PickedRecord | null>(null);
	let answers = $state<string[]>([]);
	function add(r: PickedRecord, choices: string[] = []) {
		void editor.send([
			{ type: 'addItem', kind: 'mentorSpirit', name: r.name, sourceId: r.id, choices }
		]);
	}
	function picked(r: PickedRecord) {
		if (!r.prompts?.length) return add(r);
		asking = r;
		answers = r.prompts.map((p) => p.options[0] ?? '');
	}
</script>

<section class="space-y-2" data-testid="mentor">
	<div class="flex flex-wrap items-center justify-end gap-2">
		<span class="min-w-0 flex-1 basis-60 text-sm">
			<span class="font-medium">{label}:</span>
			<span>{current?.name ?? 'None'}</span>
			{#each Object.entries(current?.choices ?? {}).filter( ([k]) => k.startsWith('choice') ) as [k, c] (k)}
				<span class="block text-xs text-muted-foreground">{c}</span>
			{/each}
		</span>
		{#if current}
			<Button
				size="sm"
				variant="ghost"
				type="button"
				aria-label="Remove {current.name}"
				onclick={() =>
					void editor.send([{ type: 'removeItem', kind: 'mentorSpirit', id: current.id }])}
			>
				Remove
			</Button>
		{/if}
		<Button size="sm" variant="outline" type="button" onclick={() => (open = true)}>
			Choose {label.toLowerCase()}
		</Button>
	</div>
	<MentorPowers {editor} />
	{#if !allowed}
		<p class="text-xs text-muted-foreground">Needs the {quality} quality.</p>
	{/if}
</section>

<RecordPicker
	bind:open
	title={label}
	characterId={editor.id}
	kind="mentorSpirit"
	category={paragon ? 'Paragon' : undefined}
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
				add(asking!, answers);
				asking = null;
			}}
		>
			{#each asking.prompts ?? [] as p, i (i)}
				<label class="block space-y-1 text-sm">
					<span>{p.label} {i + 1}</span>
					<Select bind:value={answers[i]} class="w-full">
						{#each p.options as o (o)}<option value={o}>{o}</option>{/each}
					</Select>
				</label>
			{/each}
			<Button type="submit" class="w-full">Choose {asking.name}</Button>
		</form>
	{/if}
</Sheet>
