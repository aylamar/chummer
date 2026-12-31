<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!--
	The GM's buttons that move the campaign's date: a day back, on by a day, week or month, or to any
	day, with or without time passing.
-->
<script lang="ts">
	import type { SubmitFunction } from '$app/forms';
	import { enhance } from '$app/forms';
	import { later, mediumDate, UNITS } from '#lib/campaign-dates.ts';
	import { Button, confirmFirst, Input } from '#lib/components/ui/index.ts';

	let {
		today,
		start,
		submit,
		picking = $bindable()
	}: { today: string; start: string; submit: SubmitFunction; picking: boolean } = $props();

	let date = $state('');
	let how = $state<'set' | 'today'>('set');
	const pick = () => {
		date = today;
		how = 'set';
		picking = true;
	};
	const choices = $derived([
		{
			value: 'set' as const,
			label: 'Only set the date',
			hint: 'No time passes. Training, healing, cravings and lifestyles keep the days they have left.'
		},
		date < today
			? {
					value: 'today' as const,
					label: 'Go back to that day',
					hint: 'What has happened since stays, and those days do not count again when you move on.'
				}
			: {
					value: 'today' as const,
					label: 'Let the time pass',
					hint: 'Training, healing, pay and lifestyle costs count up to that day.'
				}
	]);
	/** A long step is easily pressed by mistake; a day can be taken back. */
	const question = (unit: (typeof UNITS)[number]) =>
		unit === 'day'
			? undefined
			: {
					title: `Move on a ${unit}, to ${mediumDate(later(today, unit))}?`,
					text: 'Training, healing, pay and lifestyle costs count up to that day.',
					action: `Move on a ${unit}`,
					destructive: false
				};
</script>

{#if picking}
	<form method="POST" action="?/{how}" class="w-full space-y-3 border-t pt-3" use:enhance={submit}>
		<Input
			type="date"
			name="date"
			aria-label="New date in the campaign"
			class="h-9 w-44"
			min={start}
			max="8999-12-31"
			bind:value={date}
			required
		/>
		<fieldset class="space-y-3 text-sm">
			<legend class="sr-only">How to get there</legend>
			{#each choices as { value, label, hint } (value)}
				<label class="flex items-start gap-3">
					<input type="radio" {value} class="mt-0.5" bind:group={how} />
					<span>
						<span class="block">{label}</span>
						<span class="block text-xs text-muted-foreground">{hint}</span>
					</span>
				</label>
			{/each}
		</fieldset>
		<div class="flex gap-2">
			<Button size="sm" type="submit">{how === 'set' ? 'Set date' : 'Go to date'}</Button>
			<Button size="sm" variant="ghost" type="button" onclick={() => (picking = false)}>
				Cancel
			</Button>
		</div>
	</form>
{:else}
	<div class="flex flex-wrap items-center gap-2">
		<form method="POST" action="?/back" use:enhance={submit}>
			<Button
				size="sm"
				variant="outline"
				type="submit"
				blocked={today <= start && 'The campaign starts on this day'}
			>
				Back a day
			</Button>
		</form>
		<form method="POST" action="?/advance" class="flex flex-wrap gap-2" use:enhance={submit}>
			{#each UNITS as unit (unit)}
				<Button
					size="sm"
					variant="outline"
					type="submit"
					name="unit"
					value={unit}
					{...confirmFirst(question(unit))}
				>
					Next {unit}
				</Button>
			{/each}
		</form>
		<Button size="sm" variant="ghost" type="button" onclick={pick}>Pick a date</Button>
	</div>
{/if}
