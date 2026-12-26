<script lang="ts">
	import { deserialize, enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import PencilIcon from '@lucide/svelte/icons/pencil';
	import { gremlinsRating } from '@chummer/engine';
	import DiceRoller from '#lib/components/sheet/dice-roller.svelte';
	import { setDiceRoller, type RollRequest } from '#lib/components/sheet/dice-context.ts';
	import SheetView from '#lib/components/sheet/sheet-view.svelte';
	import { Button, Card } from '#lib/components/ui/index.ts';
	import { buildMethodLabel } from '#lib/build-methods.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const mainPortrait = $derived(data.portraits.find((p) => p.main));
	const c = $derived(data.character);
	const s = $derived(data.sheet);
	const shareUrl = (token: string) => `${page.url.origin}/share/${token}`;
	let copied = $state('');
	let rolling = $state(false);
	let request = $state.raw<RollRequest>({ dice: 1, label: '' });
	const openRoller = (r: RollRequest) => {
		request = r;
		rolling = true;
	};
	setDiceRoller(openRoller);
	const edge = $derived(s.attributes.find((a) => a.abbrev === 'EDG')?.totalValue ?? 0);
	const edgeLeft = $derived(Math.max(0, edge - s.condition.edge));
	/** Spend a point of Edge the way the tracker on the sheet does. */
	async function spendEdge(): Promise<boolean> {
		const body = new FormData();
		body.set('track', 'edge');
		body.set('value', String(s.condition.edge + 1));
		const res = await fetch('?/damage', {
			method: 'POST',
			body,
			headers: { 'x-sveltekit-action': 'true' }
		}).catch(() => null);
		if (!res || deserialize(await res.text()).type !== 'success') return false;
		await invalidateAll();
		return true;
	}
	async function copy(token: string) {
		await navigator.clipboard?.writeText(shareUrl(token));
		copied = token;
	}
</script>

<svelte:head><title>{c.name} · Chummer Web</title></svelte:head>

<div class="space-y-4">
	<div>
		<a href="/characters" class="text-sm text-muted-foreground hover:underline">← Characters</a>
		<div class="mt-1 lg:flex lg:items-center lg:justify-between lg:gap-6">
			<div class="flex min-w-0 items-center gap-3">
				{#if mainPortrait}
					<img
						src="/characters/{c.id}/portraits/{mainPortrait.id}"
						alt="Portrait of {c.name}"
						class="size-16 shrink-0 rounded-lg border object-cover"
						data-testid="main-portrait"
					/>
				{/if}
				<div class="min-w-0">
					<h1 class="text-2xl font-semibold" data-testid="character-name">{c.name}</h1>
					<p class="text-muted-foreground">
						{s.metatype}{s.metavariant ? ` (${s.metavariant})` : ''} · {c.career
							? 'Career'
							: 'Creation'}
						· {buildMethodLabel(c.buildMethod)}
						{#if s.alias && s.alias !== c.name}· “{s.alias}”{/if}
					</p>
				</div>
			</div>
			<div class="mt-3 flex flex-wrap gap-2 lg:mt-0 lg:shrink-0">
				{#if c.career && c.mine}
					<Button href="/characters/{c.id}/career">
						<PencilIcon class="size-4" /> Edit character
					</Button>
					<Button variant="outline" href="/characters/{c.id}/career?tab=karma">
						Karma and nuyen logs
					</Button>
				{/if}
				{#if !c.career && c.mine}
					<Button href="/characters/{c.id}/build">
						<PencilIcon class="size-4" /> Edit character
					</Button>
					<Button variant="outline" href="/characters/{c.id}/build?tab=finish">
						Move to career mode
					</Button>
				{/if}
				<Button variant="outline" type="button" onclick={() => openRoller({ dice: 1, label: '' })}>
					Roll dice
				</Button>
			</div>
		</div>
		{#if !c.career && c.mine}
			<p class="mt-2 text-sm text-muted-foreground">
				This character is still in creation. The karma and nuyen logs start in career mode.
			</p>
		{/if}
	</div>

	<SheetView
		sheet={s}
		info={data.info}
		descriptions={data.descriptions}
		editable
		editBase={c.mine ? `/characters/${c.id}` : undefined}
	/>
	<DiceRoller
		bind:open={rolling}
		{request}
		gremlins={gremlinsRating(s)}
		{edge}
		{edgeLeft}
		onspendedge={spendEdge}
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
			<form
				method="POST"
				action="?/tags"
				use:enhance={() =>
					async ({ update }) =>
						update({ reset: false })}
				class="space-y-1"
			>
				<label for="tags" class="text-sm font-medium">Tags</label>
				<div class="flex gap-2">
					<input
						id="tags"
						name="tags"
						value={c.tags.join(', ')}
						placeholder="Campaign, team, role…"
						class="h-10 min-w-0 flex-1 rounded-md border bg-background px-3 text-sm"
					/>
					<Button type="submit" variant="outline">Save tags</Button>
				</div>
				<p class="text-xs text-muted-foreground">Separate tags with commas.</p>
			</form>
			<div class="flex flex-wrap gap-2">
				<Button
					variant="outline"
					href="/characters/{c.id}/export.chum5"
					download
					data-sveltekit-reload
				>
					Export .chum5
				</Button>
				{#if data.imported}
					<Button variant="outline" href="/characters/{c.id}/import">
						Import report{data.imported.unmatched
							? ` (${data.imported.unmatched} items not in the ruleset)`
							: ''}
					</Button>
				{/if}
			</div>
			<form method="POST" action="?/duplicate">
				<Button type="submit" variant="outline">Duplicate character</Button>
			</form>
			{#if form && 'duplicateError' in form}
				<p class="text-sm text-destructive" role="alert">{form.duplicateError}</p>
			{/if}
			<div class="space-y-2" data-testid="portraits">
				<p class="text-sm font-medium">Portraits</p>
				{#if data.portraits.length}
					<ul class="flex flex-wrap gap-3">
						{#each data.portraits as p, i (p.id)}
							<li class="space-y-1">
								<img
									src="/characters/{c.id}/portraits/{p.id}"
									alt="Portrait {i + 1}{p.main ? ' (main)' : ''}"
									class={[
										'size-24 rounded-lg border object-cover',
										p.main && 'ring-2 ring-primary'
									]}
								/>
								<div class="flex gap-1">
									{#if !p.main}
										<form method="POST" action="?/mainPortrait" use:enhance>
											<input type="hidden" name="portraitId" value={p.id} />
											<Button size="sm" variant="outline" type="submit">Main</Button>
										</form>
									{/if}
									<form method="POST" action="?/removePortrait" use:enhance>
										<input type="hidden" name="portraitId" value={p.id} />
										<Button
											size="sm"
											variant="ghost"
											type="submit"
											aria-label="Remove portrait {i + 1}"
										>
											Remove
										</Button>
									</form>
								</div>
							</li>
						{/each}
					</ul>
				{/if}
				<form
					method="POST"
					action="?/portrait"
					enctype="multipart/form-data"
					use:enhance
					class="flex flex-wrap items-center gap-2"
				>
					<input
						name="portrait"
						type="file"
						accept="image/png,image/jpeg,image/gif,image/webp"
						aria-label="Portrait image"
						class="text-sm"
					/>
					<Button type="submit" variant="outline" size="sm">Add portrait</Button>
				</form>
				{#if form && 'portraitError' in form}
					<p class="text-sm text-destructive" role="alert">{form.portraitError}</p>
				{/if}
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
