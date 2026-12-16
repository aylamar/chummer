<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!--
	The dice roller: roll a pool, read hits and glitches, and reroll the misses. Port of Chummer's
	DiceRoller form; the rules live in @chummer/engine (dice.ts).
-->
<script lang="ts">
	import { rerollMisses, rollDice, type DiceMethod, type DiceRoll } from '@chummer/engine';
	import { Button, Sheet } from '#lib/components/ui/index.ts';
	import { cn } from '#lib/utils.ts';

	let {
		open = $bindable(false),
		dice = $bindable(1),
		label = '',
		gremlins = 0
	}: { open?: boolean; dice?: number; label?: string; gremlins?: number } = $props();

	let method = $state<DiceMethod>('Standard');
	let threshold = $state(0);
	let ruleOf6 = $state(false);
	let rushJob = $state(false);
	let cinematic = $state(false);
	let variableGlitch = $state(false);
	let bubbleDie = $state(false);
	let gremlinRating = $derived(gremlins);
	let result = $state<DiceRoll | null>(null);
	let error = $state('');

	/** An unbiased d6 from the browser's crypto random numbers. */
	function d6(): number {
		const buf = new Uint8Array(1);
		for (;;) {
			crypto.getRandomValues(buf);
			if (buf[0] < 252) return (buf[0] % 6) + 1;
		}
	}
	const options = () => ({
		dice: Number(dice),
		method,
		threshold: Number(threshold) || 0,
		ruleOf6: ruleOf6 && method === 'Standard',
		rushJob,
		cinematic,
		variableGlitch,
		bubbleDie,
		gremlins: Number(gremlinRating) || 0
	});
	function run(reroll: boolean) {
		error = '';
		try {
			result = reroll && result ? rerollMisses(result, options(), d6) : rollDice(options(), d6);
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		}
	}
	const verdict = (r: DiceRoll) => {
		const hits = `${r.hits} ${r.hits === 1 ? 'hit' : 'hits'}`;
		const head = r.success === undefined ? '' : r.success ? 'Success: ' : 'Failure: ';
		if (r.criticalGlitch) return `${head}critical glitch`;
		return `${head}${hits}${r.glitch ? ', glitch' : ''}`;
	};
	const box = 'h-10 rounded-md border bg-background px-2 text-sm';
</script>

<Sheet bind:open title="Dice roller" description={label || undefined}>
	<div class="space-y-4 p-4" data-testid="dice-roller">
		<div class="grid grid-cols-2 gap-3 text-sm">
			<label class="space-y-1">
				<span class="block text-xs text-muted-foreground">Dice</span>
				<input class="{box} w-full" type="number" min="1" max="200" bind:value={dice} />
			</label>
			<label class="space-y-1">
				<span class="block text-xs text-muted-foreground">Threshold</span>
				<input class="{box} w-full" type="number" min="0" bind:value={threshold} />
			</label>
			<label class="space-y-1">
				<span class="block text-xs text-muted-foreground">Method</span>
				<select class="{box} w-full" bind:value={method}>
					<option value="Standard">Standard (5+)</option>
					<option value="Large">Large pool (3+)</option>
					<option value="ReallyLarge">Really large pool (sum)</option>
				</select>
			</label>
			<label class="space-y-1">
				<span class="block text-xs text-muted-foreground">Gremlins rating</span>
				<input class="{box} w-full" type="number" min="0" bind:value={gremlinRating} />
			</label>
		</div>
		<fieldset class="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
			<legend class="sr-only">Options</legend>
			<label class="flex items-center gap-2" class:opacity-50={method !== 'Standard'}>
				<input
					type="checkbox"
					class="size-4"
					bind:checked={ruleOf6}
					disabled={method !== 'Standard'}
				/>
				Rule of six (Edge)
			</label>
			<label class="flex items-center gap-2">
				<input type="checkbox" class="size-4" bind:checked={cinematic} /> Cinematic (4+ hits)
			</label>
			<label class="flex items-center gap-2">
				<input type="checkbox" class="size-4" bind:checked={rushJob} /> Rush job
			</label>
			<label class="flex items-center gap-2">
				<input type="checkbox" class="size-4" bind:checked={variableGlitch} /> Variable glitch
			</label>
			<label class="flex items-center gap-2">
				<input type="checkbox" class="size-4" bind:checked={bubbleDie} /> Bubble die
			</label>
		</fieldset>
		<div class="flex gap-2">
			<Button type="button" class="flex-1" onclick={() => run(false)}>Roll</Button>
			<Button
				type="button"
				variant="outline"
				class="flex-1"
				disabled={!result || result.dice.every((d) => d.hit || d.bubble)}
				onclick={() => run(true)}
			>
				Reroll misses
			</Button>
		</div>
		{#if error}<p class="text-sm text-destructive" role="alert">{error}</p>{/if}
		{#if result}
			<div class="space-y-3" aria-live="polite">
				<p
					class={cn('text-lg font-semibold', result.glitch && 'text-destructive')}
					data-testid="dice-result"
				>
					{verdict(result)}
				</p>
				<p class="text-sm text-muted-foreground">Sum {result.sum}</p>
				<ul class="flex flex-wrap gap-1.5" aria-label="Dice">
					{#each result.dice as d, i (i)}
						<li
							class={cn(
								'flex size-9 items-center justify-center rounded-md border font-semibold tabular-nums',
								d.hit && 'border-primary bg-primary text-primary-foreground',
								d.glitch && !d.hit && 'border-destructive text-destructive',
								d.bubble && 'border-dashed'
							)}
							title={d.bubble ? 'Bubble die' : d.hit ? 'Hit' : d.glitch ? 'Glitch' : 'Miss'}
						>
							{d.result}
						</li>
					{/each}
				</ul>
			</div>
		{/if}
	</div>
</Sheet>
