<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- The player's notes on a character's sheet. One opens in a panel, so the sheet stays in place. -->
<script lang="ts">
	import PlusIcon from '@lucide/svelte/icons/plus';
	import { enhance } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import Section from '#lib/components/sheet/section.svelte';
	import { Alert, Button, Sheet } from '#lib/components/ui/index.ts';
	import { panels } from '#lib/components/ui/open-panels.ts';
	import type { NoteContent, NoteItem } from '#lib/notes.ts';
	import { createsNote } from './note-actions.ts';
	import NoteEditor from './note-editor.svelte';

	let { characterId, items }: { characterId: string; items: NoteItem[] } = $props();

	let open = $state(false);
	let note = $state.raw<NoteContent>();
	let problem = $state('');
	async function show(id: string) {
		problem = '';
		try {
			const res = await fetch(`/api/notes/${id}`);
			const answer = (await res.json()) as NoteContent & { message?: string };
			if (!res.ok) problem = answer.message ?? 'The note could not be opened.';
			else {
				note = answer;
				open = true;
			}
		} catch {
			problem = 'The server could not be reached. Try again.';
		}
	}
	async function renamed() {
		// Closing the panel goes back in the history, which could cancel this.
		await panels.settled();
		await refreshAll();
	}
	const create = createsNote(
		(id) => void show(id),
		(message) => (problem = message)
	);
</script>

<Section title="Your notes">
	<div class="space-y-3" data-testid="character-notes">
		{#if problem}<Alert>{problem}</Alert>{/if}
		{#if items.length}
			<ul class="divide-y">
				{#each items as n (n.id)}
					<li>
						<button
							type="button"
							class="min-h-11 w-full rounded-md px-2 py-2 text-left text-sm font-medium wrap-anywhere hover:bg-accent"
							aria-haspopup="dialog"
							onclick={() => void show(n.id)}
						>
							{n.title}
						</button>
					</li>
				{/each}
			</ul>
		{/if}
		<div class="flex flex-wrap gap-2">
			<form method="POST" action="/notes?/create" use:enhance={create}>
				<input type="hidden" name="characterId" value={characterId} />
				<Button size="sm" variant="outline" type="submit">
					<PlusIcon class="size-4" /> New note
				</Button>
			</form>
			<Button size="sm" variant="ghost" href="/notes">All notes</Button>
		</div>
		<p class="text-xs text-muted-foreground">
			Only you see these, and whoever you share them with.
		</p>
	</div>
</Section>

<Sheet bind:open title="Note">
	{#if note}
		{#key note}
			<NoteEditor {note} onrenamed={() => void renamed()} />
		{/key}
	{/if}
</Sheet>
