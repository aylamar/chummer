<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- The choice an item's bonus needs: a skill, an attribute, a side or a text. -->
<script lang="ts">
	import type { ItemPrompt } from '@chummer/engine';
	import { Input, Select } from '#lib/components/ui/index.ts';

	let { prompt, answer = $bindable() }: { prompt: ItemPrompt; answer: string } = $props();
	const uid = $props.id();
</script>

<label class="block space-y-1 text-sm">
	<span class="font-medium">{prompt.label}</span>
	{#if prompt.kind === 'choice'}
		<Select bind:value={answer} class="w-full">
			{#each prompt.options as o (o)}<option value={o}>{o}</option>{/each}
		</Select>
	{:else}
		<Input bind:value={answer} maxlength={200} list="{uid}-suggestions" required />
		<datalist id="{uid}-suggestions">
			{#each prompt.suggestions as o (o)}<option value={o}></option>{/each}
		</datalist>
	{/if}
</label>
