<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- What a character has in training, how far it is, and what can be changed about it. -->
<script lang="ts">
	import { enhance } from '$app/forms';
	import { mediumDate } from '#lib/campaign-dates.ts';
	import { FormState } from '#lib/components/form-state.svelte.ts';
	import { Alert, Button, Input } from '#lib/components/ui/index.ts';
	import {
		dayRanges,
		isFinished,
		karmaSetAside,
		testOf,
		type Finished,
		type TrainingItem,
		type TrainingMode
	} from '#lib/rules/training.ts';

	let {
		characterId,
		training,
		finished = [],
		busy = [],
		mode,
		manages,
		karma,
		readonly = false
	}: {
		characterId: string;
		training: TrainingItem[];
		/** What is known about the ones that have ended. */
		finished?: Finished[];
		busy?: string[];
		mode: TrainingMode;
		/** Whether the viewer may say how long it takes. */
		manages: boolean;
		karma: number;
		/** Only to look at, such as what it would be after time has passed. */
		readonly?: boolean;
	} = $props();
	const current = $derived(
		training.find((t) => !t.paused && t.days !== null && !isFinished(t))?.id
	);
	const missing = $derived(karmaSetAside(training) - karma);
	const sending = new FormState();
	/** What to enter for the test that decides how long something takes. */
	const TESTS = {
		learn: {
			ask: 'Make the learning test. It takes 12 days divided by your hits.',
			label: 'Hits',
			hint: 'Without a hit it fails and costs no karma: cancel it, or try again. Dependents add half to the time.'
		},
		initiate: {
			ask: 'Make the extended test, Arcana + Intuition [Astral]. Each roll takes a month.',
			label: 'Rolls it took',
			hint: 'The threshold is the new grade. Dependents add half to the time.'
		}
	};
	function status(t: TrainingItem): string {
		const end = finished.find((f) => f.id === t.id);
		if (end?.problem) return end.problem;
		if (end?.short) return `Done, but ${end.short} karma short.`;
		if (isFinished(t)) return 'Done. Waiting to be confirmed.';
		const test = testOf(t);
		if (t.days === null && test) return TESTS[test].ask;
		if (t.days === null)
			return manages ? 'Set how long it takes.' : 'The GM sets how long it takes.';
		const days = `${t.done} of ${t.days} ${t.days === 1 ? 'day' : 'days'}`;
		if (t.paused) return `${days}, paused`;
		return mode === 'one' && t.id !== current ? `${days}, waits its turn` : days;
	}
</script>

{#snippet op(t: TrainingItem, name: string, label: string)}
	<form method="POST" action="/characters/{characterId}?/training" use:enhance={sending.submit}>
		<input type="hidden" name="trainingId" value={t.id} />
		<input type="hidden" name="op" value={name} />
		<Button size="sm" variant="ghost" type="submit" aria-label="{label}: {t.name}">{label}</Button>
	</form>
{/snippet}

<div class="max-w-xl space-y-2 text-sm">
	{#if sending.problem}<Alert>{sending.problem}</Alert>{/if}
	{#if training.length}
		<ul class="divide-y" data-testid="training">
			{#each training as t (t.id)}
				{@const test = testOf(t)}
				<li class="space-y-1 py-2">
					<div class="flex justify-between gap-4">
						<span class="font-medium wrap-anywhere">{t.name}</span>
						<span class="shrink-0 tabular-nums">{t.karma} karma</span>
					</div>
					{#if t.days}
						<progress
							class="h-1.5 w-full appearance-none overflow-hidden rounded-full bg-border [&::-moz-progress-bar]:bg-primary [&::-webkit-progress-bar]:bg-border [&::-webkit-progress-value]:bg-primary"
							max={t.days}
							value={Math.min(t.done, t.days)}
							aria-label="Training for {t.name}"
						></progress>
					{/if}
					{#if t.instructor}
						<p class="text-xs text-muted-foreground">With an instructor</p>
					{/if}
					<div class="flex flex-wrap items-center gap-x-1">
						<span class="mr-auto text-xs text-muted-foreground">{status(t)}</span>
						{#if !readonly}
							{#if !isFinished(t)}
								{#if t.id !== training[0].id && mode === 'one'}
									{@render op(t, 'first', 'Do first')}
								{/if}
								{@render op(t, t.paused ? 'resume' : 'pause', t.paused ? 'Resume' : 'Pause')}
							{/if}
							{@render op(t, 'cancel', 'Cancel')}
						{/if}
					</div>
					{#if test && t.days === null && !readonly}
						<form
							method="POST"
							action="/characters/{characterId}?/training"
							class="flex flex-wrap items-center gap-2"
							use:enhance={sending.submit}
						>
							<input type="hidden" name="trainingId" value={t.id} />
							<input type="hidden" name="op" value="test" />
							<span aria-hidden="true">{TESTS[test].label}:</span>
							<Input
								type="number"
								name="result"
								min="1"
								max="50"
								required
								class="h-8 w-20"
								aria-label="{TESTS[test].label}: {t.name}"
							/>
							<Button size="sm" type="submit" aria-label="Save the test: {t.name}">Save</Button>
							<span class="basis-full text-xs text-muted-foreground">{TESTS[test].hint}</span>
						</form>
					{/if}
					{#if manages && !readonly}
						<form
							method="POST"
							action="/characters/{characterId}?/training"
							class="flex items-center gap-2"
							use:enhance={sending.submit}
						>
							<input type="hidden" name="trainingId" value={t.id} />
							<input type="hidden" name="op" value="days" />
							<span aria-hidden="true">Training time:</span>
							<Input
								type="number"
								name="days"
								min="0"
								max="3650"
								required
								class="h-8 w-24"
								value={t.days ?? ''}
								aria-label="Training time in days: {t.name}"
							/>
							<span aria-hidden="true">days</span>
							<Button
								size="sm"
								variant="outline"
								type="submit"
								aria-label="Save training time: {t.name}"
							>
								Save
							</Button>
						</form>
					{/if}
				</li>
			{/each}
		</ul>
		{#if missing > 0 && !readonly}
			<p class="text-xs text-muted-foreground">
				{missing} more karma is needed for all of this. Training goes on without it.
			</p>
		{/if}
	{:else}
		<p class="text-muted-foreground">Nothing in training.</p>
	{/if}
	{#if busy.length}
		<p class="text-xs text-muted-foreground">
			No training on {dayRanges(busy)
				.map((r) =>
					r.from === r.to ? mediumDate(r.from) : `${mediumDate(r.from)} to ${mediumDate(r.to)}`
				)
				.join(', ')}.
		</p>
	{/if}
</div>
