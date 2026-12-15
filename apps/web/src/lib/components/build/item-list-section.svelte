<!-- A list of items of one kind with an add picker, ratings and remove buttons. -->
<script lang="ts">
	import type { Command, ListKind } from '@chummer/engine';
	import { Button } from '#lib/components/ui/index.ts';
	import type { Editor, PickedRecord } from './editor.svelte.ts';
	import RecordPicker from './record-picker.svelte';
	import Stepper from './stepper.svelte';

	interface Row {
		id: string;
		name: string;
		detail?: string;
		rating?: number;
		maxRating?: number;
	}
	let {
		editor,
		title,
		kind,
		rows,
		addLabel = 'Add',
		extra = undefined
	}: {
		editor: Editor;
		title: string;
		kind: ListKind;
		rows: Row[];
		addLabel?: string;
		/** Extra fields for the add command, e.g. a cyberware grade. */
		extra?: () => Partial<Extract<Command, { type: 'addItem' }>>;
	} = $props();
	let open = $state(false);
	const testid = $derived(`items-${kind}`);
</script>

<section class="space-y-2">
	<div class="flex items-center justify-between">
		<h3 class="font-semibold">{title}</h3>
		<Button size="sm" variant="outline" type="button" onclick={() => (open = true)}>
			{addLabel}
		</Button>
	</div>
	<ul class="divide-y" data-testid={testid}>
		{#each rows as r (r.id)}
			<li class="flex flex-wrap items-center justify-between gap-2 py-2">
				<span class="min-w-0 flex-1">
					<span class="block font-medium">{r.name}</span>
					{#if r.detail}<span class="block text-xs text-muted-foreground">{r.detail}</span>{/if}
				</span>
				{#if r.rating !== undefined && r.maxRating}
					<Stepper
						label="{r.name} rating"
						value={r.rating}
						min={1}
						max={r.maxRating}
						onchange={(v: number) =>
							void editor.send([{ type: 'updateItem', kind, id: r.id, rating: v }])}
					/>
				{/if}
				<Button
					size="sm"
					variant="ghost"
					type="button"
					aria-label="Remove {r.name}"
					onclick={() => void editor.send([{ type: 'removeItem', kind, id: r.id }])}
				>
					Remove
				</Button>
			</li>
		{:else}
			<li class="py-2 text-sm text-muted-foreground">None yet.</li>
		{/each}
	</ul>
</section>

<RecordPicker
	bind:open
	{title}
	characterId={editor.id}
	{kind}
	onpick={(r: PickedRecord) =>
		void editor.send([
			{ type: 'addItem', kind, name: r.name, sourceId: r.id, ...(extra?.() ?? {}) }
		])}
/>
