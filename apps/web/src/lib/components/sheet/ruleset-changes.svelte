<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- What changing a character's ruleset would change. -->
<script lang="ts">
	import { Alert, Card } from '#lib/components/ui/index.ts';
	import { kindLabel } from '#lib/item-kinds.ts';
	import type { NumberChange, RulesetPreview } from '#lib/server/change-ruleset.ts';

	let { preview: p, current }: { preview: RulesetPreview; current: string | null } = $props();
	const fmt = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });
	const items = (n: number) => `${n} item${n === 1 ? '' : 's'}`;
	const same = $derived(
		!p.settings && !p.unmatched.length && !p.found.length && !p.offBooks.length
			? !p.totals.length && !p.pools.length && !p.problems.length && !p.blocking.length
			: false
	);
</script>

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
			<p class="text-muted-foreground">{current} has no rules data for these.</p>
			<ul class="mt-1 list-disc pl-5">
				{#each p.found as u, i (i)}<li>{kindLabel(u.kind)}: {u.name}</li>{/each}
			</ul>
		</div>
	{/if}
	{#if p.unmatched.length}
		<div>
			<p class="font-medium">Not in {p.ruleset.name} ({p.unmatched.length})</p>
			<p class="text-muted-foreground">These stay on the character with the rules they have now.</p>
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
	<p class="text-muted-foreground">Items keep the price they were bought for.</p>
</Card>
