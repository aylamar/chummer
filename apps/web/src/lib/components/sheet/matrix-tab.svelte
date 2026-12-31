<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- Matrix play: the Overwatch Score, what the situation does to the dice, defenses and actions. -->
<script lang="ts">
	import BookRef from '#lib/components/books/book-ref.svelte';
	import {
		MATRIX_ATTRIBUTES,
		MATRIX_ATTRIBUTE_NAMES,
		type MatrixAction,
		type Sheet
	} from '@chummer/engine';
	import { Button, FilterBar, Select, type FieldEvent } from '#lib/components/ui/index.ts';
	import {
		actionRequest,
		defenseRequest,
		MATRIX_MODIFIERS,
		resistRequest,
		type MatrixModifierName,
		type MatrixSituation
	} from '#lib/rules/matrix-situation.ts';
	import ExplainedValue from '../formula/explained-value.svelte';
	import Stepper from '../build/stepper.svelte';
	import { matches } from '../search.ts';
	import OverwatchScore from './overwatch-score.svelte';
	import PoolRow from './pool-row.svelte';
	import PoolValue from './pool-value.svelte';
	import Section from './section.svelte';
	import { getSheetActions } from './sheet-actions.svelte.ts';

	let {
		sheet,
		editable = false,
		overwatch = null,
		situation = $bindable()
	}: {
		sheet: Sheet;
		editable?: boolean;
		/** Null when the viewer should not know it. */
		overwatch?: number | null;
		situation: MatrixSituation;
	} = $props();
	const getActions = getSheetActions();
	const actions = $derived(getActions?.());
	const matrix = $derived(sheet.matrix);
	const scrub = $derived(matrix.noiseReduction);
	const persona = $derived(sheet.matrixDevices.find((d) => d.id === matrix.persona?.id));
	const choices = $derived(sheet.matrixDevices.filter((d) => d.commlink || d.id === persona?.id));

	/** An A.I. acts through its home node, which goes before the active device. */
	const act = (id: string) =>
		void actions?.send(
			persona?.homeNode
				? { type: 'setHomeNode', id, home: true }
				: { type: 'setActiveCommlink', id, active: true }
		);

	const signed = (n: number) => (n > 0 ? `+${n}` : String(n));
	const toggle = (name: MatrixModifierName) =>
		(situation.on = situation.on.includes(name)
			? situation.on.filter((n) => n !== name)
			: [...situation.on, name]);

	let query = $state('');
	let show = $state('all');
	const LIMITS = ['Attack', 'Sleaze', 'Data Processing', 'Firewall'];
	const usable = $derived(matrix.actions.filter((a) => !a.missing));
	const missing = $derived(matrix.actions.filter((a) => a.missing));
	const chips = $derived([
		{ id: 'all', label: 'In reach', count: usable.length },
		...LIMITS.map((l) => ({
			id: l,
			label: l,
			count: usable.filter((a) => a.limit?.name === l).length
		})).filter((c) => c.count),
		...(missing.length ? [{ id: 'missing', label: 'Out of reach', count: missing.length }] : [])
	]);
	const section = $derived(chips.some((c) => c.id === show) ? show : 'all');
	const searching = $derived(query.trim() !== '');
	// A search looks through everything, so that it also says why an action can't be taken.
	const listed = $derived(
		searching
			? matrix.actions.filter((a) => matches(query, a.name, a.test, a.type))
			: section === 'missing'
				? missing
				: section === 'all'
					? usable
					: usable.filter((a) => a.limit?.name === section)
	);
	const detail = (a: MatrixAction) =>
		[a.type, a.missing ?? (a.limit && a.pool !== null ? `${a.limit.name} ${a.limit.value}` : '')]
			.concat(a.overwatch && !a.missing ? 'OS' : '')
			.filter(Boolean)
			.join(' · ');
</script>

