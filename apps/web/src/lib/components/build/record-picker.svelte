<!--
	Pick a record of the ruleset: a full-screen sheet on phones with search. Calls onpick with the
	chosen record; the caller decides what command to send.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { Input, Sheet } from '#lib/components/ui/index.ts';
	import type { PickedRecord } from './editor.svelte.ts';

	let {
		open = $bindable(false),
		title,
		characterId,
		kind,
		category = undefined,
		parentId = undefined,
		options = undefined,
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
		onpick: (r: PickedRecord) => void;
	} = $props();

	let q = $state('');
	let results = $state<PickedRecord[]>([]);
	let loading = $state(false);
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
		if (!open) return;
		void q;
		clearTimeout(timer);
		timer = setTimeout(() => void search(), 200);
	});
	const detail = (r: PickedRecord) =>
		[
			r.category,
			r.karma ? `${r.karma} karma` : '',
			r.cost && kind !== 'quality' ? `${r.cost}${kind === 'power' ? ' PP' : '¥'}` : '',
			r.avail ? `Avail ${r.avail}` : '',
			`${r.source} ${r.page}`
		]
			.filter(Boolean)
			.join(' · ');
</script>

<Sheet bind:open {title}>
	<div class="space-y-3">
		<Input bind:value={q} placeholder="Search" aria-label="Search {title}" autofocus />
		{@render options?.()}
		{#if loading && !results.length}<p class="text-sm text-muted-foreground">Loading…</p>{/if}
		<ul class="divide-y" data-testid="picker-results">
			{#each results as r (r.id || r.name)}
				<li>
					<button
						type="button"
						class="w-full py-2 text-left hover:bg-accent disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:bg-transparent"
						disabled={!!r.unmet}
						onclick={() => {
							onpick(r);
							open = false;
						}}
					>
						<span class="block font-medium">{r.name}</span>
						<span class="block text-xs text-muted-foreground">{detail(r)}</span>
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
