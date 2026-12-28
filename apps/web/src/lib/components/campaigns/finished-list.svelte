<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- Trainings that have ended, with a warning and a choice for those there is no karma for. -->
<script lang="ts">
	import type { Finished } from '#lib/rules/training.ts';

	let {
		finished,
		form = undefined
	}: {
		finished: Finished[];
		/** The id of the form that books them, whose `take` the choices are. */
		form?: string;
	} = $props();
</script>

<ul class="max-w-xl space-y-2" data-testid="finished">
	{#each finished as f (f.id)}
		<li>
			<div class="flex justify-between gap-4 font-medium">
				<span class="wrap-anywhere">Trained {f.name}</span>
				<span class="shrink-0 tabular-nums">−{f.karma} karma</span>
			</div>
			{#if f.problem}
				<p class="text-xs font-medium text-destructive">
					{f.problem} It cannot be applied. Cancel it under Training.
				</p>
			{:else if f.short}
				<p class="text-xs font-medium text-destructive">Not enough karma: {f.short} short.</p>
				{#if form}
					<label class="mt-1 flex items-start gap-2 text-xs">
						<input type="checkbox" name="take" value={f.id} {form} class="mt-0.5" />
						<span>
							Take it anyway. Karma goes below zero until it is earned back. Otherwise it waits
							until there is enough.
						</span>
					</label>
				{/if}
			{/if}
		</li>
	{/each}
</ul>
