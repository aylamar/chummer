<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- Change a character's ruleset: pick one, see what it changes, then confirm. -->
<script lang="ts">
	import { enhance } from '$app/forms';
	import { Alert, Button, Card } from '#lib/components/ui/index.ts';
	import RulesetChanges from '#lib/components/sheet/ruleset-changes.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const c = $derived(data.character);
	const p = $derived(data.preview);
	let saving = $state(false);
</script>

<svelte:head><title>Change ruleset · {c.name} · Chummer Web</title></svelte:head>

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

	{#if data.lock}
		<Alert variant="info">
			{data.lock.campaign} only allows the ruleset {data.lock.ruleset}. To use another one, take the
			character out of the campaign first.
		</Alert>
	{/if}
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
	{:else if !data.lock}
		<Alert variant="info">There is no other ruleset. An admin can add one under Rules data.</Alert>
	{/if}

	{#if p}
		<section class="space-y-3" data-testid="ruleset-preview">
			<h2 class="text-lg font-semibold">Changing to {p.ruleset.name}</h2>
			<RulesetChanges preview={p} current={data.current} />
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
