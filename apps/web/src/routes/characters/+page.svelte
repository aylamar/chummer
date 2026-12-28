<script lang="ts">
	import { onDestroy, untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { beforeNavigate, goto } from '$app/navigation';
	import { page } from '$app/state';
	import { Alert, Button, Card, Input } from '#lib/components/ui/index.ts';
	import { keepPage } from '#lib/components/keep-page.ts';
	import { buildMethodLabel } from '#lib/build-methods.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let importing = $state(false);
	let picker = $state<HTMLInputElement>();
	let dragging = $state(false);
	let dropError = $state('');
	let importError = $state('');
	// Importing is for once in a while, so its form is open only for an empty list or on request.
	let showImport = $state(
		untrack(
			() =>
				!!form ||
				page.url.searchParams.has('import') ||
				(!data.characters.length && !data.search && !data.tag)
		)
	);
	/** Whether a drag carries files, not text or a link. */
	const carriesFiles = (e: DragEvent) => e.dataTransfer?.types.includes('Files') ?? false;
	function drop(e: DragEvent) {
		if (!carriesFiles(e)) return;
		e.preventDefault();
		dragging = false;
		dropError = '';
		showImport = true;
		if (!picker || importing) return;
		const files = new DataTransfer();
		for (const f of e.dataTransfer!.files) if (/\.chum5(lz)?$/i.test(f.name)) files.items.add(f);
		if (!files.files.length) {
			dropError = 'Drop .chum5 or .chum5lz files to import them.';
			return;
		}
		picker.files = files.files;
		picker.form?.requestSubmit();
	}
	// Search as you type. The field keeps what was typed while older results come in.
	let query = $state(untrack(() => data.search));
	let timer: ReturnType<typeof setTimeout> | undefined;
	function searchSoon() {
		clearTimeout(timer);
		timer = setTimeout(() => {
			const url = new URL(page.url.href);
			if (query) url.searchParams.set('q', query);
			else url.searchParams.delete('q');
			void goto(url, { replace: true, reset: false });
		}, 250);
	}
	// A search still waiting must not replace the page that someone has just opened.
	beforeNavigate(() => clearTimeout(timer));
	onDestroy(() => clearTimeout(timer));
	const defaultRuleset = () => (data.rulesets.find((r) => r.isDefault) ?? data.rulesets[0])?.id;
	const when = (d: Date) => d.toLocaleDateString(undefined, { dateStyle: 'medium' });
</script>

<svelte:head><title>Characters · Chummer Web</title></svelte:head>

<svelte:window
	ondragover={(e: DragEvent) => {
		if (!carriesFiles(e)) return;
		e.preventDefault();
		dragging = true;
	}}
	ondragleave={(e: DragEvent) => {
		if (!e.relatedTarget) dragging = false;
	}}
	ondrop={drop}
/>

{#if dragging}
	<div
		class="pointer-events-none fixed inset-3 z-50 grid place-items-center rounded-xl border-2 border-dashed border-primary bg-background/80 text-lg font-semibold"
	>
		Drop to import
	</div>
{/if}

<div class="space-y-6">
	<div class="flex items-center justify-between gap-3">
		<h1 class="text-2xl font-semibold">Characters</h1>
		<div class="flex gap-2">
			<Button
				variant="outline"
				type="button"
				aria-expanded={showImport}
				aria-controls="import"
				onclick={() => (showImport = !showImport)}
			>
				Import
			</Button>
			<Button href="/characters/new">New character</Button>
		</div>
	</div>

	<!-- The import form opens above the list on phones and beside it on wide screens. -->
	<div
		class={[
			'space-y-6',
			showImport &&
				'xl:grid xl:grid-cols-[minmax(0,1fr)_22rem] xl:items-start xl:gap-6 xl:space-y-0'
		]}
	>
		<!-- Hidden instead of left out, because files dropped on the page go through its form. -->
		<Card id="import" class={['xl:sticky xl:top-20 xl:order-last', !showImport && 'hidden']}>
			<h2 class="mb-2 font-semibold">Import from Chummer</h2>
			{#if data.rulesets.length === 0}
				<p class="text-sm text-muted-foreground">
					No rules data has been set up yet. An admin needs to upload Chummer's data and create a
					ruleset first.
				</p>
			{:else}
				<form
					method="POST"
					action="?/import"
					enctype="multipart/form-data"
					class="space-y-3"
					use:enhance={keepPage({
						start: () => {
							importing = true;
							importError = '';
						},
						onerror: () =>
							(importError = 'The import did not finish. Check your connection and try again.'),
						end: () => (importing = false)
					})}
				>
					<label class="block space-y-1.5 text-sm font-medium">
						<span>.chum5 or .chum5lz files</span>
						<input
							bind:this={picker}
							type="file"
							name="files"
							multiple
							accept=".chum5,.chum5lz"
							required
							class="block w-full text-sm file:mr-3 file:rounded-md file:border-0 file:bg-muted file:px-3 file:py-2 file:text-foreground"
						/>
					</label>
					<p
						class="hidden rounded-lg border border-dashed border-input p-4 text-center text-sm text-muted-foreground lg:block"
					>
						or drop files anywhere on this page
					</p>
					<div class="flex flex-col gap-3 sm:flex-row sm:items-end">
						<label class="flex-1 space-y-1.5 text-sm font-medium">
							<span>Ruleset</span>
							<select
								name="rulesetId"
								class="block h-10 w-full rounded-md border bg-background px-3 text-sm"
								value={defaultRuleset()}
							>
								{#each data.rulesets as r (r.id)}
									<option value={r.id}>{r.name}</option>
								{/each}
							</select>
						</label>
						<Button type="submit" disabled={importing}>
							{importing ? 'Importing…' : 'Import files'}
						</Button>
					</div>
				</form>
			{/if}
			{#if dropError || importError}
				<div class="mt-3"><Alert>{dropError || importError}</Alert></div>
			{/if}
			{#if form?.message}
				<div class="mt-3"><Alert>{form.message}</Alert></div>
			{/if}
			{#if form?.results}
				<ul class="mt-3 space-y-2" data-testid="import-results">
					{#each form.results as r (r.fileName)}
						<li>
							{#if r.ok}
								<Alert variant="success">
									Imported <a class="font-medium underline" href="/characters/{r.id}">{r.name}</a>
									from {r.fileName}.
									{#if r.unmatched}
										{r.unmatched} item{r.unmatched === 1 ? ' is' : 's are'} not in the ruleset and
										{r.unmatched === 1 ? 'was' : 'were'} kept as saved.
									{/if}
									{#if r.missingBooks.length}
										Books not in the ruleset: {r.missingBooks.join(', ')}.
									{/if}
								</Alert>
							{:else}
								<Alert>{r.fileName}: {r.error}</Alert>
							{/if}
						</li>
					{/each}
				</ul>
			{/if}
		</Card>

		<div class="space-y-3">
			<form method="GET" class="flex gap-2" role="search">
				<Input
					name="q"
					type="search"
					placeholder="Search by name or metatype"
					bind:value={query}
					oninput={searchSoon}
					aria-label="Search characters"
				/>
				{#if data.allUsers}<input type="hidden" name="all" value="1" />{/if}
				{#if data.tag}<input type="hidden" name="tag" value={data.tag} />{/if}
				<Button type="submit" variant="secondary">Search</Button>
			</form>
			{#if data.tags.length}
				<nav class="flex flex-wrap gap-1.5 text-sm" aria-label="Tags" data-testid="tag-filter">
					<a
						href="/characters"
						class={[
							'rounded-full border px-2.5 py-0.5',
							!data.tag && 'border-primary bg-primary text-primary-foreground'
						]}
						aria-current={!data.tag ? 'page' : undefined}
					>
						All
					</a>
					{#each data.tags as t (t)}
						<a
							href="/characters?tag={encodeURIComponent(t)}"
							class={[
								'rounded-full border px-2.5 py-0.5',
								data.tag === t && 'border-primary bg-primary text-primary-foreground'
							]}
							aria-current={data.tag === t ? 'page' : undefined}
						>
							{t}
						</a>
					{/each}
				</nav>
			{/if}
			{#if data.isAdmin}
				<p class="text-sm">
					{#if data.allUsers}
						Showing every user's characters. <a class="underline" href="/characters">Show mine</a>
					{:else}
						<a class="underline" href="/characters?all=1">Show every user's characters</a>
					{/if}
				</p>
			{/if}
			{#if data.spoilerFree}
				<p class="text-sm text-muted-foreground" data-testid="spoiler-free">
					NPCs that other GMs hide from their players are left out. You can change that on
					<a class="underline underline-offset-2" href="/account">your account</a>.
				</p>
			{/if}

			<ul class="divide-y rounded-xl border bg-card" data-testid="character-list">
				{#each data.characters as c (c.id)}
					<li>
						<a href="/characters/{c.id}" class="flex items-center gap-3 p-3 hover:bg-muted/50">
							{#if !c.portraitId}
								<!-- Keeps the names in line with those that have a portrait. -->
								<span
									class="hidden size-10 shrink-0 place-items-center rounded-md border bg-muted font-semibold text-muted-foreground lg:grid"
									aria-hidden="true"
								>
									{[...c.name][0]?.toUpperCase() ?? '?'}
								</span>
							{:else}
								<img
									src="/characters/{c.id}/portraits/{c.portraitId}"
									alt=""
									class="size-10 shrink-0 rounded-md border object-cover"
									loading="lazy"
								/>
							{/if}
							<div
								class="min-w-0 flex-1 lg:grid lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_5rem_9rem] lg:items-center lg:gap-4"
							>
								<p class="truncate font-medium">{c.name}</p>
								<p class="truncate text-sm text-muted-foreground lg:hidden">
									{c.metatype} · {c.career ? 'Career' : 'Creation'} · {buildMethodLabel(
										c.buildMethod
									)}
									{#if data.allUsers && c.ownerName}· {c.ownerName}{/if}
								</p>
								<!-- The same facts in columns, so a long roster can be scanned. -->
								<p class="hidden truncate text-sm text-muted-foreground lg:block">
									{c.metatype}{#if data.allUsers && c.ownerName}&nbsp;· {c.ownerName}{/if}
								</p>
								<p class="hidden text-sm text-muted-foreground lg:block">
									{c.career ? 'Career' : 'Creation'}
								</p>
								<p class="hidden truncate text-sm text-muted-foreground lg:block">
									{buildMethodLabel(c.buildMethod)}
								</p>
								{#if c.tags.length}
									<p class="mt-1 flex flex-wrap gap-1 lg:col-span-full">
										{#each c.tags as t (t)}
											<span class="rounded-full bg-muted px-2 py-0.5 text-xs">{t}</span>
										{/each}
									</p>
								{/if}
							</div>
							<span class="shrink-0 text-xs text-muted-foreground">{when(c.updatedAt)}</span>
						</a>
					</li>
				{:else}
					<li class="p-4 text-sm text-muted-foreground">
						{data.search || data.tag
							? 'No characters match that search.'
							: 'No characters yet. Import one, or build a new character.'}
					</li>
				{/each}
			</ul>
			{#if data.npcCampaigns.length && !data.allUsers}
				<p class="text-sm text-muted-foreground" data-testid="npc-campaigns">
					Your NPCs are on the GM screen of
					{#each data.npcCampaigns as c, i (c.id)}{i ? ', ' : ''}<a
							class="underline underline-offset-2"
							href="/campaigns/{c.id}/gm"
						>
							{c.name}
						</a>&nbsp;({c.npcs}){/each}.
				</p>
			{/if}
		</div>
	</div>
</div>
