<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!--
	Critter powers and A.I. programs. At creation they are added (their karma counts toward the
	build); in play they are learned or installed for karma. Port of Chummer's Critter Powers and
	Advanced Programs tabs.
-->
<script lang="ts">
	import { Button } from '#lib/components/ui/index.ts';
	import type { Editor, PickedRecord } from './editor.svelte.ts';
	import LearnPicker from '../career/learn-picker.svelte';
	import PromptSheet from './prompt-sheet.svelte';
	import RecordPicker from './record-picker.svelte';

	let { editor }: { editor: Editor } = $props();
	const doc = $derived(editor.doc);
	const career = $derived(doc.created);
	const showCritter = $derived(
		doc.critterPowers.length > 0 || (doc.metatype.category ?? 'Metahuman') !== 'Metahuman'
	);
	let picker = $state<'critterPower' | 'aiProgram' | null>(null);
	const shown = $derived(picker ?? 'critterPower');

	function picked(r: PickedRecord) {
		const kind = picker;
		picker = null;
		if (!kind) return;
		const p = r.prompt;
		if (!p || (p.kind === 'choice' && p.options.length === 1)) add(kind, r);
		else asking = { ...r, kind };
	}
	/** A picked record that needs a choice first, such as what an Immunity is against. */
	let asking = $state<(PickedRecord & { kind: 'critterPower' | 'aiProgram' }) | null>(null);
	const add = (kind: 'critterPower' | 'aiProgram', r: PickedRecord, extra?: string) =>
		void editor.send([
			{ type: 'addItem', kind, name: r.name, sourceId: r.id, ...(extra ? { extra } : {}) }
		]);
	const remove = (kind: 'critterPower' | 'aiProgram', id: string) =>
		void editor.send([{ type: 'removeItem', kind, id }]);
</script>

{#if showCritter}
	<section class="space-y-2" data-testid="critter-powers" aria-labelledby="critter-heading">
		<div class="flex items-center justify-between gap-2">
			<h3 id="critter-heading" class="font-semibold">Critter powers</h3>
			<Button size="sm" variant="outline" type="button" onclick={() => (picker = 'critterPower')}>
				{career ? 'Learn power' : 'Add power'}
			</Button>
		</div>
		<ul class="divide-y text-sm">
			{#each doc.critterPowers as c (c.id)}
				<li class="flex items-center justify-between gap-2 py-1.5">
					<span class="min-w-0 flex-1">
						{c.extra ? `${c.name} (${c.extra})` : c.name}{c.rating ? ` ${c.rating}` : ''}
						<span class="text-xs text-muted-foreground">
							{c.category ?? ''}{c.free ? ' · free' : ''}
						</span>
					</span>
					{#if !c.free && !career}
						<Button
							size="sm"
							variant="ghost"
							type="button"
							aria-label="Remove {c.name}"
							onclick={() => remove('critterPower', c.id)}
						>
							Remove
						</Button>
					{/if}
				</li>
			{:else}
				<li class="py-1.5 text-muted-foreground">No critter powers.</li>
			{/each}
		</ul>
	</section>
{/if}

{#if doc.ai}
	<section class="space-y-2" data-testid="ai-programs" aria-labelledby="ai-heading">
		<div class="flex items-center justify-between gap-2">
			<h3 id="ai-heading" class="font-semibold">A.I. programs</h3>
			<Button size="sm" variant="outline" type="button" onclick={() => (picker = 'aiProgram')}>
				{career ? 'Install program' : 'Add program'}
			</Button>
		</div>
		<ul class="divide-y text-sm">
			{#each doc.aiPrograms as p (p.id)}
				<li class="flex items-center justify-between gap-2 py-1.5">
					<span class="min-w-0 flex-1">
						{p.extra ? `${p.name} (${p.extra})` : p.name}
						<span class="text-xs text-muted-foreground">
							{p.category ?? ''}{p.free ? ' · free' : ''}
						</span>
					</span>
					{#if !p.free && !career}
						<Button
							size="sm"
							variant="ghost"
							type="button"
							aria-label="Remove {p.name}"
							onclick={() => remove('aiProgram', p.id)}
						>
							Remove
						</Button>
					{/if}
				</li>
			{:else}
				<li class="py-1.5 text-muted-foreground">No programs.</li>
			{/each}
		</ul>
	</section>
{/if}

{#if career}
	<LearnPicker
		{editor}
		bind:open={() => picker !== null, (o) => !o && (picker = null)}
		title={shown === 'aiProgram' ? 'A.I. program' : 'Critter power'}
		kind={shown}
		verb={() => (shown === 'aiProgram' ? 'Install' : 'Learn')}
		asks
		command={(r: Pick<PickedRecord, 'id' | 'name'>, extra?: string) => ({
			type: shown === 'aiProgram' ? 'learnAIProgram' : 'learnCritterPower',
			name: r.name,
			sourceId: r.id,
			...(extra ? { extra } : {})
		})}
	/>
{:else}
	<RecordPicker
		bind:open={() => picker !== null, (o) => !o && (picker = null)}
		title={picker === 'aiProgram' ? 'A.I. program' : 'Critter power'}
		characterId={editor.id}
		kind={picker ?? 'critterPower'}
		onpick={picked}
	/>
	<PromptSheet
		bind:record={() => asking, (r) => !r && (asking = null)}
		onanswer={(r: PickedRecord, choice: string) => asking && add(asking.kind, r, choice)}
	/>
{/if}
