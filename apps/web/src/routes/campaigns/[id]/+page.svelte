<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- A campaign: its characters, and for the GM the requests, invite link and settings. -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { enhance } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import CampaignForm from '#lib/components/campaigns/campaign-form.svelte';
	import TurnOrder from '#lib/components/campaigns/turn-order.svelte';
	import { Alert, Button, Card, Sheet, confirmFirst } from '#lib/components/ui/index.ts';
	import { longDate } from '#lib/campaign-dates.ts';
	import { keepPage, NOT_SAVED } from '#lib/components/keep-page.ts';
	import { watchChanges } from '#lib/components/live.ts';
	import type { CampaignCharacter } from '#lib/server/campaigns.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const c = $derived(data.campaign);
	const members = $derived(c.characters.filter((x) => !x.pending));
	const waiting = $derived(c.characters.filter((x) => x.pending));
	onMount(() =>
		watchChanges({
			url: () => `/api/campaigns/${c.id}/page`,
			shown: () => data.stamp,
			refresh: refreshAll
		})
	);
	let settings = $state(false);
	/** The link that was copied. A new link is not. */
	let copied = $state<string | null>(null);
	let problem = $state('');
	const save = keepPage({ start: () => (problem = ''), onerror: () => (problem = NOT_SAVED) });
	async function copy() {
		const url = data.inviteUrl ?? '';
		await navigator.clipboard?.writeText(url);
		copied = url;
	}
</script>

<svelte:head><title>{c.name} · Chummer Web</title></svelte:head>

