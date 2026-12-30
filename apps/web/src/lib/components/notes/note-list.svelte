<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- All notes by folder. Drag them into order with a mouse; the three dots do the same anywhere. -->
<script lang="ts">
	import ChevronIcon from '@lucide/svelte/icons/chevron-right';
	import MoreIcon from '@lucide/svelte/icons/ellipsis-vertical';
	import FolderIcon from '@lucide/svelte/icons/folder';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import ShareIcon from '@lucide/svelte/icons/share-2';
	import TrashIcon from '@lucide/svelte/icons/trash-2';
	import { tick, untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { goto } from '$app/navigation';
	import { FormState } from '#lib/components/form-state.svelte.ts';
	import {
		Alert,
		Button,
		confirmFirst,
		Field,
		Input,
		Select,
		Sheet
	} from '#lib/components/ui/index.ts';
	import {
		folderAndInside,
		folderPath,
		MAX_NOTE_TITLE,
		type NoteFolder,
		type NoteItem,
		type SharedNotes
	} from '#lib/notes.ts';
	import { cn } from '#lib/utils.ts';
	import { createsNote, neighbour } from './note-actions.ts';
	import ShareSheet from './share-sheet.svelte';

	let {
		folders,
		loose,
		shared,
		current
	}: {
		folders: NoteFolder[];
		loose: NoteItem[];
		shared: SharedNotes[];
		current: string | undefined;
	} = $props();

	/** Folders the reader opened or closed. The others are open when there are few. */
	let toggled = $state<Record<string, boolean>>({});
	const few = untrack(() => folders.length <= 3);
	const within = (parentId: string | null) => folders.filter((f) => f.parentId === parentId);
	/** The notes in a folder and in the folders inside it. */
	const notesIn = (f: NoteFolder) => {
		const ids = folderAndInside(folders, f.id);
		return folders.filter((x) => ids.has(x.id)).flatMap((x) => x.notes);
	};
	const isOpen = (f: NoteFolder) =>
		toggled[f.id] ?? (few || notesIn(f).some((n) => n.id === current));
	const pathOf = (id: string) =>
		folderPath(folders, id)
			.map((f) => f.name)
			.join(' / ');
	/** Folders by their path, so that those in one another are together. */
	const places = $derived.by(() => {
		const list = (parentId: string | null): NoteFolder[] =>
			within(parentId).flatMap((f) => [f, ...list(f.id)]);
		return list(null);
	});
	const sharedIn = (parentId: string | null) =>
		shared.filter((g) => (g.folder?.parentId ?? null) === parentId);

	let problem = $state('');
	let naming = $state(false);
	/** What the panel with the three dots is about. */
	let organizing = $state<{ kind: 'note' | 'folder'; id: string } | null>(null);
	let panel = $state(false);
	const all = $derived([...loose, ...folders.flatMap((f) => f.notes)]);
	const note = $derived(
		organizing?.kind === 'note' ? all.find((n) => n.id === organizing?.id) : undefined
	);
	const folder = $derived(
		organizing?.kind === 'folder' ? folders.find((f) => f.id === organizing?.id) : undefined
	);
	let sharing = $state(false);
	/** Sharing opens in place of the panel. */
	const share = () => {
		panel = false;
		sharing = true;
	};
	const siblings = $derived(
		note
			? (folders.find((f) => f.id === note.folderId)?.notes ?? loose).map((n) => n.id)
			: within(folder?.parentId ?? null).map((f) => f.id)
	);
	const organize = (kind: 'note' | 'folder', id: string) => {
		organizing = { kind, id };
		panel = true;
	};

	const sending = new FormState();
	const adding = new FormState({
		done: () => {
			if (folder) toggled[folder.id] = true;
			panel = false;
		}
	});
	const closing = new FormState({ done: () => (panel = naming = false), reset: true });
	const create = createsNote(
		(id) => void goto(`/notes/${id}`),
		(message) => (problem = message)
	);

	// Dropping sends the same form as the panel.
	let dragged = $state<{ kind: 'note' | 'folder'; id: string } | null>(null);
	let over = $state('');
	let mover = $state<HTMLFormElement>();
	let moving = $state({ action: 'move', id: '', folderId: '', before: '' });
	async function drop(folderId: string, before: string) {
		const what = dragged;
		dragged = null;
		over = '';
		if (!what || what.id === before || what.id === folderId) return;
		moving = {
			action: what.kind === 'note' ? 'move' : 'moveFolder',
			id: what.id,
			folderId,
			before
		};
		await tick();
		mover?.requestSubmit();
	}
	/** A folder dropped on the upper half of another one goes before it, else into it. */
	const isBefore = (e: DragEvent) => {
		const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
		return dragged?.kind === 'folder' && e.clientY < box.top + box.height / 2;
	};
	const canDrop = (folderId: string) =>
		dragged && !(dragged.kind === 'folder' && folderAndInside(folders, dragged.id).has(folderId));
	/** Dropping here puts a note or folder in `folderId`; `beside` is the folder that this is. */
	const dropTarget = (key: string, folderId: string, before: string, beside?: NoteFolder) => ({
		ondragover: (e: DragEvent) => {
			if (!canDrop(folderId) || (dragged?.kind === 'folder' && before)) return;
			e.preventDefault();
			over = beside && isBefore(e) ? `before ${key}` : key;
		},
		ondragleave: () => {
			if (over === key || over === `before ${key}`) over = '';
		},
		ondrop: (e: DragEvent) => {
			if (!canDrop(folderId)) return;
			e.preventDefault();
			if (beside && isBefore(e)) void drop(beside.parentId ?? '', beside.id);
			else void drop(folderId, before);
		}
	});
	const drags = (kind: 'note' | 'folder', id: string) => ({
		draggable: true,
		ondragstart: (e: DragEvent) => {
			dragged = { kind, id };
			e.dataTransfer?.setData('text/plain', id);
		},
		ondragend: () => {
			dragged = null;
			over = '';
		}
	});
</script>

{#snippet addTo(folderId: string, name: string)}
	<form method="POST" action="/notes?/create" use:enhance={create}>
		<input type="hidden" name="folderId" value={folderId} />
		<button
			type="submit"
			class="grid size-10 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-accent-foreground"
			aria-label="New note in {name}"
		>
			<PlusIcon class="size-4" aria-hidden="true" />
		</button>
	</form>
{/snippet}

{#snippet sharedMark()}
	<ShareIcon class="ml-2 size-3.5 shrink-0 text-muted-foreground" aria-label="Shared" />
{/snippet}

{#snippet shareButton()}
	<Button variant="outline" type="button" onclick={share}>
		<ShareIcon class="size-4" aria-hidden="true" /> Share
	</Button>
{/snippet}

{#snippet dots(kind: 'note' | 'folder', id: string, name: string)}
	<button
		type="button"
		class="grid size-10 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-accent-foreground"
		aria-label="Organize {name}"
		aria-haspopup="dialog"
		onclick={() => organize(kind, id)}
	>
		<MoreIcon class="size-4" aria-hidden="true" />
	</button>
{/snippet}

{#snippet list(items: NoteItem[], folderId: string)}
	<ul>
		{#each items as n (n.id)}
			<li
				class={cn(
					'flex items-center rounded-md border-t-2 border-transparent',
					n.id === current && 'bg-accent text-accent-foreground',
					over === n.id && 'rounded-t-none border-primary',
					dragged?.id === n.id && 'opacity-50'
				)}
				{...drags('note', n.id)}
				{...dropTarget(n.id, folderId, n.id)}
			>
				<a
					href="/notes/{n.id}"
					class="flex min-h-10 min-w-0 flex-1 items-center px-3 py-1.5 text-sm"
					aria-current={n.id === current ? 'page' : undefined}
					draggable="false"
				>
					<span class="truncate">{n.title}</span>
					{#if n.shared}{@render sharedMark()}{/if}
				</a>
				{@render dots('note', n.id, n.title)}
			</li>
		{/each}
	</ul>
{/snippet}

{#snippet tree(f: NoteFolder)}
	{@const open = isOpen(f)}
	<section data-testid="note-folder">
		<div
			class={cn(
				'flex items-center rounded-md border-t-2 border-transparent',
				over === f.id && 'bg-primary/15',
				over === `before ${f.id}` && 'rounded-t-none border-primary',
				dragged?.id === f.id && 'opacity-50'
			)}
			{...drags('folder', f.id)}
			{...dropTarget(f.id, f.id, '', f)}
		>
			<button
				type="button"
				class="flex min-h-10 min-w-0 flex-1 items-center gap-2 rounded-md px-1 text-left text-sm font-semibold hover:bg-accent"
				aria-expanded={open}
				onclick={() => (toggled[f.id] = !open)}
			>
				<ChevronIcon class={cn('size-4 shrink-0', open && 'rotate-90')} aria-hidden="true" />
				<FolderIcon class="size-4 shrink-0 text-primary" aria-hidden="true" />
				<span class="truncate">{f.name}</span>
				<span class="font-normal text-muted-foreground">{notesIn(f).length}</span>
				{#if f.shared}{@render sharedMark()}{/if}
			</button>
			{@render addTo(f.id, f.name)}
			{@render dots('folder', f.id, f.name)}
		</div>
		{#if open}
			<div class="ml-3 border-l pl-2">
				{#each within(f.id) as inner (inner.id)}{@render tree(inner)}{/each}
				{@render list(f.notes, f.id)}
				{#if !f.notes.length && !within(f.id).length}
					<p class="px-3 py-2 text-sm text-muted-foreground">No notes in here.</p>
				{/if}
			</div>
		{/if}
	</section>
{/snippet}

{#snippet sharedTree(group: SharedNotes)}
	<div class="flex min-h-10 items-center pl-1">
		<h3 class="flex min-w-0 flex-1 items-center gap-2 text-sm text-muted-foreground">
			{#if group.folder}
				<FolderIcon class="size-4 shrink-0" aria-hidden="true" />
				<span class="truncate">
					<b>{group.folder.name}</b>{#if group.folder.parentId === null}&nbsp;from {group.owner}{/if}
				</span>
			{:else}
				<span class="truncate">From {group.owner}</span>
			{/if}
		</h3>
		{#if group.folder?.canWrite}{@render addTo(group.folder.id, group.folder.name)}{/if}
	</div>
	<ul class="ml-3 border-l pl-2">
		{#each group.folder ? sharedIn(group.folder.id) : [] as sub (sub.folder?.id)}
			<li>{@render sharedTree(sub)}</li>
		{/each}
		{#each group.notes as n (n.id)}
			<li class={cn('rounded-md', n.id === current && 'bg-accent text-accent-foreground')}>
				<a
					href="/notes/{n.id}"
					class="flex min-h-10 items-center px-3 py-1.5 text-sm"
					aria-current={n.id === current ? 'page' : undefined}
				>
					<span class="truncate">{n.title}</span>
				</a>
			</li>
		{/each}
		{#if group.folder && !group.notes.length && !sharedIn(group.folder.id).length}
			<li class="px-3 py-2 text-sm text-muted-foreground">No notes in here.</li>
		{/if}
	</ul>
{/snippet}

<div class="space-y-3" data-testid="note-list">
	<div class="flex flex-wrap gap-2">
		<form method="POST" action="/notes?/create" use:enhance={create}>
			<Button size="sm" type="submit"><PlusIcon class="size-4" /> New note</Button>
		</form>
		<Button size="sm" variant="outline" type="button" onclick={() => (naming = !naming)}>
			New folder
		</Button>
		<Button size="sm" variant="ghost" href="/notes/trash" class="ml-auto">
			<TrashIcon class="size-4" aria-hidden="true" /> Trash
		</Button>
	</div>
	{#if naming}
		<form
			method="POST"
			action="/notes?/createFolder"
			class="flex gap-2"
			use:enhance={closing.submit}
		>
			<Input name="name" aria-label="Name of the folder" maxlength={MAX_NOTE_TITLE} required />
			<Button type="submit" disabled={closing.busy}>Add</Button>
		</form>
	{/if}
	{#if problem || sending.problem || closing.problem}
		<Alert>{problem || sending.problem || closing.problem}</Alert>
	{/if}

	{#each within(null) as f (f.id)}{@render tree(f)}{/each}

	{#if loose.length || folders.length}
		<section
			class={cn('rounded-md pb-6', over === 'loose' && 'bg-primary/15')}
			{...dropTarget('loose', '', '')}
			data-testid="loose-notes"
		>
			{#if loose.length && folders.length}
				<h2 class="px-1 py-2 text-sm font-semibold text-muted-foreground">In no folder</h2>
			{/if}
			{@render list(loose, '')}
		</section>
	{:else}
		<p class="text-sm text-muted-foreground">
			No notes yet. Your characters get a folder here when you make or import them.
		</p>
	{/if}

	{#if shared.length}
		<section class="border-t pt-3" data-testid="shared-with-me">
			<h2 class="mb-1 px-1 font-semibold">Shared with me</h2>
			{#each sharedIn(null) as group (group.folder?.id ?? group.notes[0].id)}
				{@render sharedTree(group)}
			{/each}
		</section>
	{/if}
</div>

<form
	bind:this={mover}
	method="POST"
	action="/notes?/{moving.action}"
	class="hidden"
	use:enhance={sending.submit}
>
	<input name="id" value={moving.id} />
	<input name="folderId" value={moving.folderId} />
	<input name="before" value={moving.before} />
</form>

{#snippet steps(action: string, id: string, folderId: string)}
	<div class="flex gap-2">
		{#each [['Move up', -1], ['Move down', 1]] as const as [name, step] (name)}
			{@const to = neighbour(siblings, id, step)}
			<form method="POST" action="/notes?/{action}" use:enhance={sending.submit}>
				<input type="hidden" name="id" value={id} />
				<input type="hidden" name="folderId" value={folderId} />
				<input type="hidden" name="before" value={to?.before ?? ''} />
				<Button
					variant="outline"
					type="submit"
					blocked={!to && `It is already ${step < 0 ? 'first' : 'last'}`}
					disabled={sending.busy}
				>
					{name}
				</Button>
			</form>
		{/each}
	</div>
{/snippet}

<Sheet bind:open={panel} title={note?.title ?? folder?.name ?? 'Organize'}>
	<div class="space-y-6">
		{#if sending.problem || closing.problem || adding.problem}
			<Alert>{sending.problem || closing.problem || adding.problem}</Alert>
		{/if}
		{#if note}
			{#if folders.length}
				<form method="POST" action="/notes?/move" use:enhance={sending.submit}>
					<input type="hidden" name="id" value={note.id} />
					<label class="mb-1 block text-sm font-medium" for="note-folder">Folder</label>
					<Select
						id="note-folder"
						name="folderId"
						class="w-full"
						value={note.folderId ?? ''}
						onchange={(e: Event) => (e.currentTarget as HTMLSelectElement).form?.requestSubmit()}
					>
						<option value="">No folder</option>
						{#each places as f (f.id)}<option value={f.id}>{pathOf(f.id)}</option>{/each}
					</Select>
				</form>
			{/if}
			{@render shareButton()}
			{@render steps('move', note.id, note.folderId ?? '')}
			<form method="POST" action="/notes?/trash" use:enhance={closing.submit}>
				<input type="hidden" name="id" value={note.id} />
				<Button variant="destructive" type="submit" disabled={closing.busy}>Move to trash</Button>
			</form>
		{:else if folder}
			<form
				method="POST"
				action="/notes?/renameFolder"
				class="space-y-3"
				use:enhance={closing.submit}
			>
				<input type="hidden" name="id" value={folder.id} />
				<Field label="Name" name="name" value={folder.name} maxlength={MAX_NOTE_TITLE} required />
				<Button type="submit" disabled={closing.busy}>Rename</Button>
			</form>
			<form
				method="POST"
				action="/notes?/createFolder"
				class="space-y-3"
				use:enhance={adding.submit}
			>
				<input type="hidden" name="folderId" value={folder.id} />
				<Field
					id="new-folder"
					label="New folder in here"
					name="name"
					maxlength={MAX_NOTE_TITLE}
					required
				/>
				<Button variant="outline" type="submit" disabled={adding.busy}>Add folder</Button>
			</form>
			{#if folders.length > 1}
				{@const own = folderAndInside(folders, folder.id)}
				<form method="POST" action="/notes?/moveFolder" use:enhance={sending.submit}>
					<input type="hidden" name="id" value={folder.id} />
					<label class="mb-1 block text-sm font-medium" for="folder-parent">Inside</label>
					<Select
						id="folder-parent"
						name="folderId"
						class="w-full"
						value={folder.parentId ?? ''}
						onchange={(e: Event) => (e.currentTarget as HTMLSelectElement).form?.requestSubmit()}
					>
						<option value="">No folder</option>
						{#each places.filter((f) => !own.has(f.id)) as f (f.id)}
							<option value={f.id}>{pathOf(f.id)}</option>
						{/each}
					</Select>
				</form>
			{/if}
			{@render shareButton()}
			{@render steps('moveFolder', folder.id, folder.parentId ?? '')}
			{#if folder.characterId}
				<Button variant="outline" href="/characters/{folder.characterId}?tab=notes">
					Open the character
				</Button>
			{/if}
			<form method="POST" action="/notes?/deleteFolder" use:enhance={closing.submit}>
				<input type="hidden" name="id" value={folder.id} />
				<Button
					variant="destructive"
					type="submit"
					disabled={closing.busy}
					{...confirmFirst({
						title: `Delete the folder ${folder.name}?`,
						text:
							[
								within(folder.id).length ? 'The folders in it are deleted too.' : '',
								notesIn(folder).length ? 'The notes in it go to the trash.' : ''
							]
								.join(' ')
								.trim() || undefined,
						action: 'Delete folder'
					})}
				>
					Delete folder
				</Button>
			</form>
		{/if}
	</div>
</Sheet>

{#if organizing}
	<ShareSheet bind:open={sharing} {...organizing} name={note?.title ?? folder?.name ?? ''} />
{/if}
