<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- What a character has in training, how far it is, and what can be changed about it. -->
<script lang="ts">
	import { enhance } from '$app/forms';
	import { mediumDate } from '#lib/campaign-dates.ts';
	import { keepPage, NOT_SAVED } from '#lib/components/keep-page.ts';
	import { Alert, Button, Input } from '#lib/components/ui/index.ts';
	import {
		dayRanges,
		isFinished,
		karmaSetAside,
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
	let problem = $state('');
	const save = keepPage({
		start: () => (problem = ''),
		onerror: () => (problem = NOT_SAVED),
		failed: (message) => (problem = message),
		reset: false
	});
	function status(t: TrainingItem): string {
		const end = finished.find((f) => f.id === t.id);
		if (end?.problem) return end.problem;
		if (end?.short) return `Done, but ${end.short} karma short.`;
		if (isFinished(t)) return 'Done. Waiting to be confirmed.';
		if (t.days === null)
			return manages ? 'Set how long it takes.' : 'The GM sets how long it takes.';
		const days = `${t.done} of ${t.days} ${t.days === 1 ? 'day' : 'days'}`;
		if (t.paused) return `${days}, paused`;
		return mode === 'one' && t.id !== current ? `${days}, waits its turn` : days;
	}
</script>

{#snippet op(t: TrainingItem, name: string, label: string)}
	<form method="POST" action="/characters/{characterId}?/training" use:enhance={save}>
		<input type="hidden" name="trainingId" value={t.id} />
		<input type="hidden" name="op" value={name} />
		<Button size="sm" variant="ghost" type="submit" aria-label="{label}: {t.name}">{label}</Button>
	</form>
{/snippet}

<div class="max-w-xl space-y-2 text-sm">
	{#if problem}<Alert>{problem}</Alert>{/if}
	{#if training.length}
		<ul class="divide-y" data-testid="training">
			{#each training as t (t.id)}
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
					{#if manages && !readonly}
						<form
							method="POST"
							action="/characters/{characterId}?/training"
							class="flex items-center gap-2"
							use:enhance={save}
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