{#snippet face(x: { id: string; name: string; portrait: boolean })}
	{#if x.portrait}
		<img
			src="/campaigns/{c.id}/portraits/{x.id}"
			alt=""
			class="size-10 shrink-0 rounded-md border object-cover"
			loading="lazy"
		/>
	{:else}
		<span
			class="grid size-10 shrink-0 place-items-center rounded-md border bg-muted font-semibold text-muted-foreground"
			aria-hidden="true"
		>
			{[...x.name][0]?.toUpperCase() ?? '?'}
		</span>
	{/if}
{/snippet}

{#snippet who(x: CampaignCharacter)}
	{@render face(x)}
	<span class="min-w-0 flex-1">
		{#if (c.manages && !x.pending) || x.mine}
			<a class="block truncate font-medium hover:underline" href="/characters/{x.id}">{x.name}</a>
		{:else}
			<span class="block truncate font-medium">{x.name}</span>
		{/if}
		<span class="block truncate text-sm text-muted-foreground">
			{x.metatype}{#if x.player}&nbsp;· {x.player}{/if}
		</span>
	</span>
{/snippet}

<div class="mx-auto max-w-3xl space-y-6">
	<div>
		<a href="/campaigns" class="text-sm text-muted-foreground hover:underline">← Campaigns</a>
		<div class="mt-1 flex items-start justify-between gap-3">
			<h1 class="min-w-0 text-2xl font-semibold wrap-anywhere">{c.name}</h1>
			{#if c.manages}
				<div class="flex shrink-0 flex-wrap justify-end gap-2">
					<Button href="/campaigns/{c.id}/gm">GM screen</Button>
					<Button variant="outline" onclick={() => (settings = true)}>Settings</Button>
				</div>
			{/if}
		</div>
		<p class="text-sm text-muted-foreground">
			{c.visibility === 'public' ? 'Public' : 'Private'}
			{#if c.isGm}· You are the GM{:else if c.gmName}· GM {c.gmName}{/if}
			{#if c.ruleset}· Locked to {c.ruleset.name}{/if}
		</p>
	</div>
	{#if problem || form?.message}<Alert>{problem || form?.message}</Alert>{/if}
	{#if !problem && form && 'done' in form}<Alert variant="success">{form.done}</Alert>{/if}
	{#if c.description}<p class="wrap-anywhere whitespace-pre-line">{c.description}</p>{/if}

	{#if data.turns}
		<TurnOrder
			campaignId={c.id}
			turns={data.turns}
			note={c.isGm ? 'This is what the players see. Run the fight on the GM screen.' : undefined}
		/>
	{/if}

	{#if c.today}
		<Card class="flex flex-wrap items-center justify-between gap-3">
			<div>
				<p class="text-xs text-muted-foreground">Today in the campaign</p>
				<p class="font-semibold" data-testid="campaign-date">{longDate(c.today)}</p>
			</div>
			<Button size="sm" variant="outline" href="/campaigns/{c.id}/calendar">
				Calendar and notes
			</Button>
		</Card>
	{/if}

	{#each data.waiting as x (x.id)}
		<Alert variant="info">
			<a class="underline underline-offset-2" href="/characters/{x.id}">{x.name}</a> has something to
			confirm since time passed.
		</Alert>
	{/each}

	{#if waiting.length}
		<section class="space-y-2" data-testid="requests" aria-labelledby="requests-heading">
			<h2 id="requests-heading" class="font-semibold">Waiting to join</h2>
			<ul class="divide-y rounded-xl border bg-card">
				{#each waiting as x (x.id)}
					<li class="flex flex-wrap items-center gap-3 p-3">
						{@render who(x)}
						<div class="flex gap-2">
							{#if c.manages}
								<form method="POST" action="?/approve" use:enhance={save}>
									<input type="hidden" name="characterId" value={x.id} />
									<Button size="sm" type="submit" aria-label="Let {x.name} in">Let in</Button>
								</form>
							{/if}
							<form method="POST" action="?/remove" use:enhance={save}>
								<input type="hidden" name="characterId" value={x.id} />
								<Button
									size="sm"
									variant="outline"
									type="submit"
									aria-label="{x.mine ? 'Withdraw' : 'Decline'} {x.name}"
								>
									{x.mine ? 'Withdraw' : 'Decline'}
								</Button>
							</form>
						</div>
					</li>
				{/each}
			</ul>
		</section>
	{/if}

	{#if c.manages || c.plays}
		<section class="space-y-2" data-testid="members" aria-labelledby="members-heading">
			<div class="flex items-center justify-between gap-3">
				<h2 id="members-heading" class="font-semibold">Characters</h2>
				{#if c.manages || c.visibility === 'public'}
					<Button size="sm" variant="outline" href="/campaigns/{c.id}/join">
						Add your character
					</Button>
				{/if}
			</div>
			<ul class="divide-y rounded-xl border bg-card">
				{#each members as x (x.id)}
					<li class="p-3">
						<div class="flex items-center gap-3">
							{@render who(x)}
							{#if c.manages || x.mine}
								<form method="POST" action="?/remove" use:enhance={save}>
									<input type="hidden" name="characterId" value={x.id} />
									<Button
										size="sm"
										variant="ghost"
										type="submit"
										aria-label="{x.mine ? 'Leave with' : 'Remove'} {x.name}"
										{...confirmFirst({
											title: x.mine
												? `Take ${x.name} out of ${c.name}?`
												: `Remove ${x.name} from ${c.name}?`,
											text: `${x.mine ? 'The GM' : 'You'} can no longer open the sheet, and training that is not finished is lost.`,
											action: x.mine ? 'Leave' : 'Remove'
										})}
									>
										{x.mine ? 'Leave' : 'Remove'}
									</Button>
								</form>
							{/if}
						</div>
						{#if x.otherRuleset && c.ruleset}
							<p class="mt-2 text-sm">
								Not on {c.ruleset.name} yet.
								<a class="underline" href="/characters/{x.id}/ruleset?to={c.ruleset.id}">
									See what changes
								</a>
							</p>
						{/if}
					</li>
				{:else}
					<li class="p-4 text-sm text-muted-foreground">
						No characters yet. Send your players the invite link.
					</li>
				{/each}
			</ul>
		</section>
		{#if c.npcs.length}
			<section class="space-y-2" data-testid="npcs" aria-labelledby="npcs-heading">
				<h2 id="npcs-heading" class="font-semibold">NPCs</h2>
				<ul class="divide-y rounded-xl border bg-card">
					{#each c.npcs as x (x.id)}
						<li class="flex items-center gap-3 p-3">
							{@render face(x)}
							<span class="min-w-0 flex-1 truncate font-medium">{x.name}</span>
						</li>
					{/each}
				</ul>
				{#if c.manages}
					<p class="text-xs text-muted-foreground">
						Players see these. All NPCs are on the GM screen.
					</p>
				{/if}
			</section>
		{/if}
	{:else if !waiting.length}
		<Button href="/campaigns/{c.id}/join">Ask to join</Button>
	{:else}
		<p class="text-sm text-muted-foreground">The GM has to let you in.</p>
	{/if}

	{#if data.inviteUrl}
		<section class="space-y-2" aria-labelledby="invite-heading">
			<h2 id="invite-heading" class="font-semibold">Invite link</h2>
			<Card class="space-y-3 text-sm">
				<p class="text-muted-foreground">
					Anyone with this link and an account on this server can join without asking.
				</p>
				<div class="flex flex-wrap items-center gap-2">
					<code class="min-w-0 flex-1 basis-60 truncate" data-testid="invite-url">
						{data.inviteUrl}
					</code>
					<Button size="sm" variant="outline" onclick={copy}>
						{copied === data.inviteUrl ? 'Copied' : 'Copy'}
					</Button>
					<form method="POST" action="?/resetLink" use:enhance={save}>
						<Button
							size="sm"
							variant="ghost"
							type="submit"
							{...confirmFirst({
								title: 'Make a new link?',
								text: 'The old one stops working.',
								action: 'Make a new link'
							})}
						>
							New link
						</Button>
					</form>
				</div>
			</Card>
		</section>
	{/if}
</div>

{#if c.manages}
	<Sheet bind:open={settings} title="Campaign settings">
		<div class="space-y-6">
			{#if form && 'done' in form}<Alert variant="success">{form.done}</Alert>{/if}
			<CampaignForm
				action="?/update"
				submit="Save settings"
				rulesets={data.rulesets}
				values={{
					name: c.name,
					description: c.description,
					visibility: c.visibility,
					rulesetId: c.ruleset?.id ?? '',
					startDate: c.startDate ?? '',
					training: c.training ?? 'one'
				}}
				message={form?.message}
			/>
			<form method="POST" action="?/delete" use:enhance>
				<Button
					type="submit"
					variant="destructive"
					{...confirmFirst({
						title: `Delete ${c.name}?`,
						text: "Its characters stay with their players, and its NPCs move to the GM's characters.",
						action: 'Delete campaign'
					})}
				>
					Delete campaign
				</Button>
			</form>
		</div>
	</Sheet>
{/if}
