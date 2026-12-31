<!-- What the free adept powers of the mentor spirit ask for, such as the skill of Improved Ability. -->
<script lang="ts">
	import { Input, Select } from '#lib/components/ui/index.ts';
	import type { Editor } from './editor.svelte.ts';

	let { editor }: { editor: Editor } = $props();
	const questions = $derived(editor.sheet.magic?.mentorPowers ?? []);
</script>

{#each questions as q (`${q.choice}-${q.index}`)}
	{@const pick = (value: string) =>
		void editor.send([{ type: 'setMentorPower', choice: q.choice, index: q.index, value }])}
	<label class="block space-y-1 text-sm">
		<span>{q.label}</span>
		{#if q.options}
			<Select
				class="w-full"
				disabled={editor.busy}
				value={q.value}
				onchange={(e: Event & { currentTarget: HTMLSelectElement }) => pick(e.currentTarget.value)}
			>
				<option value="">Not picked yet</option>
				{#each q.options as o (o)}<option value={o}>{o}</option>{/each}
			</Select>
		{:else}
			<Input
				value={q.value}
				onchange={(e: Event & { currentTarget: HTMLInputElement }) => pick(e.currentTarget.value)}
			/>
		{/if}
	</label>
{/each}
