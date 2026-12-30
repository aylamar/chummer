<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- A craving or an Addiction Test on the campaign's calendar: what the rules ask, and how it went. -->
<script lang="ts">
	import LockIcon from '@lucide/svelte/icons/lock';
	import { enhance } from '$app/forms';
	import { longDate, mediumDate } from '#lib/campaign-dates.ts';
	import { FormState } from '#lib/components/form-state.svelte.ts';
	import { Alert, Button, Input } from '#lib/components/ui/index.ts';
	import { LEVELS } from '#lib/rules/addictions.ts';
	import type { CalendarAddiction } from '#lib/server/campaign-calendar.ts';

	let { addiction: a, forGm }: { addiction: CalendarAddiction; forGm: boolean } = $props();
	const sending = new FormState();
	/** The dice of the test, by what the drug does. */
	const DICE = {
		Physiological: 'Body + Willpower',
		Psychological: 'Logic + Willpower',
		Both: 'Body + Willpower and Logic + Willpower, one test each'
	};
	const dice = $derived(DICE[a.type as keyof typeof DICE] ?? 'Body or Logic + Willpower');
	const TESTS = { Physiological: 'Physical', Psychological: 'Mental', Both: 'Mental and Physical' };
	const tests = $derived(TESTS[a.type as keyof typeof TESTS] ?? 'Mental or Physical');
	const what = $derived(a.kind === 'craving' ? a.substance || 'the habit' : a.name);
</script>

{#snippet answer(op: string, label: string, main = false)}
	<Button
		size="sm"
		variant={main ? 'default' : 'outline'}
		type="submit"
		name="op"
		value={op}
		disabled={sending.busy}
	>
		{label}
	</Button>
{/snippet}

{#snippet target()}
	<input type="hidden" name="characterId" value={a.characterId} />
	<input type="hidden" name="kind" value={a.kind} />
	<input type="hidden" name="id" value={a.id} />
{/snippet}

<div class="space-y-4 text-sm" data-testid="addiction-details">
	{#if sending.problem}<Alert>{sending.problem}</Alert>{/if}
	<p class="flex items-start gap-1.5 text-muted-foreground">
		<LockIcon class="mt-0.5 size-4 shrink-0" />
		{forGm ? 'Only you and the player see this.' : 'Only you and the GM see this.'}
	</p>
	{#if a.kind === 'craving'}
		{@const level = LEVELS[a.level]}
		<p class="wrap-anywhere">
			{a.character} has a {a.level.toLowerCase()} addiction and craves {what}
			{level.often}. A fix is {level.doses}
			{level.doses === 1 ? 'dose, or 1 hour' : `doses, or ${level.doses} hours`} of the habit.
		</p>
		{#if a.withdrawal}
			<p class="font-medium">
				In withdrawal since {mediumDate(a.withdrawal)}: −{level.penalty} dice on {tests} tests until the
				next fix.
			</p>
		{:else}
			<p class={[a.waiting && 'font-medium']}>
				{a.waiting ? 'The craving came on' : 'The next craving is on'}
				{longDate(a.next)}.
			</p>
			<p>
				Without a fix, make a Withdrawal Test with {dice}{a.threshold
					? ` against a threshold of ${a.threshold}`
					: ''}. Failing it means withdrawal: −{level.penalty}
				dice on {tests} tests until the next fix.
			</p>
		{/if}
		{#if level.social}
			<p>Social Tests are at −{level.social} dice at any time.</p>
		{/if}
		{#if a.quit}
			<p class="text-muted-foreground">
				Without a fix since {mediumDate(a.clean)}. From {mediumDate(a.quit)} on, passing an Addiction
				Test lets them buy off the quality with karma.
			</p>
		{/if}
		<form
			method="POST"
			action="?/addiction"
			class="flex flex-wrap gap-2"
			use:enhance={sending.submit}
		>
			{@render target()}
			{@render answer('fix', 'Got a fix', a.waiting || !!a.withdrawal)}
			{#if a.waiting}
				{@render answer('resisted', 'Passed the test')}
				{@render answer('withdrawal', 'Failed, in withdrawal')}
			{/if}
		</form>
		{#if !a.withdrawal}
			<details class="text-xs">
				<summary class="cursor-pointer text-muted-foreground">Change the date</summary>
				<form
					method="POST"
					action="?/addiction"
					class="mt-2 flex flex-wrap items-center gap-2"
					use:enhance={sending.submit}
				>
					{@render target()}
					<input type="hidden" name="op" value="date" />
					<Input
						type="date"
						name="date"
						class="h-9 w-44"
						aria-label="Day of the next craving"
						max="8999-12-31"
						value={a.next}
						required
					/>
					<Button size="sm" variant="outline" type="submit" disabled={sending.busy}>Save</Button>
				</form>
			</details>
		{/if}
	{:else}
		<p class="wrap-anywhere">
			{a.character} takes {a.name}, last on {mediumDate(a.last)}. Its Addiction Rating is {a.rating}.
		</p>
		<p class={[a.waiting && 'font-medium']}>
			{a.waiting ? 'An Addiction Test is due since' : 'The Addiction Test is on'}
			{longDate(a.next)}, with {dice} against a threshold of {a.threshold}.
		</p>
		{#if a.off}
			<p>Without another dose there is no test from {mediumDate(a.off)} on.</p>
		{/if}
		{#if a.waiting}
			<p>
				Failing it brings the quality Addiction (Mild), or makes an addiction that is there one
				level worse. Change that on the sheet, for no karma.
			</p>
		{/if}
		<form
			method="POST"
			action="?/addiction"
			class="flex flex-wrap gap-2"
			use:enhance={sending.submit}
		>
			{@render target()}
			{#if a.waiting}
				{@render answer('done', 'Test made', true)}
			{:else}
				{@render answer('taken', 'Took it today', true)}
				{@render answer('done', 'Stop tracking')}
			{/if}
		</form>
	{/if}
	<Button size="sm" variant="outline" href="/characters/{a.characterId}">Open {a.character}</Button>
</div>
