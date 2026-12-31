<script lang="ts">
	import { onMount } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import type { DataRecord, RulesBundle } from '@chummer/data';
	import {
		Alert,
		Button,
		Input,
		Sheet,
		Select,
		type FieldEvent
	} from '#lib/components/ui/index.ts';
	import {
		browsableFiles,
		distinct,
		filterRecords,
		maxRating,
		recordFields
	} from '#lib/rules/browse.ts';
	import { kindOfSection, recordInfo } from '@chummer/engine/item-info';
	import BookRef from '#lib/components/books/book-ref.svelte';
	import RecordDescription from '#lib/components/sheet/record-description.svelte';
	import RecordDetails from '#lib/components/sheet/record-details.svelte';
	import type { Description } from '#lib/rules/descriptions.ts';
	import { loadRulesBundle } from '#lib/rules/bundle-cache.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const PAGE = 100;
	// Wide screens show the record beside the list, so many can be read without closing each one.
	const wide = new MediaQuery('min-width: 80rem', false);
	const defaultId = () => (data.rulesets.find((r) => r.isDefault) ?? data.rulesets[0])?.id ?? '';
	let rulesetId = $state(defaultId());
	let bundle = $state.raw<RulesBundle | null>(null);
	let loading = $state(false);
	let loadError = $state('');
	let file = $state('qualities.xml');
	let query = $state('');
	let category = $state('');
	let source = $state('');
	let shown = $state(PAGE);
	let selected = $state.raw<DataRecord | null>(null);
	let rating = $state(1);

	async function load(id: string) {
		const rs = data.rulesets.find((r) => r.id === id);
		if (!rs) return;
		loading = true;
		loadError = '';
		try {
			bundle = (await loadRulesBundle(rs.id, rs.compiledHash)).bundle;
		} catch (e) {
			loadError = (e as Error).message;
		} finally {
			loading = false;
		}
	}
	onMount(() => {
		if (rulesetId) void load(rulesetId);
	});

	const files = $derived(bundle ? browsableFiles(bundle) : []);
	const entry = $derived(files.find((f) => f.file === file) ?? files[0]);
	const records = $derived(
		bundle && entry
			? (bundle.files[entry.file]?.[entry.section] ?? []).filter((r) => r.id && r.name)
			: []
	);
	const categories = $derived(distinct(records, 'category'));
	const sources = $derived(distinct(records, 'source'));
	const filtered = $derived(filterRecords(records, { query, category, source }));
	const bookName = (code: string | undefined) =>
		bundle?.books.find((b) => b.code === code)?.name ?? code;
	const where = (r: DataRecord) => `${bookName(r.source) ?? ''}${r.page ? `, page ${r.page}` : ''}`;
	const maxR = $derived(selected ? maxRating(selected.node) : 0);
	const fields = $derived(selected ? recordFields(selected.node, maxR ? rating : 0) : []);

	const names = $derived.by(() => {
		const b = bundle;
		return (f: string, id: string) =>
			Object.values(b?.files[f] ?? {})
				.flat()
				.find((r) => r.id.toLowerCase() === id.toLowerCase())?.name;
	});
	const info = $derived(
		selected && entry
			? recordInfo(selected.node, kindOfSection(entry.file, entry.section), {
					rating: maxR ? rating : 1,
					nameOf: names
				})
			: null
	);
	/** The selected record's description, once it has loaded. */
	let description = $state.raw<{ id: string; value: Description | undefined } | null>(null);
	async function loadDescription(f: string, id: string) {
		description = null;
		const res = await fetch(`/api/descriptions?file=${encodeURIComponent(f)}&id=${id}`).catch(
			() => null
		);
		if (!res?.ok || selected?.id !== id) return;
		const body = (await res.json()) as { description: Description | null };
		if (selected?.id === id) description = { id, value: body.description ?? undefined };
	}

	function pickFile(f: string) {
		file = f;
		selected = null;
		category = '';
		source = '';
		shown = PAGE;
	}
	function open(r: DataRecord) {
		selected = r;
		rating = 1;
		if (entry) void loadDescription(entry.file, r.id);
	}
</script>

