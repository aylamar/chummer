<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!--
	The people the campaign's characters may know. The GM describes each once; players read them here
	and put them on their own sheets.
-->
<script lang="ts">
	import { onMount } from 'svelte';
	import { enhance } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import EyeOffIcon from '@lucide/svelte/icons/eye-off';
	import PencilIcon from '@lucide/svelte/icons/pencil';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import CampaignNav from '#lib/components/campaigns/campaign-nav.svelte';
	import ContactForm from '#lib/components/campaigns/contact-form.svelte';
	import GiveContact from '#lib/components/campaigns/give-contact.svelte';
	import { FormState } from '#lib/components/form-state.svelte.ts';
	import { watchChanges } from '#lib/components/live.ts';
	import { matches } from '#lib/components/search.ts';
	import { Alert, Button, FilterBar, Sheet, confirmFirst } from '#lib/components/ui/index.ts';
	import type { CampaignContact } from '#lib/server/campaign-contacts.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const c = $derived(data.campaign);
	onMount(() =>
		watchChanges({
			url: () => `/api/campaigns/${c.id}/contacts`,
			shown: () => c.stamp,
			refresh: refreshAll
		})
	);
	let query = $state('');
	const shown = $derived(
		c.contacts.filter((x) => matches(query, x.name, x.role, x.location, x.about))
	);
	/** The contact whose details are open. It follows changes, and closes if it goes away. */
	let openedId = $state('');
	const opened = $derived(c.contacts.find((x) => x.id === openedId));
	/** Its form is open, or that of a new one. */
	let editing = $state(false);
	let adding = $state(false);
	const without = $derived(
		c.characters.filter((x) => !opened?.on.some((holder) => holder.id === x.id))
	);
	const close = () => {
		openedId = '';
		editing = adding = false;
	};
	const deleting = new FormState({ done: close });
	const summary = (x: CampaignContact) =>
		[x.role, x.location, x.group && 'Group', `Connection ${x.connection}`]
			.filter(Boolean)
			.join(' · ');
	const holders = (x: CampaignContact) =>
		x.on.map((h) => `${h.name} (Loyalty ${h.loyalty})`).join(', ');
</script>

<svelte:head><title>Contacts · {c.name} · Chummer Web</title></svelte:head>

