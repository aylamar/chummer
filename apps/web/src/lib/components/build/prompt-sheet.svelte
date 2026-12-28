<!--
	Ask for the choice a picked record's bonus needs (a skill, an attribute, a side, a text) before
	it is added. Calls onanswer with the answer; closing the sheet cancels.
-->
<script lang="ts">
	import { Button, Input, Sheet, Select } from '#lib/components/ui/index.ts';
	import type { PickedRecord } from './editor.svelte.ts';

	let {
		record = $bindable(null),
		verb = 'Add',
		onanswer
	}: {
		record?: PickedRecord | null;
		verb?: string;
		onanswer: (r: PickedRecord, answer: string) => void;
	} = $props();
	let answer = $state('');
	$effect(() => {
		const p = record?.prompt;
		answer = p?.kind === 'choice' ? (p.options[0] ?? '') : '';
	});
</script>

<Sheet
	open={!!record}
	onOpenChange={(o) => !o && (record = null)}
	title="Choose for {record?.name ?? ''}"
>
	{#if record?.prompt}
		{@const p = record.prompt}
		<form
			class="space-y-3"
			onsubmit={(e) => {
				e.preventDefault();
				if (!answer.trim() || !record) return;
				onanswer(record, answer.trim());
				record = null;
			}}
		>
			<label class="block space-y-1 text-sm">
				<span>{p.label}</span>
				{#if p.kind === 'choice'}
					<Select bind:value={answer} class="w-full">
						{#each p.options as o (o)}<option value={o}>{o}</option>{/each}
					</Select>
				{:else}
					<Input bind:value={answer} maxlength={200} list="prompt-suggestions" required />
					<datalist id="prompt-suggestions">
						{#each p.suggestions as o (o)}<option value={o}></option>{/each}
					</datalist>
				{/if}
			</label>
			<Button type="submit" class="w-full" disabled={!answer.trim()}>{verb} {record.name}</Button>
		</form>
	{/if}
</Sheet>
