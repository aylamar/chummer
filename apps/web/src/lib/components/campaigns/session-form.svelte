<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- Planning a session night or changing one. Only shown in the browser, whose time zone counts. -->
<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import type { CampaignSession } from '#lib/server/campaign-sessions.ts';
	import { FormState } from '#lib/components/form-state.svelte.ts';
	import { Alert, Button, Field, Label, Textarea } from '#lib/components/ui/index.ts';
	import { fromField, MAX_YEARS_AHEAD, toField } from '#lib/session-time.ts';

	let {
		session,
		ondone
	}: {
		/** What to change, or what a new one starts with, with an empty id. */
		session: CampaignSession;
		/** It was saved. */
		ondone: () => void;
	} = $props();
	const { id, startsAt } = untrack(() => session);
	const before = startsAt ? toField(new Date(startsAt)) : '';
	// What is typed stays when the calendar updates by itself.
	let start = $state(before);
	let details = $state(untrack(() => session.details));
	const sending = new FormState({ done: () => ondone() });
	const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
	const now = toField(new Date());
	const max = `${Number(now.slice(0, 4)) + MAX_YEARS_AHEAD}${now.slice(4)}`;
	// One that has started keeps its time.
	const min = id && before < now ? before : now;
</script>

<form method="POST" action="?/session" class="space-y-4" use:enhance={sending.submit}>
	{#if sending.problem}<Alert>{sending.problem}</Alert>{/if}
	<input type="hidden" name="id" value={id} />
	<input
		type="hidden"
		name="startsAt"
		value={start === before && startsAt ? startsAt : fromField(start)}
	/>
	<Field
		label="Date and time"
		name="start"
		type="datetime-local"
		{min}
		{max}
		bind:value={start}
		hint="A real date, not one in the game. This is your time zone, {zone}. Players see it in theirs."
		required
	/>
	<div class="space-y-1.5">
		<Label for="session-details">Details</Label>
		<Textarea
			id="session-details"
			name="details"
			rows={4}
			maxlength={500}
			placeholder="Where you meet, or what to bring"
			bind:value={details}
		/>
	</div>
	<Button type="submit" disabled={sending.busy}>{id ? 'Save' : 'Add'} session</Button>
</form>
