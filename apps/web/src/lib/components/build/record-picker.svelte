<!--
	Pick a record of the ruleset: a full-screen sheet on phones with search. Calls onpick with the
	chosen record; the caller decides what command to send.
-->
<script lang="ts" module>
	/** Whether pickers stay open after a pick. One choice for all of them, until the page is left. */
	const stay = $state({ open: false });
</script>

<script lang="ts">
	import { formatNumber } from '#lib/rules/numbers.ts';
	import type { Snippet } from 'svelte';
	import { Alert, Input, Sheet, Select } from '#lib/components/ui/index.ts';
	import type { PickedRecord } from './editor.svelte.ts';

	let {
		open = $bindable(false),
		title,
		characterId,
		kind,
		category = undefined,
		parentId = undefined,
		description = undefined,
		several = false,
		error = '',
		panel = undefined,
		onpick = undefined
	}: {
		open?: boolean;
		title: string;
		characterId: string;
		kind: string;
		category?: string;
		/** The item a child item goes into. */
		parentId?: string;
		/** A line under the title, such as what is left to spend. */
		description?: string;
		/** Offer to stay open, for lists that take one item after another. */
		several?: boolean;
		/** Why the last pick failed, shown while the picker stays open. */
		error?: string;
		/** Resolves to whether the pick was saved. Nothing when it opens a question first. */
		onpick?: (r: PickedRecord) => void | Promise<boolean>;
		/**
		 * A last step for the tapped record, shown in place of the list: what to choose about it and
		 * its price. It calls `done` once the record has been added.
		 */
		panel?: Snippet<[PickedRecord, { back: () => void; done: () => void }]>;
	} = $props();

	let q = $state('');
	let results = $state.raw<PickedRecord[]>([]);
	let total = $state(0);
	let categories = $state.raw<string[]>([]);
	let only = $state('');
	let chosen = $state.raw<PickedRecord | null>(null);
	let loading = $state(false);
	let added = $state('');
	let failed = $state(false);
	async function pick(r: PickedRecord) {
		added = '';
		failed = false;
		if (panel) {
			chosen = r;
			return;
		}
		const saving = onpick?.(r);
		if (!several || !stay.open || !saving) {
			open = false;
			return;
		}
		if (await saving) {
			added = r.name;
			// What is left to spend, and so what can be taken, has changed.
			await search();
		} else failed = true;
	}
	/** The panel added its record. */
	function done() {
		const name = chosen?.name ?? '';
		chosen = null;
		if (!several || !stay.open) {
			open = false;
			return;
		}
		added = name;
		void search();
	}
	let timer: ReturnType<typeof setTimeout> | undefined;

	async function search() {
		loading = true;
		const query = Object.entries({ kind, q, category: category ?? only, parentId: parentId ?? '' })
			.filter(([, v]) => v)
			.map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
			.join('&');
		const res = await fetch(`/api/characters/${characterId}/records?${query}`);
		const page = res.ok
			? ((await res.json()) as { records: PickedRecord[]; total: number; categories: string[] })
			: { records: [], total: 0, categories: [] };
		results = page.records;
		total = page.total;
		categories = page.categories;
		loading = false;
	}
	$effect(() => {
		if (open) return;
		chosen = null;
		added = '';
		failed = false;
	});
	// Another kind of item has other categories.
	$effect(() => {
		void kind;
		only = '';
	});
	$effect(() => {
		if (!open) return;
		void q;
		void only;
		clearTimeout(timer);
		timer = setTimeout(() => void search(), 200);
	});
	const detail = (r: PickedRecord) =>
		[
			r.category,
			r.stats,
			r.cost !== undefined ? `${r.cost} karma` : r.karma ? `${r.karma} karma` : '',
			r.price ?? '',
			r.points ? `${r.points} PP` : '',
			r.avail ? `Avail ${r.avail}` : '',
			`${r.source} ${r.page}`
		]
			.filter(Boolean)
			.join(' · ');
</script>

<Sheet bind:open {title} {description}>
	{#if panel && chosen}
		{#key chosen}{@render panel(chosen, { back: () => (chosen = null), done })}{/key}
	{/if}
	<!-- Kept while the panel is up, so going back returns to the same place in the list. -->
	<div class="space-y-3" hidden={!!chosen}>
		<div class="sticky -top-4 z-10 -mx-4 -mt-4 space-y-3 border-b bg-background p-4">
			<Input bind:value={q} placeholder="Search" aria-label="Search {title}" autofocus />
			{#if category === undefined && (categories.length > 1 || only)}
				<Select bind:value={only} aria-label="Category" class="w-full">
					<option value="">All categories</option>
					{#each only && !categories.includes(only) ? [only, ...categories] : categories as c (c)}
						<option value={c}>{c}</option>
					{/each}
				</Select>
			{/if}
			{#if several}
				<label class="flex items-center gap-2 text-sm">
					<input type="checkbox" bind:checked={stay.open} /> Keep open to add more
				</label>
			{/if}
			{#if failed}
				<Alert>{error || 'That could not be added.'}</Alert>
			{:else if added}
				<p role="status" class="rounded-md bg-accent px-3 py-2 text-sm text-accent-foreground">
					Added {added}.
				</p>
			{/if}
		</div>
		{#if loading && !results.length}<p class="text-sm text-muted-foreground">Loading…</p>{/if}
		<ul class="divide-y" data-testid="picker-results">
			{#each results as r (r.id || r.name)}
				<li>
					<button
						type="button"
						class="-mx-2 w-[calc(100%+1rem)] rounded-md px-2 py-2 text-left hover:bg-accent disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:bg-transparent"
						disabled={!!r.unmet}
						onclick={() => void pick(r)}
					>
						<span class="block font-medium">{r.name}</span>
						<span class="block text-xs text-muted-foreground">{detail(r)}</span>
						{#if r.effects}
							<span class="mt-0.5 line-clamp-2 text-sm">{r.effects}</span>
						{/if}
						{#if r.description}
							<span class="mt-0.5 line-clamp-2 text-sm">{r.description}</span>
						{/if}
						{#if r.unmet}
							<span class="block text-xs text-destructive">
								Not available: {r.unmet.join('; ')}
							</span>
						{/if}
					</button>
				</li>
			{:else}
				{#if !loading}<li class="py-2 text-sm text-muted-foreground">Nothing found.</li>{/if}
			{/each}
		</ul>
		{#if total > results.length}
			<p class="border-t pt-3 text-sm text-muted-foreground">
				Showing the first {results.length} of {formatNumber(total)}. Search{categories.length > 1
					? ' or pick a category'
					: ''} to see the rest.
			</p>
		{/if}
	</div>
</Sheet>
