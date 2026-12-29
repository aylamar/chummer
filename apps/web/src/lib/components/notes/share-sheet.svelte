<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- Who a note or folder is shared with: everyone in a campaign, or one person at a time. -->
<script lang="ts">
	import { enhance } from '$app/forms';
	import { FormState } from '#lib/components/form-state.svelte.ts';
	import { Alert, Select, Sheet, type FieldEvent } from '#lib/components/ui/index.ts';
	import type { ShareLevel, ShareOptions } from '#lib/notes.ts';

	let {
		open = $bindable(),
		kind,
		id,
		name
	}: { open: boolean; kind: 'note' | 'folder'; id: string; name: string } = $props();

	let options = $state.raw<ShareOptions>();
	let problem = $state('');
	async function load() {
		try {
			const res = await fetch(`/api/notes/shares?kind=${kind}&id=${encodeURIComponent(id)}`);
			const answer = (await res.json()) as ShareOptions & { message?: string };
			if (res.ok) options = answer;
			else problem = answer.message ?? 'This could not be loaded.';
		} catch {
			problem = 'The server could not be reached. Try again.';
		}
	}
	$effect(() => {
		if (!open) return;
		problem = '';
		options = undefined;
		void load();
	});
	// After a refusal too: the page then shows how it still is.
	const sending = new FormState({ end: () => void load() });
</script>

{#snippet level(campaignId: string, userId: string, label: string, now: ShareLevel)}
	<form method="POST" action="/notes?/share" use:enhance={sending.submit}>
		<input type="hidden" name="kind" value={kind} />
		<input type="hidden" name="id" value={id} />
		<input type="hidden" name="campaignId" value={campaignId} />
		<input type="hidden" name="userId" value={userId} />
		<Select
			name="level"
			aria-label={label}
			value={now}
			onchange={(e: FieldEvent<HTMLSelectElement>) => e.currentTarget.form?.requestSubmit()}
		>
			<option value="none">Not shared</option>
			<option value="read">Can read</option>
			<option value="write">Can edit</option>
		</Select>
	</form>
{/snippet}

<Sheet
	bind:open
	title="Share {name}"
	description={kind === 'folder'
		? 'Everything in this folder is shared, folders and notes added later too. Those who can edit can add notes too, which are then yours.'
		: undefined}
>
	<div class="space-y-6" data-testid="share-options">
		{#if problem || sending.problem}<Alert>{problem || sending.problem}</Alert>{/if}
		{#if options}
			{#if options.folder}
				<Alert variant="info">
					The folder {options.folder} is shared, and this {kind} with it. What you pick here comes on
					top.
				</Alert>
			{/if}
			{#each options.campaigns as c (c.id)}
				<section>
					<h3 class="mb-1 font-semibold wrap-anywhere">{c.name}</h3>
					<ul class="divide-y">
						<li class="flex items-center gap-3 py-2">
							<p class="min-w-0 flex-1 text-sm font-medium">Everyone in the campaign</p>
							{@render level(c.id, '', `Everyone in ${c.name}`, c.everyone)}
						</li>
						{#each c.people as p (p.id)}
							<li class="flex items-center gap-3 py-2">
								<div class="min-w-0 flex-1 text-sm wrap-anywhere">
									<p class="font-medium">{p.name}</p>
									<p class="text-muted-foreground">
										{[...(p.gm ? ['GM'] : []), ...p.characters].join(', ')}
									</p>
								</div>
								{@render level(c.id, p.id, p.name, p.level)}
							</li>
						{/each}
					</ul>
				</section>
			{:else}
				<p class="text-sm text-muted-foreground">
					You can share with the people in your campaigns. You are not in one yet.
				</p>
			{/each}
			{#if options.campaigns.length}
				<p class="text-sm text-muted-foreground">
					Someone who leaves the campaign can no longer open it. Only you can move, delete or share
					it, or see its history.
				</p>
			{/if}
		{:else if !problem}
			<p class="text-sm text-muted-foreground">Loading…</p>
		{/if}
	</div>
</Sheet>
