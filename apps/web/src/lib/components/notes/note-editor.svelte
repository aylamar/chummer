<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- One note: its title and text, to read or to write. It saves by itself. Give it a key per note. -->
<script lang="ts">
	import HistoryIcon from '@lucide/svelte/icons/history';
	import { onMount, untrack, type Snippet } from 'svelte';
	import { browser } from '$app/env';
	import { Alert, Button, Input } from '#lib/components/ui/index.ts';
	import { MAX_NOTE_TITLE, type NoteContent } from '#lib/notes.ts';
	import MarkdownEditor from './markdown-editor.svelte';
	import MarkdownView from './markdown-view.svelte';
	import NoteHistory from './note-history.svelte';
	import { anyUnsaved, NoteSaver, openNote } from './note-saver.svelte.ts';

	let {
		note: loaded,
		onrenamed = undefined,
		actions = undefined
	}: { note: NoteContent; onrenamed?: () => void; actions?: Snippet } = $props();

	const note = untrack(() => (browser ? openNote(loaded) : new NoteSaver(loaded)));
	let writing = $state(untrack(() => !note.body.trim()));
	let history = $state(false);

	onMount(() => {
		note.onrenamed = () => onrenamed?.();
		return () => {
			note.onrenamed = undefined;
			void note.save();
		};
	});
	const status = $derived(
		note.problem || note.conflict
			? ''
			: note.busy
				? 'Saving…'
				: note.dirty
					? 'Not saved yet'
					: 'Saved'
	);
</script>

<svelte:window
	onbeforeunload={(e: BeforeUnloadEvent) => {
		if (!anyUnsaved()) return;
		void note.save();
		e.preventDefault();
	}}
/>
<svelte:document onvisibilitychange={() => void (document.hidden ? note.save() : note.refresh())} />

<div class="space-y-3" data-testid="note-editor">
	<Input
		aria-label="Title"
		class="h-11 font-semibold md:text-base"
		maxlength={MAX_NOTE_TITLE}
		bind:value={note.title}
		oninput={() => note.changed()}
	/>
	<div class="flex flex-wrap items-center gap-2">
		<div class="flex rounded-md border p-0.5" role="group" aria-label="View">
			{#each [['Read', false], ['Write', true]] as const as [name, value] (name)}
				<Button
					size="sm"
					type="button"
					variant={writing === value ? 'default' : 'ghost'}
					aria-pressed={writing === value}
					onclick={() => (writing = value)}
				>
					{name}
				</Button>
			{/each}
		</div>
		<Button
			size="sm"
			variant="outline"
			type="button"
			disabled={note.busy || !!note.conflict}
			onclick={() => void note.save({ keep: true })}
		>
			Save
		</Button>
		<span class="text-sm text-muted-foreground" role="status" data-testid="note-status">
			{status}
		</span>
		<div class="ml-auto flex gap-1">
			<Button
				size="sm"
				variant="ghost"
				type="button"
				aria-label="Note history"
				title="Note history"
				onclick={() => (history = true)}
			>
				<HistoryIcon class="size-4" aria-hidden="true" />
			</Button>
			{@render actions?.()}
		</div>
	</div>
	{#if note.problem}<Alert>{note.problem}</Alert>{/if}
	{#if note.conflict}
		<Alert>
			<p>
				This note was changed somewhere else, such as on another device. If you keep what is here,
				the other text stays in the note's history. If you load the other text, what you wrote here
				since then is lost.
			</p>
			<div class="mt-2 flex flex-wrap gap-2">
				<Button size="sm" type="button" onclick={() => void note.choose('mine')}>
					Keep what is here
				</Button>
				<Button
					size="sm"
					variant="outline"
					type="button"
					onclick={() => void note.choose('theirs')}
				>
					Load the other text
				</Button>
			</div>
		</Alert>
	{/if}
	{#if writing}
		<MarkdownEditor
			bind:value={note.body}
			label="Text"
			onchange={() => note.changed()}
			onsave={() => void note.save({ keep: true })}
		/>
	{:else if note.body.trim()}
		<MarkdownView text={note.body} />
	{:else}
		<p class="text-sm text-muted-foreground">Nothing written yet.</p>
	{/if}
</div>
<NoteHistory bind:open={history} {note} />
