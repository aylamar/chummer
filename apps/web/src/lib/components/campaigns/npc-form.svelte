<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- Adding NPCs: copies of a character, .chum5 files, or a new one to build in the editor. -->
<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { buildMethodLabel } from '#lib/build-methods.ts';
	import { keepPage, NOT_SAVED } from '#lib/components/keep-page.ts';
	import { Alert, Button, Field, Label } from '#lib/components/ui/index.ts';
	import NpcNumbers from './npc-numbers.svelte';
	import type { NpcOptions } from '#lib/server/campaign-npcs.ts';

	let { options, ondone }: { options: NpcOptions; ondone: () => void } = $props();
	const ways = [
		{ value: 'npcQuick', label: 'Typed-in stats, enough for a fight' },
		{ value: 'npcCopy', label: 'Copy a character or NPC of yours' },
		{ value: 'npcImport', label: 'Full sheet: import from Chummer' },
		{ value: 'npcNew', label: 'Full sheet: build a new one' }
	];
	let way = $state('npcQuick');
	let rulesetId = $state(untrack(() => options.rulesetId));
	/** Follows the ruleset until the GM picks another. */
	let buildMethod = $derived(
		options.rulesets.find((r) => r.id === rulesetId)?.buildMethod ?? options.buildMethods[0]
	);
	let busy = $state(false);
	let problem = $state('');
	const save = keepPage({
		start: () => {
			busy = true;
			problem = '';
		},
		onerror: () => (problem = NOT_SAVED),
		failed: (message) => (problem = message),
		done: () => ondone(),
		end: () => (busy = false),
		reset: false
	});
	const select = 'block h-10 w-full rounded-md border bg-background px-3 text-sm';
</script>

{#snippet howMany()}
	<Field
		label="How many"
		name="copies"
		type="number"
		min="1"
		max="10"
		value="1"
		required
		hint="Each has its own damage. They are numbered, such as Ganger, Ganger 2 and Ganger 3."
	/>
{/snippet}

<form
	method="POST"
	action="?/{way}"
	enctype="multipart/form-data"
	class="space-y-4 text-sm"
	use:enhance={save}
>
	{#if problem}<Alert>{problem}</Alert>{/if}
	<fieldset class="space-y-1">
		<legend class="mb-1 font-medium">How</legend>
		{#each ways as w (w.value)}
			<label class="flex items-center gap-2 py-1">
				<input type="radio" value={w.value} bind:group={way} onchange={() => (problem = '')} />
				{w.label}
			</label>
		{/each}
	</fieldset>
	{#if way === 'npcQuick'}
		<Field label="Name" name="name" maxlength={200} required placeholder="Ganger" />
		{@render howMany()}
		<NpcNumbers quick />
	{:else if way === 'npcCopy'}
		{#if options.sources.length}
			<div class="space-y-1.5">
				<Label for="npc-source">Character</Label>
				<select id="npc-source" name="characterId" class={select}>
					{#each options.sources as c (c.id)}
						<option value={c.id}>
							{c.name} · {c.metatype}{c.campaign ? ` · NPC in ${c.campaign}` : ''}
						</option>
					{/each}
				</select>
				<p class="text-xs text-muted-foreground">
					The original stays as it is. Copies start without damage.
				</p>
			</div>
			{@render howMany()}
		{:else}
			<p class="text-muted-foreground">You have no characters to copy yet.</p>
		{/if}
	{:else}
		{#if way === 'npcImport'}
			<label class="block space-y-1.5 font-medium">
				<span>.chum5 or .chum5lz files</span>
				<input
					type="file"
					name="files"
					multiple
					accept=".chum5,.chum5lz"
					required
					class="block w-full text-sm file:mr-3 file:rounded-md file:border-0 file:bg-muted file:px-3 file:py-2 file:text-foreground"
				/>
			</label>
		{:else}
			<Field label="Name" name="name" maxlength={200} required />
		{/if}
		<div class="space-y-1.5">
			<Label for="npc-ruleset">Ruleset</Label>
			<select id="npc-ruleset" name="rulesetId" class={select} bind:value={rulesetId}>
				{#each options.rulesets as r (r.id)}<option value={r.id}>{r.name}</option>{/each}
			</select>
		</div>
		{#if way === 'npcNew'}
			<div class="space-y-1.5">
				<Label for="npc-method">Build method</Label>
				<select id="npc-method" name="buildMethod" class={select} bind:value={buildMethod}>
					{#each options.buildMethods as m (m)}
						<option value={m}>{buildMethodLabel(m)}</option>
					{/each}
				</select>
			</div>
		{/if}
	{/if}
	<Button type="submit" disabled={busy || (way === 'npcCopy' && !options.sources.length)}>
		{way === 'npcNew' ? 'Start building' : way === 'npcImport' ? 'Import' : 'Add'}
	</Button>
</form>
