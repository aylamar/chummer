<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!--
	Asks the player to confirm their character's pay and lifestyle costs after time has passed. Opens
	by itself; put off, it stays as a notice on the page.
-->
<script module lang="ts">
	import { SvelteMap } from 'svelte/reactivity';

	/** What was put off in this tab, so that it does not open again on the next page. */
	const later = new SvelteMap<string, string>();
</script>

<script lang="ts">
	import { onMount } from 'svelte';
	import { enhance } from '$app/forms';
	import { mediumDate } from '#lib/campaign-dates.ts';
	import { keepPage, NOT_SAVED } from '#lib/components/keep-page.ts';
	import { Alert, Button, Sheet } from '#lib/components/ui/index.ts';
	import { canSettle } from '#lib/rules/dues.ts';
	import type { CharacterTime } from '#lib/server/campaign-time.ts';
	import DuesList from './dues-list.svelte';

	let { characterId, time }: { characterId: string; time: CharacterTime | null } = $props();
	const dues = $derived(time?.dues ?? null);
	const stamp = $derived(dues ? `${time!.today} ${time!.duesStamp}` : '');
	const able = $derived(!!dues && canSettle(dues));
	let open = $state(false);
	let ready = $state(false);
	let problem = $state('');
	// Opening adds to the browser's history, which the page can only do once it has started.
	onMount(() => {
		const timer = setTimeout(() => (ready = true));
		return () => clearTimeout(timer);
	});
	$effect(() => {
		if (ready) open = !!stamp && later.get(characterId) !== stamp;
	});
	const save = keepPage({
		start: () => (problem = ''),
		onerror: () => (problem = NOT_SAVED),
		failed: (message) => (problem = message)
	});
	const nuyen = (n: number) => `${n.toLocaleString('en-US')}¥`;
</script>

{#if time && dues}
	<div
		class="flex flex-wrap items-center justify-between gap-2 rounded-md border border-primary/40 bg-primary/10 px-3 py-2 text-sm"
		data-testid="dues-notice"
	>
		<span>
			It is {mediumDate(time.today)} in {time.campaign.name}. Pay or lifestyle costs are due.
		</span>
		<Button size="sm" variant="outline" type="button" onclick={() => (open = true)}>Review</Button>
	</div>
	<Sheet
		bind:open
		title="Pay and lifestyles"
		description="It is {mediumDate(time.today)} in {time.campaign.name}."
		onOpenChange={(o) => {
			if (!o) later.set(characterId, stamp);
		}}
	>
		<div class="space-y-4 text-sm" data-testid="dues-prompt">
			{#if problem}<Alert>{problem}</Alert>{/if}
			<DuesList {dues} />
			<dl class="space-y-1 border-t pt-3">
				<div class="flex justify-between">
					<dt>Nuyen now</dt>
					<dd class="tabular-nums">{nuyen(dues.balance)}</dd>
				</div>
				<div class="flex justify-between font-semibold">
					<dt>After this</dt>
					<dd class="tabular-nums">{nuyen(dues.after)}</dd>
				</div>
			</dl>
			{#if dues.short}
				<Alert>
					You are {nuyen(dues.short)} short. {able
						? 'What you can pay is booked now, and the rest waits.'
						: 'Nothing can be booked yet.'} Your GM sees this and decides what happens.
				</Alert>
			{/if}
			<div class="flex flex-wrap gap-2">
				{#if able}
					<form method="POST" action="/characters/{characterId}?/settle" use:enhance={save}>
						<input type="hidden" name="stamp" value={time.duesStamp} />
						<Button type="submit">Confirm</Button>
					</form>
				{/if}
				<Button
					variant="outline"
					type="button"
					onclick={() => {
						later.set(characterId, stamp);
						open = false;
					}}
				>
					{able ? 'Later' : 'Close'}
				</Button>
			</div>
		</div>
	</Sheet>
{/if}
