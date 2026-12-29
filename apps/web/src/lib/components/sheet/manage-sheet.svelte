<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- Behind "More" beside the character's name: share, tag, change ruleset, export, duplicate, portraits, delete. -->
<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import {
		Alert,
		Button,
		Card,
		CopyButton,
		Sheet,
		Input,
		confirmFirst
	} from '#lib/components/ui/index.ts';
	import { keepPage, NOT_SAVED } from '../keep-page.ts';
	import type { PageProps } from '../../../routes/characters/[id]/$types';

	let {
		open = $bindable(false),
		data,
		form
	}: { open: boolean; data: PageProps['data']; form: PageProps['form'] } = $props();
	const c = $derived(data.character);
	const shareUrl = (token: string) => `${page.url.origin}/share/${token}`;
	let problem = $state('');
	const handlers = { start: () => (problem = ''), onerror: () => (problem = NOT_SAVED) };
	const save = keepPage(handlers);
	const keepFields = keepPage({ ...handlers, reset: false });
</script>

<Sheet bind:open title={c.owns ? 'Share and manage' : 'Manage'}>
	<div class="space-y-6">
		{#if problem}<Alert>{problem}</Alert>{/if}
		{#if c.owns}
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
								<CopyButton text={shareUrl(sh.token)} />
								<form method="POST" action="?/unshare" use:enhance={save}>
									<input type="hidden" name="share" value={sh.id} />
									<Button
										size="sm"
										variant="ghost"
										type="submit"
										{...confirmFirst({
											title: 'Revoke this link?',
											text: 'It stops working for everyone who has it.',
											action: 'Revoke link'
										})}
									>
										Revoke
									</Button>
								</form>
							</Card>
						</li>
					{/each}
				</ul>
				<form method="POST" action="?/share" use:enhance={save}>
					<Button type="submit" variant="outline">Create share link</Button>
				</form>
			</div>
			<form method="POST" action="?/tags" use:enhance={keepFields} class="space-y-1">
				<label for="tags" class="text-sm font-medium">Tags</label>
				<div class="flex gap-2">
					<Input
						id="tags"
						name="tags"
						value={c.tags.join(', ')}
						placeholder="Campaign, team, role…"
						class="min-w-0 flex-1"
					/>
					<Button type="submit" variant="outline">Save tags</Button>
				</div>
				<p class="text-xs text-muted-foreground">Separate tags with commas.</p>
			</form>
		{/if}
		<div class="space-y-1" data-testid="ruleset">
			<p class="text-sm font-medium">Ruleset</p>
			<div class="flex items-center gap-2">
				<p class="min-w-0 flex-1 truncate text-sm">{c.ruleset ?? 'Deleted'}</p>
				<Button variant="outline" href="/characters/{c.id}/ruleset">Change ruleset</Button>
			</div>
		</div>
		<div class="flex flex-wrap gap-2">
			{#if c.owns}
				<Button
					variant="outline"
					href="/characters/{c.id}/export.chum5"
					download
					data-sveltekit-reload
				>
					Export .chum5
				</Button>
			{/if}
			{#if data.imported}
				<Button variant="outline" href="/characters/{c.id}/import">
					Import report{data.imported.unmatched
						? ` (${data.imported.unmatched} items not in the ruleset)`
						: ''}
				</Button>
			{/if}
		</div>
		{#if c.owns}
			<form method="POST" action="?/duplicate" use:enhance={save}>
				<Button type="submit" variant="outline">Duplicate character</Button>
			</form>
		{/if}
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
								class={['size-24 rounded-lg border object-cover', p.main && 'ring-2 ring-primary']}
							/>
							<div class="flex gap-1">
								{#if !p.main}
									<form method="POST" action="?/mainPortrait" use:enhance={save}>
										<input type="hidden" name="portraitId" value={p.id} />
										<Button size="sm" variant="outline" type="submit">Main</Button>
									</form>
								{/if}
								<form method="POST" action="?/removePortrait" use:enhance={save}>
									<input type="hidden" name="portraitId" value={p.id} />
									<Button
										size="sm"
										variant="ghost"
										type="submit"
										aria-label="Remove portrait {i + 1}"
										{...confirmFirst({
											title: `Remove portrait ${i + 1}?`,
											text: 'The picture is deleted. This cannot be undone.',
											action: 'Remove portrait'
										})}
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
				use:enhance={save}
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
		{#if c.owns}
			<form method="POST" action="?/delete">
				<Button
					type="submit"
					variant="destructive"
					{...confirmFirst({
						title: `Delete ${c.name}?`,
						text: 'This cannot be undone.',
						action: 'Delete character'
					})}
				>
					Delete character
				</Button>
			</form>
		{/if}
	</div>
</Sheet>
