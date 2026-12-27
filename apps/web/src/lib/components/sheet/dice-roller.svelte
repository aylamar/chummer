<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!--
	The dice roller: roll a pool, read hits and glitches, and spend Edge before or after. Port of
	Chummer's DiceRoller form; the rules live in @chummer/engine (dice.ts). Nothing is rolled until
	the player presses Roll, so Edge can be decided on first.
-->
<script lang="ts">
	import { untrack } from 'svelte';
	import {
		rerollMisses,
		rollDice,
		rollInitiative,
		type DiceMethod,
		type DiceRoll,
		type LimitName
	} from '@chummer/engine';
	import { Button, Sheet } from '#lib/components/ui/index.ts';
	import { cn } from '#lib/utils.ts';
	import type { RollRequest } from './dice-context.ts';

	let {
		open = $bindable(false),
		request,
		limits = [],
		gremlins = 0,
		edge = 0,
		edgeLeft = 0,
		onspendedge
	}: {
		open?: boolean;
		/** What to roll. A new request clears the last result. */
		request: RollRequest;
		/** The character's own limits. */
		limits?: { name: LimitName; value: number }[];
		gremlins?: number;
		/** The Edge attribute: the dice that pushing the limit adds. */
		edge?: number;
		edgeLeft?: number;
		/** Mark a point of Edge as spent. Resolves to whether it was saved. */
		onspendedge: () => Promise<boolean>;
	} = $props();

	let dice = $derived(request.dice);
	let threshold = $state(0);
	let method = $state<DiceMethod>('Standard');
	let ruleOf6 = $state(false);
	let rushJob = $state(false);
	let cinematic = $state(false);
	let variableGlitch = $state(false);
	let bubbleDie = $state(false);
	let gremlinRating = $derived(gremlins);
	let push = $state(false);
	const limitChoices = $derived([
		...(typeof request.limit === 'object' ? [request.limit] : []),
		...limits.map((l) => ({ name: `${l.name} limit`, value: l.value }))
	]);
	/** A limit's name, '' for none, or 'other' for a number the player types. */
	let limitName = $derived.by(() => {
		const { limit } = request;
		if (typeof limit === 'object') return limit.name;
		return limits.some((l) => l.name === limit) ? `${limit} limit` : '';
	});
	let otherLimit = $state(0);
	const limit = $derived(
		limitName === 'other'
			? otherLimit > 0
				? { name: '', value: Number(otherLimit) }
				: undefined
			: limitChoices.find((l) => l.name === limitName)
	);
	/** The limit the shown result was rolled under, and whether Edge ignored it. */
	let rolledLimit = $state.raw<{ name: string; value: number; ignored: boolean } | null>(null);
	/** One point of Edge can be spent on a test, before or after the roll. */
	let edgeUsed = $state(false);
	let busy = $state(false);
	let result = $state.raw<DiceRoll | null>(null);
	let initiative = $state.raw<{ total: number; dice: number[] } | null>(null);
	let error = $state('');
	$effect.pre(() => {
		void request;
		untrack(() => {
			result = initiative = rolledLimit = null;
			push = edgeUsed = false;
			threshold = otherLimit = 0;
			error = '';
		});
	});
	const changed = $derived(
		[
			method !== 'Standard',
			ruleOf6,
			rushJob,
			cinematic,
			variableGlitch,
			bubbleDie,
			Number(gremlinRating) > 0
		].filter(Boolean).length
	);

	/** An unbiased d6 from the browser's crypto random numbers. */
	function d6(): number {
		const buf = new Uint8Array(1);
		for (;;) {
			crypto.getRandomValues(buf);
			if (buf[0] < 252) return (buf[0] % 6) + 1;
		}
	}
	const options = (pushed: boolean) => ({
		dice: Number(dice) + (pushed ? edge : 0),
		method,
		threshold: Number(threshold) || 0,
		limit: pushed ? undefined : limit?.value,
		ruleOf6: (ruleOf6 || pushed) && method === 'Standard',
		rushJob,
		cinematic,
		variableGlitch,
		bubbleDie,
		gremlins: Number(gremlinRating) || 0
	});
	async function attempt(spend: boolean, act: () => void) {
		if (busy) return;
		error = '';
		busy = true;
		try {
			if (spend && !(await onspendedge())) {
				error = 'The point of Edge could not be spent. Nothing was rolled.';
				return;
			}
			act();
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		} finally {
			busy = false;
		}
	}
	const roll = () => {
		const pushed = push;
		return attempt(pushed, () => {
			if (request.initiative !== undefined) {
				initiative = rollInitiative(request.initiative, Number(dice), d6);
				return;
			}
			result = rollDice(options(pushed), d6);
			rolledLimit = limit ? { ...limit, ignored: pushed } : null;
			edgeUsed = pushed;
			push = false;
		});
	};
	const secondChance = () =>
		attempt(true, () => {
			result = rerollMisses(result!, options(false), d6);
			rolledLimit = limit ? { ...limit, ignored: false } : null;
			edgeUsed = true;
		});
	const verdict = (r: DiceRoll) => {
		const hits = `${r.hits} ${r.hits === 1 ? 'hit' : 'hits'}`;
		const head = r.success === undefined ? '' : r.success ? 'Success: ' : 'Failure: ';
		if (r.criticalGlitch) return `${head}critical glitch`;
		const capped = rolledLimit?.ignored
			? ', limit ignored'
			: rolledLimit && r.counted < r.hits
				? `, limited to ${r.counted}${rolledLimit.name && ` by ${rolledLimit.name}`}`
				: '';
		return `${head}${hits}${capped}${r.glitch ? ', glitch' : ''}`;
	};
	/** What is left of the damage, drain or fading after the hits. */
	const left = (r: DiceRoll) => request.resist && Math.max(0, request.resist.value - r.counted);
	const box = 'h-10 rounded-md border bg-background px-2 text-sm';
