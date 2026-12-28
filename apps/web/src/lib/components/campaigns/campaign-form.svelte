<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- The fields of a campaign, for starting one and for its settings. -->
<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { DEFAULT_START } from '#lib/campaign-dates.ts';
	import { Alert, Button, Field, Input, Label } from '#lib/components/ui/index.ts';

	interface Values {
		name: string;
		description: string;
		visibility: string;
		rulesetId: string;
		startDate: string;
		training: string;
	}
	let {
		action = '',
		submit,
		rulesets,
		values = {
			name: '',
			description: '',
			visibility: 'private',
			rulesetId: '',
			startDate: DEFAULT_START,
			training: 'one'
		},
		message = ''
	}: {
		action?: string;
		submit: string;
		rulesets: { id: string; name: string }[];
		values?: Values;
		message?: string;
	} = $props();
	let v = $state(untrack(() => ({ ...values })));
	let saving = $state(false);
	const kinds = [
		{
			value: 'private',
			label: 'Private',
			hint: 'Only people with the invite link can find and join it.'
		},
		{
			value: 'public',
			label: 'Public',
			hint: 'Everyone with an account sees it and can ask to join. You approve each request.'
		}
	];
</script>

<form
	method="POST"
	{action}
	class="space-y-4"
	use:enhance={() => {
		saving = true;
		return async ({ update }) => {
			await update({ reset: false });
			saving = false;
		};
	}}
>
	{#if message}<Alert>{message}</Alert>{/if}
	<Field label="Name" name="name" bind:value={v.name} maxlength={100} required />
	<div class="space-y-1.5">
		<Label for="description">Description</Label>
		<textarea
			id="description"
			name="description"
			rows="4"
			maxlength="5000"
			class="w-full rounded-md border bg-background px-3 py-2 text-sm"
			bind:value={v.description}></textarea>
		<p class="text-xs text-muted-foreground">
			Shown to players, and to anyone who is deciding whether to join.
		</p>
	</div>
	<fieldset class="space-y-2">
		<legend class="text-sm font-medium">Who can join</legend>
		{#each kinds as k (k.value)}
			<label class="flex items-start gap-3 rounded-md border p-3 text-sm">
				<input
					type="radio"
					name="visibility"
					value={k.value}
					bind:group={v.visibility}
					class="mt-0.5"
				/>
				<span>
					<span class="block font-medium">{k.label}</span>
					<span class="block text-muted-foreground">{k.hint}</span>
				</span>
			</label>
		{/each}
	</fieldset>
	<div class="space-y-1.5">
		<Label for="rulesetId">Ruleset</Label>
		<select
			id="rulesetId"
			name="rulesetId"
			class="block h-10 w-full rounded-md border bg-background px-3 text-sm"
			bind:value={v.rulesetId}
		>
			<option value="">Any ruleset</option>
			{#each rulesets as r (r.id)}<option value={r.id}>Locked to {r.name}</option>{/each}
		</select>
		<p class="text-xs text-muted-foreground">
			With a locked ruleset, characters switch to it when they join and cannot leave it while they
			are in the campaign.
		</p>
	</div>
	<div class="space-y-1.5">
		<Label for="startDate">Start date</Label>
		<Input
			id="startDate"
			name="startDate"
			type="date"
			min="1000-01-01"
			max="8999-12-31"
			required
			class="w-48"
			bind:value={v.startDate}
		/>
		<p class="text-xs text-muted-foreground">The day it is in the game when the campaign begins.</p>
	</div>
	<div class="space-y-1.5">
		<Label for="training">Training</Label>
		<select
			id="training"
			name="training"
			class="block h-10 w-full rounded-md border bg-background px-3 text-sm"
			bind:value={v.training}
		>
			<option value="one">Takes time, one thing at a time</option>
			<option value="several">Takes time, several things at once</option>
			<option value="off">Takes no time</option>
		</select>
		<p class="text-xs text-muted-foreground">
			Whether raising attributes and skills, learning spells and so on takes in-game days.
		</p>
	</div>
	<Button type="submit" disabled={saving}>{submit}</Button>
</form>