{#snippet place()}
	{#if selected}
		<BookRef source={selected.source} page={selected.page}>{where(selected)}</BookRef>
	{/if}
{/snippet}

{#snippet details()}
	{#if selected}
		{#if maxR > 1}
			<label class="mb-3 flex items-center gap-3 text-sm">
				<span class="font-medium">Rating</span>
				<input type="range" min="1" max={maxR} bind:value={rating} class="flex-1" />
				<span class="w-6 text-right tabular-nums" data-testid="rating">{rating}</span>
			</label>
		{/if}
		<div class="mb-4 space-y-4">
			{#if info}<RecordDetails {info} />{/if}
			{#if entry && description?.id === selected.id}
				{#key selected.id}
					<RecordDescription
						record={{ file: entry.file, id: selected.id }}
						name={selected.name}
						description={description.value}
						editable
						onsaved={(value: Description | undefined) => {
							if (selected) description = { id: selected.id, value };
						}}
					/>
				{/key}
			{/if}
		</div>
		<details class="border-t pt-3">
			<summary class="cursor-pointer text-sm font-medium text-muted-foreground">Raw data</summary>
			<dl class="divide-y text-sm" data-testid="record-fields">
				{#each fields as f, i (i)}
					<div class="grid grid-cols-[8rem_1fr] gap-2 py-1.5">
						<dt class="font-medium break-words text-muted-foreground">{f.name}</dt>
						<dd class="min-w-0 break-words">
							{#if f.nested}
								<pre class="overflow-x-auto text-xs whitespace-pre">{f.value}</pre>
							{:else}
								{f.value}{#if f.evaluated}<span class="ml-1 text-xs text-muted-foreground">
										(at rating {maxR ? rating : 0})
									</span>{/if}
							{/if}
						</dd>
					</div>
				{/each}
			</dl>
		</details>
	{/if}
{/snippet}

<svelte:head><title>Rules · Chummer Web</title></svelte:head>

<section class="space-y-4">
	<div class="flex flex-wrap items-center gap-3">
		<h1 class="flex-1 text-2xl font-semibold">Rules</h1>
		<Button variant="outline" href="/books">Rulebook PDFs</Button>
		{#if data.rulesets.length > 1}
			<Select aria-label="Ruleset" bind:value={rulesetId} onchange={() => load(rulesetId)}>
				{#each data.rulesets as r (r.id)}<option value={r.id}>{r.name}</option>{/each}
			</Select>
		{/if}
	</div>

	{#if !data.rulesets.length}
		<Alert variant="info">
			No rules data yet. An admin needs to upload Chummer's data and create a ruleset.
		</Alert>
	{:else if loadError}
		<Alert variant="error">{loadError}</Alert>
	{:else if loading || !bundle}
		<p class="text-muted-foreground" data-testid="rules-loading">Loading rules data…</p>
	{:else}
		<div
			class="grid gap-2 sm:grid-cols-[minmax(0,14rem)_1fr] xl:grid-cols-[14rem_minmax(0,1fr)_26rem] xl:items-start xl:gap-4"
		>
			<Select
				class="sm:hidden"
				aria-label="Data file"
				value={entry?.file}
				onchange={(e: FieldEvent<HTMLSelectElement>) => pickFile(e.currentTarget.value)}
			>
				{#each files as f (f.file)}<option value={f.file}>{f.label} ({f.count})</option>{/each}
			</Select>
			<nav
				class="hidden max-h-[70vh] overflow-y-auto rounded-xl border bg-card p-1 sm:sticky sm:top-20 sm:block sm:self-start xl:max-h-[calc(100dvh-6.5rem)]"
				aria-label="Data files"
			>
				{#each files as f (f.file)}
					<button
						type="button"
						class="flex w-full justify-between rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent {f.file ===
						entry?.file
							? 'bg-accent font-medium'
							: ''}"
						aria-pressed={f.file === entry?.file}
						onclick={() => pickFile(f.file)}
					>
						<span>{f.label}</span><span class="text-muted-foreground">{f.count}</span>
					</button>
				{/each}
			</nav>

			<div class="min-w-0 space-y-2">
				<div class="flex flex-wrap gap-2">
					<Input
						type="search"
						placeholder="Search {entry?.label.toLowerCase()}"
						aria-label="Search"
						class="min-w-40 flex-1"
						bind:value={query}
						oninput={() => (shown = PAGE)}
					/>
					{#if categories.length}
						<Select aria-label="Category" bind:value={category}>
							<option value="">All categories</option>
							{#each categories as c (c)}<option value={c}>{c}</option>{/each}
						</Select>
					{/if}
					{#if sources.length > 1}
						<Select aria-label="Book" bind:value={source}>
							<option value="">All books</option>
							{#each sources as s (s)}<option value={s}>{s}</option>{/each}
						</Select>
					{/if}
				</div>
				<p class="text-xs text-muted-foreground">{filtered.length.toLocaleString()} results</p>
				<ul class="divide-y rounded-xl border bg-card" data-testid="record-list">
					{#each filtered.slice(0, shown) as r (r.id)}
						<li>
							<button
								type="button"
								class={[
									'flex w-full items-baseline gap-2 px-3 py-2 text-left hover:bg-accent',
									selected?.id === r.id && 'bg-accent text-accent-foreground'
								]}
								aria-current={selected?.id === r.id ? 'true' : undefined}
								onclick={() => open(r)}
							>
								<span class="flex-1 truncate">{r.name}</span>
								{#if r.category}<span
										class="hidden truncate text-xs text-muted-foreground sm:inline"
									>
										{r.category}
									</span>{/if}
								<span class="shrink-0 text-xs text-muted-foreground">{r.source} {r.page}</span>
							</button>
						</li>
					{:else}
						<li class="px-3 py-2 text-sm text-muted-foreground">Nothing matches.</li>
					{/each}
				</ul>
				{#if filtered.length > shown}
					<button
						type="button"
						class="w-full rounded-md border py-2 text-sm hover:bg-accent"
						onclick={() => (shown += PAGE)}
					>
						Show more
					</button>
				{/if}
			</div>
			{#if wide.current}
				<section
					class="sticky top-20 max-h-[calc(100dvh-6.5rem)] overflow-y-auto rounded-xl border bg-card p-4"
					aria-label="Details"
					data-testid="record-details"
				>
					{#if selected}
						<h2 class="text-lg font-semibold">{selected.name}</h2>
						<p class="mb-3 text-sm text-muted-foreground">{@render place()}</p>
						{@render details()}
					{:else}
						<p class="text-sm text-muted-foreground">Pick a record to read it here.</p>
					{/if}
				</section>
			{/if}
		</div>
	{/if}
</section>

<Sheet
	open={selected !== null && !wide.current}
	title={selected?.name ?? ''}
	description={selected ? place : undefined}
	onOpenChange={(o: boolean) => {
		if (!o) selected = null;
	}}
>
	{@render details()}
</Sheet>