<div class="grid gap-4 md:grid-cols-2">
	<div class="min-w-0 space-y-4">
		{#if overwatch !== null}
			<Section title="Overwatch Score">
				<OverwatchScore score={overwatch} {editable} />
			</Section>
		{/if}
		<Section title="Situation">
			<div class="space-y-3 text-sm" data-testid="matrix-situation">
				{#if persona}
					<div class="space-y-1">
						{#if actions && choices.length > 1}
							<label class="block space-y-1">
								<span class="block text-xs text-muted-foreground">Device you act through</span>
								<Select
									class="w-full"
									value={persona.id}
									disabled={actions.busy}
									onchange={(e: FieldEvent<HTMLSelectElement>) => act(e.currentTarget.value)}
								>
									{#each choices as d (d.id)}<option value={d.id}>{d.name}</option>{/each}
								</Select>
							</label>
						{:else}
							<p class="font-medium">{persona.name}</p>
						{/if}
						<p class="text-xs text-muted-foreground tabular-nums">
							{#each MATRIX_ATTRIBUTES as a, i (a)}{i ? ' · ' : ''}{MATRIX_ATTRIBUTE_NAMES[a]}
								<ExplainedValue
									title="{persona.name}: {MATRIX_ATTRIBUTE_NAMES[a]}"
									value={persona[a]}
									formulas={persona.formulas[a]}
								/>{/each}
						</p>
						{#if persona.running.length}
							<p class="text-xs text-muted-foreground">Running: {persona.running.join(', ')}</p>
						{/if}
					</div>
				{/if}
				<div class="flex flex-wrap gap-2">
					{#each MATRIX_MODIFIERS as m (m.name)}
						{@const on = situation.on.includes(m.name)}
						<Button
							type="button"
							size="sm"
							variant="outline"
							class={on ? 'border-primary bg-primary/10 hover:bg-primary/20' : ''}
							aria-pressed={on}
							onclick={() => toggle(m.name)}
						>
							{m.name}
							{signed(m.dice)}
						</Button>
					{/each}
				</div>
				<div class="flex items-center justify-between gap-3">
					<span class="text-muted-foreground">
						Noise, after noise reduction{#if scrub}
							<span class="block text-xs">{scrub.label} takes off {scrub.value} more.</span>
						{/if}
					</span>
					<Stepper
						label="Noise"
						value={situation.noise}
						max={20}
						onchange={(v: number) => (situation.noise = v)}
					/>
				</div>
			</div>
		</Section>
		{#if matrix.defenses.length}
			<Section title="Matrix defense">
				<!-- Closed at first, so that on a phone the actions are not far down. -->
				<details>
					<summary class="cursor-pointer py-1 text-sm">
						Dice for when someone acts against you or damages you
					</summary>
					<div class="pt-2">
						{#if matrix.fullDefense}
							<Button
								type="button"
								size="sm"
								variant="outline"
								class={situation.fullDefense
									? 'border-primary bg-primary/10 hover:bg-primary/20'
									: ''}
								aria-pressed={situation.fullDefense}
								onclick={() => (situation.fullDefense = !situation.fullDefense)}
							>
								Full Matrix Defense {signed(matrix.fullDefense.dice)}, -{matrix.fullDefense
									.initiativeCost} initiative
							</Button>
						{/if}
						<div data-testid="matrix-defenses">
							{#each matrix.defenses as d (d.id)}
								{@const roll = defenseRequest(d, situation, matrix.fullDefense)}
								<PoolRow
									name={d.name}
									pool={d.pool === null ? '–' : roll.dice}
									breakdown={d.pool === null ? [] : roll.parts}
									detail={d.missing ?? d.against.join(', ')}
									{roll}
								>
									<p class="mt-1 text-muted-foreground">Against {d.against.join(', ')}</p>
								</PoolRow>
							{/each}
							{#each matrix.resist as r (r.id)}
								{@const roll = resistRequest(r)}
								<PoolRow
									name="Resist {r.name}"
									pool={r.pool}
									breakdown={r.parts}
									detail={r.note}
									{roll}
								>
									<p class="mt-1 text-muted-foreground">{r.note}</p>
								</PoolRow>
							{/each}
						</div>
					</div>
				</details>
			</Section>
		{/if}
		{#if overwatch === null}
			<Section title="Overwatch Score">
				<p class="text-sm text-muted-foreground" data-testid="overwatch-hidden">
					The GM keeps the score. A character running the Baby Monitor program knows it.
				</p>
			</Section>
		{/if}
	</div>
	<Section title="Matrix actions" count={matrix.actions.length}>
		<div class="mb-2">
			<FilterBar
				bind:query
				label="Search actions"
				{chips}
				bind:value={
					() => (searching ? '' : section),
					(v) => {
						show = v;
						query = '';
					}
				}
			/>
		</div>
		<div data-testid="matrix-actions">
			{#each listed as a (a.id)}
				{@const roll = actionRequest(a, situation, undefined, scrub?.value)}
				<PoolRow
					name={a.name}
					pool={a.pool === null ? '–' : roll.dice}
					breakdown={a.pool === null ? [] : roll.parts}
					detail={detail(a)}
					{roll}
				>
					{#if a.pool !== null}
						{#each [...a.marks, ...a.specializations.map( (s) => ({ ...s, with: true }) )] as x (x.name)}
							<p class="mt-1 flex justify-between gap-2">
								{'with' in x ? `With ${x.name}` : x.name}
								<PoolValue roll={actionRequest(a, situation, x, scrub?.value)} />
							</p>
						{/each}
					{/if}
					{#if a.test}<p class="mt-2">{a.test}</p>{/if}
					{#if a.text}<p class="mt-1 text-muted-foreground">{a.text}</p>{/if}
					{#if a.overwatch}
						<p class="mt-1 text-muted-foreground">
							Illegal: the target's hits raise your Overwatch Score.
						</p>
					{/if}
					<p class="mt-1 text-xs text-muted-foreground">
						<BookRef source={a.source} page={a.page}>
							{a.source} p. {a.page}
						</BookRef>{a.initiativeCost ? ` · Costs ${a.initiativeCost} initiative` : ''}
					</p>
				</PoolRow>
			{:else}
				<p class="text-sm text-muted-foreground">No action matches.</p>
			{/each}
		</div>
	</Section>
</div>