<div class="space-y-4">
	<div>
		<a href="/campaigns/{c.id}" class="text-sm text-muted-foreground hover:underline">
			← {c.name}
		</a>
		<div class="mt-1 flex items-center justify-between gap-3">
			<h1 class="text-2xl font-semibold">Contacts</h1>
			{#if c.edits}
				<Button size="sm" type="button" onclick={() => (adding = true)}>
					<PlusIcon class="size-4" /> Add contact
				</Button>
			{/if}
		</div>
	</div>
	<CampaignNav id={c.id} manages={c.manages} />
	<div class="max-w-3xl space-y-4">
		{#if data.from}
			<p class="text-sm">
				Choose a contact to add it to {data.from.name}.
				<a class="underline underline-offset-2" href="/characters/{data.from.id}?tab=contacts">
					Back to the sheet
				</a>
			</p>
		{/if}
		<p class="text-sm text-muted-foreground">
			{#if c.edits}
				What you change here also changes on the sheets of the characters who have the contact.
			{:else}
				The GM keeps these up to date. Add one to your sheet and it stays up to date there too.
			{/if}
		</p>
		{#if c.manages && !c.edits}
			<p class="text-sm text-muted-foreground" data-testid="spoiler-free">
				You are not the GM, so the contacts that players do not see are left out. As an admin you
				can change that on <a class="underline underline-offset-2" href="/account">your account</a>.
			</p>
		{/if}
		{#if c.contacts.length > 8}<FilterBar bind:query label="Search contacts" />{/if}
		<ul class="divide-y rounded-xl border bg-card" data-testid="campaign-contacts">
			{#each shown as x (x.id)}
				<li>
					<button
						type="button"
						class="w-full space-y-0.5 p-3 text-left hover:bg-accent"
						onclick={() => (openedId = x.id)}
					>
						<span class="block font-medium wrap-anywhere">{x.name}</span>
						<span class="block text-sm wrap-anywhere text-muted-foreground">{summary(x)}</span>
						{#if x.about}<span class="line-clamp-2 text-sm wrap-anywhere">{x.about}</span>{/if}
						{#if !x.shown}
							<span class="flex items-center gap-1 text-xs text-muted-foreground">
								<EyeOffIcon class="size-3.5 shrink-0" aria-hidden="true" /> Not shown to every player
							</span>
						{/if}
						{#if x.on.length}
							<span class="block text-xs wrap-anywhere text-muted-foreground">
								Known to {holders(x)}
							</span>
						{/if}
					</button>
				</li>
			{:else}
				<li class="p-4 text-sm text-muted-foreground">
					{#if c.contacts.length}No contact matches the search.
					{:else if c.edits}No contacts yet. Add the fixers, street docs and others your players
						know.
					{:else}The GM has not added any contacts yet.{/if}
				</li>
			{/each}
		</ul>
	</div>
</div>

<Sheet
	open={adding || !!opened}
	onOpenChange={(o) => !o && close()}
	title={adding ? 'New contact' : editing ? 'Change contact' : (opened?.name ?? '')}
	description={!adding && !editing && opened ? summary(opened) : undefined}
>
	{#if adding}
		<ContactForm ondone={close} />
	{:else if opened && editing}
		<ContactForm contact={opened} ondone={() => (editing = false)} />
	{:else if opened}
		<div class="space-y-4 text-sm">
			{#if form && 'done' in form}<Alert variant="success">{form.done}</Alert>{/if}
			<p class="wrap-anywhere whitespace-pre-line" data-testid="about">
				{opened.about || 'No further details.'}
			</p>
			{#if opened.gmNotes}
				<div>
					<h3 class="font-medium">Your notes</h3>
					<p class="wrap-anywhere whitespace-pre-line text-muted-foreground">{opened.gmNotes}</p>
				</div>
			{/if}
			{#if !opened.shown}
				<p class="flex items-start gap-1.5 text-muted-foreground">
					<EyeOffIcon class="mt-0.5 size-4 shrink-0" />
					Only players who have this contact on a sheet see it.
				</p>
			{/if}
			{#if opened.on.length}
				<div>
					<h3 class="font-medium">On the sheet of</h3>
					<ul data-testid="holders">
						{#each opened.on as x (x.id)}
							<li class="flex justify-between gap-3 py-1">
								<a
									class="min-w-0 wrap-anywhere underline underline-offset-2"
									href="/characters/{x.id}?tab=contacts"
								>
									{x.name}
								</a>
								<span class="shrink-0 text-muted-foreground">Loyalty {x.loyalty}</span>
							</li>
						{/each}
					</ul>
				</div>
			{/if}
			{#if without.length}
				{#key opened.id}
					<GiveContact contactId={opened.id} characters={without} picked={data.from?.id} />
				{/key}
			{/if}
			{#if c.edits}
				{#if deleting.problem}<Alert>{deleting.problem}</Alert>{/if}
				<div class="flex flex-wrap gap-2 border-t pt-4">
					<Button size="sm" variant="outline" type="button" onclick={() => (editing = true)}>
						<PencilIcon class="size-4" /> Change contact
					</Button>
					<form method="POST" action="?/delete" use:enhance={deleting.submit}>
						<input type="hidden" name="id" value={opened.id} />
						<Button
							size="sm"
							variant="destructive"
							type="submit"
							disabled={deleting.busy}
							{...confirmFirst({
								title: `Delete ${opened.name}?`,
								text: 'Characters who have the contact keep it, but it no longer follows the campaign.',
								action: 'Delete contact'
							})}
						>
							Delete contact
						</Button>
					</form>
				</div>
			{/if}
		</div>
	{/if}
</Sheet>
