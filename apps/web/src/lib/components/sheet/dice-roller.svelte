<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!--
	The dice roller: roll a pool, read hits and glitches, and spend Edge before or after. Port of
	Chummer's DiceRoller form; the rules live in @chummer/engine (dice.ts). Nothing is rolled until
	the player presses Roll, so Edge can be decided on first. With real dice, the player types in the
	hits and ones instead.
-->
<script lang="ts">
	import { tick, untrack } from 'svelte';
	import {
		countDice,
		rerollMisses,
		rollDice,
		rollInitiative,
		type DiceMethod,
		type DiceOptions,
		type DiceRoll,
		type LimitName
	} from '@chummer/engine';
	import { Button, Sheet, Input, Select } from '#lib/components/ui/index.ts';
	import { cn } from '#lib/utils.ts';
	import {
		addAp,
		addDamage,
		attackResult,
		CLEAR,
		diceParts,
		modifierTotals,
		type Modifier
	} from '#lib/rules/attack.ts';
	import { d6 } from '#lib/rules/d6.ts';
	import type { RollRequest } from './dice-context.ts';
	import { usesOwnDice } from './own-dice.ts';
	import FormulaLines from '../formula/formula-lines.svelte';
	import RollModifiers from './roll-modifiers.svelte';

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
	let modifiers = $state<Modifier[]>([]);
	let conditions = $state({ ...CLEAR });
	const change = $derived(modifierTotals(modifiers, conditions));
	/** The dice to roll, before any for Edge. */
	const pool = $derived(Number(dice) + change.dice);
	/** Shown once there is something to add up. */
	const parts = $derived(
		request.parts || modifiers.length
			? diceParts(request, Number(dice), modifiers, conditions)
			: undefined
	);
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
	/** What the shown attack does without net hits, and the target's hits once they are typed. */
	let rolledAttack = $state.raw<{ damage: string; ap: string } | null>(null);
	let defense = $state<number | null>(null);
	/** The dice of the shown result. */
	let rolledDice = $state(0);
	/** One point of Edge can be spent on a test, before or after the roll. */
	let edgeUsed = $state(false);
	let busy = $state(false);
	let result = $state.raw<DiceRoll | null>(null);
	let initiative = $state.raw<{ total: number; dice: number[] } | null>(null);
	let error = $state('');
	/** Read apart from `own`: spending Edge reloads the page's data, which must not undo a switch. */
	const usuallyOwn = $derived(usesOwnDice());
	/** Whether the player rolls real dice. */
	let own = $derived(usuallyOwn);
	let ownHits = $state<number | null>(null);
	let ownOnes = $state<number | null>(null);
	/** What the counted dice were rolled with, so that a corrected number changes the result. */
	let counted = $state.raw<{ options: DiceOptions; glitched: boolean } | null>(null);
	let ownTotal = $state<number | null>(null);
	/** Whether the numbers were changed to ones that cannot be, so the result is of the old ones. */
	let miscounted = $state(false);
	/** What the pool comes to with the dice from Edge. */
	const ownPool = $derived(Math.max(0, pool) + (push ? edge : 0));
	const clear = () => {
		result = initiative = rolledLimit = rolledAttack = defense = null;
		ownHits = ownOnes = ownTotal = counted = null;
		edgeUsed = miscounted = false;
		error = '';
	};
	let shown = $state<HTMLElement>();
	$effect.pre(() => {
		void request;
		untrack(() => {
			clear();
			modifiers = [];
			conditions = { ...CLEAR };
			push = false;
			threshold = request.threshold ?? 0;
			otherLimit = 0;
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

	const options = (pushed: boolean) => ({
		dice: pool + (pushed ? edge : 0),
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
			// Under a long list of modifiers the result can be below the screen.
			await tick();
			shown?.scrollIntoView({ block: 'nearest' });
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
			const o = options(pushed);
			if (own) {
				// The options about how the app rolls do not count.
				const { dice, threshold, limit, gremlins } = o;
				const real = { dice, threshold, limit, gremlins, ruleOf6: pushed };
				result = countDice(real, ownHits ?? 0, ownOnes ?? 0);
				counted = { options: real, glitched: false };
			} else result = rollDice(o, d6);
			rolledDice = o.dice;
			const { attack } = request;
			rolledAttack = attack
				? {
						damage: addDamage(attack.damage, change.damage),
						ap: addAp(attack.ap, change.ap)
					}
				: null;
			defense = null;
			rolledLimit = limit ? { ...limit, ignored: pushed } : null;
			edgeUsed = pushed;
			push = false;
		});
	};
	/** Read the typed numbers again after a change. */
	function recount() {
		if (!counted) return;
		error = '';
		miscounted = false;
		try {
			result = countDice(counted.options, ownHits ?? 0, ownOnes ?? 0, counted.glitched);
		} catch (e) {
			miscounted = true;
			error = e instanceof Error ? e.message : String(e);
		}
	}
	function addUp() {
		const least = Number(dice);
		const ok = ownTotal !== null && ownTotal >= least && ownTotal <= least * 6;
		initiative = ok ? { total: request.initiative! + ownTotal!, dice: [] } : null;
		error = ok || ownTotal === null ? '' : `${least}d6 add up to ${least} to ${least * 6}.`;
	}
	const secondChance = () =>
		attempt(true, () => {
			if (own) {
				counted = { options: counted!.options, glitched: result!.glitch };
				ownOnes = null;
				edgeUsed = true;
				recount();
				return;
			}
			result = rerollMisses(result!, { ...options(false), dice: rolledDice }, d6);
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
</script>

<Sheet bind:open title="Dice roller" description={request.label || undefined}>
	<div class="space-y-4" data-testid="dice-roller">
		{#if request.note}<p class="text-sm text-muted-foreground">{request.note}</p>{/if}
		<fieldset class="grid grid-cols-2 gap-2 text-sm">
			<legend class="sr-only">Who rolls</legend>
			{#each [{ real: false, label: 'Roll in the app' }, { real: true, label: 'Real dice' }] as o (o.label)}
				<label
					class="flex min-h-10 cursor-pointer items-center justify-center rounded-md border px-2 has-checked:border-primary has-checked:bg-accent has-checked:font-medium has-checked:text-accent-foreground has-focus-visible:ring-2 has-focus-visible:ring-ring"
				>
					<input
						type="radio"
						name="who-rolls"
						class="sr-only"
						checked={own === o.real}
						onchange={() => {
							own = o.real;
							clear();
						}}
					/>
					{o.label}
				</label>
			{/each}
		</fieldset>
		<div class="grid grid-cols-2 gap-3 text-sm">
			<label class={cn('space-y-1', request.attack && 'col-span-2')}>
				<span class="block text-xs text-muted-foreground">Dice</span>
				<Input type="number" min="1" max="200" bind:value={dice} />
			</label>
			{#if request.attack}
				<!-- The target's hits take the place of a threshold. -->
			{:else if request.initiative === undefined}
				<label class="space-y-1">
					<span class="block text-xs text-muted-foreground">Threshold (optional)</span>
					<Input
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
		{#if request.formulas?.length}
			<div class="rounded-md bg-muted/50 p-3 text-sm" data-testid="initiative-parts">
				<FormulaLines formulas={request.formulas} />
			</div>
		{/if}
		{#if request.initiative === undefined}
			<div class="grid grid-cols-2 gap-3 text-sm">
				<label class={cn('space-y-1', limitName !== 'other' && 'col-span-2')}>
					<span class="block text-xs text-muted-foreground">Limit</span>
					<Select class="w-full" bind:value={limitName}>
						<option value="">No limit</option>
						{#each limitChoices as l (l.name)}
							<option value={l.name}>{l.name} ({l.value})</option>
						{/each}
						<option value="other">Other…</option>
					</Select>
				</label>
				{#if limitName === 'other'}
					<label class="space-y-1">
						<span class="block text-xs text-muted-foreground">Limit value</span>
						<Input
							type="number"
							min="1"
							placeholder="None"
							bind:value={() => otherLimit || null, (v) => (otherLimit = v ?? 0)}
						/>
					</label>
				{/if}
			</div>
			<RollModifiers attack={request.attack} bind:modifiers bind:conditions />
			{#if parts}
				<div class="rounded-md bg-muted/50 p-3 text-sm" data-testid="dice-parts">
					<ul class="space-y-0.5 text-muted-foreground">
						{#each parts as p, i (i)}
							<li class="flex justify-between gap-2">
								<span class="min-w-0 wrap-anywhere">{p.label}</span>
								<span class="tabular-nums">{p.value > 0 && i > 0 ? '+' : ''}{p.value}</span>
							</li>
						{/each}
					</ul>
					<p class="mt-1 flex justify-between gap-2 border-t pt-1 font-semibold">
						<span>Dice to roll</span><span class="tabular-nums">{Math.max(0, pool)}</span>
					</p>
					{#if request.attack && (request.attack.damage || request.attack.ap || change.damage || change.ap)}
						<p class="mt-1 flex justify-between gap-2" data-testid="attack-damage">
							<span>Damage and AP</span>
							<span>
								{addDamage(request.attack.damage, change.damage) || '?'}, AP {addAp(
									request.attack.ap,
									change.ap
								) || '?'}
							</span>
						</p>
					{/if}
				</div>
			{/if}
			{#if pool < 1}
				<p class="text-sm text-destructive" role="status">No dice are left to roll.</p>
			{/if}
			{#if edge > 0 && !(own && result)}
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
						disabled={edgeLeft < 1 || (method !== 'Standard' && !own)}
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
			{#if !own}
				<details class="rounded-md border text-sm">
					<summary class="cursor-pointer px-3 py-2 text-muted-foreground">
						More options{changed ? ` (${changed} on)` : ''}
					</summary>
					<div class="space-y-3 border-t p-3">
						<div class="grid grid-cols-2 gap-3">
							<label class="space-y-1">
								<span class="block text-xs text-muted-foreground">Method</span>
								<Select
									class="w-full"
									bind:value={method}
									onchange={() => {
										if (method !== 'Standard') push = false;
									}}
								>
									<option value="Standard">Standard (5+)</option>
									<option value="Large">Large pool (3+)</option>
									<option value="ReallyLarge">Really large pool (sum)</option>
								</Select>
							</label>
							<label class="space-y-1">
								<span class="block text-xs text-muted-foreground">Gremlins rating</span>
								<Input type="number" min="0" bind:value={gremlinRating} />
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
		{/if}
		{#if !own}
			<Button
				type="button"
				class="w-full"
				blocked={request.initiative === undefined && pool < 1 && 'No dice are left to roll'}
				disabled={busy}
				onclick={() => void roll()}
			>
				{result || initiative ? 'Roll again' : 'Roll'}
			</Button>
		{:else if request.initiative !== undefined}
			<label class="block space-y-1 text-sm">
				<span class="block text-xs text-muted-foreground">Total of your {dice}d6</span>
				<Input type="number" min="1" bind:value={ownTotal} oninput={addUp} />
			</label>
		{:else}
			<div class="space-y-3 rounded-md border p-3 text-sm" data-testid="own-dice">
				{#if counted?.glitched || (counted && edgeUsed && !counted.options.ruleOf6)}
					<p>
						Roll your misses again. Then type all your hits, old and new, and the ones you see now.
					</p>
				{:else if !result}
					<p>
						Roll <strong>{ownPool}</strong>
						{ownPool === 1 ? 'die' : 'dice'}{push ? ', and roll sixes again' : ''}. A 5 or 6 is a
						hit.
					</p>
				{/if}
				<div class="grid grid-cols-2 gap-3">
					<label class="space-y-1">
						<span class="block text-xs text-muted-foreground">Your hits</span>
						<Input type="number" min="0" bind:value={ownHits} oninput={recount} />
					</label>
					<label class="space-y-1">
						<span class="block text-xs text-muted-foreground">Ones (for glitches)</span>
						<Input type="number" min="0" placeholder="0" bind:value={ownOnes} oninput={recount} />
					</label>
				</div>
				{#if result}
					<Button type="button" variant="outline" class="w-full" onclick={clear}>New roll</Button>
				{:else}
					<Button
						type="button"
						class="w-full"
						blocked={pool < 1
							? 'No dice are left to roll'
							: ownHits === null && 'Type your hits first'}
						disabled={busy}
						onclick={() => void roll()}
					>
						Show result
					</Button>
				{/if}
			</div>
		{/if}
		{#if error}<p class="text-sm text-destructive" role="alert">{error}</p>{/if}
		{#if initiative}
			<div class="space-y-1" aria-live="polite">
				<p class="text-lg font-semibold" data-testid="dice-result">
					Initiative {initiative.total}
				</p>
				{#if initiative.dice.length}
					<p class="text-sm text-muted-foreground">Rolled {initiative.dice.join(', ')}</p>
				{/if}
			</div>
		{/if}
		{#if result}
			<div class="space-y-3" aria-live="polite" bind:this={shown}>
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
				{#if rolledAttack}
					<div class="flex items-end gap-3 text-sm">
						<label class="w-28 shrink-0 space-y-1">
							<span class="block text-xs text-muted-foreground">Target's hits</span>
							<Input type="number" min="0" placeholder="Not yet" bind:value={defense} />
						</label>
						<p class="flex min-h-10 items-center font-medium" data-testid="attack-result">
							{attackResult(rolledAttack, result.counted, defense)}
						</p>
					</div>
				{/if}
				{#if result.dice.length}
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
				{/if}
				{#if request.record}
					{@const { label, run } = request.record}
					<Button
						type="button"
						class="w-full"
						blocked={miscounted && 'Correct the hits and ones first'}
						disabled={busy}
						onclick={() => {
							const rolled = result!;
							open = false;
							run(rolled, own);
						}}
					>
						{label(result)}
					</Button>
				{/if}
				{#if edge > 0 && !edgeUsed && (own ? result.hits < rolledDice : result.dice.some((d) => !d.hit && !d.bubble))}
					<Button
						type="button"
						variant="outline"
						class="w-full"
						blocked={edgeLeft < 1 && 'No Edge left to spend'}
						disabled={busy}
						onclick={() => void secondChance()}
					>
						{edgeLeft < 1 ? 'Reroll misses: no Edge left' : 'Reroll misses (spends 1 Edge)'}
					</Button>
				{/if}
			</div>
		{/if}
	</div>
</Sheet>
