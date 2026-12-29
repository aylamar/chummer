<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- The last step of learning something for karma: what to choose about it, its cost and what is left. -->
<script lang="ts">
	import { Button } from '#lib/components/ui/index.ts';
	import { needsKarma } from './needs-karma.ts';
	import type { Editor, PickedRecord } from '../build/editor.svelte.ts';
	import { firstAnswer } from '../build/first-answer.ts';
	import PromptField from '../build/prompt-field.svelte';

	let {
		editor,
		record,
		prompt: asked = undefined,
		verb,
		onback,
		onlearn
	}: {
		editor: Editor;
		record: PickedRecord;
		/** What its bonus asks for. */
		prompt?: PickedRecord['prompt'];
		verb: string;
		onback: () => void;
		/** Resolves to whether it was saved. */
		onlearn: (extra: string) => Promise<boolean>;
	} = $props();
	// A single option is no choice.
	const prompt = $derived(asked?.kind === 'choice' && asked.options.length < 2 ? undefined : asked);
	// svelte-ignore state_referenced_locally
	let answer = $state(firstAnswer(prompt));
	let failed = $state(false);
	const cost = $derived(record.cost ?? 0);
	const have = $derived(editor.career?.balances.karma ?? 0);
	const reason = $derived(
		needsKarma(cost, have) ?? (prompt && !answer.trim() ? 'Fill in the choice first' : undefined)
	);
</script>

<form
	class="space-y-5"
	data-testid="learn-panel"
	onsubmit={async (e) => {
		e.preventDefault();
		if (reason || editor.busy) return;
		failed = !(await onlearn(answer.trim()));
	}}
>
	<div>
		<button type="button" class="text-sm text-muted-foreground hover:underline" onclick={onback}>
			← Back to the list
		</button>
		<h3 class="mt-2 text-lg font-semibold">{record.name}</h3>
		<p class="text-sm text-muted-foreground">
			{[record.category, record.stats].filter(Boolean).join(' · ')}
		</p>
		{#if record.effects}<p class="mt-2 text-sm">{record.effects}</p>{/if}
		{#if record.description}
			<p class="mt-2 text-sm whitespace-pre-line">{record.description}</p>
		{/if}
	</div>

	{#if prompt}<PromptField {prompt} bind:answer />{/if}

	<div class="space-y-3 border-t pt-4">
		<dl class="grid grid-cols-2 gap-y-1 text-sm">
			<dt class="text-lg font-semibold">Total</dt>
			<dd class="text-right text-lg font-semibold tabular-nums" data-testid="learn-total">
				{cost} karma
			</dd>
			<dt class="text-muted-foreground">Karma after</dt>
			<dd class="text-right tabular-nums">{have - cost}</dd>
		</dl>
		{#if failed}
			<p class="text-sm text-destructive" role="alert">{editor.error}</p>
		{:else if cost > have}
			<p class="text-sm text-destructive">You need {cost - have} more karma.</p>
		{/if}
		<Button type="submit" class="w-full" blocked={reason} disabled={editor.busy}>
			{verb}
			{record.name}
		</Button>
	</div>
</form>
