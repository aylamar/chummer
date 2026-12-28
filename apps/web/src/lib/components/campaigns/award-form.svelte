<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!--
	Giving karma and nuyen to several characters at once. What is typed for everyone fills each
	character's own amounts, which can then be changed one by one.
-->
<script lang="ts">
	import { SvelteMap, SvelteSet } from 'svelte/reactivity';
	import { enhance } from '$app/forms';
	import { keepPage, NOT_SAVED } from '#lib/components/keep-page.ts';
	import { Alert, Button, Field, Input } from '#lib/components/ui/index.ts';

	type Kind = 'karma' | 'nuyen';
	let {
		characters,
		ondone
	}: {
		/** Those out of creation. */
		characters: { id: string; name: string; player: string | null }[];
		ondone: () => void;
	} = $props();
	let reason = $state('');
	let all = $state<Record<Kind, string | number | null>>({ karma: '', nuyen: '' });
	/** Amounts changed for one character, by id and kind. */
	const own = new SvelteMap<string, string>();
	const leftOut = new SvelteSet<string>();
	let busy = $state(false);
	let problem = $state('');
	const kinds: { kind: Kind; label: string; unit: string; step: string; max: number }[] = [
		{ kind: 'karma', label: 'Karma', unit: 'karma', step: '1', max: 1000 },
		{ kind: 'nuyen', label: 'Nuyen', unit: '¥', step: 'any', max: 100_000_000 }
	];
	const save = keepPage({
		start: () => {
			busy = true;
			problem = '';
		},
		onerror: () => (problem = NOT_SAVED),
		failed: (message) => (problem = message),
		done: () => ondone(),
		end: () => (busy = false),
		reset: false
	});
</script>

<form method="POST" action="?/award" class="space-y-4 text-sm" use:enhance={save}>
	{#if problem}<Alert>{problem}</Alert>{/if}
	<Field
		label="What for"
		name="reason"
		bind:value={reason}
		maxlength={200}
		required
		placeholder="Extraction at the docks"
		hint="Shows in each character's log, with today's date in the campaign."
	/>
	<fieldset>
		<legend class="mb-1.5 font-medium">For everyone</legend>
		<div class="grid grid-cols-2 gap-3">
			{#each kinds as k (k.kind)}
				<Field
					label={k.label}
					name="all-{k.kind}"
					type="number"
					min="0"
					max={k.max}
					step={k.step}
					bind:value={all[k.kind]}
				/>
			{/each}
		</div>
	</fieldset>
	<fieldset>
		<legend class="font-medium">For each character</legend>
		<p class="mb-1.5 text-xs text-muted-foreground">
			Change an amount to give someone more or less. Untick whoever gets nothing.
		</p>
		<ul class="divide-y rounded-xl border bg-card" data-testid="award-list">
			{#each characters as c (c.id)}
				{@const out = leftOut.has(c.id)}
				<li class="flex flex-wrap items-center gap-x-3 gap-y-2 p-3">
					<label class="flex flex-1 basis-full items-center gap-2 sm:basis-32">
						<input
							type="checkbox"
							name="give"
							value={c.id}
							class="size-4 shrink-0"
							checked={!out}
							onchange={(e) => (e.currentTarget.checked ? leftOut.delete(c.id) : leftOut.add(c.id))}
						/>
						<span class="min-w-0">
							<span class="block font-medium wrap-anywhere">{c.name}</span>
							{#if c.player}
								<span class="block text-xs text-muted-foreground">{c.player}</span>
							{/if}
						</span>
					</label>
					{#each kinds as k (k.kind)}
						{@const key = `${k.kind}:${c.id}`}
						<span class="flex items-center gap-1.5">
							<Input
								type="number"
								name={key}
								min="0"
								max={k.max}
								step={k.step}
								class={k.kind === 'karma' ? 'w-20' : 'w-28'}
								aria-label="{k.label} for {c.name}"
								disabled={out}
								value={own.get(key) ?? all[k.kind] ?? ''}
								oninput={(e: Event) => own.set(key, (e.currentTarget as HTMLInputElement).value)}
							/>
							<span class="text-xs text-muted-foreground" aria-hidden="true">{k.unit}</span>
						</span>
					{/each}
				</li>
			{/each}
		</ul>
	</fieldset>
	<Button type="submit" disabled={busy || leftOut.size >= characters.length}>Give</Button>
</form>
