<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!--
	One note: its title and text, to read or to write. It saves by itself, and shows what others with
	the note open type and where they are. Give it a key per note.
-->
<script lang="ts">
	import HistoryIcon from '@lucide/svelte/icons/history';
	import ShareIcon from '@lucide/svelte/icons/share-2';
	import { onMount, untrack } from 'svelte';
	import { browser } from '$app/env';
	import { Alert, Button, Input, type FieldEvent } from '#lib/components/ui/index.ts';
	import { MAX_NOTE_TITLE, noteTitle, type NoteContent } from '#lib/notes.ts';
	import MarkdownEditor from './markdown-editor.svelte';
	import MarkdownView from './markdown-view.svelte';
	import NoteHistory from './note-history.svelte';
	import { anyUnsaved, NoteSession, openNote } from './note-session.svelte.ts';
	import ShareSheet from './share-sheet.svelte';

	let { note: loaded, onrenamed = undefined }: { note: NoteContent; onrenamed?: () => void } =
		$props();

	const note = untrack(() => (browser ? openNote(loaded) : new NoteSession(loaded)));
	let wantsToWrite = $state(untrack(() => !note.body.trim()));
	const writing = $derived(wantsToWrite && note.canWrite);
	let history = $state(false);
	let sharing = $state(false);

	onMount(() => {
		const renamed = onrenamed;
		note.onrenamed = renamed;
		note.connect();
		return () => {
			note.disconnect();
			// A title typed just before closing is saved now, and the list behind has to hear of it.
			void note.save().then((saved) => {
				if (saved && note.onrenamed === renamed) note.onrenamed = undefined;
			});
		};
	});
	const status = $derived(
		note.problem ? '' : note.busy ? 'Saving…' : note.dirty ? 'Not saved yet' : 'Saved'
	);
	const others = $derived([...new Set(note.peers.map((p) => p.name))]);
</script>

<svelte:window
	onbeforeunload={(e: BeforeUnloadEvent) => {
		if (!anyUnsaved()) return;
		void note.save();
		e.preventDefault();
	}}
/>
<svelte:document
	onvisibilitychange={() => {
		if (!document.hidden) note.connect();
		else {
			void note.save();
			note.disconnect();
		}
	}}
/>

<div class="space-y-3" data-testid="note-editor">
	{#if note.closed}
		<Alert>
			This note was deleted, or it is not shared with you any more. What you see is no longer saved.
		</Alert>
	{/if}
	{#if note.owner}
		<p class="text-sm text-muted-foreground" data-testid="note-owner">
			Shared by {note.owner}{note.access === 'read' ? '. You can read it.' : ''}
		</p>
	{/if}
	{#if note.canWrite}
		<Input
			aria-label="Title"
			class="h-11 font-semibold md:text-base"
			maxlength={MAX_NOTE_TITLE}
			value={note.title}
			oninput={(e: FieldEvent<HTMLInputElement>) => note.rename(e.currentTarget.value)}
		/>
	{:else}
		<h2 class="text-xl font-semibold wrap-anywhere">{noteTitle(note.title)}</h2>
	{/if}
	<div class="flex flex-wrap items-center gap-2">
		{#if note.canWrite}
			<div class="flex rounded-md border p-0.5" role="group" aria-label="View">
				{#each [['Read', false], ['Write', true]] as const as [name, value] (name)}
					<Button
						size="sm"
						type="button"
						variant={writing === value ? 'default' : 'ghost'}
						aria-pressed={writing === value}
						onclick={() => (wantsToWrite = value)}
					>
						{name}
					</Button>
				{/each}
			</div>
			<Button
				size="sm"
				variant="outline"
				type="button"
				disabled={note.busy}
				onclick={() => void note.save({ keep: true })}
			>
				Save
			</Button>
			<span class="text-sm text-muted-foreground" role="status" data-testid="note-status">
				{status}
			</span>
		{/if}
		{#if note.access === 'owner' && !note.closed}
			<div class="ml-auto flex gap-1">
				<Button
					size="sm"
					variant="ghost"
					type="button"
					aria-label="Share"
					title="Share"
					onclick={() => (sharing = true)}
				>
					<ShareIcon class="size-4" aria-hidden="true" />
				</Button>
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
			</div>
		{/if}
	</div>
	{#if others.length}
		<p class="text-sm text-muted-foreground" data-testid="note-peers">
			<span class="mr-1 inline-block size-2 rounded-full bg-success" aria-hidden="true"></span>
			Also here: {others.join(', ')}
		</p>
	{/if}
	{#if note.problem}<Alert>{note.problem}</Alert>{/if}
	{#if writing}
		<MarkdownEditor {note} label="Text" onsave={() => void note.save({ keep: true })} />
	{:else if note.body.trim()}
		<MarkdownView text={note.body} />
	{:else}
		<p class="text-sm text-muted-foreground">Nothing written yet.</p>
	{/if}
</div>
{#if note.access === 'owner'}
	<NoteHistory bind:open={history} {note} />
	<ShareSheet bind:open={sharing} kind="note" id={note.id} name={noteTitle(note.title)} />
{/if}
