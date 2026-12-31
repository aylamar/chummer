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
		pushedOptions,
		pushRoll,
		rerollMisses,
		rollDice,
		rollInitiative,
		type DiceMethod,
		type DiceOptions,
		type DiceRoll,
		type LimitName,
		type Sheet as CharacterSheet
	} from '@chummer/engine';
	import { Button, Sheet, Input, Select } from '#lib/components/ui/index.ts';
	import { cn } from '#lib/utils.ts';
	import {
		addAp,
		addDamage,
		attackResult,
		blastResult,
		CHOKES,
		CLEAR,
		diceParts,
		fireModes,
		isDirect,
		modifierTotals,
		netHitDamage,
		PRESETS,
		recoilDice,
		spreadText,
		type Modifier
	} from '#lib/rules/attack.ts';
	import { d6 } from '#lib/rules/d6.ts';
	import { halved } from '#lib/rules/initiative.ts';
	import { lifted, takenDamage } from '#lib/rules/play.ts';
	import type { NamedLimit, RollRequest } from './dice-context.ts';
	import { usesOwnDice } from './own-dice.ts';
	import { partName } from '../attribute-names.ts';
	import FormulaLines from '../formula/formula-lines.svelte';
	import RollModifiers from './roll-modifiers.svelte';

	let {
		open = $bindable(false),
		request,
		limits = [],
		limitModifiers = [],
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
		/** Bonuses to a limit that only count at times, offered with that limit. */
		limitModifiers?: CharacterSheet['limitModifiers'];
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
	/** How the shot of a shotgun spreads. '' is for slugs, which do not. */
	let chokeName = $state('');
	const choke = $derived(
		request.attack?.shotgun ? CHOKES.find((c) => c.name === chokeName) : undefined
	);
	function setChoke(name: string) {
		chokeName = name;
		if (choke?.noCalledShot)
			modifiers = modifiers.filter(
				(m) => !PRESETS.some((p) => p.group === 'called' && p.name === m.name)
			);
	}
	const change = $derived.by(() => {
		const total = modifierTotals(modifiers, conditions);
		return {
			...total,
			damage: total.damage + (choke?.damage[conditions.range] ?? 0),
			limit: total.limit + (choke?.accuracy[conditions.range] ?? 0)
		};
	});
	/** Keeps the bonuses and deductions for the rolls after this one. */
	let keep = $state(false);

	const modes = $derived(fireModes(request.attack?.modes ?? []));
	let modeName = $state('');
	const mode = $derived(modes.find((m) => m.name === modeName) ?? modes[0]);
	/**
	 * Rounds fired before without a break. Their recoil still counts, also with another weapon (SR5
	 * p. 175 and 176).
	 */
	let fired = $state(0);
	/** The mode of the shown result. */
	let rolledMode = $state.raw<ReturnType<typeof fireModes>[number]>();
	/** Whether the shown shots were taken from the clip. */
	let spent = $state(false);
	/** The damage to resist, as the player types it. */
	let incoming = $state<{ damage: number | null; ap: number | null; physical: boolean }>({
		damage: null,
		ap: null,
		physical: true
	});
	const incomingAp = $derived(Math.max(-(request.incoming?.armor ?? 0), Number(incoming.ap) || 0));
	/** What the firing mode, or the AP of what hit the character, does to the dice. */
	const situation = $derived(
		[
			{ label: 'Recoil', value: recoilDice(request.attack?.rc, Number(fired) || 0, mode) },
			{ label: 'AP', value: request.incoming ? incomingAp : 0 }
		].filter((p) => p.value)
	);
	/** The dice to roll, before any for Edge. */
	const pool = $derived(Number(dice) + change.dice + situation.reduce((n, p) => n + p.value, 0));
	/** Shown once there is something to add up. */
	const parts = $derived(
		request.parts || modifiers.length
			? diceParts(request, Number(dice), modifiers, conditions, situation)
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
		...(request.limits ?? []).filter(
			(l) => typeof request.limit !== 'object' || l.name !== request.limit.name
		),
		...(request.presets ?? []).flatMap((p, i, all) =>
			p.limit &&
			!limits.some((l) => l.name === p.limit!.name) &&
			all.findIndex((x) => x.limit?.name === p.limit!.name) === i
				? [p.limit]
				: []
		),
		...limits.map((l) => ({ name: `${l.name} limit`, value: l.value }))
	]);
	/** A limit's name, '' for none, or 'other' for a number the player types. */
	let limitName = $derived.by(() => usualLimit(request.limit));
	function usualLimit(limit: RollRequest['limit']) {
		if (typeof limit === 'object') return limit.name;
		return limits.some((l) => l.name === limit) ? `${limit} limit` : '';
	}
	/** Bonuses to the chosen limit, and the ones that count now. */
	const limitBonuses = $derived(
		limitModifiers.filter((m) => m.bonus && limitName === `${m.limit} limit`)
	);
	let limitChosen = $state<string[]>([]);
	const limitBonus = $derived(
		limitBonuses.filter((m) => limitChosen.includes(m.id)).reduce((n, m) => n + m.bonus, 0)
	);
	let otherLimit = $state(0);
	const limit = $derived(
		limitName === 'other'
			? otherLimit > 0
				? { name: '', value: Math.max(1, Number(otherLimit) + change.limit) }
				: undefined
			: withBonus(limitChoices.find((l) => l.name === limitName))
	);
	function withBonus(l?: { name: string; value: number }) {
		return l && { ...l, value: Math.max(1, l.value + limitBonus + change.limit) };
	}
	/** The limit the shown result was rolled under, and whether Edge ignored it. */
	let rolledLimit = $state.raw<{ name: string; value: number; ignored: boolean } | null>(null);
	/** What the shown attack does without net hits, and the target's hits once they are typed. */
	let rolledAttack = $state.raw<{ damage: string; ap: string; direct: boolean } | null>(null);
	let defense = $state<number | null>(null);
	/** What the shown result was rolled with. */
	let rolledWith = $state.raw<DiceOptions>({ dice: 0 });
	/** Edge for the most initiative dice there can be (SR5 p. 56). */
	let blitz = $state(false);
	/** One point of Edge can be spent on a test, before or after the roll. */
	let edgeUsed = $state(false);
	/** Whether it was spent on more dice after the roll. */
	let pushedAfter = $state(false);
	let busy = $state(false);
	let result = $state.raw<DiceRoll | null>(null);
	let initiative = $state.raw<{ total: number; dice: number[] } | null>(null);
	/** Whether this is the first initiative of a fight, for one whose score it halves. */
	let firstOfFight = $state(false);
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
	/** What the Roll button rolls, such as "9 dice" or "3d6". */
	const rolling = $derived(
		request.initiative !== undefined
			? `${blitz ? 5 : Number(dice)}d6`
			: pool < 1
				? ''
				: ownPool === 1
					? '1 die'
					: `${ownPool} dice`
	);
	const clear = () => {
		result = initiative = rolledLimit = rolledAttack = defense = null;
		ownHits = ownOnes = ownTotal = counted = null;
		edgeUsed = pushedAfter = miscounted = spent = false;
		error = '';
	};
	let shown = $state<HTMLElement>();
	$effect.pre(() => {
		void request;
		untrack(() => {
			clear();
			if (!keep) modifiers = [];
			conditions = { ...CLEAR };
			chokeName = '';
			limitChosen = [];
			blitz = false;
			firstOfFight = false;
			incoming = { damage: null, ap: request.incoming?.fall?.ap ?? null, physical: true };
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
		return attempt(pushed || blitz, () => {
			if (request.initiative !== undefined) {
				initiative = rollInitiative(request.initiative, blitz ? 5 : Number(dice), d6);
				blitz = false;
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
			rolledWith = counted?.options ?? o;
			const { attack } = request;
			rolledAttack = attack
				? {
						damage: addDamage(attack.damage, change.damage),
						ap: addAp(attack.ap, change.ap),
						direct: isDirect(attack) && !change.ap
					}
				: null;
			defense = null;
			rolledMode = request.attack && mode;
			spent = false;
			if (rolledMode && !rolledMode.steady) fired = (Number(fired) || 0) + rolledMode.rounds;
			rolledLimit = limit ? { ...limit, ignored: pushed } : null;
			edgeUsed = pushed;
			pushedAfter = false;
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
			result = rerollMisses(result!, { ...options(false), dice: rolledWith.dice }, d6);
			rolledLimit = limit ? { ...limit, ignored: false } : null;
			edgeUsed = true;
		});
	/** Push the Limit after the roll: Edge dice are added, and only their sixes roll again. */
	const pushAfter = () =>
		attempt(true, () => {
			if (own) counted = { options: pushedOptions(rolledWith, edge), glitched: false };
			else result = pushRoll(result!, rolledWith, edge, d6);
			if (rolledLimit) rolledLimit = { ...rolledLimit, ignored: true };
			edgeUsed = pushedAfter = true;
			if (own) recount();
		});
	/** Close Call: a critical glitch becomes a glitch, and a glitch goes away (SR5 p. 56). */
	const closeCall = () =>
		attempt(true, () => {
			const r = result!;
			result = { ...r, criticalGlitch: false, glitch: r.criticalGlitch };
			counted = null;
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
	/** What an attack on the character still does after the hits. */
	const taken = (r: DiceRoll) =>
		request.incoming && incoming.damage
			? takenDamage(
					{ damage: incoming.damage, ap: incomingAp, physical: incoming.physical },
					request.incoming.armor,
					request.incoming.knockdown,
					r.counted
				)
			: undefined;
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
							<option value={l.name}>
								{l.name} ({l.name === limitName && limit ? limit.value : l.value})
							</option>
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
			{#if limitBonuses.length}
				<fieldset class="space-y-1 text-sm" data-testid="limit-bonuses">
					<legend class="text-xs text-muted-foreground">Bonuses to this limit</legend>
					{#each limitBonuses as m (m.id)}
						<label class="flex items-start gap-2">
							<input type="checkbox" class="mt-0.5 size-4" value={m.id} bind:group={limitChosen} />
							<span>
								{m.name}
								{m.bonus > 0 ? '+' : ''}{m.bonus}
								{#if m.condition}<span class="text-muted-foreground">({m.condition})</span>{/if}
							</span>
						</label>
					{/each}
				</fieldset>
			{/if}
			{#if request.incoming}
				<div class="grid grid-cols-3 gap-3 text-sm" data-testid="incoming">
					<label class="space-y-1">
						<span class="block text-xs text-muted-foreground">
							{request.incoming.fall ? 'Metres fallen' : 'Damage'}
						</span>
						<Input type="number" min="0" placeholder="None" bind:value={incoming.damage} />
					</label>
					<label class="space-y-1">
						<span class="block text-xs text-muted-foreground">AP</span>
						<Input type="number" placeholder="0" bind:value={incoming.ap} />
					</label>
					<label class="space-y-1">
						<span class="block text-xs text-muted-foreground">Kind</span>
						<Select class="w-full" bind:value={incoming.physical}>
							<option value={true}>Physical</option>
							<option value={false}>Stun</option>
						</Select>
					</label>
				</div>
			{/if}
			{#if modes.length}
				<div class="grid grid-cols-2 gap-3 text-sm" data-testid="firing-mode">
					<label class="space-y-1">
						<span class="block text-xs text-muted-foreground">Firing mode</span>
						<Select
							class="w-full"
							bind:value={() => mode?.name ?? '', (name: string) => (modeName = name)}
						>
							{#each modes as m (m.name)}
								<option value={m.name}>{m.name} ({m.rounds})</option>
							{/each}
						</Select>
					</label>
					<label class="space-y-1">
						<span class="block text-xs text-muted-foreground">Rounds fired before</span>
						<Input
							type="number"
							min="0"
							placeholder="0"
							bind:value={() => fired || null, (v) => (fired = v ?? 0)}
						/>
					</label>
					<p class="col-span-2 text-xs text-muted-foreground">
						Recoil takes off a die for each round above the compensation of {request.attack?.rc ||
							0}. Set the rounds before to 0 after a Simple or Complex Action other than shooting.
						{#if mode?.defense}The target's defense has {-mode.defense} dice less.{/if}
					</p>
				</div>
			{/if}
			{#if request.attack?.shotgun}
				<div class="space-y-1 text-sm" data-testid="choke">
					<label class="block space-y-1">
						<span class="block text-xs text-muted-foreground">Shotgun ammunition</span>
						<Select class="w-full" bind:value={() => choke?.name ?? '', setChoke}>
							<option value="">Slugs, or shot without spread</option>
							{#each CHOKES as c (c.name)}<option value={c.name}>
									Shot, {c.name.toLowerCase()}
								</option>{/each}
						</Select>
					</label>
					{#if choke}
						<p class="text-xs text-muted-foreground">{spreadText(choke, conditions.range)}</p>
					{/if}
				</div>
			{/if}
			<RollModifiers
				attack={request.attack}
				{choke}
				presets={request.presets}
				onlimit={(l?: NamedLimit) =>
					(limitName = l
						? limits.some((x) => x.name === l.name)
							? `${l.name} limit`
							: l.name
						: usualLimit(request.limit))}
				bind:modifiers
				bind:conditions
			/>
			{#if modifiers.length}
				<label class="flex items-center gap-2 text-sm">
					<input type="checkbox" class="size-4" bind:checked={keep} />
					Keep these for the next rolls
				</label>
			{/if}
			{#if parts}
				<div class="rounded-md bg-muted/50 p-3 text-sm" data-testid="dice-parts">
					<ul class="space-y-0.5 text-muted-foreground">
						{#each parts as p, i (i)}
							<li class="flex justify-between gap-2">
								<span class="min-w-0 wrap-anywhere">{partName(p.label)}</span>
								<span class="tabular-nums">{p.value > 0 && i > 0 ? '+' : ''}{p.value}</span>
							</li>
						{/each}
					</ul>
					<p class="mt-1 flex justify-between gap-2 border-t pt-1 font-semibold">
						<span>Dice to roll</span><span class="tabular-nums">{Math.max(0, pool)}</span>
					</p>
					{#if change.limit && limit}
						<p class="mt-1 flex justify-between gap-2">
							<span>Limit</span><span class="tabular-nums">{limit.value}</span>
						</p>
					{/if}
					{#if request.attack && (request.attack.damage || request.attack.ap || change.damage || change.ap)}
						<p class="mt-1 flex justify-between gap-2" data-testid="attack-damage">
							{#if isDirect(request.attack) && !change.ap}
								<span>Damage</span>
								<span>{netHitDamage(addDamage(request.attack.damage, change.damage))}</span>
							{:else}
								<span>Damage and AP</span>
								<span>
									{addDamage(request.attack.damage, change.damage) || '?'}, AP {addAp(
										request.attack.ap,
										change.ap
									) || '?'}
								</span>
							{/if}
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
								: `Spends 1 of ${edgeLeft} Edge: +${edge} ${edge === 1 ? 'die' : 'dice'}, sixes roll again, and the limit is ignored.`}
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
		{#if request.initiative !== undefined && !own && edge > 0 && Number(dice) < 5}
			<label
				class={cn(
					'flex items-start gap-2 rounded-md border p-3 text-sm',
					edgeLeft < 1 && !blitz && 'opacity-60'
				)}
			>
				<input type="checkbox" class="mt-0.5 size-4" bind:checked={blitz} disabled={edgeLeft < 1} />
				<span>
					<span class="font-medium">Blitz</span>
					<span class="block text-xs text-muted-foreground">
						{edgeLeft < 1
							? 'No Edge left to spend.'
							: `Spends 1 of ${edgeLeft} Edge: roll 5 initiative dice for this Combat Turn.`}
					</span>
				</span>
			</label>
		{/if}
		{#if request.halves}
			<label class="flex items-start gap-2 rounded-md border p-3 text-sm">
				<input type="checkbox" class="mt-0.5 size-4" bind:checked={firstOfFight} />
				<span>
					<span class="font-medium">First roll of the fight</span>
					<span class="block text-xs text-muted-foreground">
						{request.halves} halves this score, rounded up.
					</span>
				</span>
			</label>
		{/if}
		{#if !own}
			<!-- Stays in view, because on a phone the choices above can be longer than the screen. -->
			<div class="sticky -bottom-4 -mx-4 border-t bg-background px-4 py-3">
				<Button
					type="button"
					class="w-full"
					blocked={request.initiative === undefined && pool < 1 && 'No dice are left to roll'}
					disabled={busy}
					onclick={() => void roll()}
				>
					{result || initiative ? 'Roll again' : ['Roll', rolling].filter(Boolean).join(' ')}
				</Button>
			</div>
		{:else if request.initiative !== undefined}
			<label class="block space-y-1 text-sm">
				<span class="block text-xs text-muted-foreground">Total of your {dice}d6</span>
				<Input type="number" min="1" bind:value={ownTotal} oninput={addUp} />
			</label>
		{:else}
			<div class="space-y-3 rounded-md border p-3 text-sm" data-testid="own-dice">
				{#if counted && pushedAfter}
					<p>
						Roll <strong>{edge}</strong> more {edge === 1 ? 'die' : 'dice'}, and roll their sixes
						again. Then add their hits and ones to those below.
					</p>
				{:else if counted?.glitched || (counted && edgeUsed && !counted.options.ruleOf6)}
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
					Initiative {firstOfFight ? halved(initiative.total) : initiative.total}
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
				{#if request.lift}
					<p class="text-sm" data-testid="lifted">{lifted(request.lift, result.counted)}</p>
				{/if}
				{#if taken(result)}
					{@const t = taken(result)!}
					<p class="text-sm" data-testid="taken">
						{#if t.boxes}
							{t.boxes}
							{t.boxes === 1 ? 'box' : 'boxes'} of {t.physical ? 'Physical' : 'Stun'} damage left to take{incoming.physical &&
							!t.physical
								? ', because it is less than the armor'
								: ''}.{t.down ? ' It knocks the character down.' : ''}
						{:else}No damage to take.{/if}
					</p>
				{/if}
				{#if rolledAttack}
					<div class="flex items-end gap-3 text-sm">
						{#if !request.attack?.blast}
							<label class="w-28 shrink-0 space-y-1">
								<span class="block text-xs text-muted-foreground">Target's hits</span>
								<Input type="number" min="0" placeholder="Not yet" bind:value={defense} />
							</label>
						{/if}
						<p class="flex min-h-10 items-center font-medium" data-testid="attack-result">
							{request.attack?.blast
								? blastResult(rolledAttack, result.counted, request.attack.blast)
								: attackResult(rolledAttack, result.counted, defense, rolledMode)}
						</p>
					</div>
					{#if rolledMode && request.attack?.fire}
						<Button
							type="button"
							variant="outline"
							class="w-full"
							blocked={spent && 'Already taken from the clip'}
							onclick={() => {
								request.attack?.fire?.(rolledMode!.rounds);
								spent = true;
							}}
						>
							Take {rolledMode.rounds}
							{rolledMode.rounds === 1 ? 'round' : 'rounds'} from the clip
						</Button>
					{/if}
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
				{#if edge > 0 && !edgeUsed && result.glitch}
					<Button
						type="button"
						variant="outline"
						class="w-full"
						blocked={edgeLeft < 1 && 'No Edge left to spend'}
						disabled={busy}
						onclick={() => void closeCall()}
					>
						{result.criticalGlitch
							? 'Close call: only a glitch (spends 1 Edge)'
							: 'Close call: no glitch (spends 1 Edge)'}
					</Button>
				{/if}
				{#if edge > 0 && !edgeUsed && (rolledWith.method ?? 'Standard') === 'Standard' && rolledWith.dice + edge <= 200}
					<Button
						type="button"
						variant="outline"
						class="w-full"
						blocked={edgeLeft < 1 && 'No Edge left to spend'}
						disabled={busy}
						onclick={() => void pushAfter()}
					>
						{edgeLeft < 1
							? 'Push the limit: no Edge left'
							: `Push the limit now: +${edge} ${edge === 1 ? 'die' : 'dice'} (spends 1 Edge)`}
					</Button>
				{/if}
				{#if edge > 0 && !edgeUsed && (own ? result.hits < rolledWith.dice : result.dice.some((d) => !d.hit && !d.bubble))}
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
