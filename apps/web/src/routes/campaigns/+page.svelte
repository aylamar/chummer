<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<script lang="ts">
	import { Button } from '#lib/components/ui/index.ts';
	import type { CampaignSummary } from '#lib/server/campaigns.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const characters = (n: number) => `${n} character${n === 1 ? '' : 's'}`;
</script>

<svelte:head><title>Campaigns · Chummer Web</title></svelte:head>

{#snippet list(heading: string, campaigns: CampaignSummary[], empty: string, id: string)}
	<section class="space-y-2" data-testid={id} aria-labelledby="{id}-heading">
		<h2 id="{id}-heading" class="font-semibold">{heading}</h2>
		<ul class="divide-y rounded-xl border bg-card">
			{#each campaigns as c (c.id)}
				<li>
					<a href="/campaigns/{c.id}" class="flex items-center gap-3 p-3 hover:bg-muted/50">
						<span class="min-w-0 flex-1">
							<span class="block truncate font-medium">{c.name}</span>
							<span class="block text-sm text-muted-foreground">
								{c.visibility === 'public' ? 'Public' : 'Private'} · {characters(c.characters)}
								{#if id !== 'running' && c.gmName}· GM {c.gmName}{/if}
								{#if c.ruleset}· {c.ruleset}{/if}
							</span>
							{#if c.mine.length}
								<span class="block truncate text-sm">
									{c.mine.map((m) => (m.pending ? `${m.name} (waiting)` : m.name)).join(', ')}
								</span>
							{/if}
						</span>
						{#if c.requests}
							<span
								class="shrink-0 rounded-full bg-primary px-2 py-0.5 text-xs text-primary-foreground"
							>
								{c.requests} waiting
							</span>
						{/if}
					</a>
				</li>
			{:else}
				<li class="p-4 text-sm text-muted-foreground">{empty}</li>
			{/each}
		</ul>
	</section>
{/snippet}

<div class="mx-auto max-w-3xl space-y-6">
	<div class="flex items-center justify-between gap-3">
		<h1 class="text-2xl font-semibold">Campaigns</h1>
		<Button href="/campaigns/new">New campaign</Button>
	</div>
	{@render list(
		'You play in',
		data.playing,
		'None yet. Ask your GM for an invite link, or join a public campaign below.',
		'playing'
	)}
	{@render list('You run', data.running, 'None yet. Start a campaign to be its GM.', 'running')}
	{@render list('Public campaigns', data.open, 'There are no others to join right now.', 'open')}
	{#if data.others.length}
		{@render list('Other private campaigns (admins only)', data.others, '', 'others')}
	{/if}
</div>
