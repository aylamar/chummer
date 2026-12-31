<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- Link rulebook PDFs on this device, so that page references open them. -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { library } from '#lib/books/library.svelte.ts';
	import type { KnownBook } from '#lib/books/match.ts';
	import {
		pickFiles,
		pickFolder,
		remembersFiles,
		uploadedPdfs,
		type FoundFile
	} from '#lib/books/sources.ts';
	import { Alert, Button, Card, Select, type FieldEvent } from '#lib/components/ui/index.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	/** Null until the browser is known. */
	let remembers = $state<boolean | null>(null);
	onMount(() => {
		remembers = remembersFiles();
	});
	let reading = $state('');
	let message = $state('');
	let problem = $state('');
	let unknown = $state.raw<FoundFile[]>([]);
	let folderField = $state<HTMLInputElement>();
	let filesField = $state<HTMLInputElement>();

	const linked = $derived(
		Object.values(library.books).sort((a, b) => a.name.localeCompare(b.name))
	);

	const explain = (e: unknown) =>
		(e as Error)?.name === 'QuotaExceededError'
			? 'This browser has no room for all of these PDFs. Add only the ones you use most.'
			: 'That did not work. Try again, or choose the files one by one.';

	async function add(pick: Promise<FoundFile[] | null> | FoundFile[]) {
		problem = '';
		message = '';
		try {
			const files = await pick;
			if (!files) return;
			if (!files.length) {
				problem = 'There are no PDFs in there.';
				return;
			}
			// Copies would otherwise be the first thing to go when the device runs low on space. Not waited
			// for: Firefox asks the reader first, who may leave the question open.
			if (!remembers) void navigator.storage?.persist?.().catch(() => {});
			const result = await library.add(files, data.known, (done, name) => {
				reading = `Reading ${done + 1} of ${files.length}: ${name}`;
			});
			unknown = result.unknown;
			message = `Found ${result.linked} ${result.linked === 1 ? 'rulebook' : 'rulebooks'}.`;
		} catch (e) {
			problem = explain(e);
		} finally {
			reading = '';
		}
	}
	function addFrom(e: FieldEvent<HTMLInputElement>) {
		const files = uploadedPdfs(e.currentTarget.files ?? []);
		e.currentTarget.value = '';
		void add(files);
	}
	async function link(file: FoundFile, book: KnownBook | undefined) {
		if (!book) return;
		problem = '';
		try {
			await library.link(book, file);
			unknown = unknown.filter((f) => f !== file);
			message = `Linked ${book.name}. If it opens at the wrong page, use “Wrong page?” there.`;
		} catch (e) {
			problem = explain(e);
		}
	}
</script>

<svelte:head><title>Rulebook PDFs · Chummer Web</title></svelte:head>

<div class="mx-auto max-w-2xl space-y-4">
	<div class="space-y-1">
		<a class="text-sm text-muted-foreground hover:underline" href="/rules">← Rules</a>
		<h1 class="text-2xl font-semibold">Rulebook PDFs</h1>
	</div>
	<p>
		Link the rulebook PDFs you own, and a page reference such as SR5 168 opens the book at that
		page. They stay on this device and are never uploaded.
	</p>

	{#if !data.known.length}
		<Alert variant="info">
			No rules data yet. An admin needs to upload Chummer's data and create a ruleset.
		</Alert>
	{:else}
		<Card class="space-y-3">
			<div class="flex flex-wrap gap-2">
				<Button
					disabled={remembers === null || !!reading}
					onclick={() => (remembers ? void add(pickFolder()) : folderField?.click())}
				>
					Choose a folder
				</Button>
				<Button
					variant="outline"
					disabled={remembers === null || !!reading}
					onclick={() => (remembers ? void add(pickFiles()) : filesField?.click())}
				>
					Choose files
				</Button>
			</div>
			<input
				bind:this={folderField}
				type="file"
				webkitdirectory
				hidden
				aria-label="Folder with rulebooks"
				onchange={addFrom}
			/>
			<input
				bind:this={filesField}
				type="file"
				accept=".pdf,application/pdf"
				multiple
				hidden
				aria-label="Rulebook files"
				onchange={addFrom}
			/>
			<p class="text-sm text-muted-foreground">
				{#if remembers === false}
					This browser can't go back to your folder later, so it keeps a copy of each rulebook,
					which takes up space on this device.
				{:else}
					Your browser may ask again for access to them after you close it.
				{/if}
				Books are recognised by their first pages, or by a file name such as SR5.pdf or Run Faster.pdf.
			</p>
			{#if reading}<p class="text-sm wrap-anywhere" role="status">{reading}</p>{/if}
			{#if message}<p class="text-sm" role="status">{message}</p>{/if}
			{#if problem}<Alert>{problem}</Alert>{/if}
		</Card>

		{#if unknown.length}
			<Card class="space-y-2">
				<h2 class="font-semibold">Not linked</h2>
				<p class="text-sm text-muted-foreground">
					Pick the book if one of these is a rulebook. You can ignore the rest.
				</p>
				<ul class="divide-y" data-testid="unknown-files">
					{#each unknown as f (f)}
						<li class="flex flex-wrap items-center gap-2 py-2">
							<span class="min-w-0 flex-1 basis-40 text-sm wrap-anywhere">{f.name}</span>
							<Select
								class="w-full sm:w-64"
								aria-label="Book for {f.name}"
								value=""
								onchange={(e: FieldEvent<HTMLSelectElement>) =>
									void link(
										f,
										data.known.find((b) => b.code === e.currentTarget.value)
									)}
							>
								<option value="">Which book?</option>
								{#each data.known as b (b.code)}<option value={b.code}>{b.name}</option>{/each}
							</Select>
						</li>
					{/each}
				</ul>
			</Card>
		{/if}
	{/if}

	{#if linked.length}
		<Card class="space-y-2">
			<h2 class="font-semibold">Linked in this browser</h2>
			<ul class="divide-y" data-testid="linked-books">
				{#each linked as b (b.code)}
					<li class="flex items-center gap-2 py-2">
						<div class="min-w-0 flex-1">
							<p class="font-medium">{b.name}</p>
							<p class="text-sm wrap-anywhere text-muted-foreground">{b.fileName}</p>
						</div>
						<Button
							variant="outline"
							aria-label="Open {b.name}"
							onclick={() => library.open(b.code, 1)}
						>
							Open
						</Button>
						<Button
							variant="ghost"
							aria-label="Remove {b.name}"
							onclick={() => library.remove(b.code).catch((e: unknown) => (problem = explain(e)))}
						>
							Remove
						</Button>
					</li>
				{/each}
			</ul>
			<p class="text-sm text-muted-foreground">Removing one here leaves your own file alone.</p>
		</Card>
	{/if}
</div>
