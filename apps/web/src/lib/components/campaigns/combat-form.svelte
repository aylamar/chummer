<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- Picking who is in a fight: characters, NPCs, or someone with only an initiative. -->
<script lang="ts">
	import { enhance } from '$app/forms';
	import { keepPage, NOT_SAVED } from '#lib/components/keep-page.ts';
	import { Alert, Button, Field } from '#lib/components/ui/index.ts';

	let {
		characters,
		npcs,
		starting,
		ondone
	}: {
		/** Those who are not in the fight yet. */
		characters: { id: string; name: string; player: string | null }[];
		npcs: { id: string; name: string; metatype: string }[];
		/** Whether this starts the fight, which most players' characters are in. */
		starting: boolean;
		ondone: () => void;
	} = $props();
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
</script>

{#snippet pick(
	title: string,
	list: { id: string; name: string; about: string | null }[],
	ticked: boolean
)}
	{#if list.length}
		<fieldset>
			<legend class="mb-1.5 font-medium">{title}</legend>
			<ul class="divide-y rounded-xl border bg-card">
				{#each list as c (c.id)}
					<li>
						<label class="flex items-center gap-3 p-3">
							<input
								type="checkbox"
								name="fighter"
								value={c.id}
								class="size-4 shrink-0"
								checked={ticked}
							/>
							<span class="min-w-0">
								<span class="block font-medium wrap-anywhere">{c.name}</span>
								{#if c.about}
									<span class="block text-xs text-muted-foreground">{c.about}</span>
								{/if}
							</span>
						</label>
					</li>
				{/each}
			</ul>
		</fieldset>
	{/if}
{/snippet}

<form
	method="POST"
	action={starting ? '?/startCombat' : '?/addFighters'}
	class="space-y-4 text-sm"
	use:enhance={save}
>
	{#if problem}<Alert>{problem}</Alert>{/if}
	{@render pick(
		'Characters',
		characters.map((c) => ({ ...c, about: c.player })),
		starting
	)}
	{@render pick(
		'NPCs',
		npcs.map((c) => ({ ...c, about: c.metatype })),
		false
	)}
	<fieldset class="space-y-3">
		<legend class="font-medium">Someone with only an initiative</legend>
		<p class="text-xs text-muted-foreground">
			For someone whose damage you don't track, such as a drone. Otherwise add an NPC first. Leave
			this empty if you don't need it.
		</p>
		<Field label="Name" name="name" maxlength={100} placeholder="Drone" />
		<div class="grid grid-cols-2 gap-3">
			<Field label="Initiative" name="value" type="number" min="0" max="200" placeholder="7" />
			<Field label="Initiative dice" name="dice" type="number" min="1" max="5" value="1" />
		</div>
	</fieldset>
	<Button type="submit" disabled={busy}>{starting ? 'Start combat' : 'Add to the fight'}</Button>
</form>
