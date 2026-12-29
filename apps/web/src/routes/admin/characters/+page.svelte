<script lang="ts">
	import { untrack } from 'svelte';
	import { Card, Input, Select, type FieldEvent } from '#lib/components/ui/index.ts';
	import { LiveSearch } from '#lib/components/live-search.svelte.ts';
	import { shortDateTime } from '#lib/format-date.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const search = new LiveSearch(untrack(() => data.search));
</script>

<svelte:head><title>All characters · Admin · Chummer Web</title></svelte:head>

<div class="space-y-4">
	<h1 class="text-2xl font-semibold">Characters</h1>
	<dl class="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="admin-stats">
		{#each [['Characters', data.stats.characters], ['In career', data.stats.career], ['Users', data.stats.users], ['Users with characters', data.stats.owners]] as [label, value] (label)}
			<Card class="p-3">
				<dt class="text-xs text-muted-foreground">{label}</dt>
				<dd class="text-xl font-semibold tabular-nums">{value}</dd>
			</Card>
		{/each}
	</dl>

	<form method="GET" class="flex flex-wrap gap-2" role="search">
		<Input
			name="q"
			type="search"
			placeholder="Search by name or metatype"
			bind:value={search.query}
			oninput={search.soon}
			aria-label="Search characters"
			class="min-w-40 flex-1"
		/>
		<Select
			name="owner"
			aria-label="Owner"
			value={data.ownerId}
			onchange={(e: FieldEvent<HTMLSelectElement>) => search.show('owner', e.currentTarget.value)}
		>
			<option value="">Every owner</option>
			{#each data.owners as o (o.id)}<option value={o.id}>{o.username}</option>{/each}
		</Select>
	</form>

	{#if data.spoilerFree}
		<p class="text-sm text-muted-foreground" data-testid="spoiler-free">
			NPCs that other GMs hide from their players are left out. You can change that on
			<a class="underline underline-offset-2" href="/account">your account</a>.
		</p>
	{/if}
	<ul class="divide-y rounded-xl border bg-card" data-testid="admin-characters">
		{#each data.characters as c (c.id)}
			<li>
				<a href="/characters/{c.id}" class="flex items-center gap-3 p-3 hover:bg-muted/50">
					<div class="min-w-0 flex-1">
						<p class="truncate font-medium">{c.name}</p>
						<p class="truncate text-sm text-muted-foreground">
							{c.ownerName ?? 'Unknown owner'} · {c.rulesetName ?? 'No ruleset'} · {c.career
								? 'Career'
								: 'Creation'}
						</p>
					</div>
					<span class="shrink-0 text-xs text-muted-foreground">{shortDateTime(c.updatedAt)}</span>
				</a>
			</li>
		{:else}
			<li class="p-4 text-sm text-muted-foreground">No characters match.</li>
		{/each}
	</ul>
</div>
