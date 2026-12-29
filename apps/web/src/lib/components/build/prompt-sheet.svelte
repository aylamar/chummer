<!--
	Ask for the choice a picked record's bonus needs (a skill, an attribute, a side, a text) before
	it is added. Calls onanswer with the answer; closing the sheet cancels.
-->
<script lang="ts">
	import { Button, Sheet } from '#lib/components/ui/index.ts';
	import { firstAnswer } from './first-answer.ts';
	import PromptField from './prompt-field.svelte';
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
	let answer = $derived(firstAnswer(record?.prompt));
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
			<PromptField prompt={p} bind:answer />
			<Button type="submit" class="w-full" blocked={!answer.trim() && 'Fill in the choice first'}>
				{verb}
				{record.name}
			</Button>
		</form>
	{/if}
</Sheet>
