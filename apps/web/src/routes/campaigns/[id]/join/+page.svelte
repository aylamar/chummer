<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<script lang="ts">
	import { enhance } from '$app/forms';
	import RulesetChanges from '#lib/components/sheet/ruleset-changes.svelte';
	import { Alert, Button, Card } from '#lib/components/ui/index.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const c = $derived(data.campaign);
	const x = $derived(data.character);
	let saving = $state(false);
</script>

<svelte:head><title>Join {c.name} · Chummer Web</title></svelte:head>

<div class="mx-auto max-w-2xl space-y-6">
	<div>
		<a href="/campaigns" class="text-sm text-muted-foreground hover:underline">← Campaigns</a>
		<h1 class="mt-1 text-2xl font-semibold wrap-anywhere">Join {c.name}</h1>
		<p class="text-sm text-muted-foreground">
			{#if c.isGm}You are the GM{:else if c.gmName}GM {c.gmName}{/if}
			{#if c.ruleset}· Locked to {c.ruleset.name}{/if}
		</p>
		{#if c.description}<p class="mt-3 wrap-anywhere whitespace-pre-line">{c.description}</p>{/if}
	</div>

	{#if form?.message}<Alert>{form.message}</Alert>{/if}

	{#if !data.characters.length}
		<Alert variant="info">
			You have no character that is free to join. <a class="underline" href="/characters">
				Import or build one
			</a> first, then open this page again.
		</Alert>
	{:else}
		<Card>
			<form method="GET" class="flex flex-wrap items-end gap-2">
				{#if data.invite}<input type="hidden" name="invite" value={data.invite} />{/if}
				<label class="block min-w-0 flex-1 basis-56 space-y-1.5 text-sm font-medium">
					<span>Character</span>
					<select
						name="character"
						class="block h-10 w-full rounded-md border bg-background px-3 text-sm"
						value={x?.id ?? data.characters[0].id}
					>
						{#each data.characters as o (o.id)}
							<option value={o.id}>{o.name} ({o.metatype})</option>
						{/each}
					</select>
				</label>
				<Button type="submit" variant={x ? 'outline' : 'default'}>Continue</Button>
			</form>
		</Card>
	{/if}

	{#if data.problem}<Alert>{data.problem}</Alert>{/if}
	{#if x && !data.problem}
		<section class="space-y-3" data-testid="join-confirm">
			<h2 class="text-lg font-semibold">Before {x.name} joins</h2>
			{#if !c.isGm}
				<Alert variant="info">
					The GM can see and change everything on this character, including your private notes. The
					other players see its name, metatype and portrait. You can take it out at any time.
				</Alert>
			{/if}
			{#if data.preview && c.ruleset}
				<Alert variant="info">
					<span class="font-medium">The ruleset will change.</span>
					This campaign only allows {c.ruleset.name}, and {x.name} uses {x.ruleset ??
						'a ruleset that was deleted'}. Joining switches it. This is what changes:
				</Alert>
				<RulesetChanges preview={data.preview} current={x.ruleset} />
			{/if}
			{#if !data.direct}
				<p class="text-sm text-muted-foreground">
					The GM has to let you in{data.preview ? ', and the ruleset changes only then' : ''}.
				</p>
			{/if}
			<form
				method="POST"
				class="flex flex-wrap gap-2"
				use:enhance={() => {
					saving = true;
					return async ({ update }) => {
						await update({ reset: false });
						saving = false;
					};
				}}
			>
				<input type="hidden" name="characterId" value={x.id} />
				<input type="hidden" name="version" value={x.version} />
				<input type="hidden" name="invite" value={data.invite} />
				{#if data.preview}
					<input type="hidden" name="rulesetId" value={data.preview.ruleset.id} />
				{/if}
				<Button type="submit" disabled={saving}>
					{data.direct ? 'Join' : 'Ask to join'}{data.preview ? ' and switch ruleset' : ''}
				</Button>
				<Button variant="ghost" href="/campaigns">Cancel</Button>
			</form>
		</section>
	{/if}
</div>
