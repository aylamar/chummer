<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- The earlier versions of a note, and putting one back. -->
<script lang="ts">
	import { Alert, Button, Sheet } from '#lib/components/ui/index.ts';
	import { shortDateTime } from '#lib/format-date.ts';
	import type { NoteVersionItem } from '#lib/notes.ts';
	import MarkdownView from './markdown-view.svelte';
	import type { NoteSession } from './note-session.svelte.ts';

	let { open = $bindable(), note }: { open: boolean; note: NoteSession } = $props();

	let versions = $state.raw<NoteVersionItem[]>();
	let shown = $state.raw<{ version: number; title: string; body: string }>();
	let problem = $state('');
	let restoring = $state(false);

	async function ask<T>(path: string): Promise<T | undefined> {
		problem = '';
		try {
			const res = await fetch(`/api/notes/${note.id}/versions${path}`);
			const answer = (await res.json()) as T & { message?: string };
			if (res.ok) return answer;
			problem = answer.message ?? 'The history could not be loaded.';
		} catch {
			problem = 'The server could not be reached. Try again.';
		}
		return undefined;
	}
	async function list() {
		// What was typed a moment ago is an entry too.
		await note.save();
		versions = (await ask<{ versions: NoteVersionItem[] }>(''))?.versions;
	}
	$effect(() => {
		if (!open) return;
		shown = undefined;
		void list();
	});
	async function show(version: number) {
		const text = await ask<{ title: string; body: string }>(`/${version}`);
		if (text) shown = { version, ...text };
	}
	async function restore() {
		if (!shown) return;
		restoring = true;
		const ok = await note.restore(shown);
		restoring = false;
		if (ok) open = false;
		else problem = note.problem || 'The version could not be restored.';
	}
</script>

<Sheet bind:open title="Note history" description="Changes made within ten minutes are one entry.">
	{#if problem}<div class="mb-4"><Alert>{problem}</Alert></div>{/if}
	{#if shown}
		<div class="space-y-4">
			<div class="flex flex-wrap gap-2">
				<Button variant="outline" size="sm" type="button" onclick={() => (shown = undefined)}>
					Back
				</Button>
				{#if shown.version !== versions?.[0]?.version}
					<Button size="sm" type="button" disabled={restoring} onclick={() => void restore()}>
						Restore this version
					</Button>
				{/if}
			</div>
			<h3 class="text-lg font-semibold wrap-anywhere">{shown.title}</h3>
			<MarkdownView text={shown.body} />
		</div>
	{:else if versions?.length}
		<ul class="divide-y" data-testid="note-versions">
			{#each versions as v, i (v.version)}
				<li>
					<button
						type="button"
						class="w-full rounded-md px-2 py-3 text-left hover:bg-accent"
						onclick={() => void show(v.version)}
					>
						<span class="block text-sm font-medium">
							{shortDateTime(new Date(v.savedAt))}{i === 0 ? ' (now)' : ''}
						</span>
						<span class="block truncate text-sm text-muted-foreground">{v.title}</span>
						{#if v.by.length}
							<span class="block text-sm text-muted-foreground">By {v.by.join(', ')}</span>
						{/if}
					</button>
				</li>
			{/each}
		</ul>
	{:else if versions}
		<p class="text-sm text-muted-foreground">
			Nothing yet. The history starts with the first change.
		</p>
	{/if}
</Sheet>
