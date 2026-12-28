<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- Change a character's ruleset: pick one, see what it changes, then confirm. -->
<script lang="ts">
	import { enhance } from '$app/forms';
	import { Alert, Button, Card } from '#lib/components/ui/index.ts';
	import { kindLabel } from '#lib/item-kinds.ts';
	import type { NumberChange } from '#lib/server/change-ruleset.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const c = $derived(data.character);
	const p = $derived(data.preview);
	const fmt = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });
	const items = (n: number) => `${n} item${n === 1 ? '' : 's'}`;
	const same = $derived(
		p && !p.settings && !p.unmatched.length && !p.found.length && !p.offBooks.length
			? !p.totals.length && !p.pools.length && !p.problems.length && !p.blocking.length
			: false
	);
	let saving = $state(false);
</script>

<svelte:head><title>Change ruleset · {c.name} · Chummer Web</title></svelte:head>

{#snippet table(rows: NumberChange[], heading: string)}
	<table class="w-full text-left">
		<thead class="text-muted-foreground">
			<tr>
				<th class="py-1 pr-3 font-medium">{heading}</th>
				<th class="py-1 pr-3 text-right font-medium">Now</th>
				<th class="py-1 text-right font-medium">After</th>
			</tr>
		</thead>
		<tbody>
			{#each rows as r (r.label)}
				<tr class="border-t">
					<td class="py-1 pr-3">{r.label}</td>
					<td class="py-1 pr-3 text-right tabular-nums">{fmt(r.from)}</td>
					<td class="py-1 text-right font-medium tabular-nums">{fmt(r.to)}</td>
				</tr>
			{/each}
		</tbody>
	</table>
{/snippet}

<div class="mx-auto max-w-2xl space-y-6">
	<div>
		<a href="/characters/{c.id}" class="text-sm text-muted-foreground hover:underline">
			← {c.name}
		</a>
		<h1 class="mt-1 text-2xl font-semibold">Change ruleset</h1>
		<p class="mt-1 text-muted-foreground">
			{#if data.current}
				{c.name} uses <span class="font-medium text-foreground">{data.current}</span>.
			{:else}
				The ruleset {c.name} used was deleted.
			{/if}
			Your edits, karma and nuyen logs, notes and portraits stay as they are.
		</p>
	</div>

	{#if form?.message}<Alert>{form.message}</Alert>{/if}
	{#if data.problem}<Alert>{data.problem}</Alert>{/if}

	{#if data.others.length}
		<Card>
			<form method="GET" class="flex flex-wrap items-end gap-2">
				<label class="block min-w-0 flex-1 basis-56 space-y-1.5 text-sm font-medium">
					<span>New ruleset</span>
					<select
						name="to"
						class="block h-10 w-full rounded-md border bg-background px-3 text-sm"
						value={p ? data.picked : data.others[0].id}
					>
						{#each data.others as r (r.id)}<option value={r.id}>{r.name}</option>{/each}
					</select>
				</label>
				<Button type="submit" variant={p ? 'outline' : 'default'}>See what changes</Button>
			</form>
		</Card>
	{:else}
		<Alert variant="info">There is no other ruleset. An admin can add one under Rules data.</Alert>
	{/if}

	{#if p}
		<section class="space-y-3" data-testid="ruleset-preview">
			<h2 class="text-lg font-semibold">Changing to {p.ruleset.name}</h2>
			{#if p.blocking.length}
				<Alert>
					<p class="font-medium">Fix these after the change, or other edits will not save:</p>
					<ul class="mt-1 list-disc pl-5">
						{#each p.blocking as x (x)}<li>{x}</li>{/each}
					</ul>
				</Alert>
			{/if}
			<Card class="space-y-4 text-sm">
				{#if same}<p>Nothing on the sheet changes.</p>{/if}
				{#if p.settings}
					<p>
						<span class="font-medium">Gameplay settings:</span>
						{p.settings.to} instead of {p.settings.from}
					</p>
				{/if}
				{#if p.totals.length}{@render table(p.totals, 'Total')}{/if}
				{#if p.pools.length}
					<details>
						<summary class="cursor-pointer font-medium">
							{p.pools.length} skill dice pool{p.pools.length === 1 ? '' : 's'} change
						</summary>
						{@render table(p.pools, 'Skill')}
					</details>
				{/if}
				{#if p.found.length}
					<div>
						<p class="font-medium">Now in the ruleset ({p.found.length})</p>
						<p class="text-muted-foreground">{data.current} has no rules data for these.</p>
						<ul class="mt-1 list-disc pl-5">
							{#each p.found as u, i (i)}<li>{kindLabel(u.kind)}: {u.name}</li>{/each}
						</ul>
					</div>
				{/if}
				{#if p.unmatched.length}
					<div>
						<p class="font-medium">Not in {p.ruleset.name} ({p.unmatched.length})</p>
						<p class="text-muted-foreground">
							These stay on the character with the rules they have now.
						</p>
						<ul class="mt-1 list-disc pl-5">
							{#each p.unmatched as u, i (i)}
								<li>{kindLabel(u.kind)}: {u.name}{u.source ? ` (${u.source})` : ''}</li>
							{/each}
						</ul>
					</div>
				{/if}
				{#if p.offBooks.length}
					<div>
						<p class="font-medium">From books {p.ruleset.name} does not allow</p>
						<p class="text-muted-foreground">These stay on the character and keep working.</p>
						<ul class="mt-1 list-disc pl-5">
							{#each p.offBooks as b (b.book)}
								<li>{b.book} ({items(b.items.length)}): {b.items.join(', ')}</li>
							{/each}
						</ul>
					</div>
				{/if}
				{#if p.problems.length}
					<div>
						<p class="font-medium">New in the build check</p>
						<ul class="mt-1 list-disc pl-5">
							{#each p.problems as x (x)}<li>{x}</li>{/each}
						</ul>
					</div>
				{/if}
				<p class="text-muted-foreground">
					Items keep the price they were bought for. You can change the ruleset back at any time.
				</p>
			</Card>
			<form
				method="POST"
				class="flex flex-wrap gap-2"
				use:enhance={() => {
					saving = true;
					return async ({ update }) => {
						await update();
						saving = false;
					};
				}}
			>
				<input type="hidden" name="rulesetId" value={p.ruleset.id} />
				<input type="hidden" name="version" value={c.version} />
				<Button type="submit" disabled={saving}>Change to {p.ruleset.name}</Button>
				<Button variant="ghost" href="/characters/{c.id}">Cancel</Button>
			</form>
		</section>
	{/if}
</div>
