<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- For players who roll real dice: the 2d6 that 15 minutes add to the Overwatch Score, typed in. -->
<script lang="ts">
	import { OVERWATCH_MAX } from '@chummer/engine';
	import { Button, Input } from '#lib/components/ui/index.ts';

	let { score, of }: { score: number; /** Whose score, on a page with several. */ of?: string } =
		$props();
	let total = $state<number | null>(null);
	let button = $state<HTMLElement>();
	const problem = $derived(
		score >= OVERWATCH_MAX
			? 'The score is at its highest'
			: (total === null || !Number.isInteger(total) || total < 2 || total > 12) &&
					'Type what your 2d6 add up to, 2 to 12'
	);
	const whose = $derived(of ? `, ${of}` : '');
</script>

<span class="inline-flex items-center gap-1" bind:this={button}>
	<Input
		type="number"
		min="2"
		max="12"
		class="w-16"
		placeholder="2d6"
		aria-label="Your 2d6 for 15 minutes{whose}"
		bind:value={total}
		onkeydown={(e: KeyboardEvent) => {
			// Enter would press the form's first button, which lowers the score.
			if (e.key !== 'Enter') return;
			e.preventDefault();
			button?.querySelector('button')?.click();
		}}
	/>
	<Button
		type="submit"
		size="sm"
		variant="outline"
		name="value"
		value={Math.min(OVERWATCH_MAX, score + (total ?? 0))}
		aria-label="15 minutes: add your 2d6{whose}"
		blocked={problem}
		onclick={() => setTimeout(() => (total = null))}
	>
		15 min
	</Button>
</span>
