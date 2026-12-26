<!--
	Pick a record of the ruleset: a full-screen sheet on phones with search. Calls onpick with the
	chosen record; the caller decides what command to send.
-->
<script lang="ts" module>
	/** Whether pickers stay open after a pick. One choice for all of them, until the page is left. */
	const stay = $state({ open: false });
</script>

<script lang="ts">
	import type { Snippet } from 'svelte';
	import { Alert, Input, Sheet } from '#lib/components/ui/index.ts';
	import type { PickedRecord } from './editor.svelte.ts';

	let {
		open = $bindable(false),
		title,
		characterId,
		kind,
		category = undefined,
		parentId = undefined,
		options = undefined,
		description = undefined,
		several = false,
		error = '',
		onpick
	}: {
		open?: boolean;
		title: string;
		characterId: string;
		kind: string;
		category?: string;
		/** The item a child item goes into. */
		parentId?: string;
		/** Choices that apply to whatever is picked, such as a grade or a discount. */
		options?: Snippet;
		/** A line under the title, such as what is left to spend. */
		description?: string;
		/** Offer to stay open, for lists that take one item after another. */
		several?: boolean;
		/** Why the last pick failed, shown while the picker stays open. */
		error?: string;
		/** Resolves to whether the pick was saved. Nothing when it opens a question first. */
		onpick: (r: PickedRecord) => void | Promise<boolean>;
	} = $props();

	let q = $state('');
	let results = $state<PickedRecord[]>([]);
	let loading = $state(false);
	let added = $state('');
	let failed = $state(false);
	async function pick(r: PickedRecord) {
		added = '';
		failed = false;
		const saving = onpick(r);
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
	let timer: ReturnType<typeof setTimeout> | undefined;

	async function search() {
		loading = true;
		const query = Object.entries({ kind, q, category: category ?? '', parentId: parentId ?? '' })
			.filter(([, v]) => v)
			.map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
			.join('&');
		const res = await fetch(`/api/characters/${characterId}/records?${query}`);
		results = res.ok ? ((await res.json()) as PickedRecord[]) : [];
		loading = false;
	}
	$effect(() => {
		if (open) return;
		added = '';
		failed = false;
	});
	$effect(() => {
		if (!open) return;
		void q;
		clearTimeout(timer);
		timer = setTimeout(() => void search(), 200);
	});
	const detail = (r: PickedRecord) =>
		[
			r.category,
			r.stats,
			r.karma ? `${r.karma} karma` : '',
			r.cost && kind !== 'quality' ? `${r.cost}${kind === 'power' ? ' PP' : '¥'}` : '',
			r.avail ? `Avail ${r.avail}` : '',
			`${r.source} ${r.page}`
		]
			.filter(Boolean)
			.join(' · ');
</script>

<Sheet bind:open {title} {description}>
	<div class="space-y-3">
		<div class="sticky -top-4 z-10 -mx-4 -mt-4 space-y-3 border-b bg-background p-4">
			<Input bind:value={q} placeholder="Search" aria-label="Search {title}" autofocus />
			{@render options?.()}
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
	</div>
</Sheet>
