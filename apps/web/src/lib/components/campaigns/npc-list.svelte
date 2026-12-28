<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- The GM's NPCs on the GM screen: adding them, showing them to the players and removing them. -->
<script lang="ts">
	import { enhance } from '$app/forms';
	import { keepPage, NOT_SAVED } from '#lib/components/keep-page.ts';
	import { Alert, Button, Card, Sheet } from '#lib/components/ui/index.ts';
	import { weaponLine } from '#lib/rules/npc-stats.ts';
	import type { NpcOptions } from '#lib/server/campaign-npcs.ts';
	import type { GmNpc } from '#lib/server/gm-screen.ts';
	import GmTable from './gm-table.svelte';
	import NpcNumbers from './npc-numbers.svelte';
	import NpcForm from './npc-form.svelte';

	let {
		campaignId,
		npcs,
		options,
		open = $bindable(false)
	}: {
		campaignId: string;
		npcs: GmNpc[];
		options: NpcOptions;
		/** Whether one of its panels is open. */
		open?: boolean;
	} = $props();
	let adding = $state(false);
	let removing = $state(false);
	let typing = $state(false);
	/** The one to remove or change. Kept while the panel closes. */
	let target = $state<GmNpc>();
	let problem = $state('');
	$effect(() => {
		open = adding || removing || typing;
	});
	const save = keepPage({
		start: () => (problem = ''),
		onerror: () => (problem = NOT_SAVED),
		failed: (message) => (problem = message),
		done: () => (removing = typing = false),
		reset: false
	});
	const pick = (c: GmNpc) => {
		target = c;
		problem = '';
	};
	/** One with typed-in stats opens them here, since its sheet has nothing more. */
	const onopen = (c: GmNpc) => {
		if (!c.stats?.quick) return false;
		pick(c);
		typing = true;
		return true;
	};
	const link = 'underline underline-offset-2 hover:text-foreground';
</script>

<section class="space-y-3" aria-labelledby="npcs-heading" data-testid="npcs">
	<div class="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
		<div>
			<h2 id="npcs-heading" class="text-lg font-semibold">NPCs</h2>
			<p class="text-sm text-muted-foreground">
				Players see an NPC only if you show it, and then just its name and portrait.
			</p>
		</div>
		<Button size="sm" variant="outline" onclick={() => (adding = true)}>Add NPCs</Button>
	</div>
	{#if problem && !removing && !typing}<Alert>{problem}</Alert>{/if}
	{#if npcs.length}
		<GmTable {campaignId} characters={npcs} label="NPC" testid="gm-npcs" {onopen}>
			{#snippet actions(c: GmNpc)}
				{#if c.shown}<p class="text-xs font-medium">Players see it</p>{/if}
				{#each c.stats?.weapons ?? [] as w, i (i)}
					<p class="mt-1 max-w-72 text-xs wrap-anywhere" data-testid="npc-weapon">
						<span class="font-medium">{w.name}:</span>
						{weaponLine(w, c.wounds + c.sustaining)}
					</p>
				{/each}
				<div class="mt-1 flex flex-wrap gap-x-3 text-xs text-muted-foreground">
					<button
						type="button"
						class={link}
						aria-label="Stats of {c.name}"
						onclick={() => {
							pick(c);
							typing = true;
						}}
					>
						Stats
					</button>
					<form method="POST" action="?/npcShow" use:enhance={save}>
						<input type="hidden" name="characterId" value={c.id} />
						<input type="hidden" name="shown" value={c.shown ? 'no' : 'yes'} />
						<button
							class={link}
							aria-label="{c.shown ? 'Hide' : 'Show'} {c.name} {c.shown ? 'from' : 'to'} players"
							onclick={(e) => {
								const question = `Show ${c.name} to the players? They see the name and portrait at once.`;
								if (!c.shown && !confirm(question)) e.preventDefault();
							}}
						>
							{c.shown ? 'Hide' : 'Show'}
						</button>
					</form>
					<form method="POST" action="?/npcCopy" use:enhance={save}>
						<input type="hidden" name="characterId" value={c.id} />
						<button class={link} aria-label="Copy {c.name}">Copy</button>
					</form>
					<button
						type="button"
						class={link}
						aria-label="Remove {c.name}"
						onclick={() => {
							pick(c);
							removing = true;
						}}
					>
						Remove
					</button>
				</div>
			{/snippet}
		</GmTable>
	{:else}
		<Card class="text-sm text-muted-foreground">
			Opponents and contacts with their own sheet, damage and dice pools go here.
		</Card>
	{/if}
</section>

<Sheet bind:open={adding} title="Add NPCs">
	<NpcForm {options} ondone={() => (adding = false)} />
</Sheet>

<Sheet bind:open={removing} title="Remove {target?.name ?? ''}">
	{#if target}
		<form method="POST" action="?/npcRemove" class="space-y-4 text-sm" use:enhance={save}>
			{#if problem}<Alert>{problem}</Alert>{/if}
			<input type="hidden" name="characterId" value={target.id} />
			<p>
				Keep the sheet to use it again later, or delete it for good. If you keep it, it moves to the
				GM's characters.
			</p>
			<div class="flex flex-wrap gap-2">
				<Button type="submit" name="keep" value="yes" variant="outline">Keep the sheet</Button>
				<Button type="submit" name="keep" value="no" variant="destructive">Delete</Button>
			</div>
		</form>
	{/if}
</Sheet>

<Sheet bind:open={typing} title="Stats of {target?.name ?? ''}">
	{#if target}
		{#key target.id}
			<form method="POST" action="?/npcNumbers" class="space-y-4 text-sm" use:enhance={save}>
				{#if problem}<Alert>{problem}</Alert>{/if}
				<input type="hidden" name="characterId" value={target.id} />
				<NpcNumbers quick={!!target.stats?.quick} stats={target.stats} />
				<Button type="submit">Save stats</Button>
				{#if target.stats?.quick}
					<p>
						<a class="underline underline-offset-2" href="/characters/{target.id}">
							Open its sheet
						</a>
						to add a portrait or fill in more.
					</p>
				{/if}
			</form>
		{/key}
	{/if}
</Sheet>
