<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<script lang="ts">
	import { enhance } from '$app/forms';
	import { FormState } from '#lib/components/form-state.svelte.ts';
	import { Alert, Button, confirmFirst } from '#lib/components/ui/index.ts';
	import { shortDate } from '#lib/format-date.ts';
	import { TRASH_DAYS } from '#lib/notes.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const sending = new FormState();
</script>

<svelte:head><title>Trash · Notes · Chummer Web</title></svelte:head>

<div class="space-y-4">
	<div class="flex flex-wrap items-center justify-between gap-2">
		<h1 class="text-2xl font-semibold">Trash</h1>
		{#if data.trash.length}
			<form method="POST" action="/notes?/emptyTrash" use:enhance={sending.submit}>
				<Button
					size="sm"
					variant="outline"
					type="submit"
					disabled={sending.busy}
					{...confirmFirst({
						title: 'Empty the trash?',
						text: 'These notes and their history are deleted for good.',
						action: 'Empty trash'
					})}
				>
					Empty trash
				</Button>
			</form>
		{/if}
	</div>
	{#if sending.problem}<Alert>{sending.problem}</Alert>{/if}
	<p class="text-sm text-muted-foreground">
		{data.trash.length ? '' : 'The trash is empty. '}Notes are deleted for good after {TRASH_DAYS} days
		in here.
	</p>
	<ul class="divide-y" data-testid="trash">
		{#each data.trash as n (n.id)}
			<li class="flex flex-wrap items-center gap-2 py-3">
				<div class="min-w-0 flex-1 basis-40">
					<p class="font-medium wrap-anywhere">{n.title}</p>
					<p class="text-sm text-muted-foreground">Deleted {shortDate(n.deletedAt)}</p>
				</div>
				<form method="POST" action="/notes?/restore" use:enhance={sending.submit}>
					<input type="hidden" name="id" value={n.id} />
					<Button
						size="sm"
						variant="outline"
						type="submit"
						disabled={sending.busy}
						aria-label="Restore {n.title}"
					>
						Restore
					</Button>
				</form>
				<form method="POST" action="/notes?/purge" use:enhance={sending.submit}>
					<input type="hidden" name="id" value={n.id} />
					<Button
						size="sm"
						variant="ghost"
						type="submit"
						disabled={sending.busy}
						aria-label="Delete {n.title} for good"
						{...confirmFirst({
							title: `Delete ${n.title} for good?`,
							text: 'The note and its history cannot be brought back.',
							action: 'Delete note'
						})}
					>
						Delete
					</Button>
				</form>
			</li>
		{/each}
	</ul>
</div>
