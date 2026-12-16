<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import { gremlinsRating } from '@chummer/engine';
	import DiceRoller from '#lib/components/sheet/dice-roller.svelte';
	import { setDiceRoller } from '#lib/components/sheet/dice-context.ts';
	import SheetView from '#lib/components/sheet/sheet-view.svelte';
	import { Button, Card } from '#lib/components/ui/index.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const c = $derived(data.character);
	const s = $derived(data.sheet);
	const shareUrl = (token: string) => `${page.url.origin}/share/${token}`;
	let copied = $state('');
	let rolling = $state(false);
	let rollDice = $state(1);
	let rollLabel = $state('');
	const openRoller = (dice: number, label: string) => {
		rollDice = dice;
		rollLabel = label;
		rolling = true;
	};
	setDiceRoller(openRoller);
	async function copy(token: string) {
		await navigator.clipboard?.writeText(shareUrl(token));
		copied = token;
	}
</script>

<svelte:head><title>{c.name} · Chummer Web</title></svelte:head>

<div class="space-y-4">
	<div>
		<a href="/characters" class="text-sm text-muted-foreground hover:underline">← Characters</a>
		<h1 class="mt-1 text-2xl font-semibold" data-testid="character-name">{c.name}</h1>
		<p class="text-muted-foreground">
			{s.metatype}{s.metavariant ? ` (${s.metavariant})` : ''} · {c.career ? 'Career' : 'Creation'}
			· {c.buildMethod}
			{#if s.alias && s.alias !== c.name}· “{s.alias}”{/if}
		</p>
		<div class="mt-3 flex flex-wrap gap-2">
			{#if c.career && c.mine}
				<Button href="/characters/{c.id}/career">Karma, nuyen and advancement</Button>
			{/if}
			{#if !c.career && c.mine}
				<Button href="/characters/{c.id}/build">Continue building</Button>
			{/if}
			<Button
				variant="outline"
				href="/characters/{c.id}/export.chum5"
				download
				data-sveltekit-reload
			>
				Export .chum5
			</Button>
			<Button variant="outline" type="button" onclick={() => openRoller(rollDice, '')}>
				Roll dice
			</Button>
			{#if data.imported}
				<Button variant="outline" href="/characters/{c.id}/import">
					Import report{data.imported.unmatched
						? ` (${data.imported.unmatched} items not in the ruleset)`
						: ''}
				</Button>
			{/if}
		</div>
	</div>

	<SheetView sheet={s} editable />
	<DiceRoller
		bind:open={rolling}
		bind:dice={rollDice}
		label={rollLabel}
		gremlins={gremlinsRating(s)}
	/>

	<details class="rounded-xl border bg-card p-4">
		<summary class="cursor-pointer font-medium">Share and manage</summary>
		<div class="mt-4 space-y-4">
			<div class="space-y-2">
				<p class="text-sm text-muted-foreground">
					Anyone with a share link can view this sheet without logging in. They cannot change it.
				</p>
				<ul class="space-y-2" data-testid="share-links">
					{#each data.shares as sh (sh.id)}
						<li>
							<Card class="flex flex-wrap items-center gap-2 p-2 text-sm">
								<a class="min-w-0 flex-1 truncate text-primary" href="/share/{sh.token}">
									{shareUrl(sh.token)}
								</a>
								<Button size="sm" variant="outline" type="button" onclick={() => copy(sh.token)}>
									{copied === sh.token ? 'Copied' : 'Copy'}
								</Button>
								<form method="POST" action="?/unshare" use:enhance>
									<input type="hidden" name="share" value={sh.id} />
									<Button size="sm" variant="ghost" type="submit">Revoke</Button>
								</form>
							</Card>
						</li>
					{/each}
				</ul>
				<form method="POST" action="?/share" use:enhance>
					<Button type="submit" variant="outline">Create share link</Button>
				</form>
			</div>
			{#if c.mine}
				<form method="POST" action="?/delete">
					<Button
						type="submit"
						variant="destructive"
						onclick={(e: MouseEvent) => {
							if (!confirm(`Delete ${c.name}? This cannot be undone.`)) e.preventDefault();
						}}
					>
						Delete character
					</Button>
				</form>
			{/if}
		</div>
	</details>
</div>