</script>

<Sheet bind:open title="Dice roller" description={request.label || undefined}>
	<div class="space-y-4" data-testid="dice-roller">
		{#if request.note}<p class="text-sm text-muted-foreground">{request.note}</p>{/if}
		<div class="grid grid-cols-2 gap-3 text-sm">
			<label class="space-y-1">
				<span class="block text-xs text-muted-foreground">Dice</span>
				<input class="{box} w-full" type="number" min="1" max="200" bind:value={dice} />
			</label>
			{#if request.initiative === undefined}
				<label class="space-y-1">
					<span class="block text-xs text-muted-foreground">Threshold (optional)</span>
					<input
						class="{box} w-full"
						type="number"
						min="0"
						placeholder="None"
						bind:value={() => threshold || null, (v) => (threshold = v ?? 0)}
					/>
				</label>
			{:else}
				<p class="space-y-1">
					<span class="block text-xs text-muted-foreground">Added to</span>
					<span class="flex h-10 items-center font-semibold tabular-nums">
						{request.initiative}
					</span>
				</p>
			{/if}
		</div>
		{#if request.initiative === undefined}
			<div class="grid grid-cols-2 gap-3 text-sm">
				<label class={cn('space-y-1', limitName !== 'other' && 'col-span-2')}>
					<span class="block text-xs text-muted-foreground">Limit</span>
					<select class="{box} w-full" bind:value={limitName}>
						<option value="">No limit</option>
						{#each limitChoices as l (l.name)}
							<option value={l.name}>{l.name} ({l.value})</option>
						{/each}
						<option value="other">Other…</option>
					</select>
				</label>
				{#if limitName === 'other'}
					<label class="space-y-1">
						<span class="block text-xs text-muted-foreground">Limit value</span>
						<input
							class="{box} w-full"
							type="number"
							min="1"
							placeholder="None"
							bind:value={() => otherLimit || null, (v) => (otherLimit = v ?? 0)}
						/>
					</label>
				{/if}
			</div>
			{#if edge > 0}
				<label
					class={cn(
						'flex items-start gap-2 rounded-md border p-3 text-sm',
						edgeLeft < 1 && !push && 'opacity-60'
					)}
				>
					<input
						type="checkbox"
						class="mt-0.5 size-4"
						bind:checked={push}
						disabled={edgeLeft < 1 || method !== 'Standard'}
					/>
					<span>
						<span class="font-medium">Push the limit</span>
						<span class="block text-xs text-muted-foreground">
							{edgeLeft < 1
								? 'No Edge left to spend.'
								: `Spends 1 of ${edgeLeft} Edge: +${edge} dice, sixes roll again, and the limit is ignored.`}
						</span>
					</span>
				</label>
			{/if}
			<details class="rounded-md border text-sm">
				<summary class="cursor-pointer px-3 py-2 text-muted-foreground">
					More options{changed ? ` (${changed} on)` : ''}
				</summary>
				<div class="space-y-3 border-t p-3">
					<div class="grid grid-cols-2 gap-3">
						<label class="space-y-1">
							<span class="block text-xs text-muted-foreground">Method</span>
							<select
								class="{box} w-full"
								bind:value={method}
								onchange={() => {
									if (method !== 'Standard') push = false;
								}}
							>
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
					<fieldset class="grid grid-cols-1 gap-2 sm:grid-cols-2">
						<legend class="sr-only">Options</legend>
						<label class="flex items-center gap-2" class:opacity-50={method !== 'Standard'}>
							<input
								type="checkbox"
								class="size-4"
								bind:checked={ruleOf6}
								disabled={method !== 'Standard'}
							/>
							Rule of six, without spending Edge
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
				</div>
			</details>
		{/if}
		<Button type="button" class="w-full" disabled={busy} onclick={() => void roll()}>
			{result || initiative ? 'Roll again' : 'Roll'}
		</Button>
		{#if error}<p class="text-sm text-destructive" role="alert">{error}</p>{/if}
		{#if initiative}
			<div class="space-y-1" aria-live="polite">
				<p class="text-lg font-semibold" data-testid="dice-result">
					Initiative {initiative.total}
				</p>
				<p class="text-sm text-muted-foreground">Rolled {initiative.dice.join(', ')}</p>
			</div>
		{/if}
		{#if result}
			<div class="space-y-3" aria-live="polite">
				<p
					class={cn('text-lg font-semibold', result.glitch && 'text-destructive')}
					data-testid="dice-result"
				>
					{verdict(result)}
				</p>
				{#if request.resist}
					<p class="text-sm" data-testid="resist-left">
						{left(result)
							? `${left(result)} ${request.resist.what} left to take.`
							: `No ${request.resist.what} to take.`}
					</p>
				{/if}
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
				<p class="text-sm text-muted-foreground">Sum {result.sum}</p>
				{#if edge > 0 && !edgeUsed && result.dice.some((d) => !d.hit && !d.bubble)}
					<Button
						type="button"
						variant="outline"
						class="w-full"
						disabled={busy || edgeLeft < 1}
						onclick={() => void secondChance()}
					>
						{edgeLeft < 1 ? 'Reroll misses: no Edge left' : 'Reroll misses (spends 1 Edge)'}
					</Button>
				{/if}
			</div>
		{/if}
	</div>
</Sheet>
